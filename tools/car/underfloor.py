import io
import json
import struct
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont
from scipy.ndimage import distance_transform_edt, gaussian_filter

OUT = Path("content/cars/shared")
FONT = Path("apps/client/node_modules/@fontsource-variable/saira/files/saira-latin-wght-normal.woff2")
WIDE, TALL = 4096, 2048
FRONT, LENGTH = 1.30, 3.46
SCALE = WIDE / LENGTH
SPAN = TALL / SCALE
FINE = 2
REFERENCE = 0.040
STEP = 0.0555
DECK = 0.061
PLANK = 0.030
KICK = -1.10
TAIL = -2.14
WALL = 0.508
HOLES = (1.20, 0.15, -1.15)
HOLE = 0.017
JOINTS = (0.37, -0.43)

PLAN = [(-1.46, 0.545), (-1.36, 0.585), (-1.20, 0.68), (-0.90, 0.74), (-0.40, 0.76), (0.20, 0.74), (0.55, 0.72), (0.61, 0.62), (0.645, 0.48), (0.68, 0.32), (0.74, 0.265), (0.95, 0.205), (1.24, 0.115), (1.275, 0.085), (1.285, 0.04)]
FLAT = [(-2.14, 0.058), (-2.0, 0.075), (-1.225, 0.24), (-1.075, 0.30), (-0.925, 0.35), (-0.65, 0.39), (0.30, 0.39), (0.45, 0.34), (1.285, 0.30)]
KEEL = [(-2.14, 0.205), (-1.95, 0.140), (-1.75, 0.084), (-1.55, 0.054), (-1.35, 0.041), (-1.20, REFERENCE), (1.30, REFERENCE)]
ROOF = [(-2.14, 0.250), (-1.95, 0.222), (-1.75, 0.180), (-1.55, 0.132), (-1.40, 0.098), (-1.25, 0.068), (KICK, STEP), (1.30, STEP)]
RAIL = [(-1.35, 0.050), (-0.40, 0.125), (1.01, 0.125), (1.255, 0.079), (1.27, 0.060)]

rng = np.random.default_rng(26)


def curve(table, x, soften=0.0):
    xs, ys = np.array(table).T
    if not soften:
        return np.interp(x, xs, ys)
    return sum(np.interp(np.asarray(x) + d * soften, xs, ys) for d in (-1, -0.5, 0, 0.5, 1)) / 5


def ramp(value):
    t = np.clip(value, 0, 1)
    return t * t * (3 - 2 * t)


def bottom(x, y):
    across = np.abs(y)
    middle = curve(KEEL, x, 0.05)
    behind = np.clip((KICK - x) / (KICK - TAIL), 0, 1)
    outer = curve(ROOF, x, 0.04) + 0.03 * behind * (1 - np.clip(across / WALL, 0, 1) ** 2)
    corner = ramp((across - WALL - 0.001) / 0.001)
    outer = outer * (1 - corner) + STEP * corner
    wall = 0.030 + 0.035 * behind
    return middle + (outer - middle) * ramp((across - curve(FLAT, x, 0.05)) / wall)


def plank_half(x):
    return curve(RAIL, x, 0.02)


def plank_bottom(x, y):
    side = np.clip(1 - (plank_half(x) - np.abs(y)) / 0.012, 0, 1)
    rear = np.clip(1 - (x + 1.35) / 0.100, 0, 1)
    front = np.clip(1 - (1.27 - x) / 0.012, 0, 1)
    return PLANK + 0.006 * np.maximum(np.maximum(side, rear), front)


class Model:
    def __init__(self):
        self.groups = {}

    def add(self, material, grid, facing, closed=False):
        grid = np.asarray(grid, np.float64)
        rows, cols = grid.shape[:2]
        if closed:
            grid = np.concatenate([grid, grid[:, :1]], axis=1)
            cols += 1
        along = np.gradient(grid, axis=0)
        if closed:
            ring = np.concatenate([grid[:, -2:-1], grid, grid[:, 1:2]], axis=1)
            around = (ring[:, 2:] - ring[:, :-2]) / 2
        else:
            around = np.gradient(grid, axis=1)
        normal = np.cross(along, around)
        normal /= np.maximum(np.linalg.norm(normal, axis=-1, keepdims=True), 1e-12)
        a = np.arange(rows - 1)[:, None] * cols + np.arange(cols - 1)[None]
        faces = np.stack([a, a + cols, a + cols + 1, a, a + cols + 1, a + 1], axis=-1).reshape(-1, 3)
        reference = grid - grid.mean(axis=1, keepdims=True) if facing is None else np.broadcast_to(facing, grid.shape)
        if np.sum(normal * reference) < 0:
            normal = -normal
            faces = faces[:, ::-1]
        self.groups.setdefault(material, []).append((grid.reshape(-1, 3), normal.reshape(-1, 3), faces))

    def write(self, path):
        chunks, views, accessors, primitives = [], [], [], []
        offset = 0

        def store(array, kind, component, target, bounds=False):
            nonlocal offset
            raw = array.tobytes()
            raw += b"\0" * (-len(raw) % 4)
            views.append({"buffer": 0, "byteOffset": offset, "byteLength": len(raw), "target": target})
            entry = {"bufferView": len(views) - 1, "componentType": component, "count": len(array) if kind != "SCALAR" else array.size, "type": kind}
            if bounds:
                entry |= {"min": array.min(axis=0).tolist(), "max": array.max(axis=0).tolist()}
            accessors.append(entry)
            chunks.append(raw)
            offset += len(raw)
            return len(accessors) - 1

        for index, parts in enumerate(self.groups.values()):
            base = np.cumsum([0] + [len(p[0]) for p in parts])
            points = np.concatenate([p[0] for p in parts])
            normals = np.concatenate([p[1] for p in parts])
            faces = np.concatenate([p[2] + b for p, b in zip(parts, base)])
            uv = np.stack([(FRONT - points[:, 0]) / LENGTH, points[:, 1] / SPAN + 0.5], axis=-1)
            primitives.append({
                "attributes": {
                    "POSITION": store(points[:, [1, 2, 0]].astype(np.float32), "VEC3", 5126, 34962, True),
                    "NORMAL": store(normals[:, [1, 2, 0]].astype(np.float32), "VEC3", 5126, 34962),
                    "TEXCOORD_0": store(uv.astype(np.float32), "VEC2", 5126, 34962),
                },
                "indices": store(faces.astype(np.uint32).ravel(), "SCALAR", 5125, 34963),
                "material": index,
            })
        document = {
            "asset": {"version": "2.0"},
            "scene": 0,
            "scenes": [{"nodes": [0]}],
            "nodes": [{"name": "underfloor", "mesh": 0}],
            "meshes": [{"name": "underfloor", "primitives": primitives}],
            "materials": [{"name": name} for name in self.groups],
            "accessors": accessors,
            "bufferViews": views,
            "buffers": [{"byteLength": offset}],
        }
        text = json.dumps(document, separators=(",", ":")).encode()
        text += b" " * (-len(text) % 4)
        body = b"".join(chunks)
        path.write_bytes(
            struct.pack("<4sII", b"glTF", 2, 28 + len(text) + len(body))
            + struct.pack("<I4s", len(text), b"JSON") + text
            + struct.pack("<I4s", len(body), b"BIN\0") + body
        )
        print(f"underfloor: {sum(len(p[2]) for g in self.groups.values() for p in g)} triangles, {path.stat().st_size / 1e6:.2f} MB")


DOWN = np.array([0.0, 0.0, -1.0])


def sheet(model, xs, low, high, across, height, material="underfloor"):
    x = np.repeat(xs[:, None], len(across), axis=1)
    y = low[:, None] + (high - low)[:, None] * across[None]
    model.add(material, np.stack([x, y, height(x, y)], axis=-1), DOWN)


def rim(model, points, top, material="carbon"):
    points = np.asarray(points)
    upper = points.copy()
    upper[:, 2] = np.maximum(top, points[:, 2] + 0.001)
    model.add(material, np.stack([points, upper], axis=1), np.stack([points * [0.2, 1, 0]] * 2, axis=1))


def fin(model, path, lower, upper, thick, samples=48, lean=0.0):
    path = np.asarray(path, np.float64)
    t = np.linspace(0, 1, samples)
    knots = np.linspace(0, 1, len(path))
    middle = np.stack([curve(list(zip(knots, path[:, k])), t, 0.08) for k in (0, 1)], axis=-1)
    heading = np.gradient(middle, axis=0)
    heading /= np.linalg.norm(heading, axis=-1, keepdims=True)
    side = np.stack([-heading[:, 1], heading[:, 0]], axis=-1)
    low, high = lower(t, middle), upper(t, middle)
    taper = np.clip(np.minimum(t, 1 - t) / 0.05, 0.12, 1) ** 0.5
    half = thick / 2 * taper
    rings = []
    for angle in np.linspace(0, np.pi, 7):
        out = np.cos(angle) * half
        rings.append(np.column_stack([middle + side * out[:, None], low - np.sin(angle) * half]))
    for out in (-1, 1):
        shift = side * (half * out)[:, None] + side * (lean * (high - low))[:, None]
        rings.append(np.column_stack([middle + shift, high]))
    model.add("carbon", np.stack(rings, axis=1), None, closed=True)


def tube(model, centre, radius, low, high, material, inward=False):
    angles = np.linspace(0, 2 * np.pi, 40, endpoint=False)
    ring = np.stack([centre[0] + radius * np.cos(angles), centre[1] + radius * np.sin(angles)], axis=-1)
    grid = np.stack([np.column_stack([ring, np.full(40, z)]) for z in (low, high)])
    spread = grid - np.array([centre[0], centre[1], 0])
    spread[..., 2] = 0
    facing = -spread if inward else spread
    model.add(material, grid, np.concatenate([facing, facing[:, :1]], axis=1), closed=True)
    disc = np.stack([np.column_stack([centre[0] + (ring[:, 0] - centre[0]) * s, centre[1] + (ring[:, 1] - centre[1]) * s, np.full(40, high if inward else low)]) for s in (1.0, 0.02)])
    model.add(material, disc, DOWN, closed=True)


def fins():
    roof = lambda t, p: bottom(p[:, 0], p[:, 1]) + 0.004
    result = []
    for side in (1, -1):
        s = np.array([1, side])
        result += [
            (np.array([(-1.13, 0.330), (-1.45, 0.318), (-1.90, 0.300)]) * s, lambda t, p: np.maximum(bottom(p[:, 0], p[:, 1]) - 0.012 - 0.085 * np.sin(np.pi * np.clip(t * 1.05, 0, 1)) ** 0.7, 0.044), roof, 0.0055),
            (np.array([(-1.42, 0.425), (-1.70, 0.420), (-2.11, 0.400)]) * s, lambda t, p: np.maximum(bottom(p[:, 0], p[:, 1]) - 0.010 - 0.095 * np.sin(np.pi * np.clip(t * 0.9 + 0.05, 0, 1)) ** 0.8, 0.052), roof, 0.0050),
            (np.array([(-1.60, 0.225), (-1.85, 0.205), (-2.12, 0.190)]) * s, lambda t, p: bottom(p[:, 0], p[:, 1]) - 0.006 - 0.045 * np.sin(np.pi * t), roof, 0.0045),
            (np.array([(-1.15, 0.478), (-1.24, 0.462), (-1.34, 0.432), (-1.43, 0.385)]) * s, lambda t, p: np.maximum(bottom(p[:, 0], p[:, 1]) - 0.004 - 0.040 * ramp(t * 2), 0.047), roof, 0.0060),
            (np.array([(0.60, 0.455), (0.42, 0.470), (0.18, 0.478)]) * s, lambda t, p: np.full(len(t), 0.0425) + 0.012 * ramp((t - 0.7) / 0.3), roof, 0.0050),
            (np.array([(0.57, 0.560), (0.38, 0.588), (0.14, 0.600)]) * s, lambda t, p: np.full(len(t), 0.0425) + 0.012 * ramp((t - 0.7) / 0.3), roof, 0.0050),
            (np.array([(-0.86, 0.690), (-1.02, 0.664), (-1.16, 0.628)]) * s, lambda t, p: np.full(len(t), 0.0435) + 0.010 * ramp((t - 0.7) / 0.3), roof, 0.0040),
        ]
        wall = lambda t, p: 0.049 - 0.004 * t
        top = lambda t, p: np.maximum(curve(ROOF, p[:, 0], 0.04) + 0.014, DECK)
        result.append((np.array([(-1.40, WALL + 0.004), (-1.75, WALL + 0.004), (-2.165, WALL + 0.004)]) * s, wall, top, 0.0080))
        result.append((np.array([(-1.10, WALL), (-1.17, WALL)]) * s, lambda t, p: np.full(len(t), 0.050), lambda t, p: np.full(len(t), DECK), 0.0060))
    return result


def build():
    model = Model()
    xs = np.unique(np.concatenate([np.linspace(1.285, 1.20, 14), np.linspace(1.20, 0.76, 24), np.linspace(0.76, 0.53, 46), np.linspace(0.53, KICK, 72)]))[::-1]
    w = curve(PLAN, xs, 0.012)
    across = np.linspace(0, 1, 141)
    sheet(model, xs, -w, w, across, bottom)
    rear = np.linspace(KICK, TAIL, 84)
    sheet(model, rear, np.full(84, -WALL), np.full(84, WALL), across, bottom)
    corner = np.linspace(KICK, -1.46, 26)
    edge = curve(PLAN, corner, 0.012)
    edge[0] = w[-1]
    for side in (1, -1):
        low, high = np.full(26, WALL + 0.003) * side, edge * side
        sheet(model, corner, low, high, np.linspace(0, 1, 12), lambda x, y: np.full(x.shape, STEP))
        path = np.concatenate([np.column_stack([xs, w * side]), np.column_stack([corner, high])[1:]])
        points = np.column_stack([path, bottom(path[:, 0], path[:, 1])])
        points[len(xs):, 2] = STEP
        rim(model, points, DECK)
    nose = np.column_stack([np.full(21, xs[0]), np.linspace(-w[0], w[0], 21), np.full(21, REFERENCE)])
    upper = nose + [0, 0, DECK - REFERENCE]
    model.add("carbon", np.stack([nose, upper], axis=1), np.array([1.0, 0, 0]))

    sheet_x = np.linspace(1.27, -1.35, 150)
    half = plank_half(sheet_x)
    lanes = np.concatenate([[-1, -0.95], np.linspace(-0.9, 0.9, 13), [0.95, 1]])
    x = np.repeat(sheet_x[:, None], 17, axis=1)
    inner = (half - 0.012)[:, None] / half[:, None]
    lane = np.where(np.abs(lanes)[None] >= 1, lanes[None], np.clip(lanes[None], -0.95, 0.95) / 0.95 * inner)
    y = half[:, None] * lane
    model.add("underfloor", np.stack([x, y, plank_bottom(x, y)], axis=-1), DOWN)
    for side in (1, -1):
        points = np.column_stack([sheet_x, half * side, plank_bottom(sheet_x, half * side)])
        rim(model, points, REFERENCE + 0.001, "resin")
    for end, face in ((0, 1.0), (-1, -1.0)):
        points = np.stack([x[end], y[end], plank_bottom(x[end], y[end])], axis=-1)
        model.add("resin", np.stack([points, np.column_stack([points[:, :2], np.full(17, REFERENCE + 0.001)])], axis=1), np.array([face, 0, 0]))
    for hole in HOLES:
        tube(model, (hole, 0.0), HOLE + 0.0006, PLANK + 0.0002, 0.056, "void", inward=True)
    for path, lower, upper, thick in fins():
        fin(model, path, lower, upper, thick)
    for y0 in (-0.36, -0.24, 0.24, 0.36):
        lip = np.array([[(TAIL - 0.002, y0 + d, bottom(np.array(TAIL), np.array(y0)) - 0.014 * k) for d in np.linspace(-0.045, 0.045, 5)] for k in (0, 1)])
        model.add("titanium", lip, np.array([-1.0, 0, 0]))
        model.add("titanium", lip + [0.002, 0, 0], np.array([1.0, 0, 0]))
    fin(model, [(1.19, 0.0), (1.12, 0.0), (1.04, 0.0)], lambda t, p: np.full(len(t), 0.044), lambda t, p: np.full(len(t), 0.112), 0.016)
    model.write(OUT / "underfloor.glb")


def linear(rgb):
    c = np.asarray(rgb, np.float32) / 255
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4).astype(np.float32)


def encode(value):
    c = np.clip(value, 0, 1)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - 0.055)


def at(x, y):
    return ((FRONT - x) * SCALE * FINE, (y + SPAN / 2) * SCALE * FINE)


class Layer:
    def __init__(self):
        self.image = Image.new("L", (WIDE * FINE, TALL * FINE), 0)
        self.draw = ImageDraw.Draw(self.image)

    def line(self, points, width, value=255):
        self.draw.line([at(*p) for p in points], fill=int(value), width=max(1, round(width * SCALE * FINE)), joint="curve")

    def dot(self, x, y, r, value=255):
        cx, cy = at(x, y)
        r *= SCALE * FINE
        self.draw.ellipse((cx - r, cy - r, cx + r, cy + r), fill=int(value))

    def polygon(self, points, value=255):
        self.draw.polygon([at(*p) for p in points], fill=int(value))

    def frame(self, x, y, long, wide, radius, width=None, value=255):
        a, b = at(x + long / 2, y - wide / 2)
        c, d = at(x - long / 2, y + wide / 2)
        r = radius * SCALE * FINE
        if width is None:
            self.draw.rounded_rectangle((a, b, c, d), r, fill=int(value))
        else:
            self.draw.rounded_rectangle((a, b, c, d), r, outline=int(value), width=max(1, round(width * SCALE * FINE)))

    def read(self):
        return np.asarray(self.image.resize((WIDE, TALL), Image.BOX), np.float32) / 255


def noise(along, across):
    sigma = np.array([across, along]) * SCALE
    skip = np.maximum(1, 2 ** np.floor(np.log2(np.maximum(sigma / 3, 1)))).astype(int)
    coarse = rng.standard_normal((TALL // skip[0], WIDE // skip[1])).astype(np.float32)
    field = gaussian_filter(coarse, sigma / skip, mode="wrap")
    field = np.asarray(Image.fromarray(field).resize((WIDE, TALL), Image.BICUBIC))
    return field / field.std()


def blend(base, colour, amount):
    return base + (np.asarray(colour, np.float32) - base) * amount[..., None]


def text(target, words, x, y, tall):
    face = ImageFont.truetype(str(FONT), round(tall * SCALE * FINE * 1.35))
    face.set_variation_by_axes([700])
    box = face.getbbox(words)
    label = Image.new("L", (box[2] - box[0] + 4, box[3] - box[1] + 4), 0)
    ImageDraw.Draw(label).text((2 - box[0], 2 - box[1]), words, font=face, fill=255)
    label = label.transpose(Image.FLIP_TOP_BOTTOM)
    cx, cy = at(x, y)
    target.image.paste(255, (round(cx - label.width / 2), round(cy - label.height / 2)), label)


def spaced(points, gap):
    points = np.asarray(points, np.float64)
    run = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(points, axis=0), axis=1))])
    stops = np.linspace(0, run[-1], max(2, round(run[-1] / gap) + 1))
    return np.column_stack([np.interp(stops, run, points[:, k]) for k in (0, 1)])


def paint():
    cols = FRONT - (np.arange(WIDE, dtype=np.float32) + 0.5) / SCALE
    rows = (np.arange(TALL, dtype=np.float32) + 0.5) / SCALE - SPAN / 2
    x, y = np.meshgrid(cols, rows)
    absy = np.abs(y)
    flat_half = curve(FLAT, cols, 0.05)
    plan_half = curve(PLAN, cols, 0.012)
    rail = np.where((cols < 1.27) & (cols > -1.35), plank_half(cols), 0)
    plank = ramp((rail[None] - absy) * SCALE + 0.5)
    surface = bottom(x, y).astype(np.float32)

    seams, heads, stars, rings, holes, metal, skid, marks, warn = (Layer() for _ in range(9))
    bolts = []

    def bolt(px, py, r=0.0055):
        rings.dot(px, py, r * 1.35)
        heads.dot(px, py, r)
        spin = rng.uniform(0, np.pi)
        star = [(px + np.cos(spin + k * np.pi / 6) * r * (0.52 if k % 2 else 0.28), py + np.sin(spin + k * np.pi / 6) * r * (0.52 if k % 2 else 0.28)) for k in range(12)]
        stars.polygon(star)
        bolts.append((px, py))

    for side in (1, -1):
        inner = [(v, side * (float(curve(FLAT, v, 0.05)) - 0.022)) for v in np.linspace(0.42, KICK + 0.03, 60)]
        for px, py in spaced(inner, 0.092):
            bolt(px, py)
        seams.line([(px, py - side * 0.020) for px, py in inner], 0.0012)
        rim_line = [(v, side * (float(curve(PLAN, v, 0.012)) - 0.024)) for v in np.linspace(0.52, -1.08, 60)]
        for px, py in spaced(rim_line, 0.118):
            bolt(px, py, 0.0048)
        for sx in (0.28, -0.30, -0.82):
            sy = side * (float(curve(PLAN, sx, 0.012)) - 0.052)
            metal.frame(sx, sy, 0.050, 0.022, 0.011)
            seams.frame(sx, sy, 0.053, 0.025, 0.0125, 0.0012)
            bolt(sx + 0.013, sy, 0.0042)
            bolt(sx - 0.013, sy, 0.0042)
        for hx, hy, long, wide in ((0.10, 0.262, 0.24, 0.150), (-0.72, 0.248, 0.28, 0.140), (0.52, 0.205, 0.16, 0.085)):
            seams.frame(hx, side * hy, long, wide, 0.022, 0.0014)
            for fx in np.linspace(-long / 2 + 0.018, long / 2 - 0.018, 4 if long > 0.2 else 3):
                for fy in (-wide / 2 + 0.013, wide / 2 - 0.013):
                    bolt(hx + fx, side * hy + fy, 0.0044)
        cx, cy = -0.28, side * 0.265
        seams.dot(cx, cy, 0.0485)
        seams.dot(cx, cy, 0.0470, 0)
        for k in range(8):
            bolt(cx + 0.040 * np.cos(k * np.pi / 4 + 0.39), cy + 0.040 * np.sin(k * np.pi / 4 + 0.39), 0.0040)
        for sx in (0.36, -0.47, -0.95):
            line = [(sx, side * 0.135), (sx - 0.012, side * (float(curve(PLAN, sx, 0.012)) - 0.004))]
            seams.line(line, 0.0013)
            for px, py in spaced([(sx + 0.014, side * 0.165), (sx + 0.002, side * (float(curve(PLAN, sx, 0.012)) - 0.045))], 0.075):
                bolt(px, py, 0.0042)
        seams.line([(KICK - 0.004, side * 0.10), (KICK - 0.004, side * WALL)], 0.0016)
        for px, py in spaced([(KICK - 0.022, side * 0.31), (KICK - 0.022, side * 0.49)], 0.045):
            bolt(px, py, 0.0044)
        for px, py in spaced([(-1.30, side * 0.355), (-2.10, side * 0.352)], 0.115):
            bolt(px, py, 0.0044)
        for px in np.arange(0.24, -1.0, -0.040):
            rings.dot(px, side * 0.182, 0.0011)
        for px, py in ((0.02, 0.352), (-0.50, 0.350), (-0.88, 0.300), (0.40, 0.29), (-0.10, 0.60), (-0.66, 0.60)):
            rings.dot(px, side * py, 0.0060)
            holes.dot(px, side * py, 0.0040)
        for k in range(6):
            sx = -1.155 - k * 0.043
            sy = float(curve(PLAN, sx, 0.012))
            holes.line([(sx - 0.030, side * max(sy - 0.085, 0.53)), (sx + 0.004, side * (sy - 0.010))], 0.0075)
        holes.polygon([(-1.20, side * 0.492), (-1.29, side * 0.488), (-1.40, side * 0.482), (-1.42, side * 0.455), (-1.38, side * 0.442), (-1.29, side * 0.470)])

    skids = []
    for hole, long, wide in ((HOLES[0], 0.130, 0.132), (HOLES[1], 0.190, 0.176), (HOLES[2], 0.150, 0.094)):
        skids.append((hole, long, wide))
        shift = -0.012 if hole > 1 else 0
        skid.frame(hole + shift, 0, long, wide, 0.030)
        seams.frame(hole + shift, 0, long + 0.002, wide + 0.002, 0.031, 0.0013)
        seams.line([(hole, 0), (hole + shift + long / 2, 0)], 0.0011)
        seams.line([(hole, -wide / 2), (hole, wide / 2)], 0.0011)
        for dx, dy in ((0.30, 0.30), (0.30, -0.30), (-0.32, 0.26), (-0.32, -0.26)):
            bolt(hole + shift + dx * long, dy * wide, 0.0056)
        rings.dot(hole, 0, HOLE * 1.32)
        holes.dot(hole, 0, HOLE)
    for joint in JOINTS:
        half = float(plank_half(joint))
        seams.line([(joint, -half), (joint, half)], 0.0016)
    for px in np.arange(1.06, -1.28, -0.105):
        if min(abs(px - h) for h in HOLES) < 0.115 or min(abs(px - j) for j in JOINTS) < 0.02:
            continue
        lane = float(plank_half(px)) - 0.030
        for side in (1, -1):
            bolt(px, side * lane, 0.0068)
    for px in (0.64, 0.56):
        for side in (1, -1):
            rings.dot(px, side * 0.035, 0.0066)
            holes.dot(px, side * 0.035, 0.0048)

    for words, px, py, tall in (("JACK", 0.50, 0.300, 0.013), ("JACK", 0.50, -0.300, 0.013), ("FLOOR ASSY 04", -0.12, 0.160, 0.0085), ("DRAIN", 0.018, -0.332, 0.007), ("DRAIN", 0.018, 0.372, 0.007), ("FUEL CELL", -0.28, -0.330, 0.0085), ("GBX", -0.72, 0.248, 0.012), ("LIFT", -1.045, 0.245, 0.012), ("LIFT", -1.045, -0.245, 0.012), ("ADR", 0.60, 0.075, 0.008)):
        text(marks, words, px, py, tall)
    for px, py in ((0.555, 0.300), (0.555, -0.300), (-0.995, 0.245), (-0.995, -0.245)):
        warn.polygon([(px + 0.010, py), (px - 0.008, py - 0.010), (px - 0.008, py + 0.010)])

    ply = Layer()
    for _ in range(46):
        px, py = rng.uniform(-2.1, 1.1), rng.uniform(-0.72, 0.72)
        long, wide, skew = rng.uniform(0.15, 0.55), rng.uniform(0.10, 0.32), rng.choice([0, 0, 0.08, -0.08])
        ply.polygon([(px, py), (px - long, py + skew), (px - long - skew, py + wide), (px - skew, py + wide - skew)], rng.integers(60, 200))
    patch = ply.read()

    scratch, deep = Layer(), Layer()
    for _ in range(330):
        zone = rng.random()
        if zone < 0.34:
            py = rng.normal(0, 0.075)
            px = rng.uniform(-1.2, 1.25)
        elif zone < 0.62:
            px = rng.uniform(-1.1, 0.45)
            py = rng.choice([-1, 1]) * (float(curve(FLAT, px)) + rng.normal(-0.02, 0.022))
        elif zone < 0.9:
            px = rng.uniform(-1.0, 0.55)
            py = rng.choice([-1, 1]) * (float(curve(PLAN, px)) - abs(rng.normal(0, 0.05)))
        else:
            px, py = rng.uniform(-1.1, 0.6), rng.uniform(-0.7, 0.7)
        angle, bundle = rng.normal(0, 0.035), rng.integers(2, 13)
        long = min(rng.lognormal(-2.2, 0.75), 0.7)
        for _ in range(bundle):
            sx, sy = px + rng.normal(0, 0.03), py + rng.normal(0, 0.006)
            run = long * rng.uniform(0.35, 1.1)
            target = deep if rng.random() < 0.12 else scratch
            target.line([(sx, sy), (sx - run / 2, sy + angle * run / 2 + rng.normal(0, 0.0004)), (sx - run, sy + angle * run)], rng.uniform(0.0004, 0.0011), rng.integers(70, 255))
    chips = Layer()
    for _ in range(2600):
        front = rng.random() < 0.72
        px = 0.66 - abs(rng.normal(0, 0.28)) if front else rng.uniform(-1.4, 1.2)
        py = rng.choice([-1, 1]) * (rng.uniform(0.30, 0.74) if front else rng.uniform(0.1, 0.72))
        chips.dot(px, py, rng.lognormal(-7.3, 0.45), rng.integers(120, 255))
    weep = np.zeros((TALL, WIDE), np.float32)
    for px, py, run, wide in ((0.02, 0.352, 0.55, 0.012), (-0.50, -0.350, 0.50, 0.014), (-0.88, 0.300, 0.62, 0.016), (-0.88, -0.300, 0.45, 0.011), (-0.72, 0.18, 0.75, 0.018), (0.40, -0.29, 0.34, 0.009)):
        t = (px - x) / run
        drift = py + 0.010 * np.sin(t * 5 + px * 9) * np.clip(t, 0, 1)
        spread = wide * (0.35 + np.clip(t, 0, 1))
        weep += np.exp(-(((y - drift) / spread) ** 2)) * ramp(t * 14) * (1 - ramp((t - 0.25) / 0.75))
    weep = np.clip(weep, 0, 1)
    wake = np.zeros((TALL, WIDE), np.float32)
    dots = Layer()
    for px, py in bolts:
        dots.line([(px - 0.006, py), (px - rng.uniform(0.025, 0.07), py + rng.normal(0, 0.002))], 0.006, rng.integers(110, 240))
    wake = gaussian_filter(dots.read(), (1.5, 9))

    seams, heads, stars, rings, holes, metal, skid, marks, warn = (layer.read() for layer in (seams, heads, stars, rings, holes, metal, skid, marks, warn))
    scratch, deep, chips = scratch.read(), deep.read(), chips.read()
    skid *= plank
    carbon_area = (1 - plank) * (1 - metal)

    streak = noise(0.16, 0.0030)
    broad = noise(0.30, 0.050)
    grain = noise(0.09, 0.0007)
    speck = noise(0.0012, 0.0012)
    cloud = noise(0.035, 0.020)
    behind = np.clip((KICK - x) / 1.0, 0, 1)
    edge = np.clip(1 - (plan_half[None] - absy) / 0.10, 0, 1) * (x > -1.4)
    ledge = np.exp(-(((absy - flat_half[None] - 0.018) / 0.020) ** 2))
    spray = np.exp(-(((absy - 0.56) / 0.12) ** 2)) * ramp((0.70 - x) / 0.1) * (1 - ramp((0.35 - x) / 1.2))
    dust = 0.40 + 0.060 * streak + 0.09 * broad + 0.07 * cloud + 0.16 * spray + 0.10 * edge + 0.12 * wake
    dust = np.clip(dust * (1 - 0.60 * ramp(behind * 2.2)) * (1 - 0.55 * weep), 0.04, 0.85)

    colour = np.broadcast_to(linear((40, 40, 43)), (TALL, WIDE, 3)).copy()
    colour *= (0.84 + 0.42 * patch)[..., None]
    colour = blend(colour, linear((158, 146, 129)), dust * 0.66)
    colour = blend(colour, linear((12, 12, 13)), ledge * 0.35)
    colour = blend(colour, linear((9, 8, 8)), weep * 0.55)
    rough = 0.40 + 0.10 * (patch - 0.5) + 0.42 * dust - 0.17 * weep

    resin = np.broadcast_to(linear((172, 148, 118)), (TALL, WIDE, 3)).copy()
    resin *= np.clip(1 + 0.13 * grain + 0.10 * streak + 0.05 * speck, 0.5, 1.6)[..., None]
    grime = np.clip(0.26 + 0.17 * broad + 0.13 * streak + 0.42 * np.exp(-((rail[None] - absy) / 0.014)), 0, 0.85)
    resin = blend(resin, linear((78, 69, 59)), grime * 0.8)
    worn = sum(np.exp(-(((x - h) / 0.17) ** 2)) for h in HOLES) * (0.55 + 0.25 * np.clip(streak, -1, 1.5))
    resin = blend(resin, linear((206, 188, 160)), np.clip(worn * 0.42, 0, 0.6))
    colour = blend(colour, 0, plank) + resin * plank[..., None]
    rough = rough * (1 - plank) + (0.74 - 0.10 * np.clip(worn, 0, 1) + 0.04 * grain) * plank

    steel = np.broadcast_to(linear((190, 184, 174)), (TALL, WIDE, 3)).copy()
    steel *= np.clip(1 + 0.20 * grain + 0.07 * speck, 0.45, 1.5)[..., None]
    heat = sum(np.exp(-(((x - (h - s * 0.36)) / 0.020) ** 2)) for h, s, _ in skids)
    blue = sum(np.exp(-(((x - (h - s * 0.45)) / 0.012) ** 2)) for h, s, _ in skids)
    steel = blend(steel, linear((190, 142, 78)), np.clip(heat * 0.55, 0, 1))
    steel = blend(steel, linear((104, 104, 138)), np.clip(blue * 0.60, 0, 1))
    bare = np.clip(skid + metal, 0, 1)
    colour = blend(colour, 0, bare) + steel * bare[..., None]
    rough = rough * (1 - bare) + np.clip(0.33 + 0.07 * grain, 0.18, 0.6) * bare

    rubbed = np.clip(scratch * 0.55 + deep * 0.9, 0, 1)
    on_carbon = rubbed * carbon_area * (1 - ramp(behind * 6))
    colour = blend(colour, linear((132, 128, 122)), on_carbon * 0.62)
    colour = blend(colour, linear((206, 184, 152)), rubbed * plank * (1 - skid) * 0.55)
    colour = blend(colour, linear((226, 223, 218)), rubbed * bare * 0.6)
    rough += on_carbon * 0.16 - rubbed * bare * 0.08
    colour = blend(colour, linear((126, 120, 112)), chips * carbon_area * 0.7)

    colour = blend(colour, linear((188, 186, 180)), marks * (0.62 + 0.10 * np.clip(cloud, -2, 1)) * (1 - 0.6 * rubbed))
    colour = blend(colour, linear((232, 146, 24)), warn * 0.8 * (1 - 0.6 * rubbed))

    rings_only = np.clip(rings - heads, 0, 1)
    colour = blend(colour, linear((7, 7, 7)), rings_only * 0.9)
    head = np.broadcast_to(linear((118, 114, 108)), (TALL, WIDE, 3)) * np.clip(1 + 0.12 * speck, 0.6, 1.4)[..., None]
    colour = blend(colour, 0, heads) + head * heads[..., None]
    colour = blend(colour, linear((6, 6, 6)), stars * 0.95)
    colour = blend(colour, linear((5, 5, 6)), seams * 0.92)
    rough = rough * (1 - heads) + 0.36 * heads
    rough = np.maximum(rough, stars * 0.8)

    height = (
        -1.3 * seams - 1.6 * rings_only - 0.5 * heads - 1.3 * stars
        - 0.10 * scratch - 0.35 * deep - 0.25 * chips
        + 0.10 * patch * carbon_area + 0.05 * marks
        + 0.05 * grain * plank * (1 - bare) + 0.02 * grain * bare
        - 0.6 * gaussian_filter(holes, 2.5)
        + 0.12 * cloud * carbon_area * (1 - bare)
    ) / 1000
    slope_v, slope_u = np.gradient(gaussian_filter(height, 0.55), 1 / SCALE)
    nx, ny = -slope_u * 1.5, -slope_v * 1.5
    size = np.sqrt(nx * nx + ny * ny + 1)
    opaque = 1 - gaussian_filter(holes, 0.6)

    whole = surface.copy()
    inside = plank > 0.5
    whole[inside] = plank_bottom(x, y)[inside]
    cavity = np.ones((TALL, WIDE), np.float32)
    outside = absy > np.where(cols < -1.46, WALL, plan_half)[None]
    whole[outside] = 0.08
    for path, lower, _, thick in fins():
        t = np.linspace(0, 1, 60)
        knots = np.linspace(0, 1, len(path))
        middle = np.stack([curve(list(zip(knots, path[:, k])), t, 0.08) for k in (0, 1)], axis=-1)
        trace = Layer()
        trace.line([tuple(p) for p in middle], thick)
        reach = distance_transform_edt(trace.read() < 0.5) / SCALE
        deepness = float(np.clip(np.max(bottom(middle[:, 0], middle[:, 1]) - lower(t, middle)), 0.008, 0.12))
        cavity *= 1 - 0.55 * np.exp(-reach / (deepness * 0.42))
    for wide, gain in ((0.012, 26), (0.045, 9)):
        cavity *= np.clip(1 - gain * np.clip(whole - gaussian_filter(whole, wide * SCALE), 0, 1), 0.35, 1)
    cavity *= 1 - 0.5 * np.clip(gaussian_filter(rings_only + seams, 1.6), 0, 1)

    kind = np.clip(bare + heads, 0, 1) + 0.5 * plank * (1 - bare) * (1 - heads)
    colour *= (0.55 + 0.45 * cavity)[..., None]
    save("underfloor.jpg", encode(colour), 88)
    save("underfloor-orm.jpg", np.stack([cavity, np.clip(rough, 0.12, 0.95), np.clip(kind, 0, 1)], axis=-1), 86)
    save("underfloor-normal.jpg", np.stack([nx / size * 0.5 + 0.5, ny / size * 0.5 + 0.5, opaque], axis=-1), 90)


def save(name, pixels, quality):
    data = np.round(np.clip(pixels, 0, 1) * 255).astype(np.uint8)
    out = io.BytesIO()
    Image.fromarray(data).save(out, "JPEG", quality=quality, subsampling=0, optimize=True)
    (OUT / name).write_bytes(out.getvalue())
    print(f"{name}: {len(out.getvalue()) / 1e6:.2f} MB")


if __name__ == "__main__":
    wanted = sys.argv[1:] or ["model", "paint"]
    if "model" in wanted:
        build()
    if "paint" in wanted:
        paint()
