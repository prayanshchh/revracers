import numpy as np

from landmark_mesh import UP, Part, shade, srgb
from landmark_services import fixed

ALLOY = srgb("#9ca9ae")
IVORY = srgb("#f8f4e9")
GRAPHITE = srgb("#26303e")
RUBY = srgb("#ce1f35")
WOOD = srgb("#ba8049")
GLASS = srgb("#3e5769")
GOLD = srgb("#e8b85b")
WARM = srgb("#ffe3ab")


class Face:
    def __init__(self, parts, name, centre, right, out):
        self.centre = centre
        self.right = right
        self.out = out
        self.wall = parts(name, "paint")
        self.glass = parts(name, "glass")
        self.light = parts(name, "lamp")

    def at(self, x, y, z):
        return self.centre + self.right * x + self.out * y + UP * z

    def bar(self, x, y, z, width, depth, height, colour, part=None):
        (part or self.wall).box(self.at(x, y, z), self.right * (width / 2), -self.out * (depth / 2),
                               UP * (height / 2), colour, open_bottom=False)

    def lettering(self, write, text, x, y, z, height, colour=IVORY, font="barlow"):
        start = self.at(x, y, z)
        width = write(Part(), text, font, height, start, self.right, UP, self.out, colour)
        write(self.wall, text, font, height, start - self.right * (width / 2), self.right, UP, self.out, colour)

    def panes(self, width, low, high, step, depth=0.13, colour=ALLOY):
        mid = 0.5 * (low + high)
        self.bar(0, depth, mid, width, 0.06, high - low, GLASS, self.glass)
        for x in np.linspace(-width / 2, width / 2, max(2, round(width / step) + 1)):
            self.bar(x, depth + 0.055, mid, 0.09, 0.15, high - low, colour)
        for z in (low, high - 0.5, high):
            self.bar(0, depth + 0.06, z, width, 0.14, 0.075, colour)


def shutter(face, width, height, style, trim, rng):
    slack = max(0.0, width / 2 - 3.4)
    x = rng.uniform(-0.55, 0.55) * slack
    top = min(height - 0.5, 4.1) - rng.choice([0.0, 0.0, 0.35, 0.7])
    face.bar(x, 0.19, top / 2, 4.45, 0.16, top, GRAPHITE)
    raised = rng.uniform(0.7, top - 1.0) if rng.random() < 0.28 else 0.2
    slats = WOOD if style == "timber" else shade(ALLOY, rng.uniform(0.78, 1.06))
    for z in np.arange(raised, top - 0.1, 0.32):
        fixed(face.wall, face, x, 0.285, z, (4.1, 0.05, 0.29), slats)
    face.bar(x, 0.48, top + 0.13, 4.9, 1.04, 0.2, trim)
    return [(x, 2.6)]


def storefront(face, width, height, style, trim, write):
    rng = np.random.default_rng(int(abs(face.centre[0] * 131 + face.centre[1] * 37)))
    media = style == "media"
    dining = style == "dining"
    fascia = GRAPHITE if media or dining else trim
    reach = 1.94 if dining else 1.15
    if dining:
        face.panes(width - 1.2, 0.22, 5.35, 2.25, colour=WOOD)
        for x in np.linspace(-width / 2 + 0.5, width / 2 - 0.5, int(width / 4.6) + 1):
            face.bar(x, 0.48, 2.88, 0.27, 1.0, 5.76, WOOD)
            face.wall.beam(face.at(x, 0.87, 4.3), face.at(x, 2.16, 5.52), 0.14, GRAPHITE)
        face.bar(0, 1.09, 5.57, width, 2.24, 0.24, WOOD)
        face.bar(0, 0.21, 6.37, width, 0.52, 1.28, fascia)
        face.bar(0, 0.53, 6.97, width, 0.15, 0.14, GOLD)
        for x in ([-width / 4, width / 4] if width > 45 else [0]):
            face.lettering(write, "TURN 20   /   TERRACE", x, 0.52, 5.96, 0.79, IVORY)
        for x in np.arange(-width / 2 + 2, width / 2 - 1, 4.6):
            face.bar(x, 1.14, 5.4, 2.05, 0.09, 0.11, WARM, face.light)
        return [(0.0, width / 2)]
    if style in ("hall", "shed", "timber"):
        for x in np.linspace(-width / 2 + 0.32, width / 2 - 0.32, int(width / 3) + 2):
            face.bar(x, 0.06, height / 2, 0.15, 0.17, height, trim)
        if style != "timber" and width < 26 and rng.random() < 0.4:
            return []
        return shutter(face, width, height, style, trim, rng)
    for z in np.arange(0, height - 2.5, 3.6):
        face.bar(0, 0.12, z + 1.28, width - 1.18, 0.28, 0.14, ALLOY)
        face.bar(0, 0.26, z + 2.79, width - 1.1, 0.62, 0.18, fascia)
        for x in np.linspace(-width / 2 + 0.8, width / 2 - 0.8, int(width / 2.6) + 1):
            face.bar(x, 0.095, z + 2, 0.1, 0.21, 1.5, GRAPHITE)
    face.bar(0, 0.28, 1.4, 3.55, 0.2, 2.8, GRAPHITE)
    for x in (-0.81, 0.81):
        face.bar(x, 0.403, 1.31, 1.47, 0.06, 2.36, GLASS, face.glass)
        face.bar(x * 0.22, 0.47, 1.18, 0.05, 0.09, 0.6, ALLOY)
    face.bar(0, reach / 2, 2.94, 5.46, reach, 0.23, fascia)
    face.bar(0, reach - 0.12, 2.8, 3.5, 0.06, 0.09, WARM, face.light)
    if media and width > 17:
        face.bar(0, 0.22, height - 0.17, width, 0.5, 1.66, GRAPHITE)
        face.bar(0, 0.46, height - 0.91, width, 0.12, 0.17, RUBY)
        face.lettering(write, "MEDIA CENTRE", 0, 0.53, height - 0.61, 0.92)
        for x in [-width / 2 + 0.36, width / 2 - 0.36]:
            face.bar(x, 0.28, height / 2, 0.52, 0.64, height + 0.7, RUBY)
    elif style == "medical":
        if width > 13.5:
            face.bar(0, 0.7, 3.41, 9.61, 0.37, 0.91, RUBY)
            face.lettering(write, "MEDICAL CENTRE", 0, 0.93, 3.12, 0.56)
        for w, h in ((1.55, 0.44), (0.44, 1.55)):
            face.bar(-width / 2 + 1.8, 0.66, 3.22, w, 0.12, h, RUBY)
    elif style in ("station", "concession", "pavilion"):
        face.bar(0, 0.55, height - 0.12, width, 1.22, 0.44, fascia)
        for x in (-width / 2 + 0.38, width / 2 - 0.38):
            face.bar(x, 0.85, height / 2, 0.22, 0.22, height, fascia)
    return [(0.0, 3.0)]


def elevations(parts, ring, floor, height, style, trim, write):
    if sum(a[0] * b[1] - a[1] * b[0] for a, b in zip(ring, ring[1:] + ring[:1])) < 0:
        ring = ring[::-1]
    fronts = []
    for a, b in zip(ring, ring[1:] + ring[:1]):
        start, end = np.array([*a, floor]), np.array([*b, floor])
        length = np.linalg.norm(end - start)
        if length < 6.0:
            continue
        right = (end - start) / length
        face = Face(parts, "buildings", (start + end) / 2, right, np.cross(right, UP))
        fronts.append((face, length, storefront(face, length, height, style, trim, write)))
    return fronts


def paddock(parts, site):
    line = site.line
    start = -4.0
    along = line.direction(start)
    left = np.cross(UP, along)
    face = Face(parts, "pit", line.at(start - 0.08, 41.1, 0, True), -left, -along)
    face.bar(0, 0.0, 9.94, 24.2, 0.54, 8.32, IVORY)
    for z in (6.7, 10.4):
        face.panes(22.6, z, z + 2.77, 1.84, 0.34, GRAPHITE)
        face.bar(0, 0.78, z + 2.94, 24.8, 1.8, 0.3, IVORY)
    face.bar(0, 0.2, 14.44, 24.2, 0.69, 1.77, GRAPHITE)
    face.lettering(site.write, "AUSTIN   /   PADDOCK CLUB", 0, 0.58, 13.92, 1.02)
    face.bar(0, 0.51, 15.27, 24.2, 0.13, 0.19, RUBY)
    for i in range(52):
        s = start + 7 * i
        d = line.direction(s)
        back = np.cross(UP, d)
        reach = min(7.0, 358 - s)
        centre = s + reach / 2
        for z, offset, h in ((7.2, 27.84, 0.73), (10.7, 27.84, 0.79), (14.3, 26.6, 0.98)):
            p = line.at(centre, offset, z, True)
            face.wall.box(p - UP * h / 2, d * reach / 2, back * 0.12, UP * h / 2, IVORY, False)
            face.wall.box(p - UP * (h - 0.07) - back * 0.14, d * reach / 2, back * 0.055, UP * 0.052, ALLOY)
            if z < 14:
                face.wall.beam(p + UP * 1.06 - d * reach / 2, p + UP * 1.06 + d * reach / 2, 0.075, GRAPHITE)
                for k in (-0.48, 0, 0.48):
                    base = p + d * k * reach
                    face.wall.beam(base, base + UP * 1.06, 0.066, ALLOY)
            face.light.box(p + back * 0.22 - UP * h, d * reach * 0.24, back * 0.08, UP * 0.04, WARM, False)
        if i % 4 == 0:
            p = line.at(s + 0.16, 27.78, 10.31, True)
            face.wall.box(p, d * 0.19, back * 0.22, UP * 3.15, IVORY)
            face.wall.box(p - back * 0.24, d * 0.066, back * 0.045, UP * 3.1, RUBY)
    for i in range(12):
        s = 334.5 + i * 1.92
        if s < 355.5:
            face.wall.beam(line.at(s, 30.08, 15.85, True), line.at(s, 30.08, 18.6, True), 0.1, ALLOY)
    for lateral in np.arange(38.4, 54.2, 2.2):
        face.wall.beam(line.at(362.6, lateral, 0.1, True), line.at(362.6, lateral, 13.9, True), 0.12, ALLOY)


def grandstand(parts, site):
    from landmark_grandstand import BAYS, SPAN, section, fabric_height

    line = site.line
    width = (SPAN[1] - SPAN[0]) / BAYS
    white = parts("grandstand", "paint")
    for k in range(BAYS):
        middle = SPAN[0] + (k + 0.5) * width
        edge = line.direction(middle)
        outside = np.cross(UP, edge)
        balcony = Face(parts, "grandstand", line.at(middle, -46.72), -edge, outside)
        balcony.bar(0, 0, 17.49, width, 0.47, 1.08, RUBY)
        balcony.bar(0, 0.19, 16.94, width, 0.18, 0.13, GRAPHITE)
        balcony.bar(0, 0, 18.04, width, 0.53, 0.1, IVORY)
        for x in np.linspace(-width / 2 + 0.3, width / 2 - 0.3, 7):
            balcony.bar(x, -0.31, 18.74, 0.12, 0.72, 1.39, ALLOY)
        balcony.bar(0, -0.06, 19.47, width, 0.5, 0.13, IVORY)
        if k % 3 == 1:
            balcony.lettering(site.write, "AUSTIN", 0, 0.26, 17.17, 0.64)
        for j in (-1, 1):
            foot = line.at(middle + j * width * 0.5, -47.4, 19.65)
            ridge = line.at(middle + j * width * 0.5, -29.5, 23.08)
            low = line.at(middle, -30.2, fabric_height(0.5, 0.88) - 0.4)
            white.rod(foot, low, 0.095, IVORY, 5)
            white.rod(low, ridge, 0.105, IVORY, 5)
            white.rod(ridge, foot, 0.085, ALLOY, 5)
        for v in (0.31, 0.61, 0.86):
            seam = [line.at(middle + width * (u - 0.5), section(v)[0], fabric_height(u, v) - 0.08)
                    for u in np.linspace(0, 1, 9)]
            white.tube(seam, 0.056, ALLOY, 4)
    for s, sign in ((SPAN[0] + 3, -1), (SPAN[1] - 5.4, 1)):
        d = line.direction(s) * sign
        face = Face(parts, "grandstand", line.at(s, -53.85), np.cross(UP, d), d)
        face.bar(0, 0.08, 9.92, 12.7, 0.22, 19.8, IVORY)
        face.bar(0, 0.22, 13.65, 10.3, 0.25, 6.9, GRAPHITE)
        face.bar(0, 0.32, 10.18, 10.3, 0.12, 0.28, RUBY)
        face.lettering(site.write, "AUSTIN", 0, 0.4, 13.81, 1.24)
        face.lettering(site.write, "CIRCUIT", 0, 0.4, 11.69, 1.18, RUBY, "montserrat")
        for j in (-1, 1):
            face.bar(j * 5.9, 0.18, 10, 0.24, 0.26, 20, ALLOY)
        for j in range(8):
            face.bar(0, 0.22, 4.0 + 0.38 * j, 8.3, 0.22, 0.2, ALLOY)
        for height in np.arange(0, 18, 4):
            for x in (-5.8, 5.8):
                white.beam(face.at(x, 0.5, height), face.at(x, 0.5, height + 4), 0.25, IVORY)
            white.beam(face.at(-5.8, 0.5, height), face.at(5.8, 0.5, height), 0.24, IVORY)
    for s in np.arange(4, 192, 8):
        base = line.at(s, -69.9, 0)
        along = line.direction(s)
        out = np.cross(along, UP)
        pier = Face(parts, "grandstand", base, along, out)
        pier.bar(0, 0.35, 4.55, 0.33, 1, 9.25, IVORY)
        pier.bar(0, 0.57, 7.15, 8.02, 1.52, 0.4, RUBY)
        pier.wall.beam(pier.at(0, 0.75, 8.82), pier.at(0, -10.45, 20.1), 0.21, ALLOY)


def build(parts, site):
    grandstand(parts, site)
    paddock(parts, site)
