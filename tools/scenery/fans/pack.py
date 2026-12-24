import json
import subprocess
import sys
from pathlib import Path

import numpy as np
from PIL import Image

import bodies as shapes
from clips import (BONES, HEAD, L_CLAVICLE, L_FORE, L_HAND, L_UPPER, NECK, PELVIS, R_CLAVICLE, R_FORE, R_HAND, R_UPPER, SPINE, everything, inverse, times)

TARGETS = [1500, 780, 420]
REACH = 2.2
ROOT_SCALE = 10000
TORSO, ARM, LEG, HEADED = 0, 1, 2, 3
TWIST = np.array([0, 0.33, 0.66, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0])
GAZE = np.array([0, 0, 0, 0, 0.4, 1] + [0] * 14)
SEATED = ("sit",)
GRASS = ("grass",)
CROWN = {
    0: (-0.017, 0.083, 0.1, 0.215, 0.118),
    1: (-0.014, 0.079, 0.1, 0.205, 0.112),
    2: (-0.012, 0.068, 0.083, 0.168, 0.096),
    3: (-0.01, 0.069, 0.084, 0.168, 0.094),
}


def upright(points):
    return np.stack([points[..., 0], points[..., 2], -points[..., 1]], -1)


def spun(turns):
    return np.stack([turns[..., 1], turns[..., 3], -turns[..., 2], turns[..., 0]], -1)


def skeletons(people):
    kinds = []
    for body in people:
        for index, kind in enumerate(kinds):
            if np.abs(kind.joints - body.joints).max() < 1e-3:
                body.skeleton = index
                break
        else:
            body.skeleton = len(kinds)
            kinds.append(body)
    return kinds


def simplified(people, folder, node, client):
    folder.mkdir(parents=True, exist_ok=True)
    jobs = []
    for body in people:
        shut = (body.kind == 1) & (body.uv[:, 0] < 0.19) & (1 - body.uv[:, 1] > 0.6)
        shown = body.index[~shut[body.index].all(1)]
        sides = [body.weights[:, [HEAD]], body.weights[:, [8, 9]].sum(1, keepdims=True), body.weights[:, [12, 13]].sum(1, keepdims=True)]
        extras = np.concatenate([body.normals, body.tiled() / shapes.TILE, *sides], 1)
        body.points.astype(np.float32).tofile(folder / f"{body.name}.positions")
        extras.astype(np.float32).tofile(folder / f"{body.name}.attributes")
        shown.astype(np.uint32).tofile(folder / f"{body.name}.index")
        jobs.append({"name": body.name, "targets": TARGETS})
    (folder / "jobs.json").write_text(json.dumps(jobs))
    subprocess.run([node, Path(__file__).with_name("simplify.mjs"), folder, client], check=True)


def cloth_place(body, points):
    joints = body.joints
    low, high = joints[PELVIS][2] - 0.06, joints[NECK][2] + 0.02
    wide = abs(joints[L_UPPER][0]) + 0.03
    across = points[:, 0] / wide * 0.5 + 0.5
    up = (points[:, 2] - low) / (high - low)
    group = np.zeros((len(points), 4))
    for bone in range(BONES):
        slot = HEADED if bone in (HEAD,) else ARM if bone in (L_UPPER, R_UPPER, L_FORE, R_FORE, L_HAND, R_HAND) else TORSO if bone in (PELVIS, SPINE, 2, 3, NECK, L_CLAVICLE, R_CLAVICLE) else LEG
        group[:, slot] += body.weight_of[:, bone]
    kind = group.argmax(1)
    for upper, fore, hand in ((L_UPPER, L_FORE, L_HAND), (R_UPPER, R_FORE, R_HAND)):
        arm = body.weight_of[:, [upper, fore, hand]].sum(1) > 0.5
        line = joints[hand] - joints[upper]
        along = ((points - joints[upper]) @ line) / (line @ line)
        up = np.where(arm & (kind == ARM), 1 - along, up)
    return np.clip(across, 0, 1), np.clip(up, 0, 1), kind


def packed_body(body, folder, tile):
    lods = [np.fromfile(folder / f"{body.name}.lod{level}", np.uint32) for level in range(len(TARGETS))]
    used, back = np.unique(np.concatenate(lods), return_inverse=True)
    points, normals = body.points[used], body.normals[used]
    weights = body.weights[used]
    body.weight_of = weights
    order = np.argsort(-weights, 1)[:, :2]
    pair = np.take_along_axis(weights, order, 1)
    share = pair[:, 1] / np.maximum(pair.sum(1), 1e-6)
    row, column = divmod(tile, shapes.COLUMNS)
    pixels = body.tiled()[used]
    u = (column * shapes.TILE + pixels[:, 0]) / (shapes.COLUMNS * shapes.TILE)
    v = (row * shapes.TILE + pixels[:, 1]) / (shapes.ROWS * shapes.TILE)
    across, up, kind = cloth_place(body, points)
    place = np.round(np.clip(np.concatenate([upright(points) / REACH, share[:, None]], 1), -1, 1) * 32767).astype("<i2")
    facing = np.round(np.concatenate([upright(normals), (weights @ TWIST)[:, None]], 1) * 127).astype("i1")
    chart = np.round(np.clip(np.stack([u, v, across, up], 1), 0, 1) * 65535).astype("<u2")
    bones = np.stack([order[:, 0], order[:, 1], kind, np.round(weights @ GAZE * 255)], 1).astype("u1")
    split = np.split(back, np.cumsum([len(lod) for lod in lods])[:-1])
    return place, facing, chart, bones, split


def clip_table(clips, skeleton_count):
    turns, roots, table = [], [], []
    at = 0
    for name, pose in clips.items():
        count = pose.count
        stance = 2 if name.startswith(GRASS) else 0 if name.startswith(SEATED) else 3 if name == "rise" else 1
        table.append({"name": name, "start": at, "count": count, "stance": stance})
        turn = spun(pose.turns)
        turn /= np.linalg.norm(turn, axis=-1, keepdims=True)
        for step in range(1, count):
            flip = (turn[step] * turn[step - 1]).sum(-1) < 0
            turn[step][flip] *= -1
        turns.append(turn)
        roots.append(upright(pose.root))
        at += count
    return np.concatenate(turns), np.concatenate(roots), table


def shifted(values):
    whole = values.astype(np.int64)
    step = np.diff(whole, axis=0, prepend=np.zeros((1, whole.shape[1]), np.int64))
    return ((step + 32768) % 65536 - 32768).astype("<i2").T


def main(work, source, node, client, out):
    work, out = Path(work), Path(out)
    people = shapes.everybody(work, source)
    kinds = skeletons(people)
    simplified(people, work / "mesh", node, client)
    parts = [packed_body(body, work / "mesh", tile) for tile, body in enumerate(people)]
    base, index, first, listed = 0, [], 0, []
    for body, (place, _, _, _, split) in zip(people, parts):
        levels = []
        for lod in split:
            index.append(lod.astype(np.int64))
            levels.append([first, len(lod)])
            first += len(lod)
        listed.append({"name": body.style, "skeleton": body.skeleton, "vertex": base, "vertices": len(place), "levels": levels})
        base += len(place)
    _, clips = everything(work)
    turns, roots, table = clip_table(clips, len(kinds))
    male = spun(kinds[0].rest)
    fixes = []
    for kind in kinds:
        fix = times(kinds[0].rest, inverse(kind.rest))
        fixes.append(np.round(spun(fix), 6).tolist())
    sections = {
        "place": np.concatenate([part[0] for part in parts]),
        "facing": np.concatenate([part[1] for part in parts]),
        "chart": np.concatenate([part[2] for part in parts]),
        "bones": np.concatenate([part[3] for part in parts]),
        "index": np.concatenate(index).astype("<u2"),
        "turns": shifted(np.round(turns.reshape(len(turns), -1) * 32767)),
        "roots": shifted(np.round(roots * ROOT_SCALE)),
    }
    header = {
        "reach": REACH,
        "rootScale": ROOT_SCALE,
        "rate": 15,
        "frames": len(turns),
        "vertices": base,
        "bodies": listed,
        "clips": table,
        "skeletons": [
            {"joints": np.round(upright(kind.joints), 5).tolist(), "fix": fix, "crown": CROWN[index]}
            for index, (kind, fix) in enumerate(zip(kinds, fixes))
        ],
        "sections": {},
    }
    at, blobs = 0, []
    for name, data in sections.items():
        raw = data.tobytes()
        raw += b"\0" * (-len(raw) % 4)
        header["sections"][name] = [at, data.size]
        blobs.append(raw)
        at += len(raw)
    text = json.dumps(header, separators=(",", ":")).encode()
    text += b" " * (-len(text) % 4)
    out.mkdir(parents=True, exist_ok=True)
    (out / "fans.bin").write_bytes(len(text).to_bytes(4, "little") + text + b"".join(blobs))
    colour, masks = shapes.atlas(people)
    picture = Image.fromarray((shapes.srgb(colour) * 255).astype(np.uint8))
    picture.save(out / "fans.webp", quality=84, method=6)
    Image.fromarray((np.clip(masks, 0, 1) * 255).astype(np.uint8)).resize((picture.width // 2, picture.height // 2), Image.Resampling.BOX).save(out / "fans-mask.webp", quality=80, method=6)
    print({name: len(data.tobytes()) for name, data in sections.items()}, "vertices", base, "kinds", len(kinds), male.shape)


if __name__ == "__main__":
    main(*sys.argv[1:])
