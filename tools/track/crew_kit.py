import math

import numpy as np
from crew_layout import ARM, BACK, BELT, BOOT, BRIGHT_GLOVE, COLLAR, CUFF, FRONT, GLOVE, HELMET, HOOD, LEG, RADIO, SIZE, place, shell, sleeve, torso, trouser
from palette import shade
from PIL import Image, ImageDraw, ImageFont

SHARP = 2
GIRTH = 0.205
TORSO_SCALE = (748 / (math.pi * GIRTH), 1480)
SLEEVE_SCALE = (1268, 1118)
LEG_SCALE = (1161, 1050)
HELMET_SCALE = (1118, 1016)
INK = "#0c0d10"
CLOUD = "#eef0f2"
HI_VIS = "#d7f205"
DESIGNS = {
    "velza": (0.42, [("yoke", "light", 1.478), ("yoke", "suit", 1.496), ("sides", "ink", 0.19), ("arm", "light", 0.45, 0.16), ("cap", "ink"), ("leg", "light", 0.12), ("shin", "ink", 0.3)]),
    "meridian": (0.55, [("yoke", "ink", 1.39), ("sides", "ink", 0.2), ("sleeve", "ink", 0.48), ("leg", "accent", 0.12), ("shin", "ink", 0.44)]),
    "corvus": (0.0, [("yoke", "light", 1.478), ("yoke", "suit", 1.494), ("chevron", "accent", 1.27, 0.022), ("sides", "deep", 0.19), ("arm", "accent", 0.5, 0.2), ("leg", "accent", 0.14), ("shin", "deep", 0.3)]),
    "halden": (0.12, [("sides", "second", 0.17), ("chevron", "accent", 1.25, 0.014), ("sleeve", "second", 0.5), ("arm", "accent", 0.0, 0.14), ("leg", "second", 0.5), ("leg", "accent", 0.08)]),
    "sylvan": (0.1, [("yoke", "second", 1.478), ("yoke", "suit", 1.492), ("sash", "second", 0.018), ("sides", "deep", 0.19), ("arm", "second", 0.0, 0.18), ("leg", "second", 0.1), ("shin", "deep", 0.36)]),
    "azura": (0.12, [("sash", "second", 0.09), ("sash", "light", 0.012), ("sleeve", "second", 0.4), ("sides", "deep", 0.2), ("leg", "second", 0.3), ("shin", "deep", 0.3)]),
    "orion": (0.18, [("yoke", "light", 1.4), ("yoke", "accent", 1.52), ("sides", "accent", 0.215), ("arm", "light", 0.0, 0.2), ("sleeve", "accent", 0.62), ("leg", "accent", 0.26), ("leg", "light", 0.06)]),
    "strato": (0.0, [("yoke", "second", 1.43), ("sides", "ink", 0.19), ("sleeve", "second", 0.38), ("sleeve", "ink", 0.6), ("leg", "second", 0.24), ("shin", "ink", 0.42)]),
    "novara": (0.15, [("yoke", "light", 1.42), ("yoke", "accent", 1.5), ("chevron", "light", 1.24, 0.016), ("sleeve", "light", 0.42), ("sleeve", "suit", 0.52), ("sides", "deep", 0.2), ("leg", "light", 0.2), ("leg", "accent", 0.07)]),
    "krona": (0.0, [("yoke", "ink", 1.41), ("sides", "second", 0.19), ("chevron", "second", 1.26, 0.03), ("sleeve", "ink", 0.46), ("leg", "second", 0.18), ("shin", "ink", 0.46)]),
    "ardent": (0.0, [("yoke", "second", 1.478), ("yoke", "suit", 1.492), ("chevron", "second", 1.27, 0.012), ("sides", "deep", 0.2), ("arm", "second", 0.0, 0.12), ("arm", "second", 0.5, 0.06), ("leg", "second", 0.1)]),
}
MARKS = ("ring", "bars", "wedge", "diamond", "wave", "hex", "arrow", "petal")


def tone(colour):
    return np.array([int(colour[i : i + 2], 16) for i in (1, 3, 5)], float)


def blend(a, b, share):
    return "#" + "".join(f"{round(v):02x}" for v in tone(a) * (1 - share) + tone(b) * share)


def lightness(colour):
    return float(np.dot(tone(colour) / 255, [0.2126, 0.7152, 0.0722]))


def mark(draw, kind, x, y, size, ink):
    half = size / 2
    if kind == "ring":
        draw.ellipse([x - half, y - half, x + half, y + half], outline=ink, width=max(2, round(size * 0.2)))
    elif kind == "bars":
        for index in range(3):
            left = x - half + index * size * 0.36
            draw.polygon([(left + size * 0.12, y - half), (left + size * 0.34, y - half), (left + size * 0.2, y + half), (left - size * 0.02, y + half)], fill=ink)
    elif kind == "wedge":
        draw.polygon([(x - half, y + half), (x, y - half), (x + half, y + half), (x, y + half * 0.35)], fill=ink)
    elif kind == "diamond":
        draw.polygon([(x, y - half), (x + half, y), (x, y + half), (x - half, y)], fill=ink)
    elif kind == "wave":
        for index in range(3):
            top = y - half + index * size * 0.34
            draw.arc([x - half, top, x, top + size * 0.4], 180, 360, fill=ink, width=max(2, round(size * 0.13)))
            draw.arc([x - size * 0.06, top, x + half, top + size * 0.4], 0, 180, fill=ink, width=max(2, round(size * 0.13)))
    elif kind == "hex":
        points = [(x + half * math.cos(math.radians(a)), y + half * math.sin(math.radians(a))) for a in range(30, 390, 60)]
        draw.line(points + points[:2], fill=ink, width=max(2, round(size * 0.16)), joint="curve")
    elif kind == "arrow":
        draw.polygon([(x - half, y - half), (x + half, y), (x - half, y + half), (x - half * 0.3, y)], fill=ink)
    else:
        for angle in (0, 120, 240):
            a = math.radians(angle - 90)
            cx, cy = x + math.cos(a) * half * 0.5, y + math.sin(a) * half * 0.5
            draw.ellipse([cx - half * 0.46, cy - half * 0.46, cx + half * 0.46, cy + half * 0.46], fill=ink)


class Painter:
    def __init__(self, team, font_path):
        self.font_path = str(font_path)
        lift, self.design = DESIGNS[team["id"]]
        colours = team["colours"]
        suit = blend(colours["primary"], team["brand"], lift)
        pale = lightness(suit) > 0.55
        self.colours = {
            "suit": suit,
            "deep": shade(suit, 0.62),
            "second": colours["secondary"],
            "accent": colours["accent"],
            "light": INK if pale else CLOUD,
            "ink": "#15161a",
        }
        self.team = team
        self.image = Image.new("RGB", (SIZE * SHARP, SIZE * SHARP), suit)
        self.draw = ImageDraw.Draw(self.image)

    def spot(self, point):
        return point[0] * SHARP, point[1] * SHARP

    def fill(self, rect, colour):
        x, y, width, height = (v * SHARP for v in rect)
        self.draw.rectangle([x, y, x + width - 1, y + height - 1], fill=colour)

    def shape(self, rect, points, colour):
        x, y, width, height = (v * SHARP for v in rect)
        mask = Image.new("1", (width, height))
        ImageDraw.Draw(mask).polygon([(a * SHARP - x, b * SHARP - y) for a, b in points], fill=1)
        self.image.paste(colour, (x, y), mask)

    def body(self, front, outline, colour):
        self.shape(FRONT if front else BACK, [torso(front, max(-1.7, min(1.7, x / GIRTH)), z) for x, z in outline], colour)

    def yoke(self, colour, low):
        for front in (True, False):
            steps = np.linspace(-0.34, 0.34, 25)
            drop = low if front else low - 0.03
            edge = [(x, drop - (0.12 * abs(x) if front else 0)) for x in steps]
            self.body(front, edge + [(0.34, 1.62), (-0.34, 1.62)], colour)
        for side in (1, -1):
            reach = 0.175 + max(0, 1.52 - low) * 0.9
            self.shape(ARM[side], [sleeve(side, r, a) for r, a in ((0.1, -1.5), (reach, -1.1), (reach + 0.05, 0), (reach, 1.1), (0.1, 1.5))], colour)

    def sides(self, colour, inner):
        for front in (True, False):
            for sign in (1, -1):
                curve = [(sign * (inner + 0.045 * math.sin(math.pi * t)), 0.95 + 0.5 * t) for t in np.linspace(0, 1, 13)]
                self.body(front, curve + [(sign * 0.36, 1.45), (sign * 0.36, 0.95)], colour)

    def chevron(self, colour, height, thick):
        for front in (True, False):
            outer = [(x, height + 0.42 * abs(x)) for x in (-0.34, 0, 0.34)]
            self.body(front, outer + [(x, z + thick) for x, z in reversed(outer)], colour)

    def sash(self, colour, thick):
        for front, lean in ((True, 1), (False, -1)):
            points = [(-0.34, 1.05), (0.34, 1.52)]
            self.body(front, [(lean * x, z - thick) for x, z in points] + [(lean * x, z + thick) for x, z in reversed(points)], colour)

    def sleeve(self, colour, start):
        for side in (1, -1):
            edge = [(start + 0.03 * math.cos(a), a) for a in np.linspace(-3.3, 3.3, 25)]
            self.shape(ARM[side], [sleeve(side, r, a) for r, a in edge + [(0.8, 3.3), (0.8, -3.3)]], colour)

    def arm(self, colour, turn, wide):
        for side in (1, -1):
            self.shape(ARM[side], [sleeve(side, r, a) for r, a in ((0.1, turn - wide), (0.8, turn - wide), (0.8, turn + wide), (0.1, turn + wide))], colour)

    def cap(self, colour):
        for side in (1, -1):
            self.shape(ARM[side], [sleeve(side, r, a) for r, a in ((0.665, -3.3), (0.665, 3.3), (0.8, 3.3), (0.8, -3.3))], colour)

    def leg(self, colour, wide):
        for side in (1, -1):
            self.shape(LEG[side], [trouser(side, z, a) for z, a in ((1.05, -wide), (0.1, -wide), (0.1, wide), (1.05, wide))], colour)

    def shin(self, colour, top):
        for side in (1, -1):
            edge = [(top + 0.05 * math.cos(a - math.pi / 2), a) for a in np.linspace(-3.3, 3.3, 25)]
            self.shape(LEG[side], [trouser(side, z, a) for z, a in edge + [(0.05, 3.3), (0.05, -3.3)]], colour)

    def face(self, size, weight):
        face = ImageFont.truetype(self.font_path, size)
        face.set_variation_by_axes([weight])
        return face

    def lockup(self, words, ink, symbol=None, slant=0.0, weight=800, plate=None):
        size = 150
        face = self.face(size, weight)
        box = ImageDraw.Draw(Image.new("L", (4, 4))).textbbox((0, 0), words, font=face)
        wide, tall = box[2] - box[0], box[3] - box[1]
        room = round(tall * 1.25) if symbol else 0
        edge = round(tall * 0.45) if plate else 6
        layer = Image.new("RGBA", (wide + room + 2 * edge, tall + 2 * edge), (0, 0, 0, 0))
        draw = ImageDraw.Draw(layer)
        if plate:
            draw.rounded_rectangle([0, 0, layer.width - 1, layer.height - 1], radius=round(tall * 0.24), fill=plate)
        draw.text((edge + room - box[0], edge - box[1]), words, font=face, fill=ink)
        if symbol:
            mark(draw, symbol, edge + tall * 0.5, edge + tall / 2, tall, ink)
        if slant:
            grown = layer.width + round(layer.height * slant)
            layer = layer.transform((grown, layer.height), Image.AFFINE, (1, slant, -layer.height * slant, 0, 1, 0), Image.BICUBIC)
        return layer

    def stamp(self, layer, point, width, scale, turn=0):
        height = width * layer.height / layer.width
        flat = scale if turn % 180 == 0 else (scale[1], scale[0])
        size = (max(1, round(width * flat[0] * SHARP)), max(1, round(height * flat[1] * SHARP)))
        placed = layer.resize(size, Image.LANCZOS)
        if turn:
            placed = placed.rotate(turn, expand=True, resample=Image.BICUBIC)
        x, y = self.spot(point)
        self.image.paste(placed, (round(x - placed.width / 2), round(y - placed.height / 2)), placed)

    def under(self, point):
        x, y = self.spot(point)
        return "#" + "".join(f"{v:02x}" for v in self.image.getpixel((round(x), round(y))))

    def ink_on(self, point):
        return INK if lightness(self.under(point)) > 0.4 else CLOUD

    def sponsor(self, index, ink, plate=None):
        words = self.team["sponsors"][index]
        symbol = MARKS[sum(map(ord, words)) % len(MARKS)]
        return self.lockup(words, ink, symbol, 0.18 if len(words) % 2 else 0.0, 640 + 60 * (index % 4), plate)

    def logos(self):
        def chest(front, x, z):
            return torso(front, x / GIRTH, z)

        title = chest(True, 0, 1.32)
        self.stamp(self.sponsor(0, self.ink_on(chest(True, 0.06, 1.335))), title, 0.3, TORSO_SCALE)
        for x, z, index, wide in ((0.1, 1.405, 1, 0.1), (-0.1, 1.405, 2, 0.1), (0.1, 1.245, 3, 0.12), (-0.1, 1.245, 1, 0.12)):
            self.stamp(self.sponsor(index, self.ink_on(chest(True, x, z))), chest(True, x, z), wide, TORSO_SCALE)
        name = self.team["name"].upper()
        self.stamp(self.lockup(name, self.ink_on(chest(False, 0.05, 1.36)), weight=900, slant=0.16), chest(False, 0, 1.36), 0.25, TORSO_SCALE)
        self.stamp(self.sponsor(0, self.ink_on(chest(False, 0.05, 1.235))), chest(False, 0, 1.235), 0.32, TORSO_SCALE)
        self.stamp(self.sponsor(1, self.ink_on(chest(False, 0.05, 1.155))), chest(False, 0, 1.155), 0.2, TORSO_SCALE)
        for side in (1, -1):
            shoulder = sleeve(side, 0.335, 0.0)
            self.stamp(self.sponsor(1, self.ink_on(shoulder)), shoulder, 0.115, SLEEVE_SCALE, 90)
            bicep = sleeve(side, 0.41, 0.0)
            self.stamp(self.sponsor(0, self.ink_on(bicep)), bicep, 0.13, SLEEVE_SCALE, 90)
            wrist = sleeve(side, 0.585, 1.15)
            self.stamp(self.sponsor(2, self.ink_on(wrist)), wrist, 0.13, SLEEVE_SCALE)
            thigh = trouser(side, 0.76, 0.75)
            self.stamp(self.sponsor(0, self.ink_on(thigh)), thigh, 0.24, LEG_SCALE)
            calf = trouser(side, 0.265, 0.85)
            self.stamp(self.lockup(name, self.ink_on(calf), weight=900, slant=0.16), calf, 0.17, LEG_SCALE)
            behind = trouser(side, 0.9, -1.35)
            self.stamp(self.sponsor(3, self.ink_on(behind)), behind, 0.11, LEG_SCALE, 90)

    def trims(self):
        colours = self.colours
        light, accent = colours["light"], colours["accent"]
        self.fill(COLLAR, colours["suit"])
        x, y, width, height = COLLAR
        self.fill((x, y + round(height * 0.62), width, round(height * 0.16)), accent)
        self.fill(CUFF, "#131418")
        x, y, width, height = CUFF
        self.fill((x + round(width * 0.44), y, round(width * 0.16), height), accent)
        self.fill(BELT, "#101114")
        x, y, width, height = BELT
        face = self.lockup(self.team["name"].upper(), CLOUD, weight=900)
        for at in (0.25, 0.75):
            layer = face.resize((round(height * SHARP * 0.34 * face.width / face.height), round(height * SHARP * 0.34)), Image.LANCZOS)
            self.image.paste(layer, (round((x + width * at) * SHARP - layer.width / 2), round((y + height * 0.5) * SHARP - layer.height / 2)), layer)
        self.fill(RADIO, "#17181b")
        self.fill(HOOD, "#0d0e10")
        self.gloves(GLOVE, "#16171b", accent if lightness(accent) > 0.12 else light)
        self.gloves(BRIGHT_GLOVE, HI_VIS, "#101114")
        self.boots(light, accent)

    def gloves(self, rect, base, trim):
        self.fill(rect, base)
        for half in (0, 0.5):
            for at, wide in ((0.2, 0.035), (0.5, 0.012)):
                left, right = place(rect, at, half + 0.02, 4), place(rect, at + wide, half + 0.47, 4)
                self.draw.rectangle([v * SHARP for v in (*left, *right)], fill=trim)
        for finger in range(4):
            a, b = place(rect, 0.58, 0.12 + finger * 0.072, 4), place(rect, 0.92, 0.135 + finger * 0.072, 4)
            self.draw.rectangle([v * SHARP for v in (*a, *b)], fill=trim)

    def boots(self, light, accent):
        self.fill(BOOT, "#141518")
        for half in (0, 0.5):
            level = lambda z: half + (1 - z / 0.2) * 0.48
            along = lambda y: (y + 0.2) / 0.33
            area = lambda y0, z0, y1, z1, colour: self.draw.rectangle([v * SHARP for v in (*place(BOOT, along(y0), level(z1), 4), *place(BOOT, along(y1), level(z0), 4))], fill=colour)
            area(-0.2, 0.0, 0.13, 0.026, "#d9dadc" if lightness(self.colours["suit"]) < 0.4 else "#2a2b2f")
            area(-0.2, 0.0, 0.13, 0.008, "#1b1c1f")
            stripe = [place(BOOT, along(y), level(z), 4) for y, z in ((-0.03, 0.03), (-0.012, 0.03), (0.03, 0.1), (0.012, 0.1))]
            self.shape(BOOT, stripe, accent)
            area(0.07, 0.09, 0.13, 0.125, accent)

    def lids(self):
        colours = self.colours
        base = colours["suit"] if lightness(colours["suit"]) > 0.02 else "#1c1e22"
        for side in (1, -1):
            self.fill(HELMET[side], base)
            ring = lambda low, high: [shell(side, r * math.cos(a), r * math.sin(a)) for r, span in ((low, 1), (high, -1)) for a in np.linspace(0, 2 * math.pi, 73)[::span]]
            self.shape(HELMET[side], ring(1.4, 2.4), colours["light"])
            self.shape(HELMET[side], ring(1.46, 2.4), colours["second"] if colours["second"].lower() not in (base, colours["light"]) else colours["accent"])
            self.shape(HELMET[side], [shell(side, back, up) for back, up in ((1.6, -0.52), (0.3, -0.5), (-0.35, -0.7), (-0.35, -0.84), (0.3, -0.66), (1.6, -0.72))], colours["accent"])
            self.shape(HELMET[side], [shell(side, back, up) for back, up in ((1.7, -1.0), (-1.7, -1.0), (-1.7, -1.7), (1.7, -1.7))], INK)
            spot = shell(side, 0.22, 0.62)
            self.stamp(self.sponsor(0, self.ink_on(spot)), spot, 0.15, HELMET_SCALE)
            spot = shell(side, 0.86, 0.12)
            self.stamp(self.lockup(self.team["name"].upper(), self.ink_on(spot), weight=900, slant=0.16), spot, 0.085, HELMET_SCALE)

    def paint(self):
        for name, colour, *sizes in self.design:
            getattr(self, name)(self.colours[colour], *sizes)
        for side in (1, -1):
            pad = [trouser(side, 0.508 + 0.09 * math.sin(a), math.pi / 2 + 0.79 * math.cos(a)) for a in np.linspace(0, 2 * math.pi, 49)]
            self.shape(LEG[side], pad, "#1a1b1f")
        self.body(True, [(-0.021, 0.9), (0.021, 0.9), (0.021, 1.62), (-0.021, 1.62)], self.colours["deep"] if lightness(self.colours["suit"]) > 0.02 else "#24262b")
        self.logos()
        self.trims()
        self.lids()
        return self.image.resize((SIZE, SIZE), Image.LANCZOS)


def crew_kit(team, font_path):
    return Painter(team, font_path).paint()

