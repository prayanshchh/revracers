import math

import numpy as np

from landmark_mesh import UP, shade, srgb

GALVANISED = srgb("#8f9596")
CABINET = srgb("#8c9287")
CREAM = srgb("#b9b3a2")
DARK = srgb("#24272a")
GRILLE = srgb("#4d5152")
CONCRETE = srgb("#9a958a")
BIN_GREEN = srgb("#3d4a3c")
BIN_BROWN = srgb("#5a4a3a")
PALLET = srgb("#8a6f4e")
YELLOW = srgb("#b99a2c")
DOOR = srgb("#7d8078")
LAMP = srgb("#d9d6cb")
PIPE = 0.055
BRACKET_EVERY = 3.2
EDGE = 0.42
THIN = 0.075
SEEN_FROM_BELOW = 1.7


def strip(paint, centre, u, w, colour):
    paint.poly([centre - u - w, centre + u - w, centre + u + w, centre - u + w], colour)


def fixed(paint, face, x, y, z, size, colour):
    width, depth, height = size
    u, w = face.right * width / 2, UP * height / 2
    front = face.at(x, y + depth / 2, z)
    strip(paint, front, u, w, colour)
    if depth <= 0.03:
        return
    back = front - face.out * depth
    if height > THIN or width <= THIN:
        for side in (-1, 1):
            near, far = front + u * side, back + u * side
            pair = (far, near) if side < 0 else (near, far)
            paint.poly([pair[0] - w, pair[1] - w, pair[1] + w, pair[0] + w], colour)
    if width > THIN:
        paint.poly([front - u + w, front + u + w, back + u + w, back - u + w], colour)
        if z - height / 2 > SEEN_FROM_BELOW:
            paint.poly([back - u - w, back + u - w, front + u - w, front - u - w], colour)


class Wall:
    def __init__(self, face, width, height, ground, rng, paint):
        self.face = face
        self.width = width
        self.height = height
        self.rng = rng
        self.paint = paint
        self.ground = ground
        self.taken = []

    def foot(self, x, y=0.0):
        point = self.face.at(x, y, 0.0)
        found = self.ground(point[0], point[1])
        return 0.0 if found is None else min(0.0, found - self.face.centre[2])

    def bar(self, x, y, z, width, depth, height, colour):
        fixed(self.paint, self.face, x, y, z, (width, depth, height), colour)

    def free(self, x, half):
        if abs(x) + half > self.width / 2:
            return False
        if any(abs(x - at) < half + reach for at, reach in self.taken):
            return False
        self.taken.append((x, half))
        return True

    def spot(self, half, tries=6):
        for _ in range(tries):
            x = self.rng.uniform(-self.width / 2 + half + 0.3, self.width / 2 - half - 0.3)
            if self.free(x, half):
                return x
        return None


def downpipe(wall, x, top, tone):
    rng = wall.rng
    foot = wall.foot(x, 0.2) + rng.uniform(0.12, 0.34)
    colour = shade(tone, rng.uniform(0.82, 1.1))
    middle, tall = (top + foot) / 2, top - foot
    wall.bar(x, 0.1, middle, 2 * PIPE, 2 * PIPE, tall, colour)
    wall.bar(x, 0.14, top + 0.08, 0.3, 0.22, 0.26, colour)
    wall.paint.beam(wall.face.at(x, 0.1, foot + 0.06), wall.face.at(x, 0.36, foot - 0.08), 0.1, colour)
    for z in np.arange(foot + 0.5, top - 0.3, BRACKET_EVERY):
        wall.bar(x, 0.06, z + rng.uniform(-0.12, 0.12), 0.19, 0.13, 0.035, GALVANISED)


def condenser(wall, x, size=1.0):
    rng = wall.rng
    width, deep, tall = 0.88 * size, 0.36 * size, rng.uniform(0.74, 0.98) * size
    foot, y = wall.foot(x, 0.7), rng.uniform(0.5, 0.68)
    tone = shade(CREAM if rng.random() < 0.6 else CABINET, rng.uniform(0.82, 1.08))
    wall.bar(x, y, foot + 0.02, width + 0.24, deep + 0.3, 0.16, CONCRETE)
    wall.bar(x, y, foot + 0.12 + tall / 2, width, deep, tall, tone)
    wall.bar(x - 0.12 * size, y + deep / 2 + 0.006, foot + 0.13 + tall / 2, 0.58 * size, 0.012, tall * 0.72, GRILLE)
    for z in np.linspace(0.25, 0.75, 3):
        wall.bar(x - 0.12 * size, y + deep / 2 + 0.018, foot + 0.12 + tall * z, 0.6 * size, 0.016, 0.02, tone)
    rise = rng.uniform(1.6, max(1.8, min(3.4, wall.height - 0.8)))
    side = x + (width / 2 + 0.07) * (1 if rng.random() < 0.5 else -1)
    wall.bar(side, 0.05, foot + 0.3 + rise / 2, 0.09, 0.07, rise, CREAM)
    wall.bar(side, y / 2, foot + 0.34, 0.07, y, 0.07, DARK)


def cabinet(wall, x):
    rng = wall.rng
    foot = wall.foot(x, 0.2)
    tone = shade(GALVANISED, rng.uniform(0.8, 1.12))
    low, tall, wide = rng.uniform(0.7, 1.0), rng.uniform(0.7, 1.15), rng.uniform(0.5, 0.8)
    wall.bar(x, 0.13, foot + low + tall / 2, wide, 0.24, tall, tone)
    wall.bar(x + wide * 0.36, 0.262, foot + low + tall * 0.52, 0.035, 0.02, 0.16, DARK)
    small = x + (wide / 2 + 0.24) * (1 if rng.random() < 0.5 else -1)
    wall.bar(small, 0.09, foot + low + tall * 0.6, 0.28, 0.16, 0.36, shade(tone, 0.9))
    top = min(wall.height - 0.25, rng.uniform(2.6, 4.4))
    for at, start in ((x - wide * 0.2, foot + low + tall), (small, foot + low + tall * 0.8)):
        wall.bar(at, 0.045, (start + top) / 2, 0.05, 0.05, top - start, GALVANISED)
    wall.bar(x, 0.045, foot + low / 2, 0.06, 0.06, low, GALVANISED)


def louvre(wall, x, z, width, tall):
    tone = shade(GALVANISED, wall.rng.uniform(0.75, 1.05))
    wall.bar(x, 0.03, z, width + 0.12, 0.07, tall + 0.12, tone)
    wall.bar(x, 0.07, z, width, 0.02, tall, DARK)
    count = max(3, int(tall / 0.2))
    for k in range(count):
        wall.bar(x, 0.09, z - tall / 2 + (k + 0.5) * tall / count, width, 0.045, 0.05, tone)


def door(wall, x, tone=DOOR):
    rng = wall.rng
    foot = wall.foot(x, 0.6)
    step = -foot
    colour = shade(tone, rng.uniform(0.8, 1.1))
    wall.bar(x, 0.03, 1.06, 1.14, 0.1, 2.16, shade(colour, 0.7))
    wall.bar(x, 0.07, 1.04, 0.95, 0.06, 2.06, colour)
    wall.bar(x + 0.36, 0.13, 1.0, 0.05, 0.07, 0.16, GALVANISED)
    wall.bar(x, 0.105, 0.14, 0.88, 0.012, 0.24, GALVANISED)
    wall.bar(x, 0.2, 2.5, 0.34, 0.28, 0.16, DARK)
    wall.bar(x, 0.23, 2.41, 0.26, 0.2, 0.03, LAMP)
    for k in range(max(1, math.ceil(step / 0.19))):
        wall.bar(x, 0.45 + 0.28 * k, -0.02 - 0.19 * k - 0.1, 1.5, 0.95, 0.2, CONCRETE)


def dumpster(wall, x):
    rng = wall.rng
    y = rng.uniform(1.15, 1.45)
    foot = wall.foot(x, y)
    colour = shade(BIN_GREEN if rng.random() < 0.6 else BIN_BROWN, rng.uniform(0.75, 1.15))
    wall.bar(x, y, foot + 0.68, 1.75, 1.1, 1.1, colour)
    wall.bar(x - 0.45, y - 0.04, foot + 1.27, 0.84, 1.16, 0.06, DARK)
    if rng.random() < 0.6:
        wall.bar(x + 0.45, y - 0.04, foot + 1.27, 0.84, 1.16, 0.06, DARK)
    for side in (-1, 1):
        wall.bar(x + side * 0.93, y, foot + 0.85, 0.1, 0.7, 0.12, shade(colour, 0.8))
        wall.bar(x + side * 0.75, y + 0.35, foot + 0.07, 0.1, 0.16, 0.16, DARK)
        wall.bar(x + side * 0.75, y - 0.35, foot + 0.07, 0.1, 0.16, 0.16, DARK)


def pallets(wall, x):
    rng = wall.rng
    y = rng.uniform(0.75, 1.0)
    foot = wall.foot(x, y)
    for k in range(int(rng.integers(2, 7))):
        dx, dy = rng.uniform(-0.05, 0.05, 2)
        tone = shade(PALLET, rng.uniform(0.7, 1.15))
        z = foot + 0.145 * k
        wall.bar(x + dx, y + dy, z + 0.12, 1.2, 1.0, 0.03, tone)
        for side in (-0.55, 0.55):
            wall.bar(x + dx + side, y + dy, z + 0.055, 0.09, 1.0, 0.1, shade(tone, 0.8))


def bollards(wall, x, half):
    for side in (-1, 1):
        at, y = x + side * (half + 0.25), wall.rng.uniform(0.85, 1.0)
        foot = wall.foot(at, y)
        lean = wall.face.right * wall.rng.uniform(-0.05, 0.05) + wall.face.out * wall.rng.uniform(-0.04, 0.06)
        base = wall.face.at(at, y, foot - 0.2)
        wall.paint.tube([base, base + UP * 1.2 + lean], 0.075, shade(YELLOW, wall.rng.uniform(0.75, 1.1)), 7, caps=True)


def conduit(wall, z):
    rng = wall.rng
    a = -wall.width / 2 + rng.uniform(0.3, wall.width * 0.25)
    b = wall.width / 2 - rng.uniform(0.3, wall.width * 0.35)
    if b - a < 2.0:
        return
    wall.bar((a + b) / 2, 0.04, z, b - a, 0.045, 0.045, GALVANISED)
    for x in np.arange(a, b, 6.2):
        wall.bar(x, 0.035, z, 0.05, 0.07, 0.09, GALVANISED)
    x = rng.uniform(a, b)
    wall.bar(x, 0.06, z, 0.2, 0.12, 0.2, GALVANISED)
    wall.bar(b, 0.04, z - 0.45, 0.045, 0.045, 0.9, GALVANISED)
    wall.bar(b, 0.12, z - 0.98, 0.3, 0.22, 0.17, DARK)


KITS = {
    "hall": ((condenser, 0.75, 2), (cabinet, 0.8, 1), (dumpster, 1.1, 1), (pallets, 0.8, 2), (door, 0.9, 1)),
    "shed": ((cabinet, 0.8, 1), (pallets, 0.8, 1), (dumpster, 1.1, 1), (door, 0.9, 1)),
    "box": ((condenser, 0.75, 2), (cabinet, 0.8, 1), (door, 0.9, 1)),
}


def furnish(wall, kit, chance=0.62):
    for build, half, most in KITS[kit]:
        for _ in range(most):
            if wall.rng.random() > chance:
                continue
            x = wall.spot(half)
            if x is not None:
                build(wall, x)


def corner_pipes(wall, top, tone, every=17.0):
    count = max(1, round(wall.width / every))
    for k in range(count + 1):
        if wall.rng.random() < 0.16 and 0 < k < count:
            continue
        x = -wall.width / 2 + EDGE + k * (wall.width - 2 * EDGE) / count
        x += wall.rng.uniform(-0.25, 0.25) if 0 < k < count else 0.0
        if wall.free(x, 0.16):
            downpipe(wall, x, top, tone)


def rooftop(paint, centre, along, across, reach, rng, count, clear=lambda spot: True):
    for _ in range(count):
        a, b = rng.uniform(-1, 1, 2)
        spot = centre + along * a * reach[0] + across * b * reach[1]
        if not clear(spot):
            continue
        turn = rng.uniform(-0.05, 0.05)
        u = along * math.cos(turn) + across * math.sin(turn)
        v = np.cross(UP, u)
        kind = rng.random()
        if kind < 0.55:
            wide, tall = rng.uniform(0.38, 0.55), rng.uniform(0.36, 0.55)
            tone = shade(CABINET if rng.random() < 0.7 else CREAM, rng.uniform(0.85, 1.12))
            paint.box(spot + UP * 0.06, u * (wide + 0.1), v * (wide + 0.1), UP * 0.08, CONCRETE)
            paint.box(spot + UP * (0.14 + tall), u * wide, v * wide, UP * tall, tone)
            paint.box(spot + UP * (0.16 + 2 * tall), u * wide * 0.72, v * wide * 0.72, UP * 0.02, DARK)
            for side in (-1, 1):
                for z in (0.55, 1.35):
                    strip(paint, spot + v * side * (wide + 0.012) + UP * (0.14 + tall * z), u * -side * wide * 0.85, UP * 0.05, GRILLE)
            paint.beam(spot + u * wide + UP * 0.2, spot + u * (wide + rng.uniform(0.8, 2.6)) + v * rng.uniform(-0.3, 0.3) + UP * 0.1, 0.06, DARK)
        elif kind < 0.85:
            tall = rng.uniform(0.35, 0.95)
            paint.tube([spot, spot + UP * tall], rng.uniform(0.07, 0.17), shade(GALVANISED, rng.uniform(0.8, 1.1)), 7)
            paint.tube([spot + UP * tall, spot + UP * (tall + 0.12)], [0.24, 0.05], GALVANISED, 7)
        else:
            paint.box(spot + UP * 0.18, u * rng.uniform(0.5, 0.9), v * rng.uniform(0.5, 0.8), UP * 0.2, shade(CREAM, rng.uniform(0.9, 1.1)))
