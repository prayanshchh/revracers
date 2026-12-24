import math

import numpy as np
from harness import CLOTH, PAD, PATCH, WEBBING, grid, part, swatch
from human import Mesh, unit

FRONT, BACK = 0.381, -0.050
TIP = 0.060
INNER = ([-0.05, -0.03, 0.0, 0.05, 0.12, 0.40], [0.100, 0.116, 0.143, 0.162, 0.162, 0.160])
OUTER = ([-0.05, 0.12, 0.40], [0.258, 0.276, 0.279])
RIM = ([-0.20, 0.0, 0.30, 0.60], [0.790, 0.675, 0.625, 0.628])
CROWN = 0.013
DEEP = 0.036
POWER = 4.2
SEAMS = (-0.72, 0.72)
CROSS = (0.115, 0.318)
GROOVE, GROOVE_WIDE = 0.0016, 0.0022
STITCH, STITCH_LONG, STITCH_WIDE = 0.0052, 0.0034, 0.0009
TEXELS = 2100
LABEL = (0.262, 0.070, 0.0205)


def dense(low, high, step, near):
    spots = np.concatenate([np.arange(low, high, step), [high], *[np.array([-2, -1, -0.5, 0, 0.5, 1, 2]) * GROOVE_WIDE + s for s in near]])
    spots = np.sort(spots[(spots >= low) & (spots <= high)])
    return spots[np.concatenate([[True], np.diff(spots) > 2e-4])]


def cushion(x, across):
    inner, outer = np.interp(x, *INNER), np.interp(x, *OUTER)
    ahead = np.clip((x - (FRONT - TIP)) / TIP, 0, 1)
    half = (outer - inner) / 2 * (1 - ahead**2.6) ** (1 / 2.6)
    middle = (inner + outer) / 2
    side = np.sign(across) * (1 - (1 - np.minimum(np.abs(across), 1)) ** 1.25)
    fall = np.clip(np.abs(across), 0, 1) ** POWER
    groove = sum(np.exp(-(((np.abs(across - s)) * np.maximum(half, 0.012) / GROOVE_WIDE) ** 2)) for s in SEAMS)
    groove = groove + sum(np.exp(-(((x - c) / GROOVE_WIDE) ** 2)) for c in CROSS)
    base = np.interp(x, *RIM) + 0.004
    top = CROWN * (1 - ahead**4 * 0.55)
    rise = top * (1 - fall) - DEEP * np.maximum(np.abs(across) - 1, 0) - GROOVE * np.minimum(groove, 1)
    return np.stack([middle + side * half, base + rise, x], axis=-1)


def stitched(place, run):
    spots = np.arange(run[0], run[1], STITCH)
    corners = []
    for shift in (-1.9 * GROOVE_WIDE, 1.9 * GROOVE_WIDE):
        a, b = place(spots, shift), place(spots + STITCH_LONG, shift)
        way = unit(b - a)
        up = np.array([0, 1.0, 0])
        aside = unit(np.cross(way, up)) * STITCH_WIDE / 2
        lift = up * 0.0006
        corners.append(np.stack([a - aside + lift, b - aside + lift, b + aside + lift, a + aside + lift], axis=1))
    v = np.concatenate(corners).reshape(-1, 3)
    f = np.arange(len(v)).reshape(-1, 4)
    n = np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 3]] - v[f[:, 0]])
    f = np.where(n[:, 1:2] < 0, f[:, ::-1], f)
    uv = swatch(PATCH, np.full(len(v), 0.02), np.full(len(v), 0.06))
    return part(v, f, np.tile([0, 1.0, 0], (len(v), 1)), uv, WEBBING)


def label():
    x, long, wide = LABEL
    along = np.linspace(-0.5, 0.5, 9)
    across = np.linspace(-0.5, 0.5, 4)
    a, b = np.meshgrid(along, across, indexing="ij")
    spot = cushion(x + a.ravel() * long, b.ravel() * wide / 0.055)
    spot[:, 1] += 0.0011
    f = grid(len(along), len(across))
    n = Mesh(spot, f).normals()
    if n[:, 1].mean() < 0:
        f, n = f[:, ::-1], -n
    return part(spot, f, n, swatch(PATCH, 0.12 + 0.88 * (0.5 + a.ravel()), 0.5 - b.ravel()), WEBBING)


def pads():
    x = np.concatenate([dense(BACK, FRONT - TIP, 0.018, CROSS), FRONT - TIP + TIP * np.sin(np.linspace(0, math.pi / 2, 12)[1:] ** 1.0)])
    across = np.concatenate([[-1.0 - 1.0, -1.0 - 0.45, -1.0], dense(-0.98, 0.98, 0.14, ()), [1.0, 1.45, 2.0]])
    near = np.concatenate([s + np.array([-2.2, -1.1, -0.5, 0, 0.5, 1.1, 2.2]) * GROOVE_WIDE / 0.055 for s in SEAMS])
    across = np.unique(np.round(np.concatenate([across, near]), 4))
    a, b = np.meshgrid(x, across, indexing="ij")
    v = cushion(a.ravel(), b.ravel())
    f = grid(len(x), len(across))
    n = Mesh(v, f).normals()
    if n[np.abs(b.ravel()) < 0.5, 1].mean() < 0:
        f, n = f[:, ::-1], -n
    run = (a.ravel() - BACK) * TEXELS / (PAD[3] - 6)
    uv = swatch(PAD, np.clip(b.ravel() / 4 + 0.5, 0, 1), np.abs((run % 2) - 1))
    out = [part(v, f, n, uv, CLOTH), label()]
    for s in SEAMS:
        out.append(stitched(lambda t, shift, s=s: cushion(t, np.full(len(t), s) + shift / 0.055), (0.085, FRONT - TIP * 0.55)))
    for c in CROSS:
        out.append(stitched(lambda t, shift, c=c: cushion(np.full(len(t), c) + shift, t / 0.055), (-0.036, 0.034)))
    return out
