import json
import sys
from pathlib import Path

import numpy as np
from scipy import sparse
from scipy.optimize import lsq_linear

from racing_line import DOWNFORCE_FACTOR, DOWNFORCE_PER_AERO, GRIP_FACTOR, frame, load, profile, rounded

EDGE_MARGIN = 1.15
KERB_USE = 0.8
CHORD = 3
DAMPING = 1e-6
ITERATIONS = 40
PROBE = 1e-3
MIN_STEP = 1e-3
SETTLED = 0.02
TIME_WEIGHT = 0.01
TIME_PASSES = 2
KERB_GAP = 40.0
WALL_CLEARANCE = 1.8


def bridged_kerbs(track):
    kerbs = [s for s in track["surfaces"] if s["kind"] == "kerb"]
    bridges = []
    for side in ("left", "right"):
        runs = sorted((s for s in kerbs if s["side"] == side), key=lambda s: s["from"])
        for a, b in zip(runs, runs[1:]):
            if 0 < b["from"] - a["to"] <= KERB_GAP:
                width = min(a["width"], b["width"], track["runoff"])
                bridges.append({"kind": "kerb", "side": side, "from": a["to"], "to": b["from"], "width": width})
    return kerbs + bridges


def kerb_use(track, surfaces, side, count):
    step = track["length"] / count
    distance = np.arange(count) * step
    mask = np.zeros(count)
    for s in surfaces:
        if s["side"] != side:
            continue
        if s["from"] <= s["to"]:
            inside = (distance >= s["from"]) & (distance <= s["to"])
        else:
            inside = (distance >= s["from"]) | (distance <= s["to"])
        mask[inside] = s["width"]
    return mask * KERB_USE


def menger(a, b, c):
    u = b - a
    v = c - b
    cross = u[:, 0] * v[:, 1] - u[:, 1] * v[:, 0]
    size = np.linalg.norm(u, axis=1) * np.linalg.norm(v, axis=1) * np.linalg.norm(c - a, axis=1)
    return 2 * cross / np.maximum(size, 1e-9)


def shape(p, left, offset):
    line = p + offset[:, None] * left
    kappa = menger(np.roll(line, CHORD, 0), line, np.roll(line, -CHORD, 0))
    ds = np.linalg.norm(np.roll(line, -1, 0) - np.roll(line, 1, 0), axis=1) / 2
    seg = np.linalg.norm(np.roll(line, -1, 0) - line, axis=1)
    return line, kappa, ds, seg


def energy(p, left, offset, pull):
    _, kappa, ds, seg = shape(p, left, offset)
    return np.sum(kappa**2 * ds) + np.sum(pull * seg)


def gauss_newton(p, left, offset, pull, low, high):
    count = len(p)
    line, kappa, ds, seg = shape(p, left, offset)
    a, b, c = np.roll(line, CHORD, 0), line, np.roll(line, -CHORD, 0)
    slopes = [
        (menger(a + PROBE * np.roll(left, CHORD, 0), b, c) - kappa) / PROBE,
        (menger(a, b + PROBE * left, c) - kappa) / PROBE,
        (menger(a, b, c + PROBE * np.roll(left, -CHORD, 0)) - kappa) / PROBE,
    ]
    i = np.arange(count)
    root = np.sqrt(ds)
    blocks = [
        sparse.csr_matrix(
            (np.concatenate(slopes) * np.tile(root, 3), (np.concatenate([i, i, i]), np.concatenate([(i - CHORD) % count, i, (i + CHORD) % count]))),
            shape=(count, count),
        )
    ]
    targets = [-kappa * root]
    weight = np.sqrt(pull / np.maximum(seg, 1e-6))
    chord = np.roll(line, -1, 0) - line
    following = np.roll(left, -1, 0)
    for axis in (0, 1):
        data = np.concatenate([weight * following[:, axis], -weight * left[:, axis]])
        blocks.append(sparse.csr_matrix((data, (np.concatenate([i, i]), np.concatenate([(i + 1) % count, i]))), shape=(count, count)))
        targets.append(-weight * chord[:, axis])
    blocks.append(np.sqrt(DAMPING) * sparse.identity(count))
    targets.append(np.zeros(count))
    system = sparse.vstack(blocks).tocsr()
    return lsq_linear(system, np.concatenate(targets), bounds=(low - offset, high - offset), lsmr_tol="auto", max_iter=200).x


def settle(p, left, offset, pull, low, high):
    for _ in range(ITERATIONS):
        cost = energy(p, left, offset, pull)
        move = gauss_newton(p, left, offset, pull, low, high)
        scale = 1.0
        while scale > MIN_STEP and energy(p, left, np.clip(offset + scale * move, low, high), pull) >= cost:
            scale /= 2
        if scale <= MIN_STEP:
            break
        offset = np.clip(offset + scale * move, low, high)
        if scale == 1.0 and np.abs(move).max() < SETTLED:
            break
    return offset


def speeds(p, left, height, camber, offset):
    _, kappa, _, seg = shape(p, left, offset)
    lifted = height + offset * camber
    slope = (np.roll(lifted, -1) - lifted) / seg
    speed, _ = profile(kappa, slope, seg.mean(), (DOWNFORCE_PER_AERO * DOWNFORCE_FACTOR, GRIP_FACTOR))
    return speed


def edge(track, surfaces, side, half):
    wall = np.array([c["wall" + side.capitalize()] for c in track["centerline"]])
    return np.minimum(half - EDGE_MARGIN + kerb_use(track, surfaces, side, len(half)), wall - WALL_CLEARANCE)


def build(track):
    p, y, half, camber, left = frame(track)
    surfaces = bridged_kerbs(track)
    high = edge(track, surfaces, "left", half)
    low = -edge(track, surfaces, "right", half)
    offset = settle(p, left, np.zeros(len(p)), np.zeros(len(p)), low, high)
    for _ in range(TIME_PASSES):
        offset = settle(p, left, offset, TIME_WEIGHT / speeds(p, left, y, camber, offset), low, high)
    line = p + offset[:, None] * left
    return {
        "length": track["length"],
        "x": rounded(line[:, 0], 3),
        "y": rounded(y + offset * camber, 3),
        "z": rounded(line[:, 1], 3),
        "kerbLeft": rounded((high - half + EDGE_MARGIN) / KERB_USE, 3),
        "kerbRight": rounded((-low - half + EDGE_MARGIN) / KERB_USE, 3),
    }


def main():
    directory = Path(sys.argv[1] if len(sys.argv) > 1 else "content/tracks/hill-country")
    out = Path(sys.argv[2]) if len(sys.argv) > 2 else directory
    (out / "ai-line.json").write_text(json.dumps(build(load(directory)), separators=(",", ":")) + "\n")


if __name__ == "__main__":
    main()
