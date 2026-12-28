import json
import sys
from pathlib import Path

import numpy as np

from ai_line import CHORD, TIME_WEIGHT, edge, lane_edge, menger, settle, speeds
from kerb_spans import beside_road
from racing_line import (
    DOWNFORCE_FACTOR,
    DOWNFORCE_PER_AERO,
    GRIP_FACTOR,
    TOP_SPEED,
    frame,
    lateral_limit,
    load,
    packed,
    profile,
)

WIDE_ARCS = {"hill-country": ((4100.0, 4290.0, 90.0), (4340.0, 4960.0, 160.0))}
ARC_SHARE = 0.7
CAR = (DOWNFORCE_PER_AERO * DOWNFORCE_FACTOR, GRIP_FACTOR)
HELD_SPEEDS = (22.0, 27.0, 40.0, 50.0, 60.0, 90.0)
HELD_ACCELS = (18.5, 21.0, 29.0, 37.0, 42.5, 46.0)
TIGHTENING = {
    "dune-bay": ((1740.0, 1860.0, 0.96), (2620.0, 2750.0, 0.96)),
    "hill-country": ((4040.0, 4110.0, 0.93),),
    "monza": ((2500.0, 2640.0, 0.94), (5080.0, 5300.0, 0.9)),
}
WHITE_LINE_ROOM = {"dune-bay": 0.8, "monza": 0.8}
SPEED_STEPS = 40
SMOOTHING = np.array([1, 2, 3, 2, 1]) / 9
SMOOTHING_PASSES = 2


def points(line):
    return np.array([line["x"], line["z"]]).T


def offsets(p, left, line):
    return ((line - p) * left).sum(1)


def eased(share):
    t = np.clip(share, 0.0, 1.0)
    return t**3 * (t * (6 * t - 15) + 10)


def widened(offset, wide, distance, arcs):
    for start, end, ramp in arcs:
        share = eased(np.minimum(distance - start, end - distance) / ramp)
        offset = offset + ARC_SHARE * share * (wide - offset)
    return offset


def smoothed(values):
    reach = len(SMOOTHING) // 2
    for _ in range(SMOOTHING_PASSES):
        values = np.convolve(np.concatenate([values[-reach:], values, values[:reach]]), SMOOTHING, "valid")
    return values


def reach(track, kerbs, side, room):
    limit = edge(track, kerbs, side)
    return limit if room is None else np.minimum(limit, lane_edge(track, side) - room)


def path(track, fast, wide, arcs, room):
    p, y, camber, left = frame(track)
    kerbs = beside_road(track)
    high = reach(track, kerbs, "left", room)
    low = -reach(track, kerbs, "right", room)
    offset = np.clip(offsets(p, left, points(fast)), low, high)
    offset = settle(p, left, offset, TIME_WEIGHT / speeds(p, left, y, camber, offset), low, high)
    distance = np.arange(len(p)) * track["length"] / len(p)
    line = p + widened(offset, offsets(p, left, points(wide)), distance, arcs)[:, None] * left
    return np.stack([smoothed(axis) for axis in line.T], 1)


def held_speed(curvature):
    low, high = np.zeros_like(curvature), np.full_like(curvature, TOP_SPEED)
    for _ in range(SPEED_STEPS):
        middle = (low + high) / 2
        holds = curvature * middle**2 <= np.interp(middle, HELD_SPEEDS, HELD_ACCELS)
        low, high = np.where(holds, middle, low), np.where(holds, high, middle)
    return low


def loading(kappa, distance, tightening):
    speed = held_speed(np.abs(smoothed(kappa)))
    for start, end, share in tightening:
        speed = np.where((distance >= start) & (distance <= end), speed * share, speed)
    return lateral_limit(speed, CAR) / speed**2


def build(track, line, tightening):
    p, y, camber, left = frame(track)
    kappa = menger(np.roll(line, CHORD, 0), line, np.roll(line, -CHORD, 0))
    spacing = np.linalg.norm(np.roll(line, -1, 0) - line, axis=1)
    height = y + offsets(p, left, line) * camber
    slope = (np.roll(height, -1) - height) / spacing
    distance = np.arange(len(p)) * track["length"] / len(p)
    speed, braking = profile(loading(kappa, distance, tightening), slope, spacing, CAR)
    return packed(track, line, height, spacing, speed, braking)


def main():
    directory = Path(sys.argv[1] if len(sys.argv) > 1 else "content/tracks/hill-country")
    out = Path(sys.argv[2]) if len(sys.argv) > 2 else directory
    wide = json.loads((directory / "racing-line.json").read_text())
    own = directory / "ai-line.json"
    fast = json.loads(own.read_text()) if own.exists() else wide
    track = load(directory)
    name = directory.name
    line = path(track, fast, wide, WIDE_ARCS.get(name, ()), WHITE_LINE_ROOM.get(name))
    result = build(track, line, TIGHTENING.get(name, ()))
    (out / "player-line.json").write_text(json.dumps(result, separators=(",", ":")) + "\n")
    print(f"lap {result['profile']['lapTime']:.2f} s, top {max(result['profile']['speed']) * 3.6:.0f} km/h")


if __name__ == "__main__":
    main()
