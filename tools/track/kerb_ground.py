import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image

CELL = 0.25
ROW = 0.5
AHEAD = 8
MAPS = ("apron_a", "apron_b")


def kerb_rows(track, count):
    half = np.array([point["width"] / 2 for point in track["centerline"]])
    at = np.arange(len(half)) * track["length"] / len(half)
    for kerb in track["surfaces"]:
        if kerb["kind"] != "kerb":
            continue
        length = (kerb["to"] - kerb["from"]) % track["length"]
        for along in np.arange(-AHEAD, length + AHEAD, ROW):
            s = (kerb["from"] + along) % track["length"]
            yield kerb, int(s / ROW) % count, np.interp(s, at, half, period=track["length"])


def carry_paint_under_kerbs(track, pixels):
    lateral = (np.arange(pixels.shape[1]) + 0.5 - pixels.shape[1] / 2) * CELL
    for kerb, row, half in kerb_rows(track, len(pixels)):
        out = (lateral if kerb["side"] == "left" else -lateral) - half
        source = np.argmin(np.abs(out - (kerb["width"] + 0.4)))
        pixels[row, (out > -1) & (out < kerb["width"] + CELL)] = pixels[row, source]


def build(root):
    track = json.loads((root / "track.json").read_text())
    for name in MAPS:
        path = root / "textures" / f"{name}.png"
        folded = np.asarray(Image.open(path))
        width = folded.shape[1] // 2
        pixels = np.vstack((folded[:, :width], folded[:, width:]))
        carry_paint_under_kerbs(track, pixels)
        fold = len(folded)
        Image.fromarray(np.hstack((pixels[:fold], pixels[fold:]))).save(path, optimize=True)


if __name__ == "__main__":
    build(Path(sys.argv[1]))
