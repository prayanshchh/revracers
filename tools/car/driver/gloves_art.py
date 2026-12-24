import numpy as np
from glove import BACK_DENSITY, BAND, CUFF, LINING, STRIP, TAB
from human import smoothstep, unit
from PIL import Image, ImageFilter
from paint import BLACK, WHITE, Canvas, against, band, brands, emblem, glance, label, stripe, tone, under, words

MM = 1000.0


class Glove(Canvas):
    def __init__(self, guide, flip):
        inside, p, _, x, masks, hand, posed = guide
        super().__init__(inside, len(p), BACK_DENSITY / MM)
        self.flip = flip
        self.masks = masks
        q = p - hand.wrist
        thumb = -unit(hand.head["finger5-1.L"] - hand.head["finger2-1.L"])
        up = q @ hand.ahead * MM
        across = q @ thumb * MM
        aside = unit(np.cross(hand.back, hand.dorsal))
        around = x["angle"] * 31 * np.sign(aside @ thumb)
        sleeve = smoothstep(-6, -16, up)
        self.r = (across * (1 - sleeve) + around * sleeve) * flip
        self.u = np.where(up > -10, up, np.minimum(up, -x["s"] * MM))
        self.across = across
        self.finger = x["finger"]
        self.tip = x["joint"] * MM
        self.aside = x["across"] * MM * np.sign(unit(np.cross(hand.outward("finger3-2.L"), hand.way["finger3-2.L"])) @ thumb) * flip
        self.fingers = smoothstep(0.45, 0.55, x["held"])
        self.back = smoothstep(-0.05, 0.05, x["side"])
        self.palm = 1 - self.back
        self.seam = x["seam"] * MM
        self.knuckle = x["knuckle"] * MM
        self.s = x["s"] * MM
        self.cuff = smoothstep(BAND * MM + 9.3, BAND * MM + 9.7, self.s)
        self.elastic = masks["elastic"]
        self.stretch = np.maximum(masks["knuckle"], masks["band"])
        self.body = self.back * (1 - self.cuff)
        self.hem = CUFF * MM - self.s
        base = (self.finger == 1) & (self.back > 0.5) & (np.abs(self.tip + 18) < 8)
        self.near_x, self.near_y, seen = glance(posed, base)
        self.near_x = self.near_x * flip
        self.near = seen * self.body
        wrist = (np.abs(self.s - 45) < 6) & (seen > 0.5)
        self.cuff_x, self.cuff_y, seen = glance(posed, wrist)
        self.cuff_x = self.cuff_x * flip
        self.near_cuff = seen * self.cuff

    def show(self, mask, centre, long, colour, angle=24, edge=None):
        spot = (centre[0] * self.flip, centre[1])
        if edge is not None:
            self.stamp(swell(mask), self.near_x, self.near_y, spot, long * 1.08, edge, angle * self.flip, self.near)
        self.stamp(mask, self.near_x, self.near_y, spot, long, colour, angle * self.flip, self.near)

    def cross(self, mask, centre, long, colour, angle=-27):
        self.stamp(mask, self.cuff_x, self.cuff_y, (centre[0] * self.flip, centre[1]), long, colour, angle * self.flip, self.near_cuff)

    def slant(self, centre, angle):
        turn = np.radians(angle)
        x, y = self.near_x * self.flip - centre[0], self.near_y - centre[1]
        return x * np.cos(turn) + y * np.sin(turn), y * np.cos(turn) - x * np.sin(turn)

    def digit(self, *which):
        return np.isin(self.finger, which) * self.fingers

    def basics(self, back, palm, cuff, stretch, grip, piping, elastic=None):
        self.fill(np.ones(len(self.r)), back)
        self.fill(self.palm, palm)
        self.fill(self.cuff, cuff)
        self.parts = dict(stretch=stretch, grip=grip, piping=piping, elastic=tone(cuff, 0.8) if elastic is None else elastic)

    def finish(self, text):
        self.fill(self.stretch, self.parts["stretch"])
        self.fill(self.masks["silicone"], self.parts["grip"])
        self.fill(self.elastic, self.parts["elastic"])
        for shift in (-6.2, 0, 6.2):
            self.fill(stripe(self.s, BAND * MM + shift, 3.4, 0.4), tone(self.parts["elastic"], 1.3), 0.35)
        self.fill(band(self.hem, -2, 9.4), self.parts["piping"])
        self.fill(stripe(self.hem, 9.6, 0.9), BLACK, 0.5)
        inner = self.palm * self.cuff
        self.patch(label((620, 400), ["REVRACERS", text, "TYPE GR-26  SIZE 10", "FIREPROOF KNIT  40 C"]), self.r - self.flip * 97.0 * np.sign(self.r * self.flip), self.s * -1, (0, -52), 34, 0, inner)
        self.rgb *= (1 - 0.22 * np.exp(-((self.seam / 1.6) ** 2)))[:, None]
        worn = self.digit(1, 2, 3, 4, 5) * smoothstep(12, 40, self.tip)
        self.fill(worn * self.palm, tone((58, 52, 46)), 0.30)
        self.fill(worn * self.back, tone((58, 52, 46)), 0.08)
        self.mottle(0.022, 3 + int(self.flip > 0), 90)

    def sheet(self):
        out = self.image(self.parts["piping"])
        rng = np.random.default_rng(12)
        x, y, w, h = STRIP
        edge = self.parts["piping"]
        run = np.arange(w) / w * 180
        thread = (np.abs((run / 2.6) % 1 - 0.5) < 0.32)[None, :, None]
        base = np.tile(tone(edge), (h, w, 1)) * (0.94 + 0.10 * rng.random((h, w, 1)))
        for row in (int(h * 0.23), int(h * 0.77)):
            base[row - 1 : row + 2] = np.where(thread, tone(against(tone(edge)), 0.8), base[row - 1 : row + 2])
        out[y : y + h, x : x + w] = np.clip(base, 0, 255)
        x, y, w, h = LINING
        out[y : y + h, x : x + w] = tone(self.parts["elastic"], 0.55)
        out[y : y + int(h * 0.42), x : x + w] = tone(self.parts["piping"], 0.96)
        x, y, w, h = TAB
        out[y : y + h, x : x + w] = tone(edge)
        out[y + 4 : y + 9, x : x + w] = out[y + 58 : y + 63, x : x + w] = tone(against(tone(edge)), 0.85)
        return np.clip(out, 0, 255)


def swell(mask):
    wide = int(mask.shape[0] * 0.04)
    grown = np.pad(mask, wide)
    return np.asarray(Image.fromarray(np.round(grown * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(2 * wide + 1)), np.float32) / 255


def velza(g, t):
    g.basics(tone(t.primary, 1.03), BLACK, t.deep, tone(t.primary, 0.75), tone(t.accent, 0.9), t.accent)
    slash = g.u - 0.55 * g.across
    g.fill(band(slash, 22, 52) * g.body, WHITE)
    g.fill(stripe(slash, 19.4, 2.2) * g.body, t.accent)
    g.fill(stripe(slash, 54.6, 2.2) * g.body, t.accent)
    g.fill(g.digit(2, 3) * g.back * band(g.tip, 17, 24), WHITE)
    g.fill(g.digit(1) * g.back * band(g.tip, -12, 40), t.deep)
    g.stamp(words(t.name, 900, 0.2), g.r, g.u, (-1 * g.flip, 36), 58, t.primary, 29 * g.flip, g.body)
    g.stamp(words(t.title), g.r, g.u, (0, 70 - 8), 44, WHITE, 0, g.body * band(slash, 57, 200))
    g.stamp(words("REVRACERS", 850, 0.1), g.r, g.s * -1, (-18 * g.flip, -56), 66, WHITE, 0, g.cuff)
    for k in range(3):
        g.fill(stripe(g.s, 34 + k * 3.4, 1.7) * g.cuff, t.accent if k == 1 else WHITE)
    g.show(words(t.number, 900, 0.2), (-35, -5), 20, WHITE, 6, t.accent)
    g.show(words(t.name, 900, 0.2), (24, 8), 26, t.accent, 17)
    g.cross(words(t.name, 900, 0.2), (-3, -12), 38, WHITE)


def meridian(g, t):
    g.basics(BLACK, tone((36, 37, 40)), BLACK, tone((58, 60, 66)), t.bright, t.bright)
    g.fill(g.digit(2, 3) * g.back, t.bright)
    centre = np.hypot(g.across - 34, g.u + 6)
    for k in range(9):
        g.fill(stripe(centre, 30 + k * 7.2, 3.6 - k * 0.32) * g.body, t.bright)
    g.fill(under(26.5, centre) * g.body, t.accent)
    g.fill(g.digit(1) * g.back * band(g.tip, 6, 60), t.accent)
    g.stamp(words(t.name, 900, 0), g.r, g.u, (-4 * g.flip, 42), 74, BLACK, 0, g.body, 1.0)
    plate = np.abs(g.u - 42) < 8.4
    g.fill(plate * (np.abs(g.across + 2) < 38) * g.body, BLACK)
    g.stamp(words(t.name, 900, 0), g.r, g.u, (2 * -g.flip, 42), 68, WHITE, 0, g.body)
    g.fill(band(g.s, 30, 66) * g.cuff * (0.5 + 0.5 * np.sign(np.sin((g.r + g.s * 0.8) / 4.2))), t.bright)
    g.fill(band(g.s, 42, 58) * g.cuff * (np.abs(g.r) < 32), BLACK)
    g.stamp(words(t.partner), g.r, g.s * -1, (-18 * g.flip, -50), 54, WHITE, 0, g.cuff)
    x, y = g.slant((-36, -6), 0)
    disc = np.hypot(x, y)
    g.fill(under(15.5, disc) * g.near, BLACK)
    g.fill(under(14.2, disc) * g.near, t.bright)
    g.show(words(t.number, 900, 0), (-36, -6), 21, BLACK, 0)
    g.cross(words(t.name, 900, 0), (-3, -7), 40, WHITE)


def corvus(g, t):
    g.basics(BLACK, tone((30, 32, 36)), BLACK, tone((52, 56, 62)), t.bright, t.bright)
    for k in range(7):
        line = g.u - 6 - k * 11 + 1.15 * np.abs(g.across - 4) * 0.62
        shade = tone(t.secondary, 1.15 - 0.10 * k) if k % 2 else tone(t.bright, 1.0 - 0.07 * k)
        g.fill(band(line, 0, 5.6 - 0.45 * k) * g.body * (np.abs(g.across - 4) > 3 + k), shade)
    g.fill(g.digit(2, 3, 4, 5) * g.back * band(g.tip, 18, 21.5), t.bright)
    g.fill(g.digit(1) * g.back * band(g.tip, -14, -10.5), t.bright)
    g.stamp(emblem(t.team), g.r, g.tip, (0, 12), 9, t.bright, 0, g.digit(1) * g.back)
    g.stamp(words(t.name, 700, 0.0), g.r, g.s * -1, (-18 * g.flip, -45), 70, tone(t.secondary, 1.5), 0, g.cuff)
    g.stamp(words(t.title), g.r, g.s * -1, (-18 * g.flip, -61), 44, t.bright, 0, g.cuff)
    g.stamp(words("REVRACERS", 850, 0.1), g.r, g.u, (6 * g.flip, 25), 52, WHITE, 90 * g.flip, g.body)
    x, y = g.slant((-34, -4), 27)
    g.fill((np.abs(x) < 24) * (np.abs(y) < 7) * g.near, tone((18, 19, 23)))
    g.fill((np.abs(x) < 24) * stripe(np.abs(y), 7, 1.0) * g.near, t.bright)
    g.show(words(t.number, 500, 0), (-45, -9.6), 13, WHITE, 27)
    g.show(words(t.name, 700, 0), (-27, -0.4), 24, t.bright, 27)
    g.cross(words(t.name, 700, 0), (-3, -9), 38, tone(t.secondary, 1.5))
    g.cross(words(t.title), (-4, -19), 28, t.bright)


def halden(g, t):
    g.basics(tone(t.primary, 1.45), BLACK, tone(t.primary, 1.2), tone(t.primary, 0.8), t.bright, t.bright)
    red = tone(t.secondary, 1.18)
    g.fill(under(0, -(g.across - 6 - g.u * 0.10)) * g.body, red)
    g.fill(stripe(g.across - 6 - g.u * 0.10, 0, 3.0) * g.body, t.bright)
    g.fill(g.digit(1, 2) * g.back, red)
    for k in range(3):
        g.fill(band(g.s - np.abs(g.r) * 0.55, 30 + k * 12, 36 + k * 12) * g.cuff, t.bright if k == 1 else red)
    g.stamp(words(t.name, 900, 0.0), g.r, g.u, (-17 * g.flip, 32), 62, WHITE, 90 * g.flip, g.body)
    g.stamp(emblem(t.team), g.r, g.u, (24 * g.flip, 46), 17, t.bright, 0, g.body)
    g.show(words(t.supplier), (24, 8), 26, WHITE, 17)
    g.show(words(t.number, 900, 0.0), (-37, -6), 30, t.bright, 24, BLACK)
    g.cross(words(t.name, 900, 0.0), (-3, -13), 39, WHITE)


def sylvan(g, t):
    lime = tone(t.bright)
    g.basics(tone(t.primary, 1.35), tone((22, 40, 34)), tone(t.primary, 1.1), tone(t.deep, 1.3), lime, lime)
    wedge = 27 - g.u * 0.33 - np.abs(g.across + 4)
    g.fill(under(0, -wedge) * g.body, lime)
    for k in range(10):
        vein = g.u - 4 - k * 9 - np.abs(g.across + 4) * 0.9
        g.fill(stripe(vein, 0, 1.5) * g.body * under(0, -wedge), tone(t.primary, 1.2))
        g.fill(stripe(vein, 0, 1.2) * g.body * under(0, wedge), tone(t.primary, 1.9))
    g.fill(stripe(g.across + 4, 0, 1.8) * g.body * under(0, -wedge), tone(t.primary, 1.2))
    g.fill(g.digit(3) * g.back, lime)
    g.fill(band(g.s, 33, 58) * g.cuff, tone(t.accent))
    g.stamp(words(t.name, 850, 0.0), g.r, g.s * -1, (-18 * g.flip, -45.5), 64, tone(t.primary, 1.0), 0, g.cuff)
    g.show(words(t.partner), (24, 8), 25, WHITE, 17)
    g.stamp(words("REVRACERS", 850, 0.1), g.r, g.u, (28 * g.flip, 34), 46, WHITE, 90 * g.flip, g.body)
    x, y = g.slant((-36, -5), 24)
    leaf = np.maximum(np.hypot(x, y + 14), np.hypot(x, y - 14))
    g.fill(under(27, leaf) * g.near, tone(t.accent))
    g.fill(under(25.6, leaf) * g.near, tone(t.primary, 0.9))
    g.show(words(t.number, 850, 0.0), (-36, -5), 17, lime, 24)
    g.cross(words(t.name, 850, 0.0), (-3, -3), 38, tone(t.primary))


def azura(g, t):
    pink = tone(t.secondary, 1.12)
    g.basics(WHITE, tone((40, 60, 96)), t.bright, tone(t.primary, 1.0), WHITE, pink)
    g.fill(g.digit(1, 2, 3, 4, 5) * g.back, t.bright)
    cell = 4.4
    row = np.round(g.u / (cell * 0.866))
    col = g.across / cell + 0.5 * (row % 2)
    dot = np.hypot((col - np.round(col)) * cell, g.u - row * cell * 0.866)
    size = np.clip((g.u - 14) / 62, 0, 1) * 3.0
    g.fill(under(0, dot - size, 0.2) * g.body * (1 - g.fingers), t.bright)
    for k in range(3):
        wave = g.u - 8 - k * 7 - 5 * np.sin(g.across / 11 + k * 0.5)
        g.fill(stripe(wave, 0, 3.6 - k * 0.8) * g.body, pink if k != 1 else t.bright)
    g.stamp(words(t.name, 900, 0.25), g.r, g.u, (0, 41), 66, tone(t.deep), 8 * g.flip, g.body)
    g.fill(band(g.s, 32, 40) * g.cuff, WHITE)
    g.fill(band(g.s, 41.5, 44) * g.cuff, pink)
    g.stamp(words(t.title), g.r, g.s * -1, (-18 * g.flip, -57), 62, WHITE, 0, g.cuff)
    x, y = g.slant((-34, -5), 24)
    g.fill(under(0, np.maximum(np.abs(x) - 22, np.abs(y) - 9)) * g.near, WHITE)
    g.fill(stripe(y + 0.12 * x, -10.5, 2.6) * (np.abs(x) < 24) * g.near, pink)
    g.show(words(t.number, 900, 0.25), (-34, -4), 21, tone(t.deep), 24)
    g.cross(words(t.title), (-4, -16), 40, WHITE)


def orion(g, t):
    g.basics(tone(t.primary, 1.6), BLACK, WHITE, tone(t.primary, 1.0), t.bright, t.bright)
    rng = np.random.default_rng(26)
    stars = np.array([(-26, 14), (-14, 30), (4, 22), (16, 40), (30, 30), (-22, 50), (2, 56), (22, 60)], float)
    for a, b in ((0, 1), (1, 2), (2, 3), (3, 4), (1, 5), (5, 6), (6, 3), (6, 7)):
        d = stars[b] - stars[a]
        k = np.clip(((g.across - stars[a][0]) * d[0] + (g.u - stars[a][1]) * d[1]) / (d @ d), 0, 1)
        away = np.hypot(g.across - stars[a][0] - k * d[0], g.u - stars[a][1] - k * d[1])
        g.fill(under(0.55, away) * g.body, t.bright)
    for q, size in zip(stars, (2.4, 1.8, 3.2, 2.2, 1.8, 2.0, 2.8, 1.8), strict=True):
        g.fill(under(size, np.hypot(g.across - q[0], g.u - q[1])) * g.body, WHITE)
    for q in rng.uniform((-40, 4), (40, 66), (46, 2)):
        g.fill(under(0.55, np.hypot(g.across - q[0], g.u - q[1])) * g.body, tone(t.secondary))
    g.fill(g.digit(1) * g.back * band(g.tip, 4, 60), t.bright)
    g.fill(g.digit(2, 3, 4, 5) * g.back * band(g.tip, 24, 60), WHITE)
    g.stamp(words(t.name, 900, 0.0), g.r, g.s * -1, (-18 * g.flip, -50), 74, tone(t.primary, 1.4), 0, g.cuff)
    g.fill(band(g.s, 63, 66) * g.cuff, t.bright)
    g.stamp(words(t.partner), g.r, g.s * -1, (-18 * g.flip, -29.5), 44, tone(t.primary, 1.4), 0, g.cuff)
    g.show(words(t.number, 900, 0.0), (-38, -7), 30, WHITE, 24)
    x, y = g.slant((-14, 6), 24)
    g.fill(under(1, np.sqrt(np.abs(x) / 9) + np.sqrt(np.abs(y) / 9), 0.05) * g.near, t.bright)
    g.cross(words(t.name, 900, 0.0), (-3, -9), 40, tone(t.primary, 1.4))


def strato(g, t):
    red = tone(t.bright)
    g.basics(WHITE, tone((52, 53, 57)), WHITE, tone((176, 178, 184)), red, red)
    for k, wide in enumerate((13, 9.5, 7, 5, 3.4, 2.2)):
        low = 2 + sum((13, 9.5, 7, 5, 3.4, 2.2)[:k]) + 3.2 * k
        g.fill(band(g.u + g.across * 0.16, low, low + wide) * g.body * (1 - g.fingers), red if k % 2 == 0 else BLACK)
    g.fill(g.digit(1, 2, 3, 4, 5) * g.back * band(g.tip, 20, 60), red)
    g.fill(g.digit(1) * g.back * band(g.tip, -30, -8), BLACK)
    g.stamp(words(t.name, 900, 0.0), g.r, g.s * -1, (-18 * g.flip, -44), 76, BLACK, 0, g.cuff)
    g.stamp(words(t.title), g.r, g.s * -1, (-18 * g.flip, -62), 52, red, 0, g.cuff)
    g.stamp(words("REVRACERS", 850, 0.1), g.r, g.u, (4 * g.flip, 9.6), 58, WHITE, -9 * g.flip, g.body)
    x, y = g.slant((-35, -5), 24)
    g.fill((np.abs(x - 0.3 * y) < 22) * (np.abs(y) < 11) * g.near, WHITE)
    g.fill((np.abs(x - 0.3 * y) < 20.4) * (np.abs(y) < 9.4) * g.near, BLACK)
    g.show(words(t.number, 900, 0.2), (-35, -5), 25, WHITE, 24)
    g.cross(words(t.name, 900, 0.0), (-3, -6), 40, BLACK)
    g.cross(words(t.title), (-4, -18), 34, red)


def novara(g, t):
    indigo = tone(t.primary, 1.35)
    red = tone(t.accent, 1.08)
    g.basics(indigo, tone((34, 34, 48)), indigo, tone(t.deep, 1.1), WHITE, red)
    centre = (8, 62)
    angle = np.arctan2(g.u - centre[1], g.across - centre[0])
    far = np.hypot(g.across - centre[0], g.u - centre[1])
    rays = np.abs(((angle / np.radians(24)) % 1) - 0.5)
    g.fill(under(0.15, rays, 0.4 / np.maximum(far, 6)) * band(far, 16, 78) * g.body * (1 - g.fingers), WHITE)
    g.fill(under(0.05, np.abs(((angle / np.radians(24) + 0.5) % 1) - 0.5), 0.4 / np.maximum(far, 6)) * band(far, 24, 78) * g.body * (1 - g.fingers), red)
    g.fill(under(13, far) * g.body, WHITE)
    g.stamp(emblem(t.team), g.r, g.u, (centre[0] * g.flip, centre[1] - 0.5), 17, indigo, 0, g.body)
    g.fill(g.digit(1, 5) * g.back, WHITE)
    g.fill(band(g.s, 32, 54) * g.cuff, WHITE)
    g.stamp(words(t.name, 900, 0.18), g.r, g.s * -1, (-18 * g.flip, -43), 66, indigo, 0, g.cuff)
    g.stamp(words(t.title), g.r, g.s * -1, (-18 * g.flip, -62.5), 58, WHITE, 0, g.cuff)
    g.show(words(t.supplier), (24, 8), 24, indigo, 17)
    g.show(words(t.number, 900, 0.18), (-37, -6), 32, red, 24, WHITE)
    g.cross(words(t.name, 900, 0.18), (-3, 0), 40, indigo)


def krona(g, t):
    orange = tone(t.bright)
    grey = tone(t.primary, 0.92)
    g.basics(grey, BLACK, orange, tone((40, 42, 46)), orange, BLACK)
    cell = 9.5
    row = np.round(g.u / (cell * 0.866))
    col = g.across / cell + 0.5 * (row % 2)
    dx, dy = (col - np.round(col)) * cell, g.u - row * cell * 0.866
    hexagon = np.maximum(np.abs(dx), np.abs(dx) * 0.5 + np.abs(dy) * 0.866)
    seed = np.abs(np.sin(np.round(col) * 12.9898 + row * 78.233) * 43758.5453) % 1
    shell = under(cell * 0.44, hexagon) * g.body * (1 - g.fingers)
    g.fill(shell, tone((46, 49, 54)))
    g.fill(shell * (seed > 0.80 + g.u * 0.002), orange)
    g.fill(shell * (seed < 0.14), tone((150, 157, 165)))
    g.fill(g.digit(2, 3, 4, 5) * g.back, tone((46, 49, 54)))
    g.fill(g.digit(1) * g.back, orange)
    g.stamp(words(t.name, 900, 0.0), g.r, g.s * -1, (-18 * g.flip, -49), 72, BLACK, 0, g.cuff)
    g.fill((np.abs(g.u - 33) < 7.6) * (np.abs(g.across) < 36) * g.body, BLACK)
    g.stamp(words(t.title), g.r, g.u, (0, 33), 62, WHITE, 0, g.body)
    g.show(words(t.supplier), (24, 8), 24, BLACK, 17)
    x, y = g.slant((-36, -5), 24)
    cell = np.maximum(np.abs(y), np.abs(y) * 0.5 + np.abs(x) * 0.866)
    g.fill(under(14.6, cell) * g.near, orange)
    g.fill(under(13.2, cell) * g.near, BLACK)
    g.show(words(t.number, 900, 0.0), (-36, -5), 19, WHITE, 24)
    g.cross(words(t.name, 900, 0.0), (-3, -9), 40, BLACK)


def ardent(g, t):
    gold = tone(t.bright)
    cream = tone(t.accent)
    g.basics(tone((22, 22, 25)), tone((34, 32, 28)), tone((22, 22, 25)), tone((48, 45, 38)), gold, gold)
    for k in range(13):
        curve = g.across - 40 + k * 5.4 + 0.0045 * (g.u - 20) ** 2
        g.fill(stripe(curve, 0, 0.9 + 0.12 * k) * g.body * (1 - g.fingers), gold)
    g.fill(band(g.u + g.across * 0.1, 26, 47) * g.body * (1 - g.fingers), tone((22, 22, 25)))
    g.stamp(words(t.name, 620, 0.0), g.r, g.u, (0, 36.5), 70, cream, -5.7 * g.flip, g.body)
    g.fill(g.digit(2, 3, 4, 5) * g.back * band(g.tip, 17.5, 19.2), gold)
    g.fill(g.digit(2, 3, 4, 5) * g.back * band(g.tip, 21.5, 22.4), gold)
    g.stamp(emblem(t.team), g.r, g.tip, (0, 0), 8, gold, 0, g.digit(1) * g.back)
    g.fill(band(g.s, 34, 61) * g.cuff, gold)
    g.fill(band(g.s, 35.2, 59.8) * g.cuff, tone((22, 22, 25)))
    g.stamp(words(t.title), g.r, g.s * -1, (-18 * g.flip, -47.5), 66, gold, 0, g.cuff)
    x, y = g.slant((-35, -5), 24)
    g.fill((np.abs(x) < 22) * (np.abs(y) < 9.6) * g.near, tone((22, 22, 25)))
    g.fill((np.abs(x) < 22) * stripe(np.abs(y), 9.6, 0.9) * g.near, gold)
    g.show(words(t.number, 560, 0.0), (-35, -5), 23, cream, 24)
    g.cross(words(t.title), (-3, -4), 40, gold)


class Look:
    def __init__(self, team):
        self.team = team
        self.name = team["name"].upper()
        self.number = str(int(team["number"]))
        self.title, self.partner, self.supplier, self.associate = brands(team)
        colours = team["colours"]
        self.primary, self.deep = tone(colours["primary"]), tone(colours["deep"])
        self.secondary, self.accent = tone(colours["secondary"]), tone(colours["accent"])
        self.bright = tone(team["brand"], 0.94)


DESIGNS = {f.__name__: f for f in (velza, meridian, corvus, halden, sylvan, azura, orion, strato, novara, krona, ardent)}


def glove_art(team, guide):
    halves = []
    for flip in (1, -1):
        look = Look(team)
        glove = Glove(guide, flip)
        DESIGNS[team["id"]](glove, look)
        glove.finish(look.name)
        halves.append(glove.sheet())
    return np.round(np.concatenate(halves, axis=1)).astype(np.uint8)


