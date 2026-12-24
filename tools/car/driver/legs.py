import math

import numpy as np
from harness import CARBON, CLOTH, HARD, LEG, TETHER, grid, part, spline, swatch
from human import Mesh, smoothstep, unit

LIMB = [
    (0.120, 0.142, 0.290),
    (0.121, 0.170, 0.370),
    (0.118, 0.206, 0.460),
    (0.114, 0.268, 0.600),
    (0.110, 0.290, 0.665),
    (0.102, 0.258, 0.790),
    (0.091, 0.212, 0.960),
]
GIRTH = ([0, 0.06, 0.12, 0.19, 0.30, 0.36, 0.50, 0.72], [0.086, 0.097, 0.0965, 0.088, 0.070, 0.064, 0.056, 0.046])
BOOT = [(0.090, 0.218, 0.945), (0.088, 0.196, 1.020), (0.086, 0.245, 1.085), (0.086, 0.330, 1.115)]
SOLE = ([0, 0.35, 0.7, 1.0], [0.0475, 0.044, 0.040, 0.022])
CUT = 0.355
AROUND = 20
TEXELS = 1100
TUB = [0.24, 0.40, 0.56, 0.70, 0.80, 0.90, 1.00, 1.10, 1.20, 1.34]
TUB_HALF = [0.335, 0.335, 0.335, 0.312, 0.284, 0.254, 0.226, 0.199, 0.171, 0.138]
WALL = [(0.0, 0.164), (-0.060, 0.164), (-0.020, 0.170), (-0.002, 0.185), (0.006, 0.300), (0.006, 0.480), (-0.018, 0.575)]


def ring(points, radii, bulge):
    way = unit(np.gradient(points, axis=0))
    side = unit(np.cross(np.array([0, 1.0, 0]), way))
    up = np.cross(way, side)
    angle = np.arange(AROUND + 1) / AROUND * 2 * math.pi
    out = side[:, None] * np.cos(angle)[None, :, None] + up[:, None] * np.sin(angle)[None, :, None]
    swell = bulge(np.arange(len(points))[:, None], angle[None])
    return points[:, None] + out * (radii[:, None] + swell)[..., None], angle


def folds(run, knee):
    rng = np.random.default_rng(26)
    creases = [(knee + s, 0.010 + 0.004 * rng.random(), rng.uniform(-0.5, 0.5), 0.0050) for s in (-0.062, -0.034, -0.008, 0.024, 0.052)]
    creases += [(at, 0.013 + 0.006 * rng.random(), rng.uniform(-0.9, 0.9), 0.0036) for at in np.linspace(0.14, run[-1] - 0.04, 11)]

    def bulge(row, angle):
        at = run[row]
        total = 0
        for centre, wide, lean, tall in creases:
            d = (at - centre - lean * 0.03 * np.cos(angle)) / wide
            total = total + tall * np.exp(-(d**2)) * (0.45 + 0.55 * np.cos(angle - lean * 2.4) ** 2)
        return total + 0.0025 * np.cos(2 * angle + at * 9)

    return bulge


def tube(v, uv, finish):
    rows, columns = v.shape[:2]
    f = grid(rows, columns)
    flat = v.reshape(-1, 3)
    n = Mesh(flat, f).normals().reshape(rows, columns, 3)
    n[:, 0] = n[:, -1] = unit(n[:, 0] + n[:, -1])
    outward = ((v - v[:, :-1].mean(axis=1, keepdims=True)) * n).sum()
    return part(flat, f if outward > 0 else f[:, ::-1], n.reshape(-1, 3) * np.sign(outward), uv.reshape(-1, 2), finish)


def leg():
    points = spline(LIMB, 0.0085)
    run = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(points, axis=0), axis=1))])
    knee = run[np.argmax(points[:, 1])]
    v, angle = ring(points, np.interp(run, *GIRTH), folds(run, knee))
    outer = np.cos(angle) * np.sign(v[0, 0, 0] - points[0, 0])
    across = np.arccos(np.clip(-outer, -1, 1)) / math.pi
    down = np.abs((run * TEXELS / (LEG[3] - 6)) % 2 - 1)
    uv = swatch(LEG, np.tile(across, (len(run), 1)), np.tile(down[:, None], (1, len(angle))))
    return tube(v, uv, CLOTH)


def boot():
    points = spline(BOOT, 0.016)
    t = np.linspace(0, 1, len(points))
    v, angle = ring(points, np.interp(t, *SOLE), lambda row, angle: 0.004 * smoothstep(0.12, 0.0, t[row]) * np.ones_like(angle))
    uv = swatch(TETHER, np.full(v.shape[:2], 0.5), np.tile(t[:, None], (1, len(angle))))
    return tube(v, uv, CLOTH)


def footwell():
    z, half = np.array(TUB), np.array(TUB_HALF)
    rows = [np.stack([half * (k > 0) + shift, np.full(len(z), y), z], axis=1) for k, (shift, y) in enumerate(WALL)]
    v = np.stack(rows, axis=1)
    f = grid(len(z), len(WALL))
    end = len(v) - 1
    lid = np.array([[end * len(WALL) + k, end * len(WALL) + k + 1, len(v) * len(WALL) + k + 1, len(v) * len(WALL) + k] for k in range(len(WALL) - 1)])
    middle = v[end] * [0, 1, 1]
    flat = np.concatenate([v.reshape(-1, 3), middle])
    f = np.concatenate([f, lid])
    n = Mesh(flat, f).normals()
    if n[len(WALL), 1] < 0:
        f, n = f[:, ::-1], -n
    run = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(v[:, 3], axis=0), axis=1))])
    across = np.tile(np.linspace(0, 1, len(WALL)), (len(z), 1))
    uv = swatch(CARBON, across, np.tile(np.abs((run / 0.16) % 2 - 1)[:, None], (1, len(WALL))))
    uv = np.concatenate([uv.reshape(-1, 2), uv[end]])
    return part(flat, f, n, uv, HARD)


def covered(v, faces, thigh):
    beyond = (thigh > 0.5) & (v[:, 2] - CUT + 0.45 * (v[:, 1] - 0.17) > 0)
    return beyond[faces].any(axis=1)


def legs():
    return [leg(), boot(), footwell()]
