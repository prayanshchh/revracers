import os
import pickle
import subprocess
import sys
from pathlib import Path

import numpy as np
from glb import Writer, ordered, quantized, split, triangles
from glove import HALF as GLOVE_HALF
from glove import Glove, corners, facing, flange, hem, panels, tab
from glove_maps import glove_maps
from grip import BONES, FINGERS
from harness import HALF as SUIT_HALF
from harness import harness, join, panel_uv
from human import Mesh, frame, quaternion, unit
from legs import covered, legs
from pads import pads
from PIL import Image
from pose import CORE
from suit import Suit
from suit_maps import suit_maps

HERE = Path(__file__).resolve().parent
WORK = Path("build/car/driver")
SHARED = Path("content/cars/shared")
OCCLUDERS = "content/cars/velza/car.glb"
BLENDER = os.environ.get("BLENDER", "blender").split()
ARM = ["clavicle", "upper", "upper-twist", "lower", "lower-twist", "wrist"]
GLOVE_REACH = 0.16
SUIT_REACH = 0.55
MIRROR = np.array([-1.0, 1.0, 1.0])


def blender(script, *paths):
    subprocess.run([*BLENDER, "-b", "--factory-startup", "-P", str(HERE / script), "--", *map(str, paths)], check=True, stdout=subprocess.DEVNULL)


def unwrap(name, **data):
    source, target = WORK / f"{name}-in.npz", WORK / f"{name}-uv.npz"
    np.savez(source, **data)
    blender("unwrap.py", source, target)
    out = np.load(target)
    return out["uv"], out["island"]


def kept(name, make):
    path = WORK / f"{name}.pkl"
    if path.exists():
        return pickle.loads(path.read_bytes())
    value = make()
    path.write_bytes(pickle.dumps(value))
    return value


def mirrored(mesh):
    return mesh[0] * MIRROR, mesh[1][:, ::-1]


def occlusion(name, target, others, reach):
    source, out = WORK / f"{name}-in.npz", WORK / f"{name}.npz"
    data = {"v0": target[0], "f0": target[1], "distance": reach}
    for k, (v, f) in enumerate([mirrored(target), *others, *map(mirrored, others)]):
        data[f"v{k + 1}"], data[f"f{k + 1}"] = v, f
    np.savez(source, **data)
    blender("occlude.py", source, out, OCCLUDERS)
    return np.load(out)["ao"]


def stacked(parts):
    at = np.cumsum([0] + [len(p["v"]) for p in parts])
    return np.concatenate([p["v"] for p in parts]), np.concatenate([p["f"] + at[k] for k, p in enumerate(parts)])


def glove_parts(glove):
    seam, _ = flange(glove, facing(glove.hand, glove.fine, 2) - 0.02)
    lining = hem(glove, Mesh(glove.posed, glove.fine.f), glove.posed, None)
    loop = tab(glove, lining["v"][: len(lining["v"]) // 5])
    return [seam, lining, loop]


def bones_of(glove):
    names, places, turns, parents = ["body"], [np.zeros(3)], [np.eye(3)], [-1]
    driver = glove.driver
    heads = {
        "clavicle": driver.clavicle,
        "upper": driver.shoulder,
        "upper-twist": driver.elbow * 0.5 + driver.shoulder * 0.5,
        "lower": driver.elbow,
        "lower-twist": driver.wrist * 0.5 + driver.elbow * 0.5,
        "wrist": driver.wrist,
    }
    rotations, _, targets = glove.frames
    for side in ("left", "right"):
        flip = MIRROR if side == "right" else np.ones(3)
        for bone in ARM:
            names.append(f"{side}-{bone}")
            places.append(heads[bone] * flip)
            turns.append(np.eye(3))
            parents.append(0)
        wrist = len(names) - 1
        for bone in FINGERS:
            k = BONES.index(bone)
            turn = rotations[k] @ frame(glove.hand.way[bone], unit(np.cross(glove.hand.way[bone], glove.hand.axis[bone])))
            names.append(f"{side}-{bone[:-2]}")
            places.append(targets[k] * flip)
            turns.append(np.diag(flip) @ turn @ np.diag(flip))
            parents.append(wrist if bone.endswith("-1.L") else len(names) - 2)
    return names, np.array(places), np.array(turns), parents


def add_bones(writer, glove):
    names, places, turns, parents = bones_of(glove)
    start = len(writer.nodes)
    for name, place, turn, up in zip(names, places, turns, parents):
        local = place if up < 0 else turns[up].T @ (place - places[up])
        rotation = quaternion(turn if up < 0 else turns[up].T @ turn)
        writer.nodes.append({"name": name, "translation": local.tolist(), "rotation": rotation.tolist()})
    for k, up in enumerate(parents):
        if up >= 0:
            writer.nodes[start + up].setdefault("children", []).append(start + k)
    inverse = np.zeros((len(names), 4, 4), np.float32)
    inverse[:, 3, 3] = 1
    for k in range(len(names)):
        inverse[k, :3, :3] = turns[k]
        inverse[k, 3, :3] = -turns[k].T @ places[k]
    return names, start, writer.store(inverse.reshape(-1, 16), 5126)


def spread_glove(w, names, side):
    out = np.zeros((len(w), len(names)))
    for k, bone in enumerate(BONES):
        name = {"wrist.L": "wrist", "forearm": "lower-twist"}.get(bone, bone[:-2])
        out[:, names.index(f"{side}-{name}")] += w[:, k]
    return out


def spread_suit(w, names, side):
    out = np.zeros((len(w), len(names)))
    for k, bone in enumerate(CORE):
        name = f"{side}-{bone}" if bone in ARM else "body"
        out[:, names.index(name)] += w[:, k]
    return out


def both_sides(mesh, spread, names, half):
    parts = []
    for k, side in enumerate(("left", "right")):
        flip = MIRROR if k else np.ones(3)
        uv = (mesh["uv"] + np.array([k * half[0], 0])) / np.array([half[0] * 2, half[1]])
        faces = triangles(mesh["f"])
        parts.append((mesh["v"] * flip, mesh["n"] * flip, uv, spread(mesh["w"], names, side), mesh["dress"], faces[:, ::-1] if k else faces))
    count = len(mesh["v"])
    merged = [np.concatenate([p[k] for p in parts]) for k in range(5)]
    index, order = ordered(np.concatenate([parts[0][5], parts[1][5] + count]), count * 2)
    return [m[order] for m in merged], index


def assemble(surface, faces, uv, weights, shade, extras, finish):
    index, spots, quads = split(faces, uv)
    normals = Mesh(surface, faces).normals()
    body = dict(v=surface[index], n=normals[index], uv=spots, w=weights[index], f=quads, dress=np.stack([np.full(len(index), finish), np.ones(len(index))], axis=1))
    out = [body]
    at = 0
    for part in extras:
        count = len(part["v"])
        tone = part.get("finish", np.full(count, finish))
        out.append({**{k: part[k] for k in ("v", "n", "uv", "w", "f")}, "dress": np.stack([tone, shade[at : at + count]], axis=1)})
        at += count
    base = np.cumsum([0] + [len(p["v"]) for p in out])
    merged = {k: np.concatenate([p[k] for p in out]) for k in ("v", "n", "uv", "w", "dress")}
    merged["f"] = np.concatenate([p["f"] + base[k] for k, p in enumerate(out)])
    return merged


def picture(array, path, quality=91):
    Image.fromarray(array).save(path, quality=quality, subsampling=0, optimize=True)


def main():
    WORK.mkdir(parents=True, exist_ok=True)
    glove = kept("glove", lambda: Glove(unwrap))
    suit = kept("suit", lambda: Suit(glove.driver, unwrap))
    sewn = glove_parts(glove)
    strapped = harness(suit) + legs() + pads()
    hand_mesh = stacked([{"v": glove.posed, "f": glove.fine.f}, *sewn])
    suit_mesh = stacked([{"v": suit.posed, "f": suit.fine.f}, *strapped])
    hand_shade = kept("glove-shade", lambda: occlusion("glove-ao", hand_mesh, [suit_mesh], GLOVE_REACH))
    suit_shade = kept("suit-shade", lambda: occlusion("suit-ao", suit_mesh, [hand_mesh], SUIT_REACH))
    glove.shade, suit.shade = hand_shade[: len(glove.posed)], suit_shade[: len(suit.posed)]
    glove_uv, _ = panels(glove)
    suit_uv = panel_uv(suit)
    image, chart, x, masks = glove_maps(glove, glove_uv)
    picture(image, SHARED / "glove-normal.jpg")
    (WORK / "glove-guide.pkl").write_bytes(pickle.dumps((chart.inside, chart.maps["p"], chart.maps["rise"][:, 0], x, masks, glove.hand, chart.maps["posed"])))
    first, second, chart, x, masks = suit_maps(suit, suit_uv)
    picture(first, SHARED / "suit-normal.jpg")
    picture(second, SHARED / "suit-reach.jpg")
    (WORK / "suit-guide.pkl").write_bytes(pickle.dumps((chart.inside, chart.maps["p"], chart.maps["panel"][:, 0], x, masks, suit.arm, chart.maps["posed"])))
    writer = Writer()
    names, start, inverse = add_bones(writer, glove)
    skins = [{"inverseBindMatrices": inverse, "joints": [start + k for k in range(len(names))], "skeleton": start}]
    roots = [start]
    half = glove.coarse.subdivide()
    gloves = assemble(glove.runtime, half.f, corners(glove_uv), half.channels["w"], hand_shade[len(glove.posed) :], sewn, 0)
    half = suit.coarse.subdivide()
    worn = ~covered(suit.runtime, half.f, half.channels["w"][:, CORE.index("leg")])
    suits = assemble(suit.runtime, half.f[worn], corners(suit_uv)[worn], half.channels["w"], suit_shade[len(suit.posed) :], [join(strapped)], 0)
    for name, material, mesh, spread, size in (("driver-gloves", "glove", gloves, spread_glove, GLOVE_HALF), ("driver-suit", "suit", suits, spread_suit, SUIT_HALF)):
        (v, n, uv, w, dress), index = both_sides(mesh, spread, names, size)
        joints, weights = quantized(w)
        extra = {"_DRESS": np.concatenate([dress, np.zeros_like(dress)], axis=1)}
        shape = writer.mesh(name, material, index, joints, weights, extra, POSITION=v, NORMAL=unit(n), TEXCOORD_0=uv)
        writer.nodes.append({"name": name, "mesh": shape, "skin": 0})
        roots.append(len(writer.nodes) - 1)
        print(name, len(v), "vertices", len(index), "triangles")
    writer.write(SHARED / "driver.glb", skins, roots)


if __name__ == "__main__":
    sys.exit(main())
