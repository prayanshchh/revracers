import math

import numpy as np
from crew_layout import (
    ARM,
    ARM_FAR,
    ARM_NEAR,
    BACK,
    BELT,
    BOOT,
    BRIGHT_GLOVE,
    COLLAR,
    CUFF,
    FRONT,
    GLOVE,
    HELMET,
    HOOD,
    LEG,
    LEG_FOOT,
    LEG_TOP,
    PAD,
    RADIO,
    SIZE,
    TORSO_LOW,
    TORSO_TOP,
)
from scipy.ndimage import gaussian_filter

QUILT = 0.052
QUILT_RISE = 0.0011
STITCH = 0.0055
SEAM_WIDTH = 0.0026
CLOTH_SEED = 83
KNEE = 0.508
ROUGHNESS = {"cloth": 0.86, "belt": 0.62, "boot": 0.5, "sole": 0.78, "glove": 0.74, "helmet": 0.2, "radio": 0.42, "hood": 0.92, "pad": 0.66}


def step(value, low, high):
    t = np.clip((value - low) / (high - low), 0, 1)
    return t * t * (3 - 2 * t)


def line(distance, width=SEAM_WIDTH):
    return np.exp(-((distance / width) ** 2))


def stitched(distance, along, width=0.0011):
    return line(distance, width) * (np.sin(2 * math.pi * along / STITCH) > -0.35)


def panel(across, down, half_wide, half_tall, corner=0.012):
    x, y = np.abs(across) - half_wide + corner, np.abs(down) - half_tall + corner
    return np.hypot(np.maximum(x, 0), np.maximum(y, 0)) + np.minimum(np.maximum(x, y), 0) - corner


def quilt(a, b, size=QUILT):
    one, two = np.abs(np.sin(math.pi * (a + b) / size)), np.abs(np.sin(math.pi * (a - b) / size))
    return QUILT_RISE * (np.minimum(one, 0.55) + np.minimum(two, 0.55)) / 1.1


def seam(distance, along):
    return -0.0016 * line(distance) - 0.0006 * (stitched(distance - 0.006, along) + stitched(distance + 0.006, along))


def grid(rect):
    _, _, width, height = rect
    across = (np.arange(width) + 0.5 - PAD) / (width - 2 * PAD)
    down = (np.arange(height) + 0.5 - PAD) / (height - 2 * PAD)
    return np.meshgrid(across, down)


def torso(front):
    across, down = grid(FRONT)
    x = (across - 0.5) * math.pi * 0.205 * (1 if front else -1)
    z = TORSO_TOP - down * (TORSO_TOP - TORSO_LOW)
    high = quilt(x, z)
    ribs = np.sin(2 * math.pi * x / 0.0145 + 1.4 * np.sin(x * 61))
    high += 0.0011 * ribs * step(-z, -1.075, -1.02)
    dirt = 0.22 * step(-z, -1.12, -1.0)
    for sign in (1, -1):
        strap = panel(x - sign * 0.135, z - 1.545, 0.026, 0.055)
        high += 0.0022 * step(-strap, -0.001, 0.0015) - 0.0006 * stitched(strap + 0.006, z + x)
        high += seam(np.abs(x) - 0.262, z)
    if front:
        flap = np.abs(x) - 0.021
        high += 0.0018 * step(-flap, -0.001, 0.0014) - 0.0007 * stitched(np.abs(x) - 0.016, z)
        high += 0.0012 * line(x, 0.0022) * (np.sin(2 * math.pi * z / 0.004) > 0)
        for sign in (1, -1):
            slit = panel(x - sign * 0.118, z - 1.135, 0.052, 0.006, 0.004)
            high += -0.0016 * line(slit, 0.0018) - 0.0006 * stitched(slit - 0.006, x)
        high += seam(z - 1.425 + 0.18 * np.abs(x), x)
    else:
        stretch = panel(x, z - 1.31, 0.17, 0.034, 0.008)
        inside = step(-stretch, -0.001, 0.002)
        high = high * (1 - inside) + inside * 0.0021 * np.abs(np.sin(math.pi * z / 0.0125))
        high += seam(stretch, x)
        high += seam(z - 1.4, x)
    return high, np.full_like(high, ROUGHNESS["cloth"]), dirt


def sleeve(side):
    across, down = grid(ARM[side])
    reach = ARM_NEAR + across * (ARM_FAR - ARM_NEAR)
    turn = (down - 0.5) * 2 * math.pi * side
    around = turn * 0.07
    high = quilt(reach, around)
    behind = np.angle(np.exp(1j * (turn + math.pi / 2)))
    elbow = ((reach - 0.5) / 0.062) ** 2 + (behind / 0.72) ** 2
    pad = step(-elbow, -1.05, -0.9)
    high = high * (1 - pad) + pad * (0.0016 + 0.0012 * np.abs(np.sin(math.pi * reach / 0.018)))
    high += -0.0012 * line((elbow - 1.0) * 0.04, 0.002)
    high += seam(reach - 0.205, around)
    under = np.abs(np.abs(turn) - math.pi) * 0.07
    high += seam(under, reach)
    gusset = step(-reach, -0.29, -0.25) * step(-under, -0.07, -0.05)
    high += gusset * 0.0012 * np.sin(2 * math.pi * reach / 0.011)
    cuff = step(reach, 0.682, 0.69)
    high = high * (1 - cuff) + cuff * 0.0012 * np.sin(2 * math.pi * around / 0.0065)
    high += seam(reach - 0.684, around)
    dirt = 0.4 * step(reach, 0.5, 0.72) + 0.15 * pad
    return high, np.full_like(high, ROUGHNESS["cloth"]), dirt


def trouser(side):
    across, down = grid(LEG[side])
    z = LEG_TOP - across * (LEG_TOP - LEG_FOOT)
    turn = (down - 0.5) * 2 * math.pi * side
    radius = np.interp(z, [0.13, 0.5, 0.9], [0.075, 0.082, 0.108])
    around = turn * radius
    high = quilt(z, around, 0.058)
    high += seam(around, z)
    inner = np.abs(np.abs(turn) - math.pi) * radius
    high += seam(inner, z)
    facing = (turn - math.pi / 2) * radius
    oval = ((z - KNEE) / 0.084) ** 2 + (facing / 0.06) ** 2
    pad = step(-oval, -1.06, -0.93)
    ridges = np.abs(np.sin(math.pi * (z - KNEE) / 0.034))
    high = high * (1 - pad) + pad * (0.0014 + 0.0026 * np.minimum(ridges, 0.6))
    high += -0.002 * line((oval - 1.0) * 0.045, 0.0026)
    high += -0.0006 * stitched((oval - 1.24) * 0.04, z + facing)
    if side < 0:
        pocket = panel(around - 0.012, z - 0.745, 0.062, 0.085)
        lid = panel(around - 0.012, z - 0.812, 0.064, 0.024, 0.006)
        high += 0.0018 * step(-pocket, -0.001, 0.0015) + 0.0016 * step(-lid, -0.001, 0.0015)
        high += -0.0007 * (stitched(pocket + 0.006, z + around) + stitched(lid + 0.006, z + around))
    pleats = step(-z, -0.225, -0.19) + step(z, 0.925, 0.955)
    high += pleats * 0.0012 * np.sin(2 * math.pi * around / 0.014 + 1.3 * np.sin(around * 73))
    back = np.exp(-((np.angle(np.exp(1j * (turn + math.pi / 2))) / 0.9) ** 2))
    high += seam(z - 0.32, around) * (1 - back)
    rough = ROUGHNESS["cloth"] * (1 - pad) + ROUGHNESS["pad"] * pad
    dirt = 0.62 * np.exp(-(((z - KNEE + 0.02) / 0.15) ** 2)) * step(np.sin(turn), -0.1, 0.7) + 0.45 * step(-z, -0.36, -0.15)
    return high, rough, dirt


def helmet(side):
    across, down = grid(HELMET[side])
    a, b = (across - 0.5) * math.pi, (0.5 - down) * math.pi
    high = np.zeros_like(a)
    for offset in (-0.16, 0.0, 0.16):
        vent = panel(a * side - 0.62, b - 0.92 - offset * 0.35, 0.16, 0.022, 0.02)
        high += -0.0024 * step(-vent, -0.012, 0.012)
    shell_line = np.hypot(a, b + 0.08) - 0.47
    high += -0.0007 * line(shell_line, 0.012)
    return high, np.full_like(high, ROUGHNESS["helmet"]), 0.12 * step(-b, 0.3, 0.8)


def glove():
    across, down = grid(GLOVE)
    reach, wide = across * 0.23, (down % 0.5) * 2 * 0.17
    back = down < 0.5
    high = 0.0005 * np.sin(2 * math.pi * reach / 0.008) * np.sin(2 * math.pi * wide / 0.008)
    knuckles = np.exp(-(((reach - 0.115) / 0.012) ** 2)) * np.abs(np.sin(math.pi * wide / 0.024))
    high += np.where(back, 0.003 * knuckles, 0)
    for at in (0.135, 0.155, 0.175, 0.195):
        high += -0.0008 * line(reach - at, 0.0016)
    high += np.where(back, 0, 0.0012 * step(-panel(reach - 0.085, wide - 0.085, 0.03, 0.045), -0.002, 0.002))
    high += seam(reach - 0.052, wide)
    return high, np.full_like(high, ROUGHNESS["glove"]), 0.55 * step(reach, 0.06, 0.2) * np.where(back, 0.5, 1)


def boot():
    across, down = grid(BOOT)
    y, z = across * 0.33 - 0.2, (0.5 - down % 0.5) * 2 * 0.2
    high = 0.0032 * step(-z, -0.03, -0.026)
    high += -0.0014 * step(-z, -0.026, -0.024) * (np.sin(2 * math.pi * y / 0.011) > 0.3)
    lace = np.exp(-(((y + 0.055 - (z - 0.08) * 0.9) / 0.024) ** 2)) * step(z, 0.055, 0.065)
    high += 0.002 * lace * np.abs(np.sin(math.pi * z / 0.011))
    high += seam(y + 0.105 + 0.25 * (z - 0.05), z) * (z > 0.03)
    high += seam(y - 0.055 - 0.15 * (z - 0.05), z) * (z > 0.03)
    rough = np.where(z < 0.028, ROUGHNESS["sole"], ROUGHNESS["boot"])
    return high, rough, 0.7 * step(-z, -0.075, -0.01)


def ribbed(rect, name, period, rise, along=0):
    axes = grid(rect)
    high = rise * np.sin(2 * math.pi * axes[along] / period)
    return high, np.full_like(high, ROUGHNESS[name]), np.full_like(high, 0.15)


def fabric():
    height = np.zeros((SIZE, SIZE), np.float32)
    rough = np.full((SIZE, SIZE), ROUGHNESS["cloth"], np.float32)
    dirt = np.zeros((SIZE, SIZE), np.float32)
    parts = [(FRONT, torso(True)), (BACK, torso(False)), (GLOVE, glove()), (BRIGHT_GLOVE, glove()), (BOOT, boot())]
    parts += [(ARM[side], sleeve(side)) for side in (1, -1)]
    parts += [(LEG[side], trouser(side)) for side in (1, -1)]
    parts += [(HELMET[side], helmet(side)) for side in (1, -1)]
    parts += [
        (BELT, ribbed(BELT, "belt", 0.2, 0.0006, 1)),
        (COLLAR, ribbed(COLLAR, "cloth", 0.33, 0.0006, 1)),
        (CUFF, ribbed(CUFF, "glove", 0.03, 0.0009, 1)),
        (RADIO, ribbed(RADIO, "radio", 0.12, 0.0003, 1)),
        (HOOD, ribbed(HOOD, "hood", 0.06, 0.0002, 1)),
    ]
    for (x, y, width, high), (rise, gloss, soil) in parts:
        area = (slice(y, y + high), slice(x, x + width))
        height[area], rough[area], dirt[area] = rise, gloss, soil
    rng = np.random.default_rng(CLOTH_SEED)
    noise = rng.normal(0, 1, (SIZE, SIZE)).astype(np.float32)
    weave = noise - gaussian_filter(noise, 1.4)
    blotch = sum(gaussian_filter(noise, reach, mode="wrap") * reach * gain for reach, gain in ((9, 1.0), (28, 1.2), (70, 0.9)))
    height += weave * 0.00006
    dirt = np.clip(dirt * (0.75 + 0.5 * np.tanh(blotch)) + 0.05 * np.tanh(blotch * 1.4), 0, 1)
    rough = np.clip(rough + 0.03 * weave + 0.05 * dirt, 0.05, 1)
    return height, rough, dirt
