import json
import sys
from pathlib import Path

import numpy as np
from scipy.interpolate import PchipInterpolator
from scipy.ndimage import gaussian_filter1d

import open_corner
from boulevard_geo import PIT_LANE, START_LINE, STREETS, TIMING_LINE, Osm, Terrain
from boulevard_survey import SIDES, Stretch
from training import merged, spans

STEP = 0.25
SPACING = 2.0
MAX_RADIUS = 2000.0
CURVE_SMOOTHING = 11.0
TIGHT_SMOOTHING = 24.0
TIGHT_FROM = 1 / 32
TIGHT_FULL = 1 / 16
TIGHT_REACH = 30.0
DRIFT_SIGMA = 120.0
HEIGHT_SIGMA = 40.0
WIDTH_SMOOTHING = 60.0
BORDER = 0.5
VERGE = 0.4
RUNOFF_BEFORE = 50.0
RUNOFF_AFTER = 90.0
RUNOFF_RAMP = 30.0
RUNOFFS = ((-1, 285.0, 420.0, 11.0),)
OPENINGS = {
    "left": (
        (1553.6, 0.0), (1569.5, 9.0), (1589.5, 9.0), (1607.5, 0.0),
        (2053.0, 0.0), (2060.0, 9.2), (2089.0, 10.0), (2115.0, 0.0),
        (2230.0, 0.0), (2246.0, 3.8), (2262.0, 3.4), (2280.0, 0.0),
        (3211.0, 0.0), (3231.0, 8.5), (3264.0, 8.5), (3284.0, 0.0),
    ),
    "right": (
        (1557.5, 0.0), (1580.6, 6.2), (1597.4, 3.6), (1611.5, 0.0),
        (2046.0, 0.0), (2052.0, 1.7), (2062.0, 6.0), (2070.0, 9.5), (2142.0, 10.0), (2171.0, 3.0), (2182.0, 0.0),
        (3264.0, 0.0), (3266.0, 16.0), (3285.0, 16.0), (3297.0, 0.0),
        (5222.0, 0.0), (5230.0, 16.0), (5242.0, 16.0), (5257.0, 0.0),
        (5259.0, 2.2), (5271.5, 2.2), (5280.0, 0.0),
    ),
}
OUTER_LINES = {
    "right": (
        (
            (3240.0, 5.9), (3246.0, 7.1), (3252.0, 8.0), (3258.0, 9.3), (3263.0, 10.6), (3268.0, 12.1), (3271.0, 12.7),
            (3274.0, 12.4), (3277.0, 11.4), (3280.0, 10.0), (3284.0, 7.9), (3288.0, 6.3), (3292.0, 5.5), (3298.0, 5.2),
        ),
        (
            (5190.0, 8.3), (5194.0, 8.7), (5198.0, 9.6), (5202.0, 10.3), (5206.0, 10.9), (5210.0, 11.4), (5214.0, 12.0),
            (5218.0, 12.5), (5222.0, 12.6), (5226.0, 12.3), (5230.0, 12.0), (5234.0, 11.6), (5238.0, 11.0), (5242.0, 9.9),
            (5246.0, 8.2), (5250.0, 6.6), (5254.0, 5.6), (5258.0, 5.4),
        ),
    ),
}
OUTER_ROOM = 0.6
LANE_CLOSING = 0.1
ESCAPES = ((3238.0, 70.0, 12.0), (5192.5, 60.0, 12.0))
ESCAPE_LEAD = 24.0
ESCAPE_SMOOTHING = 4.0
ESCAPE_CLOSE = 1.5
ESCAPE_BLOCK = 1.8
BOLLARDS = ((7, 2.0, 0.0), (8, 2.0, 0.0), (12, 4.0, 2.5), (14, 2.0, 2.5), (15, 2.0, 0.0),)
BOLLARD_SET = -0.28
INSIDE_SHARE = 0.45
APEX_VERGE = 0.4
WALL_SMOOTHING = 30.0
KERB_WIDTH = 1.2
KERBS = {
    "left": (
        (297.0, 326.0), (1756.3, 2034.3, 0.7), (2066.2, 2084.0), (2243.3, 2263.2), (3254.2, 3273.4),
        (5217.1, 5237.8),
    ),
    "right": (
        (193.6, 285.5), (349.0, 418.0), (527.0, 687.0), (1580.6, 1597.4), (2102.9, 2134.5),
        (5259.1, 5271.4),
    ),
}
KERB_ROOM = 0.55
KERB_EASE = 16.0
KERB_SHARE = 0.5
EXIT_SHARE = 0.25
EXIT_KERB = 14.0
KERB_LONGEST_PAUSE = 6.0
KERB_SHORTEST = 10.0
CORNER_KAPPA = 1 / 140
CORNER_MIN_TURN = np.radians(20)
GRID_SLOTS = 22
GRID_SPACING = 8.0
GRID_LATERAL = 3.5
GRID_BEHIND = 16.0
ROUND = 4
DEFAULT_WIDTH = 12.2
SIMULATOR_WIDTH = 8.0
PADDOCK_WIDTH = 13.2
TURNS = (
    (1, 318), (2, 410), (3, 589), (4, 714), (5, 1601), (6, 1846), (7, 2077), (8, 2107), (9, 2275),
    (10, 2764), (11, 3041), (12, 3257), (13, 3923), (14, 5234), (15, 5268), (16, 5321), (17, 6058),
)
TURN_SNAP = 20.0
PIT_ENTRY = 5995.0
PIT_EXIT = 385.0
PIT_REJOIN = 396.0
PIT_WALL_START = 6140.0
PIT_WALL_END = 292.0
PIT_LANE_PATH = (
    (5995, 4.3), (6020, 4.8), (6045, 7.0), (6070, 11.5), (6090, 16.0), (6110, 20.3), (6135, 25.8), (6150, 28.0),
    (6162, 28.8), (6173, 27.8), (6183, 23.4), (6193, 16.6), (6202, 12.4), (6210, 11.6), (6495, 11.6), (6509, 12.6),
    (6524, 14.4), (6536, 14.8), (6548, 14.2), (6560, 12.6), (6572, 10.6), (6584, 8.4), (6596, 6.3), (6610, 4.6),
)
PIT_OUTER_WALL = (
    (5714, 6.0), (5734, 7.9), (5754, 9.0), (5774, 9.9), (5794, 10.4), (5824, 11.5), (5844, 12.5), (5894, 13.9),
    (5944, 15.4), (5995, 13.6), (6015, 14.3), (6035, 17.5), (6087, 20.0), (6110, 24.0), (6140, 29.0), (6160, 31.0),
    (6182, 31.5), (6190, 31.0), (6198, 24.0), (6504, 24.0), (6514, 21.5), (6530, 20.5), (6550, 18.0), (6570, 14.0),
    (6586, 10.5), (6599, 8.4),
)
PIT_PATH_SMOOTHING = 9
PIT_LINE_STEP = 3.0
PIT_LINES = (
    ((6110, 18.0), (6135, 23.4), (6150, 25.8), (6162, 26.6), (6172, 25.3), (6181, 21.6), (6189, 16.2), (6197, 12.0),
     (6205, 10.0), (6213, 9.65), (6495, 9.65), (6505, 10.2), (6515, 11.3), (6530, 12.4), (6542, 12.2), (6555, 10.6),
     (6566, 9.0), (6585, 6.6), (6598, 4.2)),
    ((6170, 30.0), (6177, 28.9), (6185, 24.3), (6193, 18.5), (6202, 14.6), (6210, 13.7)),
    ((6504, 13.7), (6510, 15.4), (6522, 17.6), (6530, 18.0), (6544, 17.3), (6558, 15.0), (6570, 12.5), (6582, 10.0),
     (6592, 8.4)),
)
PIT_GORES = (
    {
        "near": ((6540.5, 6.85), (6569.6, 6.85)),
        "far": ((6540.5, 11.85), (6544, 11.55), (6549, 11.0), (6554, 10.35), (6559, 9.5), (6564, 8.5), (6569.6, 7.1)),
    },
)
PIT_LIMITS = ((6140.2, 24.4, 29.4), (6505.0, 9.65, 13.7))
PIT_WALL = 7.1
PIT_WALL_DECK = 2.3
PIT_WALL_STEP = 0.3
PIT_DECK_RAMP = 6.0
PIT_BANNERS = {"rail": ["revracers 26", "maison"]}
PIT_LANE_SIGN = 16.0
PIT_BARRIER = 32.0
PIT_SPEED = 80
GARAGE_FRONT = 24.0
GARAGE_START = 6200.0
GARAGE_END = 290.0
GARAGE_BAYS = 25
FAST_LANE = 11.6
FAST_LANE_WIDTH = 4.0
PIT_BAND = 1.3
BOX_LATERAL = 18.2
PLAYER_BAY = 7
STRAIGHTS = ((760.0, 1562.0), (3341.5, 5135.2))


def box(values, width):
    count = max(1, int(round(width / STEP)))
    if count <= 1:
        return values
    kernel = np.ones(count) / count
    padded = np.concatenate([values[-count:], values, values[:count]])
    return np.convolve(padded, kernel, "same")[count:-count]


def wrap_angle(a):
    return (a + np.pi) % (2 * np.pi) - np.pi


def densify(points, values):
    closed = np.vstack([points, points[:1]])
    seg = np.linalg.norm(np.diff(closed, axis=0), axis=1)
    s = np.concatenate([[0.0], np.cumsum(seg)])
    length = s[-1]
    count = int(round(length / STEP))
    fine = np.arange(count) * length / count
    x = np.interp(fine, s, closed[:, 0])
    y = np.interp(fine, s, closed[:, 1])
    owner = np.searchsorted(s, fine, side="right") - 1
    return np.stack([x, y], 1), length, values[np.clip(owner, 0, len(values) - 1)]


def smooth_path(raw, length, calm=None):
    count = len(raw)
    step = length / count
    delta = np.roll(raw, -1, 0) - raw
    heading = np.arctan2(delta[:, 1], delta[:, 0])
    kappa = wrap_angle(np.roll(heading, -1) - heading) / step
    gentle = box(box(kappa, CURVE_SMOOTHING), CURVE_SMOOTHING)
    tight = box(box(kappa, TIGHT_SMOOTHING), TIGHT_SMOOTHING)
    share = np.clip((np.abs(gentle) - TIGHT_FROM) / (TIGHT_FULL - TIGHT_FROM), 0, 1)
    share = box(windowed_max(share, TIGHT_REACH, TIGHT_REACH), TIGHT_REACH)
    raw_kappa = kappa
    kappa = gentle + (tight - gentle) * share
    if calm is not None:
        kappa = calm(raw_kappa, kappa)
    total = kappa.sum() * step
    kappa *= 2 * np.pi * np.sign(total) / total
    turned = np.concatenate([[0.0], np.cumsum(kappa[:-1]) * step])
    best = None
    for offset in np.linspace(-0.2, 0.2, 81):
        h = heading[0] + offset + turned
        steps = np.stack([np.cos(h), np.sin(h)], 1) * step
        p = raw[0] + np.concatenate([[[0.0, 0.0]], np.cumsum(steps, 0)[:-1]])
        error = p[-1] + steps[-1] - raw[0]
        p -= np.outer(np.arange(count) / count, error)
        score = np.mean(np.sum((p - raw) ** 2, 1))
        if best is None or score < best[0]:
            best = (score, p)
    path = best[1]
    drift = path - raw
    sigma = DRIFT_SIGMA / step
    drift = np.stack([gaussian_filter1d(drift[:, k], sigma, mode="wrap") for k in range(2)], 1)
    return path - drift


def curvature(path, step):
    delta = np.roll(path, -1, 0) - np.roll(path, 1, 0)
    heading = np.unwrap(np.arctan2(delta[:, 1], delta[:, 0]))
    return np.gradient(heading) / step


def windowed_max(values, before, after):
    lead = int(round(before / STEP))
    trail = int(round(after / STEP))
    out = values.copy()
    for shift in range(-trail, lead + 1, 4):
        out = np.maximum(out, np.roll(values, -shift))
    return out


def runoff_profile(count, step, side):
    s = np.arange(count) * step
    out = np.zeros(count)
    for sign, begin, end, width in RUNOFFS:
        if sign != side:
            continue
        rise = np.clip((s - begin + RUNOFF_RAMP) / RUNOFF_RAMP, 0, 1)
        fall = np.clip((end + RUNOFF_RAMP - s) / RUNOFF_RAMP, 0, 1)
        out = np.maximum(out, width * np.minimum(rise, fall))
    return out


def walls(kappa, half, step):
    local = np.abs(box(kappa, 10.0))
    broad = box(kappa, 30.0)
    floor = half + BORDER + APEX_VERGE
    base = half + BORDER + VERGE
    cap = np.where(local > 1e-6, INSIDE_SHARE / np.maximum(local, 1e-6), np.inf)
    inside = np.clip(cap, floor, base)
    leftward = windowed_max(np.clip(broad, 0, None), RUNOFF_BEFORE, RUNOFF_AFTER)
    rightward = windowed_max(np.clip(-broad, 0, None), RUNOFF_BEFORE, RUNOFF_AFTER)
    turning_left = leftward >= rightward
    count = len(kappa)
    left = box(np.where(turning_left, inside, base), WALL_SMOOTHING) + runoff_profile(count, step, 1)
    right = box(np.where(turning_left, base, inside), WALL_SMOOTHING) + runoff_profile(count, step, -1)
    return np.maximum(left, floor), np.maximum(right, floor)


def frames(path):
    delta = np.roll(path, -1, 0) - np.roll(path, 1, 0)
    tangent = delta / np.linalg.norm(delta, axis=1)[:, None]
    return tangent, np.stack([-tangent[:, 1], tangent[:, 0]], 1)


def ray_span(base, ray, frame, limits):
    lo, hi = 0.0, np.inf
    for axis, (a, b) in zip(frame, limits):
        p0, dp = base @ axis, ray @ axis
        if abs(dp) < 1e-9:
            if not a <= p0 <= b:
                return np.inf, 0.0
            continue
        t1, t2 = sorted(((a - p0) / dp, (b - p0) / dp))
        lo, hi = max(lo, t1), min(hi, t2)
    return lo, hi


def escape_road(path, step, wall, start, reach, width):
    i0 = int(round(start / step)) % len(path)
    _, normal = frames(path)
    foot = path - normal * wall[:, None]
    along = foot[i0] - foot[(i0 - int(round(ESCAPE_LEAD / step))) % len(path)]
    along = along / np.linalg.norm(along)
    across = np.array([-along[1], along[0]])
    near = float((foot[i0] - path[i0]) @ across)
    return i0, (along, across), ((0.0, reach), (near, near + width))


def escape_walls(path, step, half, wall):
    _, normal = frames(path)
    out = wall.copy()
    for start, reach, width in ESCAPES:
        i0, frame, limits = escape_road(path, step, wall, start, reach, width)
        for i in (i0 + np.arange(int(round(2 * reach / step)))) % len(path):
            lo, hi = ray_span(path[i] - path[i0], -normal[i], frame, limits)
            if lo <= half[i] + BORDER and hi > out[i]:
                out[i] = hi
    out = np.maximum(wall, box(out, ESCAPE_SMOOTHING))
    count = len(path)
    for start, reach, _ in ESCAPES:
        rows = (int(round(start / step)) + np.arange(int(round(2 * reach / step)))) % count
        peak = int(rows[np.argmax(out[rows])])
        span = int(np.ceil((out[peak] - wall[peak]) / (ESCAPE_CLOSE * step)))
        for k in range(peak + 1, peak + span + 1):
            out[k % count] = max(out[k % count], out[(k - 1) % count] - ESCAPE_CLOSE * step)
    return out


def props(path, step, half, right, plain, turns):
    tangent, normal = frames(path)
    count = len(path)
    out = []
    for number, ahead, behind in BOLLARDS:
        turn = next(t for t in turns if t["number"] == number)
        i = int(round((turn["distance"] + ahead) / step)) % count
        sign = 1 if turn["side"] == "left" else -1
        out.append({"kind": "bollard", "distance": round(i * step, 2), "lateral": round(sign * (half[i] + KERB_WIDTH + BOLLARD_SET + behind), 2), "turn": 0.0})
    for start, reach, width in ESCAPES:
        i0, (_, across), _ = escape_road(path, step, plain, start, reach, width)
        rows = (i0 + np.arange(int(round(2 * reach / step)))) % count
        i = int(rows[np.argmax(right[rows])])
        turn = float(np.arctan2(tangent[i][0] * across[1] - tangent[i][1] * across[0], tangent[i] @ across))
        out.append({"kind": "block", "distance": round(i * step, 2), "lateral": round(ESCAPE_BLOCK - float(right[i]), 2), "turn": round(turn, 4)})
    return out


def corners(kappa, step):
    count = len(kappa)
    local = box(kappa, 6.0)
    out = []
    for begin, size in spans(np.abs(local) > CORNER_KAPPA):
        rows = (begin + np.arange(size)) % count
        turn = float(local[rows].sum() * step)
        if abs(turn) < CORNER_MIN_TURN:
            continue
        apex = int(rows[np.argmax(np.abs(local[rows]))])
        out.append({"rows": rows, "turn": turn, "apex": apex})
    return out


def kerbs():
    out = [
        {"kind": "kerb", "side": side, "from": start, "to": end, "width": width[0] if width else KERB_WIDTH}
        for side, rows in KERBS.items()
        for start, end, *width in rows
    ]
    return sorted(out, key=lambda k: k["from"])


def pockets(kappa, found, length):
    count = len(kappa)
    step = length / count
    local = box(kappa, 6.0)
    masks = {"left": np.zeros(count, bool), "right": np.zeros(count, bool)}
    for corner in found:
        reach = int(round(30 / step))
        window = (corner["rows"][0] - reach + np.arange(len(corner["rows"]) + 2 * reach)) % count
        sign = np.sign(corner["turn"])
        strength = np.abs(local[window]) * (np.sign(local[window]) == sign)
        peak = strength.max()
        inside = "left" if sign > 0 else "right"
        outside = "right" if sign > 0 else "left"
        masks[inside][window[strength >= KERB_SHARE * peak]] = True
        apex = int(np.argmax(strength))
        tail = np.flatnonzero(strength[apex:] >= EXIT_SHARE * peak)
        last = apex + int(tail.max())
        masks[outside][window[apex + (last - apex) // 3 : last + 1]] = True
        masks[outside][(window[last] + np.arange(1, int(round(EXIT_KERB / step)))) % count] = True
    out = []
    for side, mask in masks.items():
        for begin, size in spans(merged(mask, KERB_LONGEST_PAUSE)):
            if size * step < KERB_SHORTEST:
                continue
            out.append({
                "side": side,
                "from": round(begin * step % length, 3),
                "to": round((begin + size) * step % length, 3),
            })
    return out


def kerb_room(wall, half, set_back, side, length):
    count = len(wall)
    step = length / count
    kerbed = np.zeros(count)
    for span in set_back:
        if span["side"] != side:
            continue
        rows = np.arange(int(span["from"] / step), int(span["from"] / step) + int(round(((span["to"] - span["from"]) % length) / step)) + 1) % count
        kerbed[rows] = 1.0
    need = half + KERB_WIDTH + KERB_ROOM
    eased = np.clip(box(kerbed, KERB_EASE) * 2, 0, 1)
    return np.maximum(wall, wall + (need - wall) * eased)


def width_of(tags):
    name = tags.get("name", "")
    if tags.get("highway") == "raceway":
        return PADDOCK_WIDTH
    for road, width in STREETS:
        if name == road:
            return width
    return DEFAULT_WIDTH


def circuit_chain(osm):
    chain = osm.circuit_nodes()
    if chain[0] == chain[-1]:
        chain = chain[:-1]
    first = chain.index(TIMING_LINE)
    return chain[first:] + chain[:first]


def node_widths(osm, chain):
    width = {}
    for member in osm.relations[16696508]["members"]:
        if member["type"] != "way" or member["role"] not in ("forward", "backward"):
            continue
        tags = osm.shapes.get(member["ref"], osm.ways[member["ref"]]).get("tags", {})
        for node in osm.ways[member["ref"]]["nodes"][1:]:
            width[node] = width_of(tags)
    return np.array([width.get(node, DEFAULT_WIDTH) for node in chain])


# The road relation switches carriageways at Koval and follows the normal
# diagonal slip road at Harmon. The race uses the full intersections. Anchor
# the temporary route to the mapped approaches (local east, north in metres).
RACE_LINKS = (
    # Round the approach to Sands before the crossing.
    (12638889521, 11052835397, (
        (191, 1468), (194, 1482), (192, 1495), (184, 1505),
    )),
    (5717469570, 137402151, (
        (-96, 1517), (-136, 1519), (-172, 1523), (-209, 1533),
    )),
    (11348729066, 2852160864, (
        (-953.5, -17), (-913, -17), (-863, -67), (-852, -74),
    )),
)


def race_route(osm):
    chain = circuit_chain(osm)
    points = osm.local([osm.nodes[n] for n in chain]).tolist()
    widths = node_widths(osm, chain).tolist()
    for entry, exit_node, link in reversed(RACE_LINKS):
        a, b = chain.index(entry), chain.index(exit_node)
        points[a + 1:b] = link
        widths[a + 1:b] = np.linspace(widths[a], widths[b], len(link) + 2)[1:-1]
    return np.array(points), np.array(widths)


def row_spacing(length):
    return length / round(length / SPACING)


def resample(position, values, length, fine=None):
    count = int(round(length / SPACING))
    fine = np.arange(len(position)) * length / len(position) if fine is None else fine
    s = np.arange(count) * length / count
    x = np.interp(s, fine, position[:, 0], period=length)
    y = np.interp(s, fine, position[:, 1], period=length)
    return s, np.stack([x, y], 1), {k: np.interp(s, fine, v, period=length) for k, v in values.items()}


def on_arc(s, start, end, length):
    return (s - start) % length <= (end - start) % length


def eased(t):
    t = np.clip(t, 0, 1)
    return t * t * (3 - 2 * t)


def outer_lines(s, values):
    out = {}
    for side, tables in OUTER_LINES.items():
        lines = np.full(len(s), np.nan)
        for table in tables:
            along, lateral = np.array(table).T
            rows = np.flatnonzero((s >= along[0]) & (s <= along[-1]))
            lines[rows] = PchipInterpolator(along, lateral)(s[rows])
            ends = rows[[0, -1]]
            lines[ends] = values["width"][ends] / 2
            values[side][rows] = np.maximum(values[side][rows], lines[rows] + OUTER_ROOM)
        out[side] = lines
    return out


def edged(point, lines, i):
    return point | {side: round(float(line[i]), 3) for side, line in lines.items() if np.isfinite(line[i])}


def pit_profile(table, s, length):
    first, last = table[0][0], table[-1][0]
    fine = np.arange(first - 60.0, last + 60.0)
    lateral = np.interp(fine, *np.array(table, float).T)
    kernel = np.ones(PIT_PATH_SMOOTHING) / PIT_PATH_SMOOTHING
    for _ in range(3):
        lateral = np.convolve(np.pad(lateral, PIT_PATH_SMOOTHING // 2, "edge"), kernel, "valid")
    return np.interp((s - first) % length, fine - first, lateral)


def pit_trace(table, length):
    first, last = table[0][0], table[-1][0]
    along = np.linspace(first, last, max(2, round((last - first) / PIT_LINE_STEP) + 1))
    return [[round(float(s), 2), round(float(l), 3)] for s, l in zip(along, pit_profile(table, along, length))]


def pit_walls(s, left, length):
    wall = np.maximum(pit_profile(PIT_OUTER_WALL, s, length), left)
    garages = on_arc(s, GARAGE_START, GARAGE_END, length)
    return np.where(garages, GARAGE_FRONT, np.where(on_arc(s, PIT_OUTER_WALL[0][0], PIT_EXIT, length), wall, left))


def pit_lane(s, xy, values, length):
    rows = np.flatnonzero(on_arc(s, PIT_ENTRY, PIT_REJOIN, length))
    rows = rows[np.argsort((s[rows] - PIT_ENTRY) % length)]
    forward = np.roll(xy, -1, 0) - np.roll(xy, 1, 0)
    forward /= np.linalg.norm(forward, axis=1)[:, None]
    normal = np.stack([-forward[:, 1], forward[:, 0]], 1)
    lane = xy[rows] + normal[rows] * pit_profile(PIT_LANE_PATH, s[rows], length)[:, None]
    spacing = ((GARAGE_END - GARAGE_START) % length) / GARAGE_BAYS
    return {
        "side": "left",
        "entry": PIT_ENTRY,
        "pavedFrom": PIT_OUTER_WALL[0][0],
        "wallStart": PIT_WALL_START,
        "wallEnd": PIT_WALL_END,
        "exit": PIT_EXIT,
        "rejoin": PIT_REJOIN,
        "pitWall": PIT_WALL,
        "speedLimit": PIT_SPEED,
        "centerline": [
            {"x": round(float(p[0]), ROUND), "y": round(float(h), ROUND), "z": round(float(-p[1]), ROUND)}
            for p, h in zip(lane, values["height"][rows])
        ],
        "garageStart": GARAGE_START,
        "garageEnd": GARAGE_END,
        "garageFront": GARAGE_FRONT,
        "pitWallDeck": PIT_WALL_DECK,
        "pitWallStep": PIT_WALL_STEP,
        "deckStart": PIT_WALL_START,
        "deckEnd": PIT_WALL_END,
        "deckRamp": PIT_DECK_RAMP,
        "pitLaneSign": PIT_LANE_SIGN,
        "pitBarrier": PIT_BARRIER,
        "playerBay": PLAYER_BAY,
        "boxDistance": round((GARAGE_START + (PLAYER_BAY + 1) * spacing) % length, 3),
        "boxLateral": BOX_LATERAL,
        "fastLane": FAST_LANE,
        "fastLaneWidth": FAST_LANE_WIDTH,
        "bandWidth": PIT_BAND,
        "baySpacing": round(spacing, 4),
        "lines": [pit_trace(line, length) for line in PIT_LINES],
        "gores": [{edge: pit_trace(trace, length) for edge, trace in gore.items()} for gore in PIT_GORES],
        "limits": PIT_LIMITS,
        "pitWallBanners": PIT_BANNERS,
    }


def nearest_distance(path, length, point):
    i = int(np.argmin(np.sum((path - point) ** 2, 1)))
    return i * length / len(path)


def street_road(osm):
    points, road_widths = race_route(osm)
    raw, _, widths = densify(points, road_widths)
    raw_length = np.sum(np.linalg.norm(np.roll(raw, -1, 0) - raw, axis=1))
    path = smooth_path(raw, raw_length)
    step = float(np.sum(np.linalg.norm(np.roll(path, -1, 0) - path, axis=1))) / len(path)
    half = box(box(widths, WIDTH_SMOOTHING), WIDTH_SMOOTHING) / 2
    left, right = walls(curvature(path, step), half, step)
    return {"path": path, "half": half, "left": left, "right": right}, step


def build(root):
    osm = Osm(root / "source" / "osm.json")
    terrain = Terrain(root / "source" / "dem.png", osm)
    street, step = street_road(osm)
    street_length = len(street["path"]) * step
    stretch = Stretch(root, street, step, row_spacing(street_length), KERBS, OPENINGS)
    road = stretch.road(street)
    path, half, left, plain = (road[name] for name in ("path", "half", "left", "right"))
    right = escape_walls(path, step, half, plain)
    length = street_length + stretch.longer
    kappa = curvature(path, step)
    ground = stretch.heights(*(gaussian_filter1d(terrain(p), HEIGHT_SIGMA / step, mode="wrap") for p in (street["path"], path)))
    origin_height = ground[0]
    found = corners(kappa, step)
    s, xy, values = resample(
        path, {"width": 2 * half, "left": left, "right": right, "height": ground - origin_height}, length, road["s"]
    )
    surfaces = kerbs()
    set_back = [span for span in pockets(kappa, found, length) + surfaces if not stretch.holds(span["from"])]
    for side in SIDES:
        values[side] = kerb_room(values[side], values["width"] / 2, set_back, side, length)
    values["left"] = pit_walls(s, values["left"], length)
    lines = outer_lines(s, values)
    values["level"] = values["height"]
    open_corners, _ = open_corner.opened(open_corner.loaded(root), xy, values, length)
    centerline = [
        edged({
            "x": round(float(p[0]), ROUND),
            "y": round(float(values["height"][i]), ROUND),
            "z": round(float(-p[1]), ROUND),
            "width": round(float(values["width"][i]), 3),
            "camber": 0.0,
            "wallLeft": round(float(values["left"][i]), 3),
            "wallRight": round(float(values["right"][i]), 3),
        }, lines, i)
        for i, p in enumerate(xy)
    ]
    start = nearest_distance(path, length, osm.local([osm.nodes[START_LINE]])[0])
    pit = osm.local([osm.nodes[n] for n in osm.way_nodes(PIT_LANE)])
    grid = [
        {
            "distance": round(start - GRID_BEHIND - GRID_SPACING * slot, 3),
            "offset": GRID_LATERAL if slot % 2 == 0 else -GRID_LATERAL,
        }
        for slot in range(GRID_SLOTS)
    ]
    apexes = sorted(c["apex"] * step for c in found)
    local = box(kappa, 6.0)
    turns = []
    for number, approximate in TURNS:
        centre = int(round(approximate / step))
        reach = int(round(TURN_SNAP / step))
        window = (centre + np.arange(-reach, reach + 1)) % len(local)
        best = int(window[np.argmax(np.abs(local[window]))])
        turns.append({"number": number, "distance": round(best * step, 1), "side": "left" if local[best] > 0 else "right"})
    at = {turn["number"]: turn["distance"] for turn in turns}
    track = {
        "id": root.name,
        "name": "Las Vegas Circuit",
        "length": round(length, 3),
        "width": SIMULATOR_WIDTH,
        "runoff": BORDER,
        "sideSurface": "asphalt-lines",
        "laneClosing": LANE_CLOSING,
        "maxRadius": MAX_RADIUS,
        "local": {"station": "KLAS", "precipitation": 106, "timeOfDay": 22.0, "latitude": 36.1147, "longitude": -115.1728, "altitude": 620},
        "centerline": centerline,
        "surfaces": surfaces,
        "openCorners": open_corners,
        "pitLane": pit_lane(s, xy, values, length),
        "sectors": [round(at[5] + 90, 1), round(at[12] + 140, 1)],
        "startLine": round(start, 3),
        "grid": grid,
        "turns": turns,
        "straights": [list(pair) for pair in STRAIGHTS],
        "speedTrap": round(at[14] - 140, 1),
        "props": props(path, step, half, right, plain, turns),
    }
    report = {
        "length": round(length, 3),
        "longer": round(stretch.longer, 4),
        "stretch": [round(float(stretch.s[k]), 2) for k in (0, -1)],
        "width": [round(float(2 * f(stretch.half)), 2) for f in (np.min, np.median, np.max)],
        "minRadius": round(float(1 / np.max(np.abs(box(kappa, 2.0)))), 1),
        "corners": [(round(c["apex"] * step), round(np.degrees(c["turn"]))) for c in found],
        "pitLane": [round(nearest_distance(path, length, p)) for p in pit[[0, -1]]],
        "height": [round(float(ground.min() - origin_height), 2), round(float(ground.max() - origin_height), 2)],
        "apexes": [round(a) for a in apexes],
    }
    return track, report


def main():
    root = Path(sys.argv[1] if len(sys.argv) > 1 else "content/tracks/neon-boulevard")
    track, report = build(root)
    (root / "track.json").write_text(json.dumps(track, indent=1) + "\n")
    print(json.dumps(report))


if __name__ == "__main__":
    main()
