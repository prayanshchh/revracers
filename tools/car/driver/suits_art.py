import math

import numpy as np
from gloves_art import Look
from harness import CARBON, COLLAR, FACE, LEG, METAL, PAD, PATCH, SLEEVE, TETHER, WEB
from human import smoothstep
from paint import BLACK, WHITE, Canvas, against, band, emblem, font, glance, stripe, tone, under, words
from PIL import Image, ImageDraw

MM = 1000.0
GIRTH = 50.0
TOP = -0.55
CUSHIONS = dict(
    velza=(226, 226, 222),
    meridian=(38, 39, 43),
    corvus=(140, 148, 157),
    halden=(150, 24, 32),
    sylvan=(158, 183, 44),
    azura=(200, 88, 152),
    orion=(220, 224, 228),
    strato=(152, 20, 28),
    novara=(224, 224, 230),
    krona=(184, 50, 18),
    ardent=(162, 128, 48),
)


class Suit(Canvas):
    def __init__(self, guide, flip):
        inside, p, panel, x, masks, arm, posed = guide
        super().__init__(inside, len(p), SLEEVE / MM)
        self.flip = flip
        self.masks = masks
        self.sleeve = smoothstep(0.45, 0.55, x["sleeve"])
        self.a = x["along"] * MM
        angle = np.arctan2(np.sin(x["angle"] - TOP), np.cos(x["angle"] - TOP))
        self.g = angle * GIRTH * flip
        self.side = x["angle"] * GIRTH
        self.x = p[:, 0] * MM * flip
        self.y = (p[:, 1] - arm.points[0][1]) * MM
        self.front = (x["n"][:, 2] > 0) * (1 - self.sleeve)
        self.behind = (x["n"][:, 2] <= 0) * (1 - self.sleeve)
        self.neck = smoothstep(0.40, 0.44, x["neck"])
        self.leg = np.isin(np.round(panel), (2, 3)).astype(float)
        self.seam = np.minimum(np.minimum(x["armhole"], x["flank"]), np.abs(np.abs(x["angle"]) - math.pi) * x["radius"] + (x["sleeve"] < 0.5)) * MM
        self.end = 497 - self.a
        arm = (self.sleeve > 0.5) & (np.abs(self.a - 362) < 25)
        _, _, seen = glance(posed, arm)
        self.near_x, self.near_y, seen = glance(posed, arm & (seen > 0.5))
        self.near = seen * self.sleeve

    def basics(self, ground, sleeve=None, strap=None, gusset=None, web=None, collar=None, piping=None):
        self.ground = tone(ground)
        self.fill(np.ones(len(self.g)), ground)
        if sleeve is not None:
            self.fill(self.sleeve, sleeve)
        self.parts = dict(
            strap=tone(ground, 0.75) if strap is None else strap,
            gusset=tone(ground, 0.72) if gusset is None else gusset,
            web=BLACK if web is None else web,
            collar=ground if collar is None else collar,
            piping=against(tone(ground)) if piping is None else piping,
        )

    def finish(self, look):
        parts = self.parts
        self.fill(self.masks["gusset"], parts["gusset"])
        self.fill(self.masks["flap"] * self.front, tone(self.ground, 0.9))
        self.fill(self.masks["epaulette"], parts["strap"])
        self.fill(stripe(self.seam, 1.0, 2.2) * (1 - self.neck) * (1 - self.masks["gusset"]), parts["piping"])
        self.fill(self.neck, tone((206, 206, 202)))
        self.fill(self.leg * under(0, self.y + 460), tone(self.ground, 0.92))
        ink = against(self.ground)
        chest = self.front * (1 - self.neck)
        self.stamp(words(look.partner), self.x, self.y, (self.flip * 128, -88), 70, ink, 0, chest)
        self.stamp(words(look.supplier), self.x, self.y, (self.flip * 128, -112), 58, ink, 0, chest)
        close = (self.near > 0.5) & (np.abs(self.near_x) < 26) & (np.abs(self.near_y) < 9)
        self.stamp(words(look.title), self.near_x * self.flip, self.near_y, (0, 0), 66, against(self.rgb[close].mean(axis=0)), -9 * self.flip, self.near)
        self.rgb *= (1 - 0.18 * np.exp(-((self.seam / 2.2) ** 2)))[:, None]
        grime = self.sleeve * smoothstep(150, 70, self.end)
        self.fill(grime, tone((70, 62, 54)), 0.09)
        self.mottle(0.020, 21 + int(self.flip > 0), 120)

    def sheet(self, look):
        out = self.image(self.ground)
        x, y, w, h = WEB
        out[y : y + h, x : x + w] = webbing(self.parts["web"], w, h, look)[:, :: self.flip]
        x, y, w, h = CARBON
        out[y : y + h, x : x + w] = carbon(w, h)
        x, y, w, h = METAL
        out[y : y + h, x : x + w] = (150, 152, 156)
        x, y, w, h = FACE
        out[y : y + h, x : x + w] = buckle(w)[:, :: self.flip]
        x, y, w, h = TETHER
        out[y : y + h, x : x + w] = (26, 26, 29)
        x, y, w, h = COLLAR
        out[y : y + h, x : x + w] = tone(self.parts["collar"])
        out[y : y + int(h * 0.12), x : x + w] = tone(self.parts["piping"])
        x, y, w, h = PAD
        out[y : y + h, x : x + w] = cushion(CUSHIONS[look.team["id"]], w, h)
        x, y, w, h = PATCH
        out[y : y + h, x : x + w] = patch(against(tone(CUSHIONS[look.team["id"]])), w, h, look, self.flip)
        x, y, w, h = LEG
        out[y : y + h, x : x + w] = trouser(self.ground, self.parts, w, h)
        return out


def webbing(colour, w, h, look):
    column, row = np.meshgrid(np.arange(w), np.arange(h))
    twill = 0.5 + 0.5 * np.cos(2 * np.pi * (column / 9 + np.abs((row / 7) % 2 - 1) * 0.5))
    base = tone(colour) * (0.90 + 0.16 * twill[..., None])
    edge = np.minimum(column, w - 1 - column)
    base = np.where((np.abs(edge - 17) < 4)[..., None], tone(against(tone(colour)), 0.82), base)
    image = Image.fromarray(np.round(np.clip(base, 0, 255)).astype(np.uint8)).convert("RGB")
    draw = ImageDraw.Draw(image)
    top = int(h * 0.28)
    tall = int(h * 0.34)
    draw.rectangle((30, top, w - 31, top + tall), fill=(228, 228, 224), outline=(30, 30, 32), width=3)
    face = font(34, 900)
    for k, text in enumerate(("REV", "RACERS")):
        box = draw.textbbox((0, 0), text, font=face)
        draw.text(((w - box[2] + box[0]) / 2, top + 14 + k * 38), text, font=face, fill=(22, 22, 24))
    small = font(17, 700)
    for k, text in enumerate(("HARNESS 6-POINT", "LOT 26  " + look.name)):
        box = draw.textbbox((0, 0), text, font=small)
        draw.text(((w - box[2] + box[0]) / 2, top + 98 + k * 20), text, font=small, fill=(70, 70, 74))
    return np.asarray(image, float)


def cloud(w, h, coarse, seed):
    noise = np.random.default_rng(seed).normal(0, 1, (h // coarse + 2, w // coarse + 2))
    return np.asarray(Image.fromarray(noise.astype(np.float32)).resize((w, h), Image.BICUBIC))


def trouser(ground, parts, w, h):
    across = (np.arange(w) + 0.5) / w
    out = np.tile(tone(ground, 0.94), (h, w, 1)) * (1 + 0.02 * cloud(w, h, 24, 9))[..., None]
    out[:, across > 0.80] = tone(parts["strap"])
    out[:, np.abs(across - 0.787) < 0.013] = tone(parts["piping"])
    seam = np.exp(-((np.minimum(np.minimum(np.abs(across - 0.768), np.abs(across - 0.806)), across + 0.004) / 0.008) ** 2))
    return out * (1 - 0.25 * seam)[None, :, None]


def cushion(colour, w, h):
    across = np.abs((np.arange(w) + 0.5) / w - 0.5) * 4
    seam = np.exp(-((np.abs(across - 0.72) / 0.05) ** 2))
    rubbed = smoothstep(0.75, 0.2, across) * 0.03
    tint = 1 - 0.20 * seam - rubbed + 0.018 * cloud(w, h, 8, 8)
    return tone(colour) * tint[..., None]


def patch(thread, w, h, look, flip):
    image = Image.new("RGB", (w * 4, h * 4), (24, 24, 27))
    draw = ImageDraw.Draw(image)
    m = int(w * 4 * 0.13)
    draw.rectangle((m + 14, 14, w * 4 - 15, h * 4 - 15), outline=(196, 196, 192), width=5)
    middle = (w * 4 + m) / 2
    for text, size, weight, y, ink in (("REVRACERS", 118, 900, 58, (236, 236, 232)), ("HEAD PAD  " + look.name.upper(), 46, 700, 190, (168, 168, 166))):
        face = font(size, weight)
        box = draw.textbbox((0, 0), text, font=face)
        draw.text((middle - (box[0] + box[2]) / 2, y - box[1]), text, font=face, fill=ink)
    if flip < 0:
        image.paste(image.crop((m, 0, w * 4, h * 4)).transpose(Image.FLIP_LEFT_RIGHT), (m, 0))
    draw.rectangle((0, 0, m - 8, h * 4), fill=tuple(int(c) for c in np.asarray(thread, float) * 0.8 + 24))
    return np.asarray(image.resize((w, h), Image.LANCZOS), float)


def carbon(w, h):
    column, row = np.meshgrid(np.arange(w), np.arange(h))
    tow = ((column // 5 + row // 5) % 4 < 2).astype(float)
    return np.repeat((21 + 15 * tow)[..., None], 3, axis=2) * (1.0, 1.0, 1.04)


def buckle(size):
    image = Image.new("RGB", (size * 4, size * 4), (142, 30, 26))
    draw = ImageDraw.Draw(image)
    m = size * 4
    draw.ellipse((m * 0.10, m * 0.10, m * 0.90, m * 0.90), outline=(238, 238, 236), width=6)
    draw.ellipse((m * 0.34, m * 0.34, m * 0.66, m * 0.66), fill=(176, 178, 182))
    for turn in (0, 180):
        layer = Image.new("L", image.size, 0)
        pen = ImageDraw.Draw(layer)
        face = font(int(m * 0.13), 900)
        box = pen.textbbox((0, 0), "PRESS", font=face)
        pen.text(((m - box[2] + box[0]) / 2, m * 0.15), "PRESS", font=face, fill=255)
        image.paste((238, 238, 236), mask=layer.rotate(turn))
    return np.asarray(image.resize((size, size), Image.LANCZOS), float)


def marks(s, upper, upper_ink, lower, lower_ink, high=118, low=372, big=96, long=118):
    s.stamp(upper, s.g, -s.a, (0, -high), big, upper_ink, 0, s.sleeve)
    s.stamp(lower, s.g, -s.a, (0, -low), long, lower_ink, 90 * s.flip, s.sleeve)


def velza(s, t):
    s.basics(t.primary, strap=t.deep, gusset=t.deep, web=tone(t.primary, 0.9), collar=WHITE, piping=WHITE)
    slash = s.a - 0.75 * s.side
    s.fill(band(slash, 176, 262, 0.3) * s.sleeve, WHITE)
    for k in (170, 268):
        s.fill(stripe(slash, k, 5, 0.3) * s.sleeve, t.accent)
    s.fill(band(s.y, -60, 40, 0.5) * s.front, t.deep)
    marks(s, words(t.title), WHITE, words(t.name, 900, 0.2), WHITE, high=96)
    s.stamp(words("REVRACERS", 850, 0.1), s.g, -s.a, (0, -219), 104, t.primary, -21 * s.flip, s.sleeve)


def meridian(s, t):
    s.basics(BLACK, strap=t.bright, gusset=tone((44, 45, 49)), web=tone(t.bright, 0.85), collar=t.bright, piping=t.bright)
    ring = np.hypot(s.side, s.a - 10)
    for k in range(8):
        s.fill(stripe(ring, 62 + k * 17, 9 - k * 0.8, 0.3) * s.sleeve, t.bright)
    s.fill(under(54, ring, 0.3) * s.sleeve, t.accent)
    s.fill(band(s.a, 305, 440, 0.3) * s.sleeve, t.bright)
    marks(s, words(t.title), WHITE, words(t.name, 900, 0), BLACK, high=232, big=88)
    s.fill(band(s.y, -140, -128, 0.5) * s.front, t.bright)


def corvus(s, t):
    silver = tone(t.secondary, 1.35)
    s.basics(tone((30, 32, 36)), strap=tone(t.bright, 0.85), gusset=tone((20, 21, 24)), web=tone((52, 56, 62)), collar=tone((30, 32, 36)), piping=t.bright)
    for k in range(9):
        line = s.a - 40 - k * 22 + 0.55 * np.abs(s.side)
        s.fill(band(line, 0, 12 - k, 0.3) * s.sleeve * (np.abs(s.side) > 5 + 1.5 * k), silver if k % 2 else t.bright)
    marks(s, words(t.name, 700, 0), silver, words(t.title), WHITE, high=268, big=92)


def halden(s, t):
    red = tone(t.secondary, 1.18)
    s.basics(tone(t.primary, 1.45), strap=t.bright, gusset=tone(t.primary, 1.0), web=red, collar=red, piping=t.bright)
    s.fill(under(0, -s.side * 1.0, 0.3) * s.sleeve, red)
    s.fill(stripe(s.side, 0, 6, 0.3) * s.sleeve, t.bright)
    for k in range(3):
        s.fill(band(s.a + np.abs(s.side) * 0.6, 318 + k * 26, 330 + k * 26, 0.3) * s.sleeve, t.bright)
    s.fill(band(s.x * s.flip, 60, 400, 0.5) * s.front, red)
    marks(s, words(t.title), WHITE, words(t.name, 900, 0), WHITE, high=130, low=250)


def sylvan(s, t):
    s.basics(tone(t.primary, 1.35), strap=t.bright, gusset=tone(t.deep, 1.3), web=tone(t.deep, 1.2), collar=t.accent, piping=t.bright)
    wedge = (s.a - 60) * 0.30 - np.abs(s.side)
    s.fill(under(0, -wedge, 0.3) * band(s.a, 60, 300, 0.3) * s.sleeve, t.bright)
    for k in range(14):
        vein = s.a - 90 - k * 19 + np.abs(s.side) * 0.8
        s.fill(stripe(vein, 0, 3, 0.3) * s.sleeve * under(0, -wedge, 0.3) * (s.a < 300), tone(t.primary, 1.2))
    s.fill(stripe(s.side, 0, 4, 0.3) * s.sleeve * band(s.a, 60, 300), tone(t.primary, 1.2))
    s.fill(band(s.a, 312, 420, 0.3) * s.sleeve, t.accent)
    marks(s, words(t.title), WHITE, words(t.name, 850, 0), tone(t.primary), high=60, big=80, long=96, low=366)


def azura(s, t):
    pink = tone(t.secondary, 1.12)
    s.basics(WHITE, sleeve=t.bright, strap=pink, gusset=tone(t.primary, 1.0), web=tone(t.primary, 1.0), collar=t.bright, piping=pink)
    for k in range(4):
        wave = s.a - 240 - k * 26 - 14 * np.sin(s.side / 24 + k * 0.6)
        s.fill(stripe(wave, 0, 15 - 3 * k, 0.3) * s.sleeve, (WHITE, pink, WHITE, t.deep)[k])
    s.fill(band(s.a, 346, 440, 0.3) * s.sleeve, WHITE)
    s.fill(band(s.y, -40, 60, 0.5) * s.front, t.bright)
    marks(s, words(t.title), WHITE, words(t.name, 900, 0.25), t.deep, high=150, low=392, long=84)


def orion(s, t):
    s.basics(tone(t.primary, 1.6), strap=t.bright, gusset=tone(t.primary, 1.1), web=tone(t.primary, 1.2), collar=WHITE, piping=t.bright)
    rng = np.random.default_rng(26)
    stars = np.stack([rng.uniform(-70, 70, 16), np.linspace(60, 300, 16)], axis=1)
    for a, b in zip(stars[:-1], stars[1:], strict=True):
        d = b - a
        k = np.clip(((s.side - a[0]) * d[0] + (s.a - a[1]) * d[1]) / (d @ d), 0, 1)
        s.fill(under(1.0, np.hypot(s.side - a[0] - k * d[0], s.a - a[1] - k * d[1]), 0.3) * s.sleeve, t.bright)
        s.fill(under(rng.uniform(2.6, 5), np.hypot(s.side - a[0], s.a - a[1]), 0.3) * s.sleeve, WHITE)
    s.fill(band(s.a, 318, 440, 0.3) * s.sleeve, WHITE)
    s.fill(band(s.a, 306, 314, 0.3) * s.sleeve, t.bright)
    marks(s, words(t.title), WHITE, words(t.name, 900, 0), tone(t.primary, 1.4), high=180, low=376, long=96)


def strato(s, t):
    s.basics(WHITE, strap=t.bright, gusset=tone((168, 170, 176)), web=t.bright, collar=BLACK, piping=t.bright)
    at = 170
    for k, wide in enumerate((34, 25, 18, 13, 9, 6)):
        s.fill(band(s.a + s.side * 0.16, at, at + wide, 0.3) * s.sleeve, t.bright if k % 2 == 0 else BLACK)
        at += wide + 8
    s.fill(band(s.y, -30, 60, 0.5) * s.front, t.bright)
    marks(s, words(t.title), BLACK, words(t.name, 900, 0), BLACK, high=112, low=378, long=100)


def novara(s, t):
    indigo, red = tone(t.primary, 1.35), tone(t.accent, 1.08)
    s.basics(indigo, strap=WHITE, gusset=tone(t.deep, 1.1), web=red, collar=red, piping=WHITE)
    angle = np.arctan2(s.a - 70, s.side)
    far = np.hypot(s.a - 70, s.side)
    rays = np.abs(((angle / np.radians(20)) % 1) - 0.5)
    s.fill(under(0.15, rays, 0.4 / np.maximum(far, 8)) * band(far, 34, 210, 0.3) * s.sleeve, WHITE)
    s.fill(under(0.05, np.abs(((angle / np.radians(20) + 0.5) % 1) - 0.5), 0.4 / np.maximum(far, 8)) * band(far, 60, 210, 0.3) * s.sleeve, red)
    s.fill(under(28, far, 0.3) * s.sleeve, WHITE)
    s.stamp(emblem(t.team), s.side * s.flip, -s.a, (0, -70), 38, indigo, 0, s.sleeve)
    s.fill(band(s.a, 290, 316, 0.3) * s.sleeve, WHITE)
    marks(s, words(t.title), indigo, words(t.name, 900, 0.18), WHITE, high=303, big=84, low=382, long=100)


def krona(s, t):
    dark = tone((46, 49, 54))
    s.basics(tone(t.primary, 0.92), strap=t.bright, gusset=dark, web=t.bright, collar=dark, piping=BLACK)
    cell = 24.0
    row = np.round(s.a / (cell * 0.866))
    col = s.side / cell + 0.5 * (row % 2)
    dx, dy = (col - np.round(col)) * cell, s.a - row * cell * 0.866
    hexagon = np.maximum(np.abs(dx), np.abs(dx) * 0.5 + np.abs(dy) * 0.866)
    seed = np.abs(np.sin(np.round(col) * 12.9898 + row * 78.233) * 43758.5453) % 1
    shell = under(cell * 0.45, hexagon, 0.3) * s.sleeve * (s.a < 300)
    s.fill(shell, dark)
    s.fill(shell * (seed > 0.72 + s.a * 0.0005), t.bright)
    s.fill(band(s.a, 306, 440, 0.3) * s.sleeve, t.bright)
    s.fill(band(s.a, 196, 232, 0.3) * s.sleeve, BLACK)
    marks(s, words(t.title), WHITE, words(t.name, 900, 0), BLACK, high=214, big=104, low=374, long=104)


def ardent(s, t):
    gold, ink = t.bright, tone((24, 24, 27))
    s.basics(ink, strap=gold, gusset=tone((44, 41, 35)), web=tone((40, 38, 32)), collar=ink, piping=gold)
    for k in range(12):
        curve = s.side - 80 + k * 14 + 0.0011 * (s.a - 60) ** 2
        s.fill(stripe(curve, 0, 1.8 + 0.25 * k, 0.3) * s.sleeve * band(s.a, 20, 250, 0.3), gold)
    s.fill(band(s.a, 262, 298, 0.3) * s.sleeve, gold)
    marks(s, words(t.title), ink, words(t.name, 620, 0), tone(t.accent), high=280, big=96, low=376, long=108)


DESIGNS = {f.__name__: f for f in (velza, meridian, corvus, halden, sylvan, azura, orion, strato, novara, krona, ardent)}


def suit_art(team, guide):
    halves = []
    for flip in (1, -1):
        look = Look(team)
        suit = Suit(guide, flip)
        DESIGNS[team["id"]](suit, look)
        suit.finish(look)
        halves.append(suit.sheet(look))
    return np.round(np.clip(np.concatenate(halves, axis=1), 0, 255)).astype(np.uint8)
