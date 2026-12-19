import json
import sys
from pathlib import Path

import numpy as np

from oasis_geo import LAP_WAYS, PIT_WAY, Osm
from boulevard import box, corners, curvature, densify, eased, kerbs, on_arc, resample, smooth_path
from dunebay import calmed, centerline_rows, lane_offsets, right_pit_lane, rolled, straights, walls

MAX_RADIUS = 2000.0
LAP_LENGTH = 5412.0
WIDTH = 14.0
BASE_WIDTH = 14.6
WIDTH_SMOOTHING = 30.0
WIDTHS = (
    (4960.0, 560.0, 17.0, 60.0),
    (540.0, 610.0, 18.0, 30.0),
    (1380.0, 1470.0, 15.2, 40.0),
    (3330.0, 3430.0, 15.2, 40.0),
    (4020.0, 4090.0, 15.2, 40.0),
    (4830.0, 4950.0, 15.2, 40.0),
)
NARROW = ((760.0, 850.0, 14.2, 30.0), (1690.0, 1950.0, 14.0, 40.0), (2560.0, 2680.0, 14.2, 30.0))
LIGHTS_BEFORE_T1 = 368.0
TIMING_LINE_BEFORE_START = 280.0
GRID_SLOTS = 22
GRID_SPACING = 8.0
GRID_LATERAL = 3.6
GRID_BEHIND_LIGHTS = 12.0
PIT_WALL_START = -150.0
PIT_WALL_END = 378.0
PIT_EXIT_AFTER = 8.0
PIT_WALL = 10.4
PIT_WALL_DECK = 0.6
PIT_LANE_SIGN = 16.0
PIT_SPEED = 80
GARAGE_FRONT = 24.5
GARAGE_START = 4.0
GARAGE_BAYS = 25
BAY_SPACING = 14.25
FAST_LANE = 14.5
BOX_LATERAL = 20.5
PLAYER_BAY = 7
ENTRY_LANE = 4.4
ENTRY_OUTER = 3.2
KERB_WIDTH = 1.5
RUNOFF = 0.25
TURN_SNAP = 40.0
TURNS_RAW = (
    (1, 2005), (2, 2108), (3, 2199), (4, 2800), (5, 3010), (6, 3147), (7, 3292), (8, 3544),
    (9, 3933), (10, 4017), (11, 4752), (12, 5031), (13, 5400), (14, 787), (15, 866),
)
SECTORS_RAW = (2560.0, 4930.0)
SPEED_TRAP_BEFORE_T1 = 160.0
SEALED_STRAIGHT = 4.0
SEALED_INSIDE = 5.0
SEALED_OUTSIDE = 34.0
RUNOFF_BEFORE = 60.0
RUNOFF_AFTER = 110.0
WALL_GAP = 1.5
WALL_STRAIGHT = 6.0
WALL_OUTSIDE = 62.0
WALL_INSIDE = 22.0
WALL_SLOPE = 0.45
WALL_SMOOTHING = 8.0
MAIN_STRAIGHT_LEFT = 13.0
MAIN_STRAIGHT = (4990.0, 560.0)
GRAVEL = (
    (2, "right", -30.0, 60.0, 7.0),
    (3, "left", -20.0, 90.0, 6.0),
    (4, "left", -40.0, 140.0, 9.0),
    (6, "left", -30.0, 80.0, 6.0),
    (7, "right", -30.0, 80.0, 6.0),
    (9, "right", -40.0, 60.0, 8.0),
    (10, "right", -20.0, 90.0, 7.0),
    (11, "right", -30.0, 140.0, 8.0),
    (12, "left", -50.0, 150.0, 10.0),
)
STEP_LATERAL = 0.25
ROUND = 4


def quarter(value):
    return round(float(value) / STEP_LATERAL) * STEP_LATERAL


def lap_path(osm):
    lap = osm.chain(LAP_WAYS)
    if np.linalg.norm(lap[0] - lap[-1]) < 0.5:
        lap = lap[:-1]
    return lap


def width_profile(s, length):
    out = np.full(len(s), BASE_WIDTH)
    for spans, pick in ((WIDTHS, np.maximum), (NARROW, np.minimum)):
        for begin, end, value, ease in spans:
            a = begin % length
            b = end % length
            rise = eased(((s - a) % length) / ease)
            fall = eased(((b - s) % length) / ease)
            inside = on_arc(s, a, b, length)
            share = np.where(inside, np.minimum(rise, fall), 0.0)
            out = pick(out, out + (value - out) * share)
    return out


def lane_profile(osm, path, half):
    profile, first, last = lane_offsets(osm.way(PIT_WAY), path)
    return np.maximum(box(profile, 12.0), half + ENTRY_LANE / 2), first, last


def held_out(s, lane, length, spans):
    out = lane.copy()
    spacing = length / len(s)
    for start, end, backwards in spans:
        rows = np.flatnonzero(on_arc(s, start % length, end % length, length))
        rows = rows[np.argsort((s[rows] - start) % length)]
        if backwards:
            rows = rows[::-1]
        out[rows] = np.maximum.accumulate(lane[rows])
    count = max(1, int(round(30.0 / spacing)))
    padded = np.concatenate([out[-count:], out, out[:count]])
    return np.maximum(np.convolve(padded, np.ones(count) / count, "same")[count:-count], lane)


def converged(s, lane, half, length, exit_):
    held = float(np.median(lane[on_arc(s, 0.0, PIT_WALL_END - 60.0, length)]))
    rows = on_arc(s, (PIT_WALL_END - 60.0) % length, exit_, length)
    t = ((s - (PIT_WALL_END + 8.0)) % length) / max((exit_ - PIT_WALL_END - 8.0) % length, 1.0)
    t = np.where(((s - (PIT_WALL_END + 8.0)) % length) > length / 2, 0.0, t)
    floor = half + ENTRY_LANE / 2
    target = floor + (held - floor) * (1 - eased(t))
    return np.where(rows, np.maximum(target, floor), lane)


def pit_side(s, right, lane, length, entry, exit_):
    inside = on_arc(s, entry, exit_, length)
    opening = eased(((s - entry) % length) / 40.0)
    closing = eased(((exit_ - s) % length) / 40.0)
    ramp = np.where(inside, np.minimum(opening, closing), 0.0)
    walled = on_arc(s, (PIT_WALL_START - 60.0) % length, (PIT_WALL_END + 60.0) % length, length)
    grow = eased(((s - (PIT_WALL_START - 60.0)) % length) / 60.0)
    shrink = eased((((PIT_WALL_END + 60.0) - s) % length) / 60.0)
    building = np.where(walled, np.minimum(grow, shrink), 0.0)
    outer = lane + ENTRY_LANE / 2 + ENTRY_OUTER
    wall = outer + (GARAGE_FRONT + 0.5 - outer) * building
    return right + (wall - right) * ramp


PIT_LAYOUT = {
    "garageStart": GARAGE_START, "bays": GARAGE_BAYS, "baySpacing": BAY_SPACING, "wallStart": PIT_WALL_START,
    "wallEnd": PIT_WALL_END, "pitWall": PIT_WALL, "speedLimit": PIT_SPEED, "garageFront": GARAGE_FRONT,
    "pitWallDeck": PIT_WALL_DECK, "pitLaneSign": PIT_LANE_SIGN, "playerBay": PLAYER_BAY,
    "boxLateral": BOX_LATERAL, "fastLane": FAST_LANE,
}


def numbered(kappa, step, shift, length):
    local = box(kappa, 6.0)
    reach = int(round(TURN_SNAP / step))
    out = []
    for number, raw in TURNS_RAW:
        guess = (raw - shift) % length
        window = (int(round(guess / step)) + np.arange(-reach, reach + 1)) % len(local)
        best = int(window[np.argmax(np.abs(local[window]))])
        out.append({"number": number, "distance": round(best * step, 1), "side": "left" if local[best] > 0 else "right"})
    return out


def arc_share(s, a, b, lead, trail, length):
    inside = on_arc(s, (a - lead) % length, (b + trail) % length, length)
    rise = eased(((s - (a - lead)) % length) / max(lead, 1.0))
    fall = eased((((b + trail) - s) % length) / max(trail, 1.0))
    return np.where(inside, np.minimum(rise, fall), 0.0)


def runoff(s, values, kappa_s, turns, surfaces, length, pit):
    half = values["width"] / 2
    kerbed = {side: np.zeros(len(s), bool) for side in ("left", "right")}
    for span in surfaces:
        kerbed[span["side"]] |= on_arc(s, span["from"], span["to"], length)
    broad = box(kappa_s, 30.0)
    step = length / len(s)
    reach_before = int(round(RUNOFF_BEFORE / step))
    reach_after = int(round(RUNOFF_AFTER / step))
    outside = {"left": np.zeros(len(s)), "right": np.zeros(len(s))}
    for side, sign in (("left", -1), ("right", 1)):
        pull = np.clip(sign * broad * 400.0, 0, 1)
        spread = pull.copy()
        for k in range(-reach_after, reach_before + 1, 2):
            spread = np.maximum(spread, np.roll(pull, -k))
        outside[side] = box(spread, 20.0)
    gravel_share = {"left": np.zeros(len(s)), "right": np.zeros(len(s))}
    gravel_from = {"left": np.full(len(s), np.inf), "right": np.full(len(s), np.inf)}
    for number, side, lead, trail, band in GRAVEL:
        apex = next(t["distance"] for t in turns if t["number"] == number)
        share = arc_share(s, apex, apex, -lead, trail, length)
        gravel_share[side] = np.maximum(gravel_share[side], share)
        gravel_from[side] = np.where(share > 0.5, np.minimum(gravel_from[side], band), gravel_from[side])
    pit_rows = on_arc(s, pit["entry"], pit["exit"], length)
    sealed, gravel = [], []
    metres = np.arange(0, int(length))
    rows = np.clip(np.round(metres / step).astype(int), 0, len(s) - 1)
    for metre, i in zip(metres, rows):
        for side, sign in (("left", 1), ("right", -1)):
            wall = values[side][i]
            edge = half[i] + (KERB_WIDTH if kerbed[side][i] else RUNOFF)
            limit = wall - WALL_GAP
            if side == "right" and pit_rows[i]:
                limit = min(limit, values["lane"][i] - ENTRY_LANE / 2 - 0.5)
            if limit <= edge + 0.5:
                continue
            reach = SEALED_STRAIGHT + (SEALED_OUTSIDE - SEALED_STRAIGHT) * outside[side][i]
            reach = max(reach, SEALED_INSIDE * (1 - outside[side][i]) + SEALED_STRAIGHT * outside[side][i])
            if gravel_share[side][i] > 0.5:
                band = gravel_from[side][i]
                seal_end = min(edge + band, limit)
                sealed.append([float(metre), *sorted((sign * quarter(edge), sign * quarter(seal_end)))])
                if limit - seal_end > 1.0:
                    gravel.append([float(metre), *sorted((sign * quarter(seal_end), sign * quarter(limit)))])
                continue
            seal_end = min(edge + reach, limit)
            sealed.append([float(metre), *sorted((sign * quarter(edge), sign * quarter(seal_end)))])
    return sealed, gravel


def outside_share(kappa_s, length, sign):
    step = length / len(kappa_s)
    broad = box(kappa_s, 30.0)
    pull = np.clip(sign * broad * 400.0, 0, 1)
    spread = pull.copy()
    for k in range(-int(round(RUNOFF_AFTER / step)), int(round(RUNOFF_BEFORE / step)) + 1):
        spread = np.maximum(spread, np.roll(pull, -k))
    return np.clip(box(spread, 20.0), 0, 1)


def limited(values, rate):
    out = values.copy()
    count = len(out)
    for _ in range(2):
        for k in range(1, 2 * count):
            i = k % count
            out[i] = min(out[i], out[i - 1] + rate)
        for k in range(2 * count - 2, -1, -1):
            i = k % count
            out[i] = min(out[i], out[(i + 1) % count] + rate)
    return out


def shaped_walls(s, values, length):
    step = length / len(s)
    half = values["width"] / 2
    floor = half + KERB_WIDTH + 1.0
    main = on_arc(s, MAIN_STRAIGHT[0] % length, MAIN_STRAIGHT[1] % length, length)
    for side, sign in (("left", -1), ("right", 1)):
        out = outside_share(values["kappa"], length, sign)
        inside = outside_share(values["kappa"], length, -sign) * (1 - out)
        cap = half + WALL_STRAIGHT + (WALL_OUTSIDE - WALL_STRAIGHT) * out + (WALL_INSIDE - WALL_STRAIGHT) * inside
        wall = np.minimum(values[side], cap)
        if side == "left":
            wall = np.where(main, np.minimum(wall, MAIN_STRAIGHT_LEFT), wall)
        wall = box(limited(wall, WALL_SLOPE * step), WALL_SMOOTHING)
        values[side] = np.maximum(wall, floor)


def fitted_lap(root):
    osm = Osm(root / "source" / "osm.json")
    for _ in range(3):
        lap = lap_path(osm)
        raw, raw_length, _ = densify(lap, np.zeros(len(lap)))
        smooth = smooth_path(raw, raw_length, calmed)
        smooth_length = float(np.sum(np.linalg.norm(np.roll(smooth, -1, 0) - smooth, axis=1)))
        osm.scale *= LAP_LENGTH / smooth_length
    return osm, raw, raw_length, smooth


def build(root):
    osm, raw, raw_length, smooth = fitted_lap(root)
    step0 = raw_length / len(smooth)
    raw_kappa = curvature(smooth, step0)
    t1_window = (int(round(TURNS_RAW[0][1] / step0)) + np.arange(-160, 161)) % len(smooth)
    t1_raw = int(t1_window[np.argmax(np.abs(box(raw_kappa, 6.0)[t1_window]))]) * step0
    shift = t1_raw - LIGHTS_BEFORE_T1 - TIMING_LINE_BEFORE_START
    start = smooth[int(round(shift / step0)) % len(smooth)]
    path, _ = rolled(smooth, np.zeros(len(smooth)), start)
    length = float(np.sum(np.linalg.norm(np.roll(path, -1, 0) - path, axis=1)))
    step = length / len(path)
    kappa = curvature(path, step)
    fine_s = np.arange(len(path)) * step
    t1 = (t1_raw - shift) % length
    width = box(width_profile(fine_s, length), WIDTH_SMOOTHING)
    half = width / 2
    left, right = walls(osm, path, kappa, half, step)
    lane, first, last = lane_profile(osm, path, half)
    entry = first * step
    exit_ = (last * step + PIT_EXIT_AFTER) % length
    found = corners(kappa, step)
    surfaces = [{**k, "width": KERB_WIDTH} for k in kerbs(kappa, found, length)]
    s, xy, values = resample(path, {"width": width, "left": left, "right": right, "lane": lane, "kappa": kappa}, length)
    values["lane"] = held_out(s, values["lane"], length, ((entry, PIT_WALL_START + 40.0, False), (PIT_WALL_END - 40.0, exit_, True)))
    values["lane"] = converged(s, values["lane"], values["width"] / 2, length, exit_)
    shaped_walls(s, values, length)
    values["right"] = pit_side(s, values["right"], values["lane"], length, entry, exit_)
    turns = numbered(kappa, step, shift, length)
    pit = right_pit_lane(s, xy, values, length, entry, exit_, PIT_LAYOUT)
    sealed, gravel = runoff(s, values, values["kappa"], turns, surfaces, length, pit)
    centerline = centerline_rows(xy, values)
    start_line = TIMING_LINE_BEFORE_START
    grid = [
        {
            "distance": round(start_line - GRID_BEHIND_LIGHTS - GRID_SPACING * slot, 3),
            "offset": GRID_LATERAL if slot % 2 == 0 else -GRID_LATERAL,
        }
        for slot in range(GRID_SLOTS)
    ]
    track = {
        "id": root.name,
        "name": "Pearl Oasis Circuit",
        "length": round(length, 3),
        "width": WIDTH,
        "runoff": RUNOFF,
        "sideSurface": "asphalt-lines",
        "maxRadius": MAX_RADIUS,
        "local": {"station": "OBBI", "precipitation": 70, "timeOfDay": 20.0, "latitude": 26.0325, "longitude": 50.5106, "altitude": 7},
        "centerline": centerline,
        "surfaces": surfaces,
        "gravel": gravel,
        "sealed": sealed,
        "pitLane": pit,
        "sectors": [round((v - shift) % length, 1) for v in SECTORS_RAW],
        "startLine": start_line,
        "grid": grid,
        "turns": turns,
        "straights": straights(kappa, step, length),
        "speedTrap": round(t1 - SPEED_TRAP_BEFORE_T1, 1),
    }
    report = {
        "rawLength": round(float(raw_length), 1),
        "scale": round(float(osm.scale), 6),
        "length": round(length, 1),
        "timingShift": round(float(shift), 1),
        "deviation": round(float(np.max(np.min(np.linalg.norm(raw[::8, None, :] - smooth[None, ::8, :], axis=2), axis=1))), 2),
        "minRadius": round(float(1 / np.max(np.abs(box(kappa, 2.0)))), 1),
        "turns": [(t["number"], t["distance"], t["side"]) for t in turns],
        "width": [round(float(width.min()), 2), round(float(width.max()), 2)],
        "walls": [round(float(v), 1) for v in (left.min(), np.median(left), left.max(), right.min(), np.median(right), right.max())],
        "pit": [pit["entry"], pit["wallStart"], pit["garageStart"], pit["garageEnd"], pit["wallEnd"], pit["exit"]],
        "straights": track["straights"],
        "sectors": track["sectors"],
        "kerbs": len(surfaces),
        "gravel": len(gravel),
        "sealed": len(sealed),
    }
    return track, report


def main():
    root = Path(sys.argv[1] if len(sys.argv) > 1 else "content/tracks/pearl-oasis")
    track, report = build(root)
    (root / "track.json").write_text(json.dumps(track, indent=1) + "\n")
    print(json.dumps(report))


if __name__ == "__main__":
    main()
