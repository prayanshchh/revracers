"""Render the shared 24 fps LED programme from the game's own race footage and original motion graphics."""

from functools import cache
from math import cos, pi, sin, tau
from pathlib import Path
import subprocess

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

FONTS = Path("build/hill-country/fonts")
TRAILER = "apps/client/public/intro/trailer.mp4"
OUTPUT = "content/tracks/neon-boulevard/textures/night-show.mp4"
FPS = 24
SECONDS = 16
W, H = 420, 270
X, Y = np.meshgrid(np.arange(W, dtype=np.float32), np.arange(H, dtype=np.float32))
GY, GX = np.mgrid[-1:1:960j, -1:1:960j].astype(np.float32)


@cache
def font(name, size):
    return ImageFont.truetype(str(FONTS / (name + ".ttf")), size)


def typeset(image, x, y, value, size, colour="white", face="anton", anchor="mm", stroke=0):
    ImageDraw.Draw(image).text(
        (x, y),
        value,
        fill=colour,
        font=font(face, size),
        anchor=anchor,
        stroke_width=stroke,
        stroke_fill="#130725",
    )


def rgb(red, green, blue):
    return Image.fromarray(np.clip(np.stack((red, green, blue), axis=2), 0, 255).astype("uint8"))


def disc(draw, x, y, r, colour, line=0):
    box = (x - r, y - r, x + r, y + r)
    draw.ellipse(box, fill=None if line else colour, outline=colour, width=line)


def radiance(image, radius=6):
    from PIL import ImageChops

    return ImageChops.add(image, image.filter(ImageFilter.GaussianBlur(radius)), 1.38)


def iris(t):
    # The pupil tracks the approaching cars. Two layers of radial fibres contract with it.
    x = GX - 0.31 * np.tanh(3 * sin(2.7 * t)) + 0.045 * sin(7 * t)
    y = GY - 0.11 * cos(3.1 * t)
    r, a = np.hypot(x, y), np.arctan2(y, x)
    pupil = 0.255 + 0.06 * sin(3.4 * t)
    s = (r - pupil) / (0.74 - pupil)
    waves = a + 0.014 * np.sin(7 * s + 9 * a) + 0.009 * np.cos(14 * s - 23 * a + t)
    fibres = np.sin(223 * waves) + 0.72 * np.cos(344 * waves + 4 * s) + 0.63 * np.sin(66 * waves + 3 * s)
    ring = (1 - np.exp(-np.maximum(s, 0) * 11)) * np.clip((1 - s) * 6, 0, 1)
    light = (116 + 36 * fibres + 35 * np.cos(37 * a + 2 * t) + 37 * np.sin(9 * s + np.sin(18 * a))) * ring
    gold = np.exp(-(((s - 0.21 + 0.055 * np.cos(29 * a)) * 7) ** 2)) * light
    sclera = np.clip((r - 0.72) * 17, 0, 1) * (202 - 77 * (GX**2 + GY**2) + 14 * np.cos(46 * a + r * 3))
    glint = np.exp(-((GX + 0.26) ** 2 + (GY + 0.31) ** 2) * 10)
    white = (
        np.exp(-((x + 0.18) ** 2 + (y + 0.17) ** 2) * 168)
        + np.exp(-((x + 0.038) ** 2 + (y + 0.24) ** 2) * 710)
    ) * 340
    spec = 20 * glint + white
    return rgb(
        5 + spec + 0.08 * light + gold + sclera * 0.82,
        9 + spec + light * 1.2 + gold * 0.22 + sclera,
        19 + spec + light * 1.75 + sclera * 1.17,
    )


def vortex(t, race):
    # Perspective through a banked tunnel with alternating hoops and streaks.
    x, y = GX - 0.17 * sin(t * 2.2), GY - 0.09 * cos(t * 3)
    r = np.hypot(x, y)
    a = np.arctan2(y, x)
    depth = np.log(r + 0.08) * 2.35 - 2.6 * t
    angle = a * 6 + depth * 1.2 + t * 3.4
    wave = depth + 0.09 * np.sin(angle)
    rim = np.exp(-np.abs(wave - np.rint(wave)) * 14)
    speed = np.maximum(0, np.cos(21 * angle - 7 * depth)) ** 8
    hot = 0.5 + 0.5 * np.sin(a * 3 - t * 3 + depth)
    shine = (rim * (215 + 78 * np.sin(angle * 3)) + speed * 71 + 22) * np.clip(r * 2, 0, 1)
    im = rgb(9 + shine * (1.3 - hot), 3 + shine * hot, 24 + shine * 1.4)
    if race is not None:
        box = race.resize((920, 518))
        mask = Image.new("L", box.size)
        ImageDraw.Draw(mask).rounded_rectangle((0, 0, 919, 517), radius=68, fill=255)
        im.paste(box, (20, 221), mask.filter(ImageFilter.GaussianBlur(8)))
        typeset(im, 480, 203, "N E O N   •   L I V E", 54, stroke=4)
        typeset(im, 480, 729, "REVRACERS", 62, stroke=5)
    else:
        size = int(170 + 17 * sin(t * 3))
        typeset(im, 480, 389, "NEON", size, "white", stroke=10)
        typeset(im, 480, 562, "NIGHTS", int(size * 0.91), "#5dfff9", stroke=10)
    return im


def plasma(t):
    # Spiralling solar filaments with a horizon of molten light.
    x, y = GX + 0.14 * cos(2 * t), GY + 0.08 * sin(3 * t)
    r = np.hypot(x, y)
    a = np.arctan2(y, x) + r * 1.75 - t
    f = np.sin(12 * x + 9 * np.sin(y * 3 + t) + t) + np.sin(14 * y + 3 * np.cos(4 * x - t))
    flow = 4 * a + 3 * np.sin(3 * a + 6 * r + 2 * t) + 0.27 * f
    plume = (0.5 + 0.5 * np.sin(flow)) ** 3
    thread = np.maximum(0, np.cos(flow * 6 + 0.5 * f + 11 * r)) ** 6
    light = (plume * 146 + thread * 91 + 25) * np.clip(1.4 - r * 0.65, 0, 1)
    core = 218 * np.exp(-r * 6)
    return rgb(light * 1.65 + core, light * 0.52 + core, 29 + thread * 111 + core)


def globe(t, race):
    if t < 5:
        shot = iris(t)
    elif t < 9:
        shot = vortex(t, None)
    elif t < 12.5:
        shot = vortex(t, race)
    else:
        shot = plasma(t)
    # A moving scan ring covers the cut without strobing the scene.
    for cut in (5, 9, 12.5, 16):
        if 0 <= cut - t <= 0.48:
            r = (cut - t) * 1600
            d = ImageDraw.Draw(shot)
            disc(d, 480, 480, r, "#a7ecff", 23)
            disc(d, 480, 480, r + 39, "#ffffff", 6)
    return shot.resize((1080, 1080), Image.Resampling.BILINEAR)


def watch(t):
    start = t % 8
    cx = 361 - 36 * cos(t * tau / 8) if start < 4 else 73 + 27 * sin(t * 1.57)
    cy = 142 + 16 * sin(t * 1.57)
    u, v = X - cx, Y - cy
    r, a = np.hypot(u, v), np.arctan2(v, u)
    k = 110 + 75 * np.sin(5 * a + t * 2) + 60 * np.cos(11 * a + t)
    m = np.where(r < 119, np.where(r > 104, k, 10 + 16 * np.cos(2 * a - t)), 6 + 25 * Y / H)
    im = rgb(m + 5, m * 0.8 + 6, m * 0.51 + 8)
    d = ImageDraw.Draw(im)
    for radius, width in ((118, 2), (106, 2), (100, 1), (70, 1), (40, 1)):
        disc(d, cx, cy, radius, "#eebc72", width)

    def hand(angle, r0, r1, col, w):
        def pt(rad):
            return cx + rad * sin(angle), cy - rad * cos(angle)

        d.line([pt(r0), pt(r1)], col, w)

    for i in range(60):
        hand(i * tau / 60, 76 if i % 5 == 0 else 88, 96, "#ffe9ba", 5 if i % 5 == 0 else 1)
    hand(-1, -10, 59, "#ffefcb", 7)
    hand(1.1 + t * 0.1, -7, 85, "#f6ca86", 5)
    hand(t * 1.57, -17, 91, "#e55a2c", 2)
    disc(d, cx, cy, 7, "#fce4b0")
    tx = 111 if start < 4 else 311
    typeset(im, tx, 126, "AURENNE" if start < 4 else "00:01", 37 if start < 4 else 56, "#fff0cc", "cinzel")
    typeset(im, tx, 165, "G E N È V E" if start < 4 else "EVERY SECOND", 15, "#f0b76a", "montserrat")
    return im


def energy(t):
    cx = 287 + 19 * sin(t * 1.57)
    cy = 135 + 13 * cos(t * 3.14)
    lightning = np.maximum(0, np.sin((X + Y * 0.43) * 0.035 - t * 7))
    g = 41 + lightning * 46 + np.exp(-abs(Y - cy) * 0.019) * 73
    im = rgb(4 + 0.07 * g, 0.74 * g, g)
    d = ImageDraw.Draw(im)
    for i in range(40):
        x, y = (113 * i + t * (60 + i * 4)) % 500 - 80, (i * 37) % 270
        d.line([(x, y), (x + 23, y - 34)], "#47e5f9", 1 + i % 3)
    can = Image.new("RGBA", (115, 230))
    p = ImageDraw.Draw(can)
    p.rounded_rectangle((4, 2, 111, 227), radius=16, fill="#7ddae7")
    for x in range(110):
        k = int(77 + 58 * cos((x - 34) * 0.05) + 78 * cos(x * 0.098 + t) ** 8)
        p.line([(x + 2, 17), (x + 2, 213)], (4, k, min(255, 76 + k)), 1)
    p.ellipse((8, 1, 107, 10), fill="#263a4b", outline="white", width=3)
    p.polygon([(66, 22), (21, 85), (52, 80), (40, 113), (92, 51), (64, 55)], "#edff40")
    typeset(can, 58, 140, "VOLTARA", 29, "white")
    typeset(can, 58, 172, "E N E R G Y", 12, "#ebff6e", "montserrat")
    can = can.rotate(-13 + 9 * sin(t * 1.57), Image.Resampling.BICUBIC, expand=True)
    im.paste(can, (int(cx - can.width / 2), int(cy - can.height / 2)), can)
    copy = ("GO", "ELECTRIC") if t % 8 < 4 else ("FULL", "CHARGE")
    for i, line in enumerate(copy):
        typeset(im, 108, 94 + i * 71, line, 75 if i == 0 else 48, "white" if i == 0 else "#f4ff4c", stroke=3)
    return im


def night(t):
    centre = 137 + 26 * sin(t * 1.57)
    shade = 38 + np.exp(-abs(Y - centre) * 0.036) * 96
    im = rgb(shade, shade * 0.13, shade * 1.5)
    d = ImageDraw.Draw(im)
    disc(d, 210, 121, 88, "#ff946c")
    for k in range(8):
        y = 115 + k * 11
        d.rectangle((120, y, 302, y + 1 + k * 0.66), "#de336d")
    for i in range(24):
        x = (i * 65 - t * 60) % 520 - 55
        h = 119 + (i * 67 % 74)
        d.rectangle((x, h, x + 34, 220), "#1b0c31")
        for j in range(1, 5):
            d.line((x + j * 6, h + 4, x + j * 6, 216), "#7f4deb", 2)
    d.rectangle((0, 201, 420, 270), "#1b0c31")
    for k in range(18):
        d.line((210, 183, k * 65 - 330, 270), "#ff46a8", 2)
    for k in range(6):
        y = 202 + 65 * ((k / 6 + t * 0.65) % 1) ** 2
        d.line((0, y, 420, y), "#ff59db", 2)
    typeset(im, 210, 132, "Corvina" if t % 8 < 4 else "After Dark", 79, "white", "pacifico", stroke=4)
    typeset(im, 210, 202, "S K Y   L O U N G E", 20, "#fff8bb", "montserrat", stroke=2)
    return radiance(im)


def showtime(t):
    v = 3 + X * 0
    for i in range(6):
        beam = X - 210 - (265 - Y) * sin(t * 1.57 + i * 0.8) * 1.05
        v += 41 * np.exp(-((beam / (4 + (270 - Y) * 0.13)) ** 2))
    im = rgb(14 + v * 1.7, 5 + v * 0.25, v + 30)
    d = ImageDraw.Draw(im)
    for i in range(12):
        r = 54 + ((i * 21 + t * 63) % 252)
        disc(d, 210, 135, r, "#ff409c" if i % 2 else "#ffb829", 3)
    for i in range(80):
        x, y = i * 61 % 420, (i * 73 - t * 51) % 270
        disc(d, x, y, 1 + i % 3, "#ffefab")
    typeset(im, 210, 88, "LUMIÈRE", 59, "#ffe974", "cinzel", stroke=3)
    typeset(im, 210, 158, "Cabaret" if t % 8 < 4 else "Tonight", 75, "#ffffff", "greatvibes", stroke=3)
    typeset(im, 210, 216, "9 P M   •   R O Y A L   H A L L", 15, "#fff5b7", "montserrat", stroke=2)
    return radiance(im, 3)


def flight(t):
    # A wing crossing a moving sunset sky.
    sun = np.exp(-np.hypot(X - 291 + 60 * sin(t * 0.785), Y - 128) / 81)
    cloud = 0.5 + 0.5 * np.sin(X * 0.018 + t * 2.36 + 3 * np.sin(Y * 0.034 + t * 0.785))
    g = (0.5 + 0.5 * np.sin(Y * 0.18 + 2.4 * cloud)) ** 5 * cloud
    v = Y * 0.7 + sun * 114 + g * 50
    im = rgb(v * 1.43 + 9, 60 + v * 0.65, 146 + v * 0.22)
    d = ImageDraw.Draw(im)
    x = 344 - 26 * cos(t * 1.57)
    d.polygon([(0, 194), (x, 130), (x + 31, 70), (x + 39, 132), (75, 283), (0, 282)], "#e5eaff")
    d.polygon([(x - 9, 134), (x + 31, 70), (x + 39, 132)], "#0e3dd3")
    d.polygon([(0, 211), (x, 135), (35, 270), (0, 270)], "#5373cb")
    typeset(im, 166, 84, "ALBAREN" if t % 8 < 4 else "FLY WEST", 53, "white", "anton")
    typeset(im, 168, 125, "A   I   R   W   A   Y   S", 15, "#fffaf2", "montserrat")
    return im


def roulette(t):
    cx, cy = 215 + 12 * sin(3.14 * t), 178
    angle = np.arctan2(Y - cy, X - cx) + t * 1.57
    radius = np.hypot(X - cx, Y - cy)
    pockets = np.cos(18 * angle)
    rim = 118 + 50 * np.sin(5 * angle) + 60 * np.sin(angle + 2 * t)
    ball = 230 * np.exp(-((X - cx - 135 * cos(t * 4.71)) ** 2 + (Y - cy - 135 * sin(t * 4.71)) ** 2) / 65)
    gold = np.where((radius > 148) | (radius < 100), rim, 4)
    colour = np.where((pockets > 0) & (radius < 148) & (radius > 100), 158, 0)
    base = np.where(radius > 162, 10, np.where(radius < 91, 24, gold))
    im = rgb(base + ball + colour, base * 0.78 + ball, base * 0.47 + ball + 11)
    d = ImageDraw.Draw(im)
    for i in range(36):
        a = i * tau / 36 - t * 1.57
        d.line((cx + 100 * cos(a), cy + 100 * sin(a), cx + 148 * cos(a), cy + 148 * sin(a)), "#ffd792", 2)
    typeset(im, cx, 146, "ROYAL", 39, "#ffeac1", "cinzel", stroke=1)
    typeset(im, cx, 195, "ACES", 43, "white", "cinzel", stroke=1)
    return im


def motors(t, frame, title, accent):
    image = frame.resize((480, 270)).crop((30, 0, 450, 270))
    d = ImageDraw.Draw(image)
    d.polygon([(0, 200), (262, 200), (235, 265), (0, 265)], "#0a0c1b")
    x = (t * 114) % 385
    d.polygon([(0, 195), (x, 195), (x - 5, 202), (0, 202)], accent)
    typeset(image, 118, 232, title, 33)
    return image


def race_frames(starts):
    for start in starts:
        duration = 8
        stream = subprocess.check_output(
            [
                "ffmpeg",
                "-v",
                "error",
                "-ss",
                str(start),
                "-i",
                TRAILER,
                "-t",
                str(duration),
                "-vf",
                "fps=24,scale=960:540",
                "-pix_fmt",
                "rgb24",
                "-f",
                "rawvideo",
                "-",
            ]
        )
        length = 960 * 540 * 3
        for i in range(0, len(stream), length):
            yield Image.frombytes("RGB", (960, 540), stream[i : i + length])


def render(t, race, chase):
    frame = Image.new("RGB", (1920, 1080))
    frame.paste(globe(t, race), (0, 0))
    # Rotate two race edits through the sponsor channels every four seconds.
    screens = [
        motors(t, race, "REVRACERS", "#ed233d"),
        watch(t),
        energy(t),
        night(t),
        flight(t),
        roulette(t),
        showtime(t),
        motors(t, chase, "TORQUA", "#ffca1b"),
    ]
    for i, tile in enumerate(screens):
        j = (i + int(t // 4) * 3) % 8
        frame.paste(tile, (1080 + W * (j % 2), H * (j // 2)))
    return frame


if __name__ == "__main__":
    with subprocess.Popen(
        [
            "ffmpeg",
            "-y",
            "-v",
            "error",
            "-f",
            "rawvideo",
            "-s",
            "1920x1080",
            "-pix_fmt",
            "rgb24",
            "-r",
            str(FPS),
            "-i",
            "-",
            "-an",
            "-c:v",
            "libx264",
            "-crf",
            "24",
            "-maxrate",
            "4900k",
            "-bufsize",
            "7200k",
            "-preset",
            "slow",
            "-pix_fmt",
            "yuv420p",
            "-movflags",
            "+faststart",
            OUTPUT,
        ],
        stdin=subprocess.PIPE,
    ) as movie:
        for index, (clip, alt) in enumerate(zip(race_frames((6, 21)), race_frames((21, 6)), strict=True)):
            movie.stdin.write(render(index / FPS, clip, alt).tobytes())
    if movie.returncode or index + 1 != FPS * SECONDS:
        raise RuntimeError("Incomplete LED reel")
