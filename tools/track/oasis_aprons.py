"""Rasterise surface.json (game x, z polygons) into the verge's (lateral, distance) apron maps."""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import binary_closing, distance_transform_edt, gaussian_filter, gaussian_filter1d, map_coordinates

import open_corner

REACH = 120
FOLD = 5412
CELL = 0.25


def stations(track):
    points = track["centerline"]
    xz = np.array([[p["x"], p["z"]] for p in points])
    n = len(xz)
    a, b, c, d = (np.roll(xz, -k, 0) for k in (-1, 0, 1, 2))
    out = []
    for t in (0.0, 0.5):
        out.append(0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (-a + 3 * b - 3 * c + d) * t ** 3))
    pos = np.stack(out, 1).reshape(2 * n, 2)
    tangent = np.roll(pos, -1, 0) - np.roll(pos, 1, 0)
    tangent /= np.linalg.norm(tangent, axis=1)[:, None]
    left = np.stack([tangent[:, 1], -tangent[:, 0]], 1)
    return pos, left


def world(track, s, lateral):
    pos, left = stations(track)
    count = len(pos)
    f = (s % track["length"]) / track["length"] * count
    i = np.floor(f).astype(int) % count
    t = (f - np.floor(f))[:, None]
    centre = pos[i] * (1 - t) + pos[(i + 1) % count] * t
    normal = left[i]
    return (
        centre[:, None, 0] + normal[:, None, 0] * lateral[None],
        centre[:, None, 1] + normal[:, None, 1] * lateral[None],
    )


class Canvas:
    def __init__(self, rings):
        xs = np.concatenate([np.asarray(r[0::2]) for r in rings])
        zs = np.concatenate([np.asarray(r[1::2]) for r in rings])
        self.x0, self.z0 = xs.min() - 4, zs.min() - 4
        self.w = int((xs.max() + 4 - self.x0) / CELL) + 1
        self.h = int((zs.max() + 4 - self.z0) / CELL) + 1

    def fill(self, rings):
        mask = np.zeros((self.h, self.w), bool)
        for ring in rings:
            col = (np.asarray(ring[0::2]) - self.x0) / CELL
            row = (np.asarray(ring[1::2]) - self.z0) / CELL
            c0, r0 = int(col.min()), int(row.min())
            c1, r1 = int(col.max()) + 2, int(row.max()) + 2
            image = Image.new("1", (c1 - c0, r1 - r0), 0)
            ImageDraw.Draw(image).polygon(list(zip(col - c0, row - r0)), fill=1)
            mask[r0:r1, c0:c1] ^= np.asarray(image)
        return mask

    def sample(self, field, x, z, order=1):
        coords = [(z - self.z0) / CELL - 0.5, (x - self.x0) / CELL - 0.5]
        return map_coordinates(field, coords, order=order, mode="constant", cval=0)


def span_bounds(spans, side):
    near = np.full(FOLD, np.nan)
    far = np.zeros(FOLD)
    for s, low, high in spans:
        if side * (low + high) <= 0:
            continue
        i = round(s) % FOLD
        near[i], far[i] = sorted((abs(low), abs(high)))
    rows = np.arange(2 * FOLD) * 0.5
    known = np.flatnonzero(np.isfinite(near))
    if not len(known):
        return np.full(2 * FOLD, 1e9), np.zeros(2 * FOLD)
    inner = np.interp(rows, known, near[known], period=FOLD)
    outer = np.interp(rows, np.arange(FOLD), far, period=FOLD)
    return inner, outer


def corner_rubber(track, s):
    pos, left = stations(track)
    tangent = np.roll(pos, -1, 0) - pos
    tangent /= np.linalg.norm(tangent, axis=1)[:, None]
    bending = gaussian_filter1d(np.sum((np.roll(tangent, -1, 0) - tangent) * left, 1), 12, mode="wrap")
    index = (s % track["length"]).astype(int) % len(pos)
    return np.clip(np.abs(bending[index]) * 40, 0, 1), np.sign(bending[index])


BAND = 2.4
LINE = 0.3
BAND_RED = (172, 36, 52)
BAND_BLUE = (46, 84, 160)
LONG_KERB = 50


def exit_bands(track, rows, lateral, beyond, b, c):
    for kerb in track["surfaces"]:
        if kerb["kind"] != "kerb":
            continue
        length = (kerb["to"] - kerb["from"]) % track["length"]
        if length < LONG_KERB:
            continue
        along = (rows - kerb["from"]) % track["length"]
        taper = np.clip(np.minimum(along, length - along) / 8, 0, 1) * (along <= length)
        side = 1 if kerb["side"] == "left" else -1
        out = beyond - kerb["width"]
        reach = BAND * taper[:, None]
        on_side = side * lateral[None] > 0
        red = on_side & (out >= 0) & (out < reach)
        blue = on_side & (out >= reach) & (out < reach + LINE) & (taper[:, None] > 0)
        b[red] = BAND_RED
        b[blue] = BAND_BLUE
        c[..., 0][red | blue] = 255


WORLD_CELL = 0.2


def world_paint(paints, box, path):
    x0, z0, x1, z1 = box
    w, h = int((x1 - x0) / WORLD_CELL), int((z1 - z0) / WORLD_CELL)
    rgb = np.zeros((h, w, 3), np.uint8)
    cover = np.zeros((h, w), bool)
    for paint in paints:
        mask = np.zeros((h, w), bool)
        for ring in paint["rings"]:
            col = (np.asarray(ring[0::2]) - x0) / WORLD_CELL
            row = (np.asarray(ring[1::2]) - z0) / WORLD_CELL
            image = Image.new("1", (w, h), 0)
            ImageDraw.Draw(image).polygon(list(zip(col, row)), fill=1)
            mask ^= np.asarray(image)
        rgb[mask] = paint["colour"]
        cover |= mask
    nearest = distance_transform_edt(~cover, return_distances=False, return_indices=True)
    rgb = rgb[nearest[0], nearest[1]]
    cover = binary_closing(cover, np.ones((5, 5), bool))
    alpha = (cover * 255).astype(np.uint8)
    Image.fromarray(np.dstack((rgb, alpha))).save(path, optimize=True)


def build(root):
    track = json.loads((root / "track.json").read_text())
    surface = json.loads((root / "source" / "runoff.json").read_text())
    if round(track["length"]) != FOLD:
        raise ValueError("update the mask fold to match the track length")
    every = [r for rings in surface["areas"].values() for r in rings]
    every += [r for paint in surface["paint"] for r in paint["rings"]]
    canvas = Canvas(every)
    blur = lambda m: gaussian_filter(m.astype(np.float32), 0.6)
    masks = {name: canvas.fill(rings) for name, rings in surface["areas"].items()}
    corners = open_corner.paved(open_corner.loaded(root))
    if corners:
        masks["cream"] |= canvas.fill(corners) & ~masks["asphalt"]
    areas = {name: blur(mask) for name, mask in masks.items()}
    painted = np.zeros((canvas.h, canvas.w), np.uint8)
    for k, paint in enumerate(surface["paint"]):
        painted[canvas.fill(paint["rings"])] = k + 1
    cover = blur(painted > 0)
    nearest = distance_transform_edt(painted == 0, return_distances=False, return_indices=True)
    painted = painted[nearest[0], nearest[1]]
    palette = np.array([[0, 0, 0]] + [p["colour"] for p in surface["paint"]], np.uint8)

    lateral = np.arange(8 * REACH) * CELL + CELL / 2 - REACH
    rows = np.arange(2 * FOLD) * 0.5
    a = np.zeros((2 * FOLD, 8 * REACH, 3), np.uint8)
    c = np.zeros_like(a)
    b = np.zeros_like(a)
    for start in range(0, 2 * FOLD, 1000):
        s = rows[start : start + 1000]
        x, z = world(track, s, lateral)
        for channel, name in enumerate(("asphalt", "cream", "turf")):
            a[start : start + len(s), :, channel] = np.clip(canvas.sample(areas[name], x, z) * 255, 0, 255)
        c[start : start + len(s), :, 0] = np.clip(canvas.sample(cover, x, z) * 255, 0, 255)
        b[start : start + len(s)] = palette[canvas.sample(painted, x, z, order=0).astype(int)]
    across = np.abs(lateral)[None]
    for side in (1, -1):
        start, end = span_bounds(track["gravel"], side)
        lane = (side * lateral[None] > 0) & (across >= start[:, None]) & (across < end[:, None])
        c[..., 1][lane] = 255
        start, end = span_bounds(track.get("turf", []), side)
        lawn = (side * lateral[None] > 0) & (across >= start[:, None]) & (across < end[:, None])
        a[..., 2][lawn] = 255
    bend, turning = corner_rubber(track, rows)
    half = np.interp(rows, np.arange(len(track["centerline"])) * 2.0, [p["width"] / 2 for p in track["centerline"]], period=FOLD)
    beyond = across - half[:, None]
    exit_bands(track, rows, lateral, beyond, b, c)
    outside = (np.sign(lateral)[None] == -turning[:, None]) | (bend[:, None] < 0.15)
    reach = np.where(outside, 5.5, 2.5)
    wear = np.exp(-np.maximum(beyond, 0) / reach) * (beyond > 0) * (0.35 + 0.65 * bend[:, None])
    c[..., 2] = np.clip(wear * 255, 0, 255)
    for masks in (a, c):
        masks[:] = np.round(masks / 17.0) * 17
    out = root / "textures"
    out.mkdir(exist_ok=True)
    for pixels, name, fold in ((a, "apron_a", FOLD), (b, "apron_b", FOLD), (c, "apron_c", FOLD)):
        folded = np.hstack((pixels[:fold], pixels[fold:]))
        Image.fromarray(folded).save(out / f"{name}.png", optimize=True)
    placed = json.loads((root / "surface.json").read_text())["mosaic"]
    world_paint([p for p in surface["paint"] if p.get("world")], placed["box"], out / "mosaic.png")


if __name__ == "__main__":
    build(Path(sys.argv[1] if len(sys.argv) > 1 else "content/tracks/pearl-oasis"))
