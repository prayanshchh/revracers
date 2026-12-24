"""Mark half-metre planting cells that do not intersect sealed or loose surfaces."""
import json
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import maximum_filter

HILL = Path(__file__).resolve().parents[2] / "content/tracks/hill-country"
BAKED = HILL / "textures/baked"


def grass_rows():
    track = json.loads((HILL / "track.json").read_text())
    blocked = None
    for name, channels in [("a", (0, 1, 2, 3)), ("b", (0, 1, 3)), ("c", (0, 2))]:
        image = np.asarray(Image.open(BAKED / f"apron_{name}.png"))
        if blocked is None:
            blocked = np.zeros(image.shape[:2], dtype=bool)
        for channel in channels:
            blocked |= image[:, :, channel] > 80
    rows, columns = blocked.shape
    blocked = maximum_filter(blocked, size=(3, 5), mode="wrap")
    s = np.arange(0, rows, 2)
    centre = track["centerline"]
    sample = [centre[round(i / rows * len(centre)) % len(centre)] for i in s]
    reach = 7.75 + 0.5 * np.arange(24)
    sides = []
    for sign, wall, side in [(1, "wallLeft", "left"), (-1, "wallRight", "right")]:
        half = np.array([p.get(side, p["width"] * 0.5) for p in sample])
        lateral = np.rint((reach*sign + 60) / 120 * (columns - 1)).astype(int)
        plants = ~blocked[s[:, None], lateral]
        plants &= reach > half[:, None] + 1.65
        plants &= reach < np.array([p[wall] for p in sample])[:, None] - 0.45
        if sign == 1:
            distance = s / rows * track["length"]
            pit = track["pitLane"]
            plants[(distance > pit.get("roadStart", pit["entry"])-5) | (distance < pit["exit"]+5)] = False
        sides.append(plants @ (1 << np.arange(reach.size)))
    return np.column_stack(sides).ravel().tolist()


if __name__ == "__main__":
    (BAKED / "grass.json").write_text(json.dumps(grass_rows()))
