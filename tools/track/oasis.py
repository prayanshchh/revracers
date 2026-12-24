import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import median_filter, minimum_filter1d
from scipy.spatial import cKDTree

import open_corner
from oasis_geo import LAP_WAYS, Osm
from boulevard import box, curvature, densify, eased, on_arc, resample, smooth_path
from dunebay import calmed, centerline_rows, filled, first_hits, right_pit_lane, rolled, straights

MAX_RADIUS = 2000.0
LAP_LENGTH = 5412.0
WIDTH = 13.2
NARROWEST = 11.4
SURVEY_T1 = 2005
SURVEY_ORIGIN_BEFORE_T1 = 648.0
EDGE_SMOOTHING = 12.0
CENTRE_SMOOTHING = 14.0
CORNER_KAPPA = 1 / 400
CORNER_SMOOTHING = 60.0
TIMING_LINE = 5316.5
START_LIGHTS = 180.5
POLE_LINE = 150.5
GRID_SLOTS = 22
GRID_SPACING = 8.0
GRID_LATERAL = 3.5
GRID_NOSE = 2.6
PIT_ENTRY = 5184.5
PIT_WALL_START = 5367.0
GARAGE_START = 56.581
PIT_WALL_END = 410.0
PIT_EXIT = 560.0
PIT_WALL = 8.86
PIT_WALL_DECK = 3.35
PIT_DECK = (5383.0, 382.0)
PIT_DECK_RAMP = 12.0
PIT_LANE_SIGN = 16.0
PIT_SPEED = 80
GARAGE_FRONT = 28.0
GARAGE_BAYS = 25
BAY_SPACING = 12.2
FAST_LANE = 14.56
BOX_LATERAL = 23.3
PLAYER_BAY = 7
ENTRY_LANE = 4.4
LANE_HALF = 3.05
BARRIER_JOIN = 12.0
KERB_WIDTH = 1.5
RUNOFF = 0.25
TURN_SNAP = 40.0
TURNS = (
    (1, 647.2), (2, 750.3), (3, 841.2), (4, 1440.0), (5, 1695.4), (6, 1786.0), (7, 1930.8), (8, 2182.3),
    (9, 2570.0), (10, 2653.9), (11, 3387.5), (12, 3665.2), (13, 4051.7), (14, 4844.2), (15, 4923.6),
)
SECTORS = (1704.0, 3908.0)
SPEED_TRAP = 450.0
WALL_KINDS = ("wall",)
FENCE_KINDS = ("fence", "block", "guard_rail", "jersey_barrier")
WALL_NEAREST = 3.2
WALL_REACH = 118.0
WALL_DEFAULT = 30.0
WALL_MEDIAN = 9
WALL_GAP = 1.5
WALL_SLOPE = 8.0
WALL_SMOOTHING = 4.0
INSIDE_SHARE = 0.72
MAIN_STRAIGHT = (5082.0, 500.0)
STAND_WALL = ((5082.0, 30.0), (5130.0, 11.4), (5412.0 + 400.0, 11.4), (5412.0 + 480.0, 13.0), (5412.0 + 560.0, 15.0), (5412.0 + 626.0, 15.0), (5412.0 + 636.0, 21.0))
NEIGHBOUR_STEP = 1.0
NEIGHBOUR_SMOOTHING = 9
NEIGHBOUR_MARGIN = 1.0
BANK_FROM = 0.8
BANK_EASE = 0.6
BANK_ROOM = 12.0
BANK_RUN = 2.0
BANK_HIGHEST = 8.0
BANK_APART = 24
BANK_PASSES = 3
MAST_GAP = 1.2
MAST_LINK = 70.0
MAST_SLOPE = 2.5
CLASS_CELL = 0.5
CLASS_MARGIN = 140.0
PAVED, TURF = 1, 2
SPAN_STEP = 0.25
SPAN_PAUSE = 2.0
SPAN_SHORTEST = 1.0
SPAN_MEDIAN = 9
STEP_LATERAL = 0.25


def quarter(value):
    return round(float(value) / STEP_LATERAL) * STEP_LATERAL


def lap_path(osm):
    lap = osm.chain(LAP_WAYS)
    if np.linalg.norm(lap[0] - lap[-1]) < 0.5:
        lap = lap[:-1]
    return lap


def fitted_lap(root):
    osm = Osm(root / "source" / "osm.json")
    for _ in range(3):
        lap = lap_path(osm)
        raw, raw_length, _ = densify(lap, np.zeros(len(lap)))
        smooth = smooth_path(raw, raw_length, calmed)
        smooth_length = float(np.sum(np.linalg.norm(np.roll(smooth, -1, 0) - smooth, axis=1)))
        osm.scale *= LAP_LENGTH / smooth_length
    return osm, raw, raw_length, smooth


def survey_lap(root):
    osm, raw, raw_length, smooth = fitted_lap(root)
    step = raw_length / len(smooth)
    kappa = curvature(smooth, step)
    window = (int(round(SURVEY_T1 / step)) + np.arange(-160, 161)) % len(smooth)
    t1 = int(window[np.argmax(np.abs(box(kappa, 6.0)[window]))]) * step
    start = smooth[int(round((t1 - SURVEY_ORIGIN_BEFORE_T1) / step)) % len(smooth)]
    base, _ = rolled(smooth, np.zeros(len(smooth)), start)
    return osm, base


def spread(values, count):
    rows = len(values)
    return np.interp(np.arange(count) * rows / count, np.arange(rows), values, period=rows)


def left_normals(path):
    tangent = np.roll(path, -1, 0) - np.roll(path, 1, 0)
    tangent /= np.linalg.norm(tangent, axis=1)[:, None]
    return np.stack([-tangent[:, 1], tangent[:, 0]], 1)


def perimeter(path):
    return float(np.sum(np.linalg.norm(np.roll(path, -1, 0) - path, axis=1)))


def real_centre(base, centre, values, closing):
    step = perimeter(base) / len(base)
    normal = left_normals(base)
    kappa = box(curvature(base, step), CORNER_SMOOTHING)
    outward = -box(np.clip(kappa / CORNER_KAPPA, -1, 1), CORNER_SMOOTHING)
    bias = 0.0
    for _ in range(6):
        path, spread_values = evenly(base + normal * (centre + bias * outward)[:, None], values, closing)
        longer, _ = evenly(base + normal * (centre + (bias + 1.0) * outward)[:, None], {}, {})
        bias += (LAP_LENGTH - perimeter(path)) / (perimeter(longer) - perimeter(path))
    path, spread_values = evenly(base + normal * (centre + bias * outward)[:, None], values, closing)
    return path, spread_values, bias


def evenly(path, values, closing):
    count = len(path)
    seg = np.linalg.norm(np.roll(path, -1, 0) - path, axis=1)
    along = np.concatenate([[0.0], np.cumsum(seg)])
    even = np.arange(count) * along[-1] / count
    closed = np.vstack([path, path[:1]])
    out = np.stack([np.interp(even, along, closed[:, k]) for k in range(2)], 1)
    return out, {k: np.interp(even, along, np.concatenate([v, [closing.get(k, v[0])]])) for k, v in values.items()}


def surveyed(root):
    osm, base = survey_lap(root)
    survey = json.loads((root / "source" / "survey.json").read_text())
    count = len(base)
    left = box(spread(np.array(survey["left"]), count), EDGE_SMOOTHING)
    right = box(spread(np.array(survey["right"]), count), EDGE_SMOOTHING)
    centre = box(box((left + right) / 2, CENTRE_SMOOTHING), CENTRE_SMOOTHING)
    width = np.maximum(left - right, NARROWEST)
    mark = np.arange(count) * LAP_LENGTH / count
    level = spread(np.array(survey["elevation"]), count)
    path, values, bias = real_centre(base, centre, {"width": width, "mark": mark, "level": level}, {"mark": LAP_LENGTH})
    first = int(np.argmin(np.abs(values["mark"] - TIMING_LINE)))
    path = np.roll(path, -first, 0)
    values = {k: np.roll(v, -first) for k, v in values.items()}
    return osm, survey, path, values, bias


class Marks:
    def __init__(self, mark, length):
        self.along = (mark - mark[0]) % LAP_LENGTH
        self.along[0] = 0.0
        self.origin = mark[0]
        self.s = np.arange(len(mark)) * length / len(mark)
        self.length = length

    def __call__(self, survey):
        return float(np.interp((survey - self.origin) % LAP_LENGTH, self.along, self.s, right=self.length)) % self.length


def segments(osm, kinds):
    starts, ends = [], []
    for way in osm.tagged("barrier", kinds):
        points = osm.local(way["geometry"])
        starts.append(points[:-1])
        ends.append(points[1:])
    return np.vstack(starts), np.vstack(ends)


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


def barrier_walls(osm, path, kappa, half, step):
    normal = left_normals(path)
    every = int(round(1.0 / step))
    rows = slice(None, None, every)
    nearest = half[rows] + WALL_NEAREST
    local = box(kappa, 8.0)
    cap = np.where(np.abs(local) > 1e-6, INSIDE_SHARE / np.maximum(np.abs(local), 1e-6), np.inf)
    floor = half + KERB_WIDTH + 1.0
    index = np.arange(len(path))
    out = []
    for sign in (1, -1):
        hits = first_hits(path[rows], sign * normal[rows], *segments(osm, WALL_KINDS), nearest)
        fences = first_hits(path[rows], sign * normal[rows], *segments(osm, FENCE_KINDS), nearest)
        hits = np.where(np.isfinite(hits), hits, fences)
        coarse = median_filter(filled(hits, WALL_DEFAULT), WALL_MEDIAN, mode="wrap")
        coarse = limited(np.minimum(coarse, WALL_REACH), WALL_SLOPE * every * step)
        wall = np.interp(index, index[rows], coarse, period=len(path))
        inside = np.sign(local) == sign
        wall = np.minimum(wall, np.where(inside, np.maximum(cap, floor), np.inf))
        out.append(np.maximum(box(wall, WALL_SMOOTHING), floor))
    return out[0], out[1]


def profile(s, points, at, length):
    first = at(points[0][0])
    along = np.array([(at(mark) - first) % length for mark, _ in points])
    values = np.array([value for _, value in points])
    return (s - first) % length <= along[-1], np.interp((s - first) % length, along, values)


def stand_wall(s, left, at, length):
    inside, wall = profile(s, STAND_WALL, at, length)
    return np.where(inside, np.minimum(left, wall), left)


def apart(path, wall, sign, step):
    every = int(round(1.0 / step))
    rows = np.arange(0, len(path), every)
    tree = cKDTree(path[rows])
    normal = left_normals(path)[rows]
    limit = wall[rows].copy()
    for reach in np.arange(WALL_REACH, 2.0, -NEIGHBOUR_STEP):
        gap, _ = tree.query(path[rows] + sign * normal * reach)
        crowded = gap < reach - NEIGHBOUR_MARGIN
        limit = np.where(crowded, np.minimum(limit, reach - NEIGHBOUR_STEP), limit)
    return np.interp(np.arange(len(path)), rows, settled(limit), period=len(path))


def settled(limit):
    limit = minimum_filter1d(limited(limit, WALL_SLOPE), NEIGHBOUR_SMOOTHING, mode="wrap")
    padded = np.concatenate([limit[-NEIGHBOUR_SMOOTHING:], limit, limit[:NEIGHBOUR_SMOOTHING]])
    return np.convolve(padded, np.ones(NEIGHBOUR_SMOOTHING) / NEIGHBOUR_SMOOTHING, "same")[NEIGHBOUR_SMOOTHING:-NEIGHBOUR_SMOOTHING]


def banked(path, left, right, level, step):
    every = int(round(1.0 / step))
    rows = np.arange(0, len(path), every)
    count = len(rows)
    normal = left_normals(path)[rows]
    heights = level[rows]
    walls = [left[rows].copy(), right[rows].copy()]
    owner = np.tile(np.arange(count), 2)
    for _ in range(BANK_PASSES):
        points = np.vstack([path[rows] + normal * walls[0][:, None], path[rows] - normal * walls[1][:, None]])
        tree = cKDTree(points)
        near = tree.sparse_distance_matrix(tree, BANK_ROOM + BANK_RUN * BANK_HIGHEST, output_type="coo_matrix")
        along = np.abs(owner[near.row] - owner[near.col])
        rise = np.abs(heights[owner[near.row]] - heights[owner[near.col]])
        room = eased((rise - BANK_FROM) / BANK_EASE) * (BANK_ROOM + BANK_RUN * rise)
        short = np.where(np.minimum(along, count - along) > BANK_APART, room - near.data, 0.0)
        pull = np.zeros(2 * count)
        np.maximum.at(pull, near.row, short)
        walls = [walls[0] - pull[:count] / 2, walls[1] - pull[count:] / 2]
    index = np.arange(len(path))
    out = []
    for wall, found in zip((left, right), walls):
        pulled = -settled(found - wall[rows])
        out.append(wall - np.interp(index, rows, np.maximum(pulled, 0.0), period=len(path)))
    return out


def mast_limits(root, xy, values):
    plan = json.loads((root / "lights.json").read_text())
    masts = np.array([[mast["x"], -mast["z"]] for mast in plan["masts"]])
    tree = cKDTree(xy)
    normal = left_normals(xy)

    def seen(points):
        gap, row = tree.query(points)
        lateral = np.einsum("ij,ij->i", points - xy[row], normal[row])
        return gap, row, lateral

    gap, row, lateral = seen(masts)
    limits = {"left": [], "right": []}
    inside = []
    for k in range(len(masts)):
        side = "left" if lateral[k] > 0 else "right"
        if gap[k] < WALL_REACH and abs(lateral[k]) < values[side][row[k]] + MAST_GAP:
            inside.append(k)
            limits[side].append((row[k], abs(lateral[k]) - MAST_GAP))
    for a in inside:
        for b in inside:
            span = np.linalg.norm(masts[b] - masts[a])
            if b <= a or span > MAST_LINK or lateral[a] * lateral[b] < 0:
                continue
            between = masts[a] + (masts[b] - masts[a]) * np.linspace(0, 1, int(span) + 2)[:, None]
            _, rows, laterals = seen(between)
            side = "left" if lateral[a] > 0 else "right"
            limits[side] += [(i, abs(v) - MAST_GAP) for i, v in zip(rows, laterals) if v * lateral[a] > 0]
    return limits


def behind_masts(root, xy, values, step):
    floor = values["width"] / 2 + KERB_WIDTH + 1.0
    for side, found in mast_limits(root, xy, values).items():
        cap = np.full(len(xy), WALL_REACH * 4)
        for row, limit in found:
            cap[row] = min(cap[row], max(limit, floor[row]))
        values[side] = np.minimum(values[side], limited(cap, MAST_SLOPE * step))


def road_rows(s, rows, length):
    first = rows[0][0]
    along = np.array([(row[0] - first) % length for row in rows])
    at = (s - first) % length
    return at <= along[-1], [np.interp(at, along, [row[k] for row in rows]) for k in range(1, len(rows[0]))]


def lane_profile(s, half, edges, length):
    inside, (inner, outer) = road_rows(s, edges, length)
    centre = np.minimum((inner + outer) / 2, inner + LANE_HALF)
    return np.maximum(np.where(inside, centre, 0.0), half + ENTRY_LANE / 2)


def pit_side(s, right, barrier, length):
    inside, (wall,) = road_rows(s, barrier, length)
    first, last = barrier[0][0], barrier[-1][0]
    join = eased(np.minimum((s - first) % length, (last - s) % length) / BARRIER_JOIN)
    return np.where(inside, right + (wall - right) * join, right)


def beyond_width(root, s):
    found = json.loads((root / "source" / "road-edges.json").read_text())
    return {
        side: np.max([np.interp(s, *np.array(rows, float).T, left=0.0, right=0.0) for rows in found[side]], 0)
        for side in ("left", "right")
    }


def with_edges(rows, half, beyond):
    for side, extra in beyond.items():
        moved = (extra > 0) | (np.roll(extra, 1) > 0) | (np.roll(extra, -1) > 0)
        for i in np.flatnonzero(moved):
            rows[i][side] = round(float(half[i] + extra[i]), 3)
    return rows


def numbered(kappa, step, at):
    local = box(kappa, 6.0)
    reach = int(round(TURN_SNAP / step))
    out = []
    for number, mark in TURNS:
        window = (int(round(at(mark) / step)) + np.arange(-reach, reach + 1)) % len(local)
        best = int(window[np.argmax(np.abs(local[window]))])
        out.append({"number": number, "distance": round(best * step, 1), "side": "left" if local[best] > 0 else "right"})
    return out


def kerb_spans(survey, at, length):
    out = [
        {"kind": "kerb", "side": side, "from": round(at(a), 3), "to": round(at(b), 3), "width": KERB_WIDTH}
        for side in ("left", "right")
        for a, b in survey["kerbs"][side]
    ]
    return sorted(out, key=lambda k: k["from"] % length)


class Ground:
    def __init__(self, root, xy):
        traced = json.loads((root / "source" / "runoff.json").read_text())
        self.x0 = float(xy[:, 0].min()) - CLASS_MARGIN
        self.z0 = float(-xy[:, 1].max()) - CLASS_MARGIN
        self.shape = (
            int((xy[:, 1].max() - xy[:, 1].min() + 2 * CLASS_MARGIN) / CLASS_CELL),
            int((xy[:, 0].max() - xy[:, 0].min() + 2 * CLASS_MARGIN) / CLASS_CELL),
        )
        areas = traced["areas"]
        paved = [*areas["asphalt"], *areas["cream"], *(ring for paint in traced["paint"] for ring in paint["rings"])]
        self.cells = np.where(self.covered(areas["turf"]), TURF, np.where(self.covered(paved), PAVED, 0)).astype(np.uint8)

    def covered(self, rings):
        mask = np.zeros(self.shape, bool)
        for ring in rings:
            column = (np.asarray(ring[0::2]) - self.x0) / CLASS_CELL
            row = (np.asarray(ring[1::2]) - self.z0) / CLASS_CELL
            c0, r0 = max(int(column.min()), 0), max(int(row.min()), 0)
            c1, r1 = min(int(column.max()) + 2, self.shape[1]), min(int(row.max()) + 2, self.shape[0])
            if c1 <= c0 or r1 <= r0:
                continue
            image = Image.new("1", (c1 - c0, r1 - r0), 0)
            ImageDraw.Draw(image).polygon(list(zip(column - c0, row - r0)), fill=1)
            mask[r0:r1, c0:c1] ^= np.asarray(image)
        return mask

    def pave(self, rings):
        if rings:
            self.cells[self.covered(rings)] = PAVED

    def __call__(self, points):
        column = np.clip(((points[:, 0] - self.x0) / CLASS_CELL).astype(int), 0, self.cells.shape[1] - 1)
        row = np.clip(((-points[:, 1] - self.z0) / CLASS_CELL).astype(int), 0, self.cells.shape[0] - 1)
        return self.cells[row, column]


def first_run(mask, pause):
    on = np.flatnonzero(mask)
    if len(on) == 0:
        return None
    gaps = np.flatnonzero(np.diff(on) > pause)
    last = on[gaps[0]] if len(gaps) else on[-1]
    return int(on[0]), int(last)


def runoff(root, s, xy, values, surfaces, length, pit, at, corners, free):
    ground = Ground(root, xy)
    ground.pave(open_corner.paved(corners))
    normal = left_normals(xy)
    step = length / len(s)
    kerbed = {side: np.zeros(len(s), bool) for side in ("left", "right")}
    for span in surfaces:
        kerbed[span["side"]] |= on_arc(s, span["from"], span["to"], length)
    pit_rows = on_arc(s, pit["entry"], pit["exit"], length)
    straight = on_arc(s, at(MAIN_STRAIGHT[0]), at(MAIN_STRAIGHT[1]), length)
    walled = on_arc(s, pit["wallStart"], pit["wallEnd"], length)
    metres = np.arange(0, int(length))
    rows = np.clip(np.round(metres / step).astype(int), 0, len(s) - 1)
    pause = int(SPAN_PAUSE / SPAN_STEP)
    reach = {"left": [], "right": []}
    lawn = {"left": [], "right": []}
    for i in rows:
        for side, sign in (("left", 1), ("right", -1)):
            edge = values[f"{side}Edge"][i] + (KERB_WIDTH if kerbed[side][i] else RUNOFF)
            limit = values[side][i] - (0.0 if free[side][i] else WALL_GAP)
            if side == "right" and pit_rows[i]:
                limit = min(limit, values["lane"][i] - ENTRY_LANE / 2 - 0.5)
            if side == "right" and walled[i]:
                limit = PIT_WALL - RUNOFF
            lateral = np.arange(edge, max(limit, edge), SPAN_STEP)
            kinds = ground(xy[i] + sign * normal[i] * lateral[:, None]) if len(lateral) else np.zeros(0, int)
            if straight[i]:
                kinds = np.full(len(lateral), TURF if side == "left" else PAVED)
            paved = first_run(kinds == PAVED, pause)
            turf = first_run(kinds == TURF, pause)
            reach[side].append((edge, lateral[paved[1]] + SPAN_STEP if paved and paved[0] <= pause else edge))
            lawn[side].append((lateral[turf[0]], lateral[turf[1]] + SPAN_STEP) if turf else (edge, edge))
    sealed, turf = [], []
    for side, sign in (("left", 1), ("right", -1)):
        for spans, out in ((reach[side], sealed), (lawn[side], turf)):
            near = np.array([a for a, _ in spans])
            far = median_filter(np.array([b for _, b in spans]), SPAN_MEDIAN, mode="wrap")
            for metre, a, b in zip(metres, near, far):
                if b - a >= SPAN_SHORTEST:
                    out.append([float(metre), *sorted((sign * quarter(a), sign * quarter(b)))])
    order = lambda span: (span[0], span[1] < 0)
    return sorted(sealed, key=order), sorted(turf, key=order)


def build(root):
    osm, survey, path, fine, bias = surveyed(root)
    length = LAP_LENGTH
    if abs(perimeter(path) - length) > 0.01:
        raise ValueError("the centreline is not the lap length")
    step = length / len(path)
    at = Marks(fine["mark"], length)
    kappa = curvature(path, step)
    width = fine["width"]
    half = width / 2
    left, right = barrier_walls(osm, path, kappa, half, step)
    floor = half + KERB_WIDTH + 1.0
    left, right = banked(path, apart(path, left, 1, step), apart(path, right, -1, step), fine["level"], step)
    left, right = np.maximum(left, floor), np.maximum(right, floor)
    s, xy, values = resample(
        path, {"width": width, "left": left, "right": right, "kappa": kappa, "level": fine["level"]}, length
    )
    beyond = beyond_width(root, s)
    for side in ("left", "right"):
        values[f"{side}Edge"] = values["width"] / 2 + beyond[side]
        values[side] = np.maximum(values[side], values[f"{side}Edge"] + KERB_WIDTH + 1.0)
    values["left"] = stand_wall(s, values["left"], at, length)
    road = json.loads((root / "pit-lane.json").read_text())["road"]
    values["lane"] = lane_profile(s, values["width"] / 2, road["edges"], length)
    values["right"] = pit_side(s, values["right"], road["barrier"], length)
    behind_masts(root, xy, values, length / len(s))
    layout = {
        "garageStart": GARAGE_START, "bays": GARAGE_BAYS, "baySpacing": BAY_SPACING, "wallStart": PIT_WALL_START,
        "wallEnd": PIT_WALL_END, "pitWall": PIT_WALL, "speedLimit": PIT_SPEED, "garageFront": GARAGE_FRONT,
        "pitWallDeck": PIT_WALL_DECK, "pitLaneSign": PIT_LANE_SIGN, "playerBay": PLAYER_BAY,
        "boxLateral": BOX_LATERAL, "fastLane": FAST_LANE,
    }
    pit = right_pit_lane(s, xy, values, length, PIT_ENTRY, PIT_EXIT, layout)
    pit.update({"deckStart": PIT_DECK[0], "deckEnd": PIT_DECK[1], "deckRamp": PIT_DECK_RAMP})
    lane_rows = np.flatnonzero(on_arc(s, PIT_ENTRY, PIT_EXIT, length))
    lane_rows = lane_rows[np.argsort((s[lane_rows] - PIT_ENTRY) % length)]
    for point, row in zip(pit["centerline"], lane_rows):
        point["y"] = round(float(values["level"][row]), 3)
    turns = numbered(kappa, step, at)
    surfaces = kerb_spans(survey, at, length)
    corners = open_corner.loaded(root)
    open_corners, free = open_corner.opened(corners, xy, values, length)
    sealed, turf = runoff(root, s, xy, values, surfaces, length, pit, at, corners, free)
    lights = round(at(START_LIGHTS), 1)
    pole = at(POLE_LINE)
    grid = [
        {
            "distance": round(pole - GRID_NOSE - GRID_SPACING * slot, 3),
            "offset": GRID_LATERAL if slot % 2 == 0 else -GRID_LATERAL,
        }
        for slot in range(GRID_SLOTS)
    ]
    track = {
        "id": root.name,
        "name": "Bahrain Circuit",
        "length": round(length, 3),
        "width": WIDTH,
        "runoff": RUNOFF,
        "sideSurface": "asphalt-lines",
        "maxRadius": MAX_RADIUS,
        "local": {"station": "OBBI", "precipitation": 70, "timeOfDay": 20.0, "latitude": 26.0325, "longitude": 50.5106, "altitude": 7},
        "centerline": with_edges(
            [{**row, "y": round(float(level), 3)} for row, level in zip(centerline_rows(xy, values), values["level"])],
            values["width"] / 2,
            beyond,
        ),
        "surfaces": surfaces,
        "gravel": [],
        "sealed": sealed,
        "turf": turf,
        "openCorners": open_corners,
        "pitLane": pit,
        "sectors": [round(at(mark), 1) for mark in SECTORS],
        "startLine": lights,
        "grid": grid,
        "turns": turns,
        "straights": straights(kappa, step, length),
        "speedTrap": round(at(SPEED_TRAP), 1),
    }
    report = {
        "length": round(length, 3),
        "scale": round(float(osm.scale), 6),
        "cornerBias": round(float(bias), 3),
        "timingLine": [round(float(v), 1) for v in xy[0]],
        "minRadius": round(float(1 / np.max(np.abs(box(kappa, 2.0)))), 1),
        "turns": [(t["number"], t["distance"], t["side"]) for t in turns],
        "width": [round(float(width.min()), 2), round(float(width.max()), 2)],
        "level": [round(float(values["level"].min()), 2), round(float(values["level"].max()), 2)],
        "walls": [round(float(v), 1) for v in (left.min(), np.median(left), left.max(), right.min(), np.median(right), right.max())],
        "pit": [pit["entry"], pit["wallStart"], pit["garageStart"], pit["garageEnd"], pit["wallEnd"], pit["exit"]],
        "lights": lights,
        "pole": round(pole, 1),
        "straights": track["straights"],
        "sectors": track["sectors"],
        "speedTrap": track["speedTrap"],
        "kerbs": len(surfaces),
        "sealed": len(sealed),
        "turf": len(turf),
    }
    return track, report


def main():
    root = Path(sys.argv[1] if len(sys.argv) > 1 else "content/tracks/pearl-oasis")
    track, report = build(root)
    (root / "track.json").write_text(json.dumps(track, indent=1) + "\n")
    print(json.dumps(report))


if __name__ == "__main__":
    main()
