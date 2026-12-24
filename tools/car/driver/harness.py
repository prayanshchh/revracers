import math

import numpy as np
from atlas import lay
from glove import along, seam_curves
from human import Mesh, smoothstep, unit
from pose import CORE
from scipy.ndimage import gaussian_filter1d
from scipy.spatial import cKDTree

HALF = (1024, 2048)
SLEEVE = 2700
TORSO = 1030
SMALL = 560
WEB = (780, 1010, 236, 420)
CARBON = (4, 1130, 100, 160)
METAL = (4, 1300, 100, 60)
FACE = (4, 1366, 66, 66)
TETHER = (80, 1366, 24, 66)
COLLAR = (784, 1984, 236, 60)
PAD = (784, 704, 236, 200)
PATCH = (784, 912, 236, 72)
LEG = (732, 4, 288, 208)
WEB_WIDE = 0.050
WEB_SPAN = 0.180
CLOTH, WEBBING, HARD, STEEL = 0.0, 0.25, 0.5, 1.0
HELMET = np.array([0.0, 0.71, 0.09])
BUCKLE = np.array([0.0, 0.262, 0.30])


def panel_uv(suit):
    solid = suit.coarse.v[suit.coarse.f]
    arm = suit.arm
    uv = suit.uv.copy()

    def near(chosen, p):
        q = solid[chosen].reshape(-1, 3)
        return suit.uv[chosen].reshape(-1, 2)[np.argmin(np.linalg.norm(q - p, axis=1))]

    x, y = 0, 1442
    for panel, density, sideways in ((0, SLEEVE, False), (4, TORSO, True), (5, TORSO, True), (3, SMALL, False), (2, SMALL, False), (1, SMALL, False)):
        for island in np.unique(suit.island[suit.panel == panel]):
            chosen = suit.island == island
            p = solid[chosen].reshape(-1, 3)
            if panel == 0:
                high = arm.points[1] + arm.side[0] * 0.05 - arm.ways[0] * 0.1
                low = arm.points[1] + arm.side[1] * 0.05 + arm.ways[1] * 0.1
            else:
                high, low = p[np.argmax(p[:, 1])], p[np.argmin(p[:, 1])]
            up = near(chosen, high) - near(chosen, low)
            if sideways:
                up = (-up[1], up[0])
            corner = (4, 4) if panel == 0 else (4 + x, y)
            uv, far = lay(uv, chosen, solid, density, up, corner)
            if panel == 0:
                continue
            y = far[1] + 8
            if panel == 5:
                x, y = 780, 1442
    return uv


def part(v, f, n, uv, finish, bone="chest"):
    w = np.zeros((len(v), len(CORE)))
    w[:, CORE.index(bone)] = 1
    return dict(v=v, f=f, n=n, uv=uv, w=w, finish=np.full(len(v), finish))


def join(parts):
    out = {k: np.concatenate([p[k] for p in parts]) for k in ("v", "n", "uv", "w", "finish")}
    at = np.cumsum([0] + [len(p["v"]) for p in parts])
    out["f"] = np.concatenate([p["f"] + at[k] for k, p in enumerate(parts)])
    return out


def grid(rows, columns, closed=False):
    a = np.arange(rows - 1)[:, None] * columns + np.arange(columns if closed else columns - 1)[None]
    b = a + 1
    if closed:
        b = np.arange(rows - 1)[:, None] * columns + (np.arange(columns)[None] + 1) % columns
    return np.stack([a, b, b + columns, a + columns], axis=-1).reshape(-1, 4)


def spline(points, step):
    points = np.asarray(points, float)
    run = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(points, axis=0), axis=1))])
    fine = np.linspace(0, run[-1], 400)
    dense = np.stack([np.interp(fine, run, points[:, k]) for k in range(points.shape[1])], axis=1)
    dense = gaussian_filter1d(dense, 14, axis=0, mode="nearest")
    dense[0], dense[-1] = points[0], points[-1]
    run = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(dense, axis=0), axis=1))])
    at = np.linspace(0, run[-1], max(int(run[-1] / step), 2))
    return np.stack([np.interp(at, run, dense[:, k]) for k in range(points.shape[1])], axis=1)


class Surface:
    def __init__(self, v, f):
        self.v = v
        self.n = Mesh(v, f).normals()
        self.tree = cKDTree(v)

    def ride(self, p, lift, rounds=3):
        for _ in range(rounds):
            distance, near = self.tree.query(p, k=14)
            share = np.exp(-((distance / (distance[:, 3:4] + 0.006)) ** 2))
            share /= share.sum(axis=1, keepdims=True)
            centre = np.einsum("pk,pkc->pc", share, self.v[near])
            n = unit(np.einsum("pk,pkc->pc", share, self.n[near]))
            p = p + n * (lift - ((p - centre) * n).sum(axis=1))[:, None]
        return p, n


def web_uv(run, across):
    x, y, w, h = WEB
    turn = np.abs(((run / WEB_SPAN) % 2) - 1)
    return np.stack([x + 3 + across * (w - 6), y + 3 + turn * (h - 6)], axis=-1)


def belt(surface, points, wide, lift, thick=0.0022, step=0.012, start=0.0):
    middle, n = surface.ride(spline(points, step), lift)
    middle = gaussian_filter1d(middle, 1.5, axis=0, mode="nearest")
    n = unit(gaussian_filter1d(n, 1.5, axis=0, mode="nearest"))
    way = unit(np.gradient(middle, axis=0))
    aside = unit(np.cross(n, way))
    run = start + np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(middle, axis=0), axis=1))])
    spots = np.linspace(-0.5, 0.5, 5)
    rows, normals, uvs = [], [], []
    for s in spots:
        p, m = surface.ride(middle + aside * (s * wide), lift, 2)
        p = gaussian_filter1d(p, 1.2, axis=0, mode="nearest")
        rows.append(p + n * thick * (1 - 0.25 * (abs(s) > 0.4)))
        normals.append(unit(m + n + aside * (0.9 * np.sign(s) * (abs(s) > 0.4))))
        uvs.append(web_uv(run, np.full(len(run), 0.5 + s * 0.94)))
    for k, s in ((0, -1), (4, 1)):
        rows.append(rows[k] - n * thick * 2.4 + aside * 0.0002 * s)
        normals.append(unit(aside * s + n * 0.2))
        uvs.append(web_uv(run, np.full(len(run), 0.5 + 0.5 * s)))
    order = [5, 0, 1, 2, 3, 4, 6]
    v = np.stack([rows[k] for k in order], axis=1)
    m = np.stack([normals[k] for k in order], axis=1)
    t = np.stack([uvs[k] for k in order], axis=1)
    f = grid(len(run), 7)
    return part(v.reshape(-1, 3), f, m.reshape(-1, 3), t.reshape(-1, 2), WEBBING), middle, n, aside


def swatch(area, u, v):
    x, y, w, h = area
    return np.stack([x + 3 + u * (w - 6), y + 3 + v * (h - 6)], axis=-1)


def turned_solid(centre, axis, up, profile, around, area):
    axis = unit(axis)
    x = unit(up - axis * (up @ axis))
    y = np.cross(axis, x)
    angle = np.arange(around) / around * 2 * math.pi
    edge = max(p[0] for p in profile)
    rows, normals, uvs = [], [], []
    for r, h, nr, nh in profile:
        spoke = np.outer(np.cos(angle), x) + np.outer(np.sin(angle), y)
        rows.append(centre + spoke * r + axis * h)
        normals.append(unit(spoke * nr + axis * nh))
        uvs.append(swatch(area, 0.5 + np.cos(angle) * 0.5 * r / edge, 0.5 + np.sin(angle) * 0.5 * r / edge))
    f = grid(len(profile), around, closed=True)
    return part(np.concatenate(rows), f, np.concatenate(normals), np.concatenate(uvs), STEEL)


def box(centre, x, y, z, size, area, finish, bevel=0.0012):
    corners, normals, uvs, faces = [], [], [], []
    axes = [x, y, z]
    for k in range(3):
        for sign in (-1, 1):
            n = axes[k] * sign
            a, b = axes[(k + 1) % 3], axes[(k + 2) % 3]
            sa, sb = size[(k + 1) % 3] / 2 - bevel, size[(k + 2) % 3] / 2 - bevel
            at = len(corners)
            for u, v in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
                corners.append(centre + n * size[k] / 2 + a * sa * u + b * sb * v)
                normals.append(unit(n + a * 0.25 * u + b * 0.25 * v))
                uvs.append(swatch(area, 0.5 + 0.45 * u, 0.5 + 0.45 * v))
            faces.append([at, at + 1, at + 2, at + 3] if sign > 0 else [at + 3, at + 2, at + 1, at])
    return part(np.array(corners), np.array(faces), np.array(normals), np.array(uvs), finish)


def yoke(surface):
    path = np.array(
        [
            (0.000, 0.575, -0.075),
            (0.045, 0.572, -0.068),
            (0.078, 0.560, -0.040),
            (0.088, 0.548, 0.010),
            (0.084, 0.520, 0.070),
            (0.078, 0.470, 0.120),
            (0.074, 0.425, 0.155),
        ]
    )
    middle = spline(path, 0.013)
    t = np.linspace(0, 1, len(middle))
    down, n = surface.ride(middle, 0.006)
    rest = smoothstep(0.22, 0.5, t)[:, None]
    middle = middle * (1 - rest) + down * rest
    middle = gaussian_filter1d(middle, 1.2, axis=0, mode="nearest")
    middle[0, 0] = 0
    back = unit(np.stack([middle[:, 0] * 0.6, np.full(len(t), 0.035), middle[:, 2] - 0.05], axis=1))
    n = unit(back * (1 - rest) + n * rest)
    way = unit(np.gradient(middle, axis=0))
    way[0] = (1, 0, 0)
    aside = unit(np.cross(way, n))
    n = np.cross(aside, way)
    wide = np.interp(t, [0, 0.25, 0.45, 0.9, 1], [0.092, 0.086, 0.066, 0.056, 0.040])
    thick = 0.0045
    shape = [(-0.5, 0, -0.9, 0.1), (-0.46, 1, -0.5, 0.8), (0, 1.15, 0, 1), (0.46, 1, 0.5, 0.8), (0.5, 0, 0.9, 0.1), (0.46, -1, 0.5, -0.8), (-0.46, -1, -0.5, -0.8)]
    v = np.stack([middle + aside * (a * wide)[:, None] + n * (b * thick) for a, b, _, _ in shape], axis=1)
    m = np.stack([unit(aside * a + n * b) for _, _, a, b in shape], axis=1)
    run = t * 2.2
    uv = np.stack([swatch(CARBON, np.full(len(t), k / 6), np.abs((run % 2) - 1)) for k in range(7)], axis=1)
    f = grid(len(t), 7, closed=True)
    ring = len(v) - 1
    cap = np.array([[ring * 7 + k for k in (6, 5, 4, 3)], [ring * 7 + k for k in (6, 3, 2, 1)], [ring * 7 + k for k in (6, 1, 0, 0)]])
    return part(v.reshape(-1, 3), np.concatenate([f, cap]), m.reshape(-1, 3), uv.reshape(-1, 2), HARD), middle, n


def collar(suit):
    fine = suit.fine
    field = fine.channels["w"][:, CORE.index("neck")] - 0.42
    curve, share = seam_curves(fine, field)
    p = along(curve, share, suit.posed)
    if p[0, 2] < p[-1, 2]:
        p = p[::-1]
    p = gaussian_filter1d(p, 3, axis=0, mode="nearest")
    p = spline(p, 0.009)
    p = gaussian_filter1d(p, 2, axis=0, mode="nearest")
    p[0, 0] = p[-1, 0] = 0
    centre = np.array([0, p[:, 1].mean(), p[:, 2].mean()])
    rise = unit(suit.driver.frames["neck"][0] @ np.array([0, 1.0, 0.08]))
    out = p - centre
    out = unit(out - np.outer(out @ rise, rise))
    out[0, 0] = out[-1, 0] = 0
    out = unit(out)
    t = np.linspace(0, 1, len(p))
    tall = 0.030 + 0.012 * smoothstep(0.1, 0.8, t)
    profile = [(-0.006, 0.0035, 1, -0.2), (0.35, 0.0045, 1, 0), (0.92, 0.0030, 1, 0.3), (1.0, 0.0010, 0.2, 1), (0.95, -0.0015, -1, 0.4), (0.3, -0.004, -1, 0)]
    v = np.stack([p + rise * (tall * a)[:, None] + out * b for a, b, _, _ in profile], axis=1)
    m = np.stack([unit(out * a + rise * b) for _, _, a, b in profile], axis=1)
    run = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))])
    uv = np.stack([swatch(COLLAR, run / run[-1], np.full(len(p), at)) for at in (0.72, 0.5, 0.08, 0.0, 0.9, 1.0)], axis=1)
    return part(v.reshape(-1, 3), grid(len(p), len(profile))[:, ::-1], m.reshape(-1, 3), uv.reshape(-1, 2), CLOTH)


def ears(surface, middle, n, aside, at, wide):
    c, m, a = middle[at], n[at], aside[at]
    way = unit(middle[at + 1] - middle[at - 1])
    out = []
    for shift in (-0.013, 0.0, 0.013):
        out.append(box(c + way * shift + m * 0.0045, a, way, m, (wide + 0.012, 0.0045, 0.0035), METAL, STEEL))
    for side in (-1, 1):
        out.append(box(c + a * side * (wide / 2 + 0.004) + m * 0.0040, a, way, m, (0.0050, 0.0310, 0.0040), METAL, STEEL))
    return out


def harness(suit):
    mesh = Mesh(suit.posed, suit.fine.f)
    calm = mesh.smooth(suit.posed, 0.5, 12)
    lift = np.maximum(((suit.posed - calm) * Mesh(calm, suit.fine.f).normals()).sum(axis=1), 0)
    surface = Surface(calm + Mesh(calm, suit.fine.f).normals() * mesh.smooth(lift, 0.5, 6)[:, None], suit.fine.f)
    hold, bridge, up = yoke(surface)
    centre, face = surface.ride(BUCKLE[None], 0.010)
    centre, face = centre[0], unit(face[0] * [0, 1, 1])
    centre[0] = 0
    parts = [hold, collar(suit)]
    top = [(0.082, 0.50, -0.105), (0.084, 0.556, -0.045), (0.086, 0.556, 0.010), (0.083, 0.527, 0.068), (0.078, 0.475, 0.122), (0.068, 0.400, 0.170), (0.045, 0.320, 0.240), tuple(centre + [0.020, 0.012, 0])]
    strap, middle, n, aside = belt(surface, top, WEB_WIDE, 0.0125)
    parts.append(strap)
    at = int(np.argmin(np.abs(middle[:, 1] - 0.415)))
    parts += ears(surface, middle, n, aside, at, WEB_WIDE)
    tail = [middle[at] + n[at] * 0.004, middle[at + 3] + n[at + 3] * 0.006 + aside[at + 3] * 0.004, middle[at + 7] + n[at + 7] * 0.005 + aside[at + 7] * 0.010]
    parts.append(belt(surface, tail, WEB_WIDE * 0.92, 0.0185, start=0.05)[0])
    lap = [(0.175, 0.105, 0.205), (0.150, 0.170, 0.262), (0.090, 0.222, 0.296), tuple(centre + [0.028, -0.006, 0])]
    parts.append(belt(surface, lap, WEB_WIDE, 0.0060, start=0.03)[0])
    crotch = [(0.030, 0.095, 0.330), (0.030, 0.160, 0.325), tuple(centre + [0.014, -0.028, 0])]
    parts.append(belt(surface, crotch, WEB_WIDE * 0.8, 0.0050, start=0.09)[0])
    r = 0.034
    profile = [(r, -0.012, 1, 0), (r, 0.007, 1, 0.1), (r - 0.0025, 0.0095, 0.7, 0.7), (r - 0.006, 0.0100, 0, 1), (r - 0.008, 0.0088, -0.4, 1), (0.012, 0.0086, 0, 1), (0.0105, 0.0100, 0.7, 0.7), (0.0001, 0.0104, 0, 1)]
    parts.append(turned_solid(centre, face, np.array([0, 1.0, 0]), profile, 36, FACE))
    lever = unit(np.cross(face, [1.0, 0, 0]))
    x = np.array([1.0, 0, 0])
    for side in (-1, 1):
        parts.append(box(centre + face * 0.011 + lever * side * 0.019, x, lever, face, (0.010, 0.026, 0.004), METAL, STEEL))
    for slot in (0.35, 1.25, 2.6):
        spoke = x * math.cos(slot) + lever * math.sin(slot)
        parts.append(box(centre + spoke * 0.040 - face * 0.002, spoke, np.cross(face, spoke), face, (0.020, 0.030, 0.0035), METAL, STEEL))
    anchor = bridge[3] + up[3] * 0.006
    ear = HELMET + np.array([0.123, -0.030, -0.035])
    way = unit(ear - anchor)
    side = unit(np.cross(way, [0, 0.2, -1.0]))
    out = unit(np.cross(side, way))
    span = np.linspace(0, 1, 6)[:, None]
    line = anchor * (1 - span) + ear * span
    v = np.stack([line - side * 0.007, line + side * 0.007], axis=1).reshape(-1, 3)
    uv = np.stack([swatch(TETHER, np.zeros(6), span[:, 0]), swatch(TETHER, np.ones(6), span[:, 0])], axis=1).reshape(-1, 2)
    f = grid(6, 2)
    out = out * np.sign(out[0])
    parts.append(part(np.concatenate([v, v - out * 0.0015]), np.concatenate([f, f[:, ::-1] + len(v)]), np.concatenate([np.tile(out, (len(v), 1)), np.tile(-out, (len(v), 1))]), np.concatenate([uv, uv]), WEBBING))
    return parts
