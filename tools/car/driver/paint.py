import sys
from pathlib import Path

import numpy as np
from human import smoothstep, unit
from PIL import Image, ImageDraw

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from livery import STYLES, font, mark_mask, text_mask

WHITE = np.array([238.0, 238.0, 236.0])
BLACK = np.array([24.0, 25.0, 28.0])
EYE = np.array([0.0, 0.86, 0.02])
CELL = 1.5


def tone(colour, gain=1.0):
    if isinstance(colour, str):
        colour = [int(colour[i : i + 2], 16) for i in (1, 3, 5)]
    return np.clip(np.asarray(colour, float) * gain, 0, 250)


def bright(colour):
    return float(np.dot(colour, (0.2126, 0.7152, 0.0722)))


def against(ground, light=WHITE, dark=BLACK):
    return dark if bright(ground) > 118 else light


def brands(team):
    title, partner, supplier, associate = team["sponsors"]
    turn = sum(map(ord, team["id"])) % 4
    STYLES.clear()
    STYLES[title] = {"mark": turn, "weight": 860, "italic": 0.18}
    STYLES[partner] = {"mark": (turn + 1) % 4, "weight": 640, "italic": 0.0}
    STYLES[supplier] = {"weight": 900, "italic": 0.06}
    STYLES[associate] = {"weight": 600, "italic": 0.0, "boxed": True}
    return title, partner, supplier, associate


def words(text, weight=800, italic=0.18):
    return text_mask(text, 220, weight, italic)


def emblem(team):
    turn = sum(map(ord, team["id"])) % 4
    return np.asarray(mark_mask(turn, 256), np.float32) / 255


def under(edge, value, soft=0.2):
    return smoothstep(edge + soft, edge - soft, value)


def band(value, low, high, soft=0.2):
    return under(high, value, soft) * under(-low, -value, soft)


def stripe(value, centre, wide, soft=0.2):
    return under(wide / 2, np.abs(value - centre), soft)


def glance(posed, among):
    spot = posed[among].mean(axis=0)
    ahead = unit(spot - EYE)
    right = unit(np.cross(ahead, (0, 1, 0)))
    above = np.cross(right, ahead)
    q = posed - EYE
    depth = q @ ahead
    scale = 1000 * np.linalg.norm(spot - EYE) / depth
    x, y = q @ right * scale, q @ above * scale
    column, row = np.floor(x / CELL).astype(int), np.floor(y / CELL).astype(int)
    column, row = column - column.min(), row - row.min()
    nearest = np.full((row.max() + 1, column.max() + 1), np.inf)
    np.minimum.at(nearest, (row, column), depth)
    return x, y, (depth < nearest[row, column] + 0.004).astype(float)


def label(size, lines):
    image = Image.new("RGB", size, (232, 232, 226))
    draw = ImageDraw.Draw(image)
    draw.rectangle((3, 3, size[0] - 4, size[1] - 4), outline=(40, 40, 42), width=3)
    draw.text((14, 6), lines[0], font=font(int(size[1] * 0.24), 800), fill=(24, 24, 26))
    for k, line in enumerate(lines[1:]):
        draw.text((14, int(size[1] * (0.36 + 0.15 * k))), line, font=font(int(size[1] * 0.12), 600), fill=(60, 60, 64))
    rng = np.random.default_rng(len(lines[0]))
    x = int(size[0] * 0.55)
    while x < size[0] - 16:
        wide = int(rng.integers(1, 5))
        draw.rectangle((x, int(size[1] * 0.70), x + wide, size[1] - 14), fill=(20, 20, 22))
        x += wide + int(rng.integers(2, 6))
    return np.asarray(image, float)


class Canvas:
    def __init__(self, inside, count, density):
        self.inside = inside
        self.density = density
        self.rgb = np.zeros((count, 3))

    def fill(self, mask, colour, alpha=1.0):
        share = np.clip(np.asarray(mask, float) * alpha, 0, 1)[:, None]
        self.rgb = self.rgb * (1 - share) + tone(colour) * share

    def place(self, r, u, centre, long, tall, angle):
        turn = np.radians(angle)
        x, y = r - centre[0], u - centre[1]
        across = x * np.cos(turn) + y * np.sin(turn)
        up = -x * np.sin(turn) + y * np.cos(turn)
        return across / long + 0.5, 0.5 - up / tall

    def lookup(self, image, s, t):
        h, w = image.shape[:2]
        chosen = np.nonzero((s > 0) & (s < 1) & (t > 0) & (t < 1))[0]
        x, y = s[chosen] * w - 0.5, t[chosen] * h - 0.5
        x0, y0 = np.clip(np.floor(x).astype(int), 0, w - 2), np.clip(np.floor(y).astype(int), 0, h - 2)
        fx, fy = np.clip(x - x0, 0, 1), np.clip(y - y0, 0, 1)
        if image.ndim == 3:
            fx, fy = fx[:, None], fy[:, None]
        top = image[y0, x0] * (1 - fx) + image[y0, x0 + 1] * fx
        low = image[y0 + 1, x0] * (1 - fx) + image[y0 + 1, x0 + 1] * fx
        return chosen, top * (1 - fy) + low * fy

    def stamp(self, mask, r, u, centre, long, colour, angle=0, within=None, alpha=1.0):
        tall = long * mask.shape[0] / mask.shape[1]
        wide = max(int(long * self.density * 1.05), 8)
        small = Image.fromarray(np.round(mask * 255).astype(np.uint8)).resize((wide, max(int(wide * mask.shape[0] / mask.shape[1]), 4)), Image.LANCZOS)
        chosen, value = self.lookup(np.pad(np.asarray(small, float) / 255, 1), *self.place(r, u, centre, long, tall, angle))
        share = np.zeros(len(self.rgb))
        share[chosen] = value
        if within is not None:
            share *= within
        self.fill(share, colour, alpha)

    def patch(self, image, r, u, centre, long, angle=0, within=None):
        tall = long * image.shape[0] / image.shape[1]
        chosen, value = self.lookup(image, *self.place(r, u, centre, long, tall, angle))
        share = np.ones(len(chosen)) if within is None else within[chosen]
        self.rgb[chosen] = self.rgb[chosen] * (1 - share[:, None]) + value * share[:, None]

    def mottle(self, amount, seed, cell):
        rng = np.random.default_rng(seed)
        h, w = self.inside.shape
        out = np.zeros((h, w))
        for k in range(3):
            step = cell / 2**k
            size = (int(w / step) + 3, int(h / step) + 3)
            noise = Image.fromarray(rng.random(size[::-1]).astype(np.float32)).resize((w, h), Image.BICUBIC)
            out += np.asarray(noise) * 0.55**k
        out = (out - out.mean()) / out.std()
        self.rgb *= (1 + amount * out[self.inside])[:, None]

    def image(self, ground):
        out = np.empty(self.inside.shape + (3,))
        out[:] = tone(ground)
        out[self.inside] = self.rgb
        return np.clip(out, 0, 255)
