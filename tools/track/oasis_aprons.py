"""Rasterise the physics surface spans in the verge mesh's distance coordinates."""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter1d

# Two half-laps side by side, 2 rows per metre along the road and
# 4 samples per metre across. See folded() in desert-surface.ts.
REACH = 120
COLUMNS = 8 * REACH
FOLD = 5412
LATERAL = np.arange(COLUMNS) * 0.25 + 0.125 - REACH


def bounds(spans, side):
    near = np.full(FOLD, np.nan)
    far = np.zeros(FOLD)
    for s, low, high in spans:
        if side * (low + high) <= 0:
            continue
        i = round(s) % FOLD
        near[i], far[i] = sorted((abs(low), abs(high)))
    known = np.flatnonzero(np.isfinite(near))
    if not len(known):
        return np.zeros(2 * FOLD), np.zeros(2 * FOLD)
    rows = np.arange(2 * FOLD) * 0.5
    inner = np.interp(rows, known, near[known], period=FOLD)
    outer = np.interp(rows, np.arange(FOLD), far, period=FOLD)
    return inner, outer


def ribbons(track, a, b, side):
    # The sawtooth, alternating waves and eight-point rosettes occupy only
    # paved ground. Preserve an unpainted escape route outside the kerbs.
    near, far = bounds(track["sealed"], side)
    gravel_start, gravel_end = bounds(track["gravel"], side)
    span = gaussian_filter1d(np.maximum(0, far - near), 10, mode="wrap")
    for row in range(2 * FOLD):
        s = row * 0.5
        across = LATERAL * side
        stones = (across >= gravel_start[row]) & (across < gravel_end[row])
        b[row, stones, 1] = 255
        if far[row] <= near[row]:
            continue
        along = across - near[row]
        inside = (along >= 0) & (across < far[row]) & ~stones
        a[row, inside, 2] = 255
        if side < 0 and (s >= track["pitLane"]["entry"] or s < track["pitLane"]["exit"]):
            continue
        width = span[row]
        if width < 2.6:
            continue
        rim = far[row] - across
        d = along - 1.6
        # A narrow cobalt lap stripe and double white edge around the outside.
        blue = (d >= 0) & (d < min(1.5, width - 2.15))
        white = ((d >= 0) & (d < 0.25)) | (rim < 0.25)
        red = (rim >= 0.25) & (rim < min(1.3, width * 0.15))
        gold = np.zeros_like(inside)
        if width > 7:
            sweep = np.sin(s * 0.063 + side * 1.2)
            line = 3.65 + 0.72 * sweep
            red |= (d > line) & (d < line + 1.5)
            white |= (abs(d - line) < 0.17) | (abs(d - line - 1.5) < 0.17)
            if width > 13:
                distance = d - 6.5
                field = (distance >= 0) & (rim > 2.25)
                saw = abs((s / 11) % 1 - 0.5) * 2
                red |= field
                white |= field & (distance < 3.2 * saw + 0.45)
                if width > 19:
                    x = (s + 7 * side) % 14 - 7
                    y = (distance - 4) % 14 - 7
                    # Two squares at 45 degrees form each star.
                    star = np.minimum(np.maximum(abs(x), abs(y)), (abs(x) + abs(y)) / np.sqrt(2))
                    inset = field & (distance >= 4)
                    blue |= inset
                    white |= inset & (abs(star - 4.7) < 0.29)
                    gold |= inset & ((abs(star - 3.6) < 0.35) | (star < 1.7))
        a[row, inside & red, 0] = 255
        a[row, inside & white, 1] = 255
        b[row, inside & blue, 0] = 255
        b[row, inside & gold, 2] = 255


def build(root):
    track = json.loads((root / "track.json").read_text())
    if round(track["length"]) != FOLD:
        raise ValueError("update the mask fold to match the track length")
    a = np.zeros((FOLD * 2, COLUMNS, 3), np.uint8)
    b = np.zeros_like(a)
    for side in (1, -1):
        ribbons(track, a, b, side)
    out = root / "textures"
    out.mkdir(exist_ok=True)
    for pixels, name in ((a, "apron_a"), (b, "apron_b")):
        folded = np.hstack((pixels[:FOLD], pixels[FOLD:]))
        Image.fromarray(folded).save(out / f"{name}.png", optimize=True)


if __name__ == "__main__":
    build(Path(sys.argv[1] if len(sys.argv) > 1 else "content/tracks/pearl-oasis"))
