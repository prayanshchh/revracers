from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

from clips import (HEAD, L_CALF, L_CLAVICLE, L_FOOT, L_FORE, L_HAND, L_THIGH, L_UPPER, NECK, PELVIS, R_CALF, R_CLAVICLE, R_FOOT, R_FORE, R_HAND, R_THIGH, R_UPPER, SPINE, SPINE1, SPINE2)

TILE = 512
COLUMNS = 5
ROWS = 4
BODY = (0, 0, 512, 340)
FACE = (0, 340, 256, 172)
CLOTH = (256, 340, 256, 172)
PAD = 3
NONE, SHIRT, TROUSERS, SKIN, SHOES, OTHER = range(6)
FAN_BODIES = (
    ("Male_Adult_01", "tee"),
    ("Male_Adult_09", "tee"),
    ("Male_Adult_11", "tee"),
    ("Male_Adult_16", "tee"),
    ("Male_Adult_14", "long"),
    ("Male_Adult_06", "long"),
    ("Male_Adult_10", "jacket"),
    ("Male_Adult_17", "jacket"),
    ("Male_Adult_04", "jacket"),
    ("Female_Adult_01", "tee"),
    ("Female_Adult_08", "tee"),
    ("Female_Adult_17", "tee"),
    ("Female_Party_01", "tee"),
    ("Female_Adult_12", "jacket"),
    ("Female_Adult_03", "tee"),
    ("Male_Child_01", "long"),
    ("Male_Child_02", "tee"),
    ("Female_Child_01", "tee"),
    ("Male_Adult_19", "robe"),
    ("Male_Adult_21", "robe"),
)
TORSO_BONES = {PELVIS, SPINE, SPINE1, SPINE2, L_CLAVICLE, R_CLAVICLE, NECK}
ARM_BONES = {L_UPPER, R_UPPER, L_FORE, R_FORE}
LEG_BONES = {L_THIGH, R_THIGH, L_CALF, R_CALF}


class Body:
    def __init__(self, work, source, name, style):
        data = np.load(Path(work) / "avatars" / f"{name}.npz")
        self.name = name
        self.style = style
        self.joints = data["joints"].astype(np.float64)
        self.rest = data["turns"].astype(np.float64)
        materials = [str(item) for item in data["materials"]]
        kinds = np.array([0 if m.endswith("_body") else 1 if m.endswith("_head") else 2 for m in materials])
        self.scarf = any(m.endswith("keffiyeh") for m in materials)
        keep = kinds[data["material"]] < (3 if self.scarf else 2)
        triangles = data["triangles"][keep]
        kind = kinds[data["material"]][keep]
        corners = triangles.ravel()
        table = np.concatenate(
            [
                data["loops"][corners][:, None].astype(np.float64),
                np.round(data["uv"][corners] * 4096),
                np.repeat(kind, 3)[:, None],
            ],
            1,
        )
        _, first, back = np.unique(table, axis=0, return_index=True, return_inverse=True)
        self.index = back.reshape(-1, 3)
        owner = data["loops"][corners][first]
        self.owner = owner
        self.points = data["points"][owner].astype(np.float64)
        self.kind = np.repeat(kind, 3)[first]
        self.uv = data["uv"][corners][first].astype(np.float64) % 1.0001
        normals = np.zeros((len(data["points"]), 3))
        np.add.at(normals, data["loops"][data["triangles"]].ravel(), data["normals"][data["triangles"].ravel()])
        self.normals = normals[owner] / np.maximum(np.linalg.norm(normals[owner], axis=1, keepdims=True), 1e-9)
        weights = data["weights"][owner].astype(np.float64)
        self.weights = weights / np.maximum(weights.sum(1, keepdims=True), 1e-9)
        self.main = self.weights.argmax(1)
        folder = Path(source) / "avatars" / name
        picture = lambda part: next(iter(sorted(folder.glob(f"*_{part}_color.tga"))), None)
        self.pictures = [picture("body"), picture("head"), picture("keffiyeh") if self.scarf else None]

    def tiled(self):
        boxes = np.array([BODY, FACE, CLOTH], np.float64)[self.kind]
        u, v = self.uv[:, 0], 1 - self.uv[:, 1]
        return np.stack([boxes[:, 0] + u * boxes[:, 2], boxes[:, 1] + v * boxes[:, 3]], 1)


def load(path, size):
    return np.asarray(Image.open(path).convert("RGB").resize(size, Image.Resampling.LANCZOS)).astype(np.float32) / 255


def linear(c):
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def srgb(c):
    c = np.clip(c, 0, 1)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * np.power(np.maximum(c, 1e-9), 1 / 2.4) - 0.055)


def islands(body):
    parent = np.arange(len(body.points))

    def root(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    for a, b, c in body.index:
        parent[root(a)] = root(b)
        parent[root(c)] = root(b)
    return np.array([root(i) for i in range(len(parent))])


def legs_of(body):
    island = islands(body)
    votes = body.weights[body.index].sum(1)
    legs = votes[:, sorted(LEG_BONES | {L_FOOT, R_FOOT})].sum(1)
    above = votes[:, sorted((TORSO_BONES | ARM_BONES) - {PELVIS})].sum(1)
    owner = island[body.index[:, 0]]
    chosen = np.zeros(len(owner), bool)
    for name in np.unique(owner):
        here = owner == name
        chosen[here] = legs[here].sum() >= above[here].sum()
    return chosen


def painted(body, pixels, values, empty):
    picture = Image.new("L", (TILE, TILE), empty)
    draw = ImageDraw.Draw(picture)
    for triangle, value in zip(body.index, values):
        draw.polygon([tuple(pixels[corner]) for corner in triangle], fill=int(value), outline=int(value))
    return np.asarray(picture)


def parts_map(body, pixels):
    return painted(body, pixels, body.weights[body.index].sum(1).argmax(1), 255)


def grown(colour, known, rounds=24):
    colour, known = colour.copy(), known.copy()
    for _ in range(rounds):
        total, count = np.zeros_like(colour), np.zeros(known.shape, np.float32)
        for step, axis in ((1, 0), (-1, 0), (1, 1), (-1, 1)):
            near = np.roll(known, step, axis)
            total += np.roll(colour, step, axis) * near[..., None]
            count += near
        fresh = ~known & (count > 0)
        colour[fresh] = total[fresh] / count[fresh][..., None]
        known |= fresh
    return colour


def median(field, size):
    return np.asarray(Image.fromarray((np.clip(field, 0, 1) * 255).astype(np.uint8)).filter(ImageFilter.MedianFilter(size))).astype(np.float32) / 255


def blur(field, radius):
    return np.asarray(Image.fromarray((np.clip(field, 0, 1) * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(radius))).astype(np.float32) / 255


def classify(body, colour, parts, legged):
    chroma = colour / np.maximum(colour.sum(-1, keepdims=True), 0.02)
    face = colour[FACE[1] + 58 : FACE[1] + 82, FACE[0] + 112 : FACE[0] + 144].reshape(-1, 3)
    skin = np.median(face, 0)
    away = np.linalg.norm(chroma - skin / skin.sum(), axis=-1) + 0.32 * np.abs(colour.mean(-1) - skin.mean())
    inside = np.zeros(parts.shape, bool)
    x, y, w, h = BODY
    inside[y : y + h, x : x + w] = True
    skinny = away < (0.17 if skin.mean() > 0.35 else 0.12)
    skinny = median(skinny.astype(np.float32), 9) > 0.5
    member = lambda bones: np.isin(parts, list(bones)) & inside
    region = np.full(parts.shape, NONE, np.uint8)
    region[member({HEAD})] = OTHER
    region[(parts != 255) & ~inside] = OTHER
    region[inside & (parts != 255) & ~legged] = SHIRT
    region[inside & legged] = TROUSERS
    region[member({L_FOOT, R_FOOT})] = SHOES
    region[member({L_HAND, R_HAND})] = SKIN
    bare = member(ARM_BONES | LEG_BONES | {SPINE2, NECK, L_CLAVICLE, R_CLAVICLE}) & skinny
    region[bare] = SKIN
    x, y, w, h = FACE
    head = np.zeros(parts.shape, bool)
    head[y : y + h, x : x + w] = True
    region[head & (parts != 255) & (median((away < 0.15).astype(np.float32), 5) > 0.5)] = SKIN
    return region, skin


def neutral(colour, where, flat):
    grey = colour @ np.array([0.2126, 0.7152, 0.0722], np.float32)
    level = max(float(np.median(grey[where])), 1e-3)
    ratio = np.clip(grey / level / 2, 0, 1)
    filled = grown(ratio[..., None], where, 40)[..., 0]
    smooth = median(filled, flat)
    fine = blur(filled, 0.8) - blur(filled, 5)
    detail = (smooth + np.clip(fine, -0.05, 0.05) * 0.8) * 2
    return np.clip(0.72 * np.maximum(detail, 0) ** (0.75 if level > 0.1 else 0.45), 0.16, 1.0)


def dressed(body):
    sizes = [box[2:] for box in (BODY, FACE, CLOTH)]
    colour = np.zeros((TILE, TILE, 3), np.float32)
    for picture, (x, y, w, h), size in zip(body.pictures, (BODY, FACE, CLOTH), sizes):
        if picture:
            colour[y : y + h, x : x + w] = linear(load(picture, size))
    pixels = body.tiled()
    parts = parts_map(body, pixels)
    legged = painted(body, pixels, legs_of(body), 0) > 0
    region, skin = classify(body, colour, parts, legged)
    if body.style != "robe":
        shirt = region == SHIRT
        colour[shirt] = neutral(colour, shirt, 11)[shirt][:, None]
        legs = region == TROUSERS
        if legs.any():
            colour[legs] = neutral(colour, legs, 5)[legs][:, None]
    known = parts != 255
    colour = grown(colour, known)
    masks = np.stack([(region == SHIRT) & (body.style != "robe"), (region == TROUSERS) & (body.style != "robe"), region == SKIN], -1).astype(np.float32)
    masks = grown(masks, known, 8)
    return colour, masks, region, skin


def atlas(bodies):
    colour = np.zeros((TILE * ROWS, TILE * COLUMNS, 3), np.float32)
    masks = np.zeros_like(colour)
    for index, body in enumerate(bodies):
        row, column = divmod(index, COLUMNS)
        window = (slice(row * TILE, (row + 1) * TILE), slice(column * TILE, (column + 1) * TILE))
        colour[window], masks[window], region, skin = dressed(body)
        body.shares = np.bincount(region.ravel(), minlength=6)
        print(body.name, "shirt/trousers/skin/shoes", body.shares[1:5], "skin", np.round(skin, 2), flush=True)
    return colour, masks


def everybody(work, source):
    return [Body(work, source, name, style) for name, style in FAN_BODIES]
