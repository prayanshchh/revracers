import json
import sys
from pathlib import Path

import numpy as np
from scipy.ndimage import median_filter

from boulevard import box, corners, curvature, densify, eased, on_arc, pit_profile, pit_trace, resample, smooth_path, windowed_max
from dunebay_geo import Osm
from dunebay_surface import survey as surface_survey

MAX_RADIUS = 2000.0
CALM_SMOOTHING = 70.0
CALM_BELOW = 1 / 700
CALM_REACH = 50.0
RULED = ((330, 1335),)
RULED_EASE = 45.0
WIDTH = 12.0
WIDEST = 14.4
LINE_ALLOWANCE = 0.1
WIDTH_SMOOTHING = 40.0
TIMING_LINE_BEFORE_START = 322.0
BARRIERS = ("wall", "fence", "block", "guard_rail", "jersey_barrier")
WALL_NEAREST = 3.2
WALL_REACH = 118.0
WALL_MEDIAN = 9.0
WALL_SMOOTHING = 6.0
WALL_DEFAULT = 30.0
INSIDE_SHARE = 0.72
INSIDE_FLOOR = 4.5
GRID_SLOTS = 22
GRID_SPACING = 8.0
GRID_LATERAL = 3.5
GRID_FRONT = 291.0
START_LIGHTS = 322.0
SPEED_TRAP = 5160.2
PIT_ENTRY = 5187.0
PIT_WALL_START = 5310.0
PIT_WALL_END = 505.0
PIT_EXIT = 600.0
PIT_REJOIN = 690.0
PIT_LANE_PATH = (
    (5187, 3.4), (5200, 4.6), (5210, 5.8), (5220, 7.2), (5232, 9.6), (5243, 11.6), (5255, 13.5), (5265, 14.5),
    (5278, 15.0), (5943, 15.0), (5963, 13.8), (5981, 11.9), (5993, 9.7), (6006, 7.0), (6026, 4.8), (6118, 4.6),
)
PIT_OUTER_WALL = (
    (5187, 18.2), (5205, 18.5), (5225, 21.5), (5245, 25.0), (5270, 26.0), (5405, 26.0), (5424, 24.0), (5875, 24.0),
    (5890, 25.3), (5910, 25.3), (5960, 24.0), (6010, 22.0), (6028, 20.0),
)
PIT_LINES = (
    ((5243, 5.6), (5255, 9.9), (5263, 11.5), (5272, 12.4), (5300, 12.7), (5943, 12.8),
     (5981, 6.8), (6006, 1.6), (6118, 1.6)),
    ((5187, 5.5), (5210, 10.7), (5232, 15.5), (5243, 16.9), (5300, 17.1), (5438, 17.1)),
    ((5795, 17.1), (5983, 17.1), (6000, 13.3), (6026, 7.0)),
)
PIT_DASHES = (((5172, 0.5), (5220, 0.6), (5243, 6.4)),)
PIT_MOUTH = (5187.0, 5243.0)
PIT_FIELD_END = 5300.0
PIT_LINE = 0.18
EDGE_LINE = 0.25
PIT_LIMITS = ((5310.2, 12.8, 25.7), (5932.6, 12.9, 23.9))
PIT_WALL = 9.9
PIT_WALL_DECK = 2.4
PIT_WALL_STEP = 0.5
PIT_DECK_RAMP = 6.0
PIT_DRAIN = (12.4, 12.68)
PIT_BANNERS = {"face": "maison", "rail": ["maison", "dune tag"]}
PIT_BARRIER = 26.0
PIT_LANE_SIGN = 16.0
PIT_SPEED = 80
GARAGE_FRONT = 24.0
GARAGE_START = 10.0
GARAGE_BAYS = 25
BAY_SPACING = 14.25
FAST_LANE = 15.0
FAST_LANE_WIDTH = 4.2
PIT_BAND = 1.0
BOX_LATERAL = 20.5
PLAYER_BAY = 7
TURNS = (
    (1, 825), (2, 1189), (3, 1411), (4, 1827), (5, 1938), (6, 2286), (7, 2700), (8, 2880), (9, 3013),
    (10, 3240), (11, 3460), (12, 3866), (13, 4040), (14, 4244), (15, 4561), (16, 5008),
)
TURN_SNAP = 40.0
STRAIGHT_LEAD = 110.0
STRAIGHT_STOP = 65.0
STRAIGHT_KAPPA = 1 / 900
STRAIGHT_SHORTEST = 420.0
ROUND = 4


def closed(points):
    return np.vstack([points, points[:1]])


def ruled(middle, first, last):
    rows = np.arange(first, last + 1) % len(middle)
    points = middle[rows]
    centre = points.mean(axis=0)
    _, _, axes = np.linalg.svd(points - centre)
    along = (points - centre) @ axes[0]
    line = centre + np.outer(along, axes[0])
    reach = np.minimum(rows - first, last - rows) if last < len(middle) else np.minimum(np.arange(len(rows)), np.arange(len(rows))[::-1])
    weight = eased(reach / RULED_EASE)[:, None]
    out = middle.copy()
    out[rows] = points + (line - points) * weight
    return out


def survey_path(source):
    survey = json.loads((source / "survey.json").read_text())
    left = np.array(survey["left"], float)
    right = np.array(survey["right"], float)
    middle = (left + right) / 2
    for first, last in RULED:
        middle = ruled(middle, first, last)
    return middle, np.linalg.norm(left - right, axis=1)


def calmed(kappa, curved):
    calm = box(box(kappa, CALM_SMOOTHING), CALM_SMOOTHING)
    straight = (np.abs(calm) < CALM_BELOW).astype(float)
    straight = box(1 - windowed_max(1 - straight, CALM_REACH, CALM_REACH), CALM_REACH)
    return curved + (calm - curved) * straight


def rolled(path, values, start):
    first = int(np.argmin(np.sum((path - start) ** 2, 1)))
    return np.roll(path, -first, 0), np.roll(values, -first)


def barrier_segments(osm):
    starts, ends = [], []
    for way in osm.tagged("barrier", BARRIERS):
        points = osm.local(way["geometry"])
        starts.append(points[:-1])
        ends.append(points[1:])
    return np.vstack(starts), np.vstack(ends)


def first_hits(path, normal, starts, ends, nearest):
    edge = ends - starts
    out = np.full(len(path), np.nan)
    for i, (point, ray) in enumerate(zip(path, normal)):
        offset = starts - point
        denominator = ray[0] * edge[:, 1] - ray[1] * edge[:, 0]
        safe = np.where(np.abs(denominator) < 1e-12, 1e-12, denominator)
        along = (offset[:, 0] * edge[:, 1] - offset[:, 1] * edge[:, 0]) / safe
        across = (offset[:, 0] * ray[1] - offset[:, 1] * ray[0]) / safe
        hit = (along > nearest[i]) & (along < WALL_REACH * 1.5) & (across >= 0) & (across <= 1)
        if hit.any():
            out[i] = along[hit].min()
    return out


def filled(values, default):
    known = np.isfinite(values)
    if not known.any():
        return np.full(len(values), default)
    index = np.arange(len(values))
    return np.interp(index, index[known], values[known], period=len(values))


def walls(osm, path, kappa, half, step):
    tangent = np.roll(path, -1, 0) - np.roll(path, 1, 0)
    tangent /= np.linalg.norm(tangent, axis=1)[:, None]
    normal = np.stack([-tangent[:, 1], tangent[:, 0]], 1)
    starts, ends = barrier_segments(osm)
    rows = slice(None, None, int(round(1.0 / step)))
    nearest = half[rows] + WALL_NEAREST
    local = np.abs(box(kappa, 8.0))
    cap = np.where(local > 1e-6, INSIDE_SHARE / np.maximum(local, 1e-6), np.inf)
    out = []
    for sign in (1, -1):
        coarse = first_hits(path[rows], sign * normal[rows], starts, ends, nearest)
        coarse = median_filter(filled(coarse, WALL_DEFAULT), int(WALL_MEDIAN), mode="wrap")
        wall = np.interp(np.arange(len(path)), np.arange(len(path))[rows], coarse, period=len(path))
        inside = np.sign(box(kappa, 8.0)) == sign
        limit = np.where(inside, np.maximum(cap, half + INSIDE_FLOOR), np.inf)
        wall = np.minimum(np.minimum(wall, limit), WALL_REACH)
        out.append(np.maximum(box(wall, WALL_SMOOTHING), half + INSIDE_FLOOR))
    return out[0], out[1]


def pit_fields(s, values, lines):
    out = []
    for line, end in ((lines[0], PIT_WALL_START), (lines[1], PIT_FIELD_END)):
        table = np.array(line)
        along = np.linspace(table[0, 0], end, round((end - table[0, 0]) / 2) + 1)
        lateral = np.interp(along, *table.T)
        track = np.interp(along, s, values["width"]) / 2
        wall = np.interp(along, s, values["right"]) - 0.1
        inside = len(out) == 0
        near = track if inside else lateral + PIT_LINE / 2
        far = np.maximum(near, lateral - PIT_LINE / 2) if inside else wall
        out.append({
            name: [[round(float(a), 2), round(float(l), 3)] for a, l in zip(along, edge)]
            for name, edge in (("near", near), ("far", far))
        })
    return out


def mouth_line(s, values):
    along = np.linspace(*PIT_MOUTH, 15)
    edge = (np.interp(along, s, values["width"]) - EDGE_LINE) / 2
    return [[round(float(a), 2), round(float(l), 3)] for a, l in zip(along, edge)]


def pit_lane(s, xy, values, length):
    layout = {
        "garageStart": GARAGE_START, "bays": GARAGE_BAYS, "baySpacing": BAY_SPACING, "wallStart": PIT_WALL_START,
        "wallEnd": PIT_WALL_END, "pitWall": PIT_WALL, "speedLimit": PIT_SPEED, "garageFront": GARAGE_FRONT,
        "pitWallDeck": PIT_WALL_DECK, "pitLaneSign": PIT_LANE_SIGN, "playerBay": PLAYER_BAY,
        "boxLateral": BOX_LATERAL, "fastLane": FAST_LANE,
    }
    values = {**values, "lane": pit_profile(PIT_LANE_PATH, s, length)}
    pit = right_pit_lane(s, xy, values, length, PIT_ENTRY, PIT_REJOIN, layout)
    lines = [pit_trace(line, length) for line in PIT_LINES]
    return {
        **pit,
        "exit": PIT_EXIT,
        "rejoin": PIT_REJOIN,
        "pitWallStep": PIT_WALL_STEP,
        "deckStart": PIT_WALL_START,
        "deckEnd": PIT_WALL_END,
        "deckRamp": PIT_DECK_RAMP,
        "pitBarrier": PIT_BARRIER,
        "fastLaneWidth": FAST_LANE_WIDTH,
        "bandWidth": PIT_BAND,
        "lines": lines,
        "dashes": [*(pit_trace(line, length) for line in PIT_DASHES), mouth_line(s, values)],
        "mouth": PIT_MOUTH,
        "fields": pit_fields(s, values, lines),
        "limits": PIT_LIMITS,
        "drain": [PIT_WALL_START, round(PIT_WALL_END + length, 3), *PIT_DRAIN],
        "pitWallBanners": PIT_BANNERS,
    }


def right_pit_lane(s, xy, values, length, entry, exit_, layout):
    rows = np.flatnonzero(on_arc(s, entry, exit_, length))
    rows = rows[np.argsort((s[rows] - entry) % length)]
    forward = np.roll(xy, -1, 0) - np.roll(xy, 1, 0)
    forward /= np.linalg.norm(forward, axis=1)[:, None]
    normal = np.stack([-forward[:, 1], forward[:, 0]], 1)
    lane = xy[rows] - normal[rows] * values["lane"][rows][:, None]
    garage_start = layout["garageStart"] % length
    garage_end = (layout["garageStart"] + layout["bays"] * layout["baySpacing"]) % length
    return {
        "side": "right",
        "entry": round(entry, 3),
        "wallStart": round(layout["wallStart"] % length, 3),
        "wallEnd": round(layout["wallEnd"] % length, 3),
        "exit": round(exit_, 3),
        "pitWall": layout["pitWall"],
        "speedLimit": layout["speedLimit"],
        "centerline": [
            {"x": round(float(p[0]), ROUND), "y": 0.0, "z": round(float(-p[1]), ROUND)} for p in lane
        ],
        "garageStart": round(garage_start, 3),
        "garageEnd": round(garage_end, 3),
        "garageFront": layout["garageFront"],
        "pitWallDeck": layout["pitWallDeck"],
        "pitLaneSign": layout["pitLaneSign"],
        "pitBarrier": layout["garageFront"],
        "playerBay": layout["playerBay"],
        "boxDistance": round((garage_start + (layout["playerBay"] + 1) * layout["baySpacing"]) % length, 3),
        "boxLateral": layout["boxLateral"],
        "fastLane": layout["fastLane"],
        "baySpacing": layout["baySpacing"],
    }


def pit_side(s, right, length):
    inside = on_arc(s, PIT_ENTRY, PIT_EXIT, length)
    return np.where(inside, pit_profile(PIT_OUTER_WALL, s, length), right)


def numbered(kappa, step):
    local = box(kappa, 6.0)
    reach = int(round(TURN_SNAP / step))
    out = []
    for number, approximate in TURNS:
        window = (int(round(approximate / step)) + np.arange(-reach, reach + 1)) % len(local)
        best = int(window[np.argmax(np.abs(local[window]))])
        out.append({"number": number, "distance": round(best * step, 1), "side": "left" if local[best] > 0 else "right"})
    return out


def straights(kappa, step, length):
    quiet = np.abs(box(kappa, 30.0)) < STRAIGHT_KAPPA
    count = len(kappa)
    out = []
    start = int(np.argmin(quiet))
    run = None
    for k in range(count + 1):
        i = (start + k) % count
        if quiet[i] and k < count:
            run = k if run is None else run
            continue
        if run is not None and (k - run) * step >= STRAIGHT_SHORTEST:
            begin = ((start + run) * step + STRAIGHT_LEAD) % length
            end = ((start + k) * step - STRAIGHT_STOP) % length
            out.append([round(begin, 1), round(end, 1)])
        run = None
    return sorted(out)


def centerline_rows(xy, values):
    return [
        {
            "x": round(float(p[0]), ROUND),
            "y": 0.0,
            "z": round(float(-p[1]), ROUND),
            "width": round(float(values["width"][i]), 3),
            "camber": 0.0,
            "wallLeft": round(float(values["left"][i]), 3),
            "wallRight": round(float(values["right"][i]), 3),
        }
        for i, p in enumerate(xy)
    ]


def build(root):
    source = root / "source"
    osm = Osm(source / "osm.json")
    middle, surveyed = survey_path(source)
    raw, _, widths = densify(middle, surveyed)
    raw_length = np.sum(np.linalg.norm(np.roll(raw, -1, 0) - raw, axis=1))
    smooth = smooth_path(raw, raw_length, calmed)
    step0 = raw_length / len(smooth)
    line = int(np.argmin(np.sum(smooth**2, 1)))
    start = smooth[(line - int(round(TIMING_LINE_BEFORE_START / step0))) % len(smooth)]
    path, widths = rolled(smooth, widths, start)
    length = float(np.sum(np.linalg.norm(np.roll(path, -1, 0) - path, axis=1)))
    step = length / len(path)
    kappa = curvature(path, step)
    width = np.clip(box(box(widths + LINE_ALLOWANCE, WIDTH_SMOOTHING), WIDTH_SMOOTHING), WIDTH, WIDEST)
    half = width / 2
    left, right = walls(osm, path, kappa, half, step)
    found = corners(kappa, step)
    s, xy, values = resample(path, {"width": width, "left": left, "right": right}, length)
    values["right"] = pit_side(s, values["right"], length)
    surface = surface_survey(source, xy, values, length, kappa, found)
    centerline = centerline_rows(xy, values)
    grid = [
        {
            "distance": round(GRID_FRONT - GRID_SPACING * slot, 3),
            "offset": GRID_LATERAL if slot % 2 == 0 else -GRID_LATERAL,
        }
        for slot in range(GRID_SLOTS)
    ]
    turns = numbered(kappa, step)
    track = {
        "id": root.name,
        "name": "Qatar Circuit",
        "length": round(length, 3),
        "width": WIDTH,
        "runoff": surface["runoff"],
        "sideSurface": "asphalt-lines",
        "maxRadius": MAX_RADIUS,
        "local": {"station": "OTHH", "precipitation": 75, "timeOfDay": 20.0, "latitude": 25.489, "longitude": 51.4497, "altitude": 12},
        "centerline": centerline,
        "surfaces": surface["kerbs"],
        "gravel": surface["gravel"],
        "sealed": surface["sealed"],
        "pitLane": pit_lane(s, xy, values, length),
        "sectors": [round(length / 3, 3), round(2 * length / 3, 3)],
        "startLine": START_LIGHTS,
        "grid": grid,
        "turns": turns,
        "straights": straights(kappa, step, length),
        "speedTrap": SPEED_TRAP,
    }
    report = {
        "rawLength": round(float(raw_length), 1),
        "length": round(length, 1),
        "deviation": round(float(np.max(np.min(np.linalg.norm(raw[::8, None, :] - smooth[None, ::8, :], axis=2), axis=1))), 2),
        "minRadius": round(float(1 / np.max(np.abs(box(kappa, 2.0)))), 1),
        "corners": [(t["number"], t["distance"], t["side"]) for t in turns],
        "width": [round(float(width.min()), 2), round(float(width.max()), 2)],
        "walls": [round(float(v), 1) for v in (left.min(), np.median(left), left.max(), right.min(), np.median(right), right.max())],
        "straights": track["straights"],
        "kerbs": len(surface["kerbs"]),
        "gravel": len(surface["gravel"]),
    }
    return track, report


def main():
    root = Path(sys.argv[1] if len(sys.argv) > 1 else "content/tracks/dune-bay")
    track, report = build(root)
    (root / "track.json").write_text(json.dumps(track, indent=1) + "\n")
    print(json.dumps(report))


if __name__ == "__main__":
    main()
