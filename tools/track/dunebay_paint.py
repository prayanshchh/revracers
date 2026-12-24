"""Paint Dune Bay's run-off onto the ground survey: source/ground_a.png and ground_b.png plus source/paint.json."""

import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import gaussian_filter

HOME = Path(__file__).resolve().parents[2] / "content/tracks/dune-bay"
FOLD = 5429
REACH = 64
ACROSS = 4
ALONG = 2
FINE_ACROSS = 6
FINE_ALONG = 12
KERB_STRIP = 0.25
KERB_AHEAD = 8
CARRY_FROM = 0.4
LINE = 0.9
SURVEYED_WHITE = 3
BIG = 8
EVEN = (3 * ALONG, 0.25 * ACROSS)
ROUNDED = ("light", "accent", "lattice", "asphalt")


def unfold(name):
    image = np.asarray(Image.open(name).convert("RGBA"))
    return np.concatenate([image[:, : REACH * 2 * ACROSS], image[:, REACH * 2 * ACROSS :]], 0).copy()


def fold(rows):
    return Image.fromarray(np.concatenate([rows[:FOLD], rows[FOLD:]], 1))


def coverage(shape, outlines):
    total = np.zeros(shape, np.float32)
    for outline in outlines:
        points = np.asarray(outline, float)
        first = max(0, int(np.floor(points[:, 0].min() * ALONG)) - 1)
        last = min(shape[0], int(np.ceil(points[:, 0].max() * ALONG)) + 2)
        low = max(0, int(np.floor((points[:, 1].min() + REACH) * ACROSS)) - 1)
        high = min(shape[1], int(np.ceil((points[:, 1].max() + REACH) * ACROSS)) + 1)
        if last <= first or high <= low:
            continue
        wide, tall = (high - low) * FINE_ACROSS, (last - first) * FINE_ALONG
        image = Image.new("L", (wide, tall))
        across = ((points[:, 1] + REACH) * ACROSS - low) * FINE_ACROSS - 0.5
        along = (points[:, 0] * ALONG + 0.5 - first) * FINE_ALONG - 0.5
        ImageDraw.Draw(image).polygon(list(zip(across.tolist(), along.tolist())), fill=1)
        fine = np.asarray(image, np.float32).reshape(last - first, FINE_ALONG, high - low, FINE_ACROSS)
        window = total[first:last, low:high]
        np.maximum(window, fine.mean((1, 3)), out=window)
    return total


def signed(side, outline):
    sign = 1 if side == "left" else -1
    return [[s, sign * across] for s, across in outline]


def rounded(outline, closed=True, rounds=3):
    points = np.asarray(outline, float)
    for _ in range(rounds):
        after = np.roll(points, -1, 0)
        cut = np.stack([points * 0.75 + after * 0.25, points * 0.25 + after * 0.75], 1)
        points = cut.reshape(-1, 2) if closed else np.concatenate([points[:1], cut[:-1].reshape(-1, 2), points[-1:]])
    return points


def band(item):
    path = rounded(item["path"], closed=False)
    way = np.gradient(path, axis=0)
    way /= np.linalg.norm(way, axis=1)[:, None]
    outward = np.stack([-way[:, 1], way[:, 0]], 1)
    return np.concatenate([path + outward * item["from"], (path + outward * item["to"])[::-1]])


def tiles(pad):
    along, across = pad["tile"]
    middle = np.asarray(pad["middle"], float)
    centre = lambda s: float(np.interp(s, middle[:, 0], middle[:, 1]))
    spans = pad["rows"]
    found = {"lattice": [], "border": []}

    def add(kind, s, lateral):
        found[kind].append(
            [
                [s + ds * along / 2, lateral + centre(s + ds * along / 2) - centre(s) + dl * across / 2]
                for ds, dl in ((-1, 0), (0, 1), (1, 0), (0, -1))
            ]
        )

    def row(kind, r, start, end, keep=lambda c: True):
        first = int(np.ceil((start - pad["anchor"]) / (along / 2)))
        last = int(np.floor((end - pad["anchor"]) / (along / 2)))
        for c in range(first, last + 1):
            if (c + r) % 2 == 0 and keep(c):
                s = pad["anchor"] + c * along / 2
                add(kind, s, centre(s) + r * across / 2)

    def woven(r):
        def keep(c):
            for offset, rings in ((0, (0, 2)), (BIG, (1,))):
                step = (c - offset + BIG) % (2 * BIG) - BIG
                if (abs(step) + abs(r)) // 2 in rings:
                    return True
                if offset == 0 and abs(r) == 5 and abs(step) == 1:
                    return True
            return False

        return keep

    for r in range(-5, 6):
        row("lattice", r, *spans["lattice"], woven(r))
    for r in (-6, 6):
        row("lattice", r, *spans["inner" if r < 0 else "outer"])
    for r in (-8, 8):
        for span in spans["near" if r < 0 else "far"]:
            row("border", r, *span)
    for kind in found:
        for s, lateral in pad.get("strays", {}).get(kind, []):
            add(kind, s, lateral)
    return found


def evened(channel):
    smooth = gaussian_filter((channel > 127).astype(np.float32), EVEN, mode=("wrap", "nearest"))
    return np.rint(smooth * 255).astype(np.uint8)


def painted(plan, track, a, b):
    shape = a.shape[:2]
    of = lambda name: coverage(
        shape,
        [
            signed(item["side"], rounded(item["outline"]) if name in ROUNDED else item["outline"])
            for item in plan[name]
        ],
    )
    along = lambda kind: coverage(
        shape, [signed(item["side"], band(item)) for item in plan["bands"] if item["kind"] == kind]
    )
    share = lambda channel: channel.astype(np.float32) / 255
    surveyed = evened(np.maximum(a[..., 0], b[..., 0]))
    asphalt = of("asphalt")
    paved = evened(np.maximum(a[..., :3].max(-1), b[..., 0]))
    sealed = np.maximum(paved, np.rint(asphalt * 255).astype(np.uint8))
    stony = np.where(asphalt > 0.5, 0, evened(b[..., 1]))
    beyond = np.abs(sides(shape)) - halves(track, shape)
    edges = np.where(beyond < SURVEYED_WHITE, share(a[..., 1]), 0)
    old = np.where(beyond < SURVEYED_WHITE, 0, share(a[..., 1]))
    light = of("light")
    gaps = np.where((beyond > 0) & (np.maximum(sealed, stony) < 128), light, 0)
    paint = np.maximum(share(surveyed) + old, np.maximum(gaps, of("paint")))
    paint = np.minimum(paint, 1 - np.maximum(of("bare"), asphalt))
    accent = np.maximum(of("accent"), along("accent"))
    lines = [
        signed(line["side"], [[s - LINE / 2, near], [s + LINE / 2, near], [s + LINE / 2, far], [s - LINE / 2, far]])
        for line in plan["lines"]
        for near, far in [line["reach"]]
        for s in line["at"]
    ]
    white = np.maximum(edges, np.maximum(coverage(shape, lines), along("white")))
    patterns = [(pad["side"], tiles(pad)) for pad in plan["pads"]]
    motif = lambda kind: coverage(shape, [signed(side, tile) for side, found in patterns for tile in found[kind]])
    border = motif("border")
    lattice = np.minimum(np.maximum(motif("lattice"), of("lattice")), 1 - np.maximum(border, along("accent")))
    deep = np.maximum((stony > 127).astype(np.float32), of("deep"))
    deep = np.minimum(deep, 1 - light)
    beside = [signed(item["side"], item["outline"]) for item in plan["bare"] if not item.get("road")]
    deep = np.where((sealed > 127) & (paint < 0.5), coverage(shape, beside), deep)
    byte = lambda channel: np.clip(np.rint(channel * 255), 0, 255).astype(np.uint8)
    first = np.stack([byte(paint), byte(white), sealed, byte(accent)], -1)
    second = np.stack([byte(lattice), stony, byte(border), byte(deep)], -1)
    own = np.maximum(asphalt, np.maximum(along("accent"), along("white"))) > 0
    keep_kerbs(track, a, b, first, second, own)
    return first, second


def sides(shape):
    return (np.arange(shape[1]) + 0.5) / ACROSS - REACH


def halves(track, shape):
    half = np.array([point["width"] for point in track["centerline"]]) / 2
    at = np.arange(len(half)) * track["length"] / len(half)
    return np.interp(np.arange(shape[0]) / ALONG, at, half, period=track["length"])[:, None]


def keep_kerbs(track, a, b, first, second, own):
    length = track["length"]
    half = halves(track, a.shape)
    lateral = sides(a.shape)
    for kerb in track["surfaces"]:
        if kerb["kind"] != "kerb":
            continue
        sign = 1 if kerb["side"] == "left" else -1
        span = (kerb["to"] - kerb["from"]) % length
        for step in np.arange(-KERB_AHEAD, span + KERB_AHEAD, 1 / ALONG):
            r = int(((kerb["from"] + step) % length) * ALONG) % len(a)
            beyond = sign * lateral - half[r]
            strip = (beyond > -1) & (beyond < kerb["width"] + KERB_STRIP) & ~own[r]
            edge = np.argmin(np.abs(beyond - kerb["width"] - CARRY_FROM))
            first[r, strip, :3] = a[r, strip, :3]
            first[r, strip, 1] = 0
            first[r, strip, 3] = first[r, edge, 3]
            second[r, strip] = 0
            second[r, strip, 1] = b[r, strip, 1]
            second[r, strip, 3] = second[r, edge, 3]


def main(target):
    plan = json.loads((HOME / "source/paint.json").read_text())
    track = json.loads((HOME / "track.json").read_text())
    survey = unfold(HOME / "source/ground_a.png"), unfold(HOME / "source/ground_b.png")
    target.mkdir(parents=True, exist_ok=True)
    for name, rows in zip(("apron_a.png", "apron_b.png"), painted(plan, track, *survey)):
        fold(rows).save(target / name, optimize=True)
        print(name, (target / name).stat().st_size)


if __name__ == "__main__":
    main(Path(sys.argv[1]) if len(sys.argv) > 1 else HOME / "textures")
