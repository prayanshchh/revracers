import json
import sys
from pathlib import Path

import numpy as np

from boulevard import box, curvature, densify, smooth_path
from dunebay import calmed, rolled
from monza_geo import LAP_WAYS, Osm

LAP_LENGTH = 5793.0
START_AFTER_CONTROL = 309.0


def perimeter(path):
    return float(np.sum(np.linalg.norm(np.roll(path, -1, 0) - path, axis=1)))


def left_normals(path):
    tangent = np.roll(path, -1, 0) - np.roll(path, 1, 0)
    tangent /= np.linalg.norm(tangent, axis=1)[:, None]
    return np.stack([-tangent[:, 1], tangent[:, 0]], 1)


def fitted_lap(root):
    osm = Osm(root / "source" / "osm.json")
    for _ in range(3):
        lap = osm.chain(LAP_WAYS)[:-1]
        raw, raw_length, _ = densify(lap, np.zeros(len(lap)))
        smooth = smooth_path(raw, raw_length, calmed)
        osm.scale *= LAP_LENGTH / perimeter(smooth)
    return osm, smooth


def survey_lap(root):
    osm, smooth = fitted_lap(root)
    step = perimeter(smooth) / len(smooth)
    base, _ = rolled(smooth, np.zeros(len(smooth)), osm.local([osm.finish])[0])
    return osm, np.roll(base, int(round(START_AFTER_CONTROL / step)), 0)


from scipy import sparse
from scipy.ndimage import median_filter
from scipy.sparse.linalg import splu
from shapely import LineString, Point, Polygon

import monza_behind
import monza_pit
import oasis
import open_corner
from boulevard import on_arc, resample
from dunebay import centerline_rows, straights
from oasis import apart, evenly, first_run, limited, quarter, spread

MAX_RADIUS = 2000.0
WIDTH = 11.0
NARROWEST = 9.0
WIDEST = 16.0
EDGE_SMOOTHING = 12.0
WIDTH_RATE = 0.11
WIDTH_PIT_RATE = 0.015
WIDTH_PIT_LEAD = 30.0
WIDTH_PIT_SMOOTHING = 40.0
PIT_MOUTH = 26.0
PIT_MOUTH_BEYOND = 0.5
PIT_MERGE = 40.0
PIT_MOUTH_INSIDE = 0.02
NOTCH_TIP = 10.0
NOTCH_SPAN = 80.0
NOTCH_BEFORE = np.radians(12.0)
NOTCH_AFTER = np.radians(48.0)
CENTRE_SMOOTHING = 14.0
FAIR_STEP = 1.0
FAIR_PASSES = 3
FAIR_STIFFNESS = 1e5
FAIR_TIGHT = 1 / 60
FAIR_CALM = 0.3
FAIR_LEAST_TRUST = 0.05
KERB_WIDTH = 1.5
RUNOFF = 0.25
INSIDE_SHARE = 0.72
TURNS = (
    (1, 933.0, -1, 45.0), (2, 971.0, 1, 45.0), (3, 1420.0, -1, 45.0), (4, 2151.0, 1, 45.0), (5, 2194.0, -1, 45.0),
    (6, 2558.0, -1, 8.0), (7, 2888.0, -1, 45.0), (8, 3957.0, 1, 45.0), (9, 4078.0, -1, 12.0), (10, 4145.0, 1, 45.0),
    (11, 5150.0, -1, 45.0),
)
SECTORS = (1909.0, 3732.0)
SPEED_TRAP_BEFORE_T1 = 190.0
WALL_SLOPE = 8.0
WALL_SMOOTHING = 4.0
WALL_GAP = 1.5
CLASS_CELL = 0.5
CLASS_MARGIN = 140.0
SEALED, GRAVEL = 1, 2
SPAN_STEP = 0.25
SPAN_PAUSE = 2.0
SPAN_SHORTEST = 1.0
SPAN_MEDIAN = 9
ESCAPE_LEAD = 60.0
ESCAPE_FAN = 30.0
ESCAPE_DEPTH = 48.0
ESCAPE_HALF = 8.0
ESCAPE_PAVED = 40.0
ESCAPE_CLEAR = 0.75
ESCAPE_AFTER = 160.0


def gradual(values, rate, sign):
    out = sign * values
    count = len(out)
    for _ in range(2):
        for k in range(1, 2 * count):
            i = k % count
            out[i] = max(out[i], out[i - 1] - rate[i])
        for k in range(2 * count - 2, -1, -1):
            i = k % count
            out[i] = max(out[i], out[(i + 1) % count] - rate[i])
    return sign * out


def calm_width(width, mark, step, at):
    lane = on_arc(mark, at(monza_pit.PIT_ENTRY) - WIDTH_PIT_LEAD, at(monza_pit.PIT_EXIT) + WIDTH_PIT_LEAD, LAP_LENGTH)
    blend = box(lane.astype(float), WIDTH_PIT_LEAD)
    steady = width + (box(box(width, WIDTH_PIT_SMOOTHING), WIDTH_PIT_SMOOTHING) - width) * blend
    rate = np.where(lane, WIDTH_PIT_RATE, WIDTH_RATE) * step
    return gradual(steady, rate, 1)


def shifted(count, steps):
    return sparse.identity(count, format="csr")[np.roll(np.arange(count), -steps)]


def fairing(path, trust):
    count = int(round(perimeter(path) / FAIR_STEP))
    rows = np.arange(len(path)) * count / len(path)
    coarse, values = evenly(path, {"trust": trust}, {})
    coarse = np.stack([np.interp(np.arange(count), rows, coarse[:, k], period=count) for k in range(2)], 1)
    trust = np.interp(np.arange(count), rows, values["trust"], period=count)
    target = coarse.copy()
    eye = sparse.identity(count, format="csr")
    for _ in range(FAIR_PASSES):
        h = perimeter(coarse) / count
        d1 = (shifted(count, 1) - shifted(count, -1)) / (2 * h)
        d3 = d1 @ ((shifted(count, 1) - 2 * eye + shifted(count, -1)) / h**2)
        kappa = curvature(coarse, h)
        normal = left_normals(coarse)
        offset = np.einsum("ij,ij->i", coarse - target, normal)
        tight = np.convolve(np.concatenate([np.abs(kappa[-9:]), np.abs(kappa), np.abs(kappa[:9])]), np.ones(9) / 9, "same")[9:-9]
        weight = np.maximum(trust, FAIR_LEAST_TRUST) * (FAIR_CALM + (tight / FAIR_TIGHT) ** 2)
        moved = splu((sparse.diags(weight) + FAIR_STIFFNESS * (d3.T @ d3)).tocsc()).solve(
            -weight * offset - FAIR_STIFFNESS * (d3.T @ (d1 @ kappa))
        )
        coarse = coarse + normal * moved[:, None]
    lateral = np.einsum("ij,ij->i", coarse - target, left_normals(target))
    return np.interp(rows, np.arange(count), lateral, period=count)


def real_centre(base, centre, trust, values, closing):
    normal = left_normals(base)
    fair = fairing(base + normal * centre[:, None], trust)
    path, spread_values = evenly(base + normal * (centre + fair)[:, None], {**values, "shift": centre + fair}, closing)
    scale = LAP_LENGTH / perimeter(path)
    return path * scale, spread_values, scale


def surveyed(root):
    osm, base = survey_lap(root)
    count = len(base)
    mark = np.arange(count) * LAP_LENGTH / count
    survey = json.loads((root / "source" / "survey.json").read_text())
    heights = json.loads((root / "source" / "elevation.json").read_text())
    left = box(spread(np.array(survey["left"]), count), EDGE_SMOOTHING)
    right = box(spread(np.array(survey["right"]), count), EDGE_SMOOTHING)
    centre = box(box((left + right) / 2, CENTRE_SMOOTHING), CENTRE_SMOOTHING)
    values = {
        "mark": mark,
        "level": spread(np.array(heights["elevation"]), count),
        "width": np.clip(left - right, NARROWEST, WIDEST),
        "wallLeft": spread(np.array(survey["wallLeft"]), count),
        "wallRight": spread(np.array(survey["wallRight"]), count),
    }
    trust = spread(np.array(survey["confidence"]), count)
    path, values, scale = real_centre(base, centre, trust, values, {"mark": LAP_LENGTH})
    osm.scale *= scale
    return osm, survey, path, values


class Marks:
    def __init__(self, mark, length):
        self.along = mark.copy()
        self.s = np.arange(len(mark)) * length / len(mark)
        self.length = length

    def __call__(self, survey):
        return float(np.interp(survey % LAP_LENGTH, self.along, self.s, right=self.length)) % self.length


class Ground(oasis.Ground):
    def __init__(self, xy, sealed, gravel):
        self.x0 = float(xy[:, 0].min()) - CLASS_MARGIN
        self.z0 = float(-xy[:, 1].max()) - CLASS_MARGIN
        self.shape = (
            int((xy[:, 1].max() - xy[:, 1].min() + 2 * CLASS_MARGIN) / CLASS_CELL),
            int((xy[:, 0].max() - xy[:, 0].min() + 2 * CLASS_MARGIN) / CLASS_CELL),
        )
        self.cells = np.where(self.covered(gravel), GRAVEL, np.where(self.covered(sealed), SEALED, 0)).astype(np.uint8)


class Escape:
    def __init__(self, path, wall, turns, step):
        first, second = (int(round(turn["distance"] / step)) for turn in turns[:2])
        self.count = len(path)
        self.rows = np.arange(first - int(ESCAPE_FAN / step), (first + second) // 2 + 1) % self.count
        normal = left_normals(path)
        frame = (first - int(ESCAPE_LEAD / step)) % self.count
        self.origin = path[frame]
        self.across = normal[frame]
        self.along = np.array([self.across[1], -self.across[0]])
        start = self.rows[0]
        self.wall = float((path[start] + normal[start] * wall[start] - self.origin) @ self.across)
        self.end = ESCAPE_LEAD + ESCAPE_DEPTH

    def reach(self, path):
        normal = left_normals(path)[self.rows]
        offset = path[self.rows] - self.origin
        outward, onward = normal @ self.across, normal @ self.along
        side = (self.wall - offset @ self.across) / np.maximum(outward, 1e-6)
        far = np.where(onward > 1e-6, (self.end - offset @ self.along) / np.maximum(onward, 1e-6), np.inf)
        return outward > 0, np.minimum(side, far)

    def walled(self, path, wall):
        turned, reach = self.reach(path)
        out = wall.copy()
        out[self.rows[turned]] = reach[turned]
        return out

    def clear(self, path, wall):
        normal = left_normals(path)
        mine = Polygon(np.vstack([path[self.rows], (path[self.rows] + normal[self.rows] * wall[self.rows, None])[::-1]]))
        mine = mine.buffer(ESCAPE_CLEAR)
        out = wall.copy()
        after = (self.rows[-1] + 1 + np.arange(int(ESCAPE_AFTER * len(path) / LAP_LENGTH))) % len(path)
        for row in after:
            reach = LineString([path[row], path[row] + normal[row] * wall[row]])
            if reach.intersects(mine):
                out[row] = reach.intersection(mine).distance(Point(path[row]))
        for row, ahead in zip(after, after[1:]):
            ends = path[[row, ahead]] + normal[[row, ahead]] * out[[row, ahead], None]
            if LineString(ends).intersects(mine):
                out[ahead] = min(out[row], out[ahead])
        return out

    def span(self, s, length):
        scale = LAP_LENGTH / self.count
        return on_arc(s, self.rows[0] * scale, self.rows[-1] * scale, length)

    def ring(self):
        marks = [(-ESCAPE_HALF, ESCAPE_PAVED), (self.wall, ESCAPE_PAVED), (self.wall, self.end), (-ESCAPE_HALF, self.end)]
        points = [self.origin + self.across * a + self.along * b for a, b in marks]
        return [value for x, y in points for value in (float(x), float(-y))]


def notched(path, wall, turn, sign, step):
    normal = sign * left_normals(path)
    near = (int(round(turn / step)) + np.arange(-int(NOTCH_TIP / step), int(NOTCH_TIP / step) + 1)) % len(path)
    tip = int(near[np.argmin(wall[near])])
    apex = path[tip] + normal[tip] * wall[tip]
    angle = np.arctan2(normal[tip][1], normal[tip][0])
    onward = path[(tip + 1) % len(path)] - path[tip - 1]
    out = wall.copy()
    for row in (tip + np.arange(-int(NOTCH_SPAN / step), int(NOTCH_SPAN / step) + 1)) % len(path):
        for way in (-1, 1):
            behind = np.array([np.cos(angle + way * 0.1), np.sin(angle + way * 0.1)]) @ onward < normal[tip] @ onward
            half = NOTCH_BEFORE if behind else NOTCH_AFTER
            edge = np.array([np.cos(angle + way * half), np.sin(angle + way * half)])
            cross = normal[row][0] * edge[1] - normal[row][1] * edge[0]
            if abs(cross) < 1e-9:
                continue
            offset = apex - path[row]
            reach = (offset[0] * edge[1] - offset[1] * edge[0]) / cross
            along = (offset[0] * normal[row][1] - offset[1] * normal[row][0]) / cross
            if reach > 0 and along >= 0:
                out[row] = min(out[row], reach)
    return out


def traced(root):
    areas = json.loads((root / "source" / "runoff.json").read_text())["areas"]
    return areas["asphalt"], areas["gravel"]


def numbered(kappa, step, at):
    local = box(kappa, 6.0)
    out = []
    for number, mark, sign, snap in TURNS:
        reach = int(round(snap / step))
        window = (int(round(at(mark) / step)) + np.arange(-reach, reach + 1)) % len(local)
        best = int(window[np.argmax(sign * local[window])])
        out.append({"number": number, "distance": round(best * step, 1), "side": "left" if local[best] > 0 else "right"})
    return out


def runoff(ground, s, xy, values, surfaces, length, pit, paved, pocket, free):
    normal = left_normals(xy)
    half = values["width"] / 2
    step = length / len(s)
    kerbed = {side: np.zeros(len(s), bool) for side in ("left", "right")}
    for span in surfaces:
        kerbed[span["side"]] |= on_arc(s, span["from"], span["to"], length)
    pit_rows = on_arc(s, pit["entry"], pit["exit"], length)
    walled = on_arc(s, pit["wallStart"], pit["wallEnd"], length)
    metres = np.arange(0, int(length))
    rows = np.clip(np.round(metres / step).astype(int), 0, len(s) - 1)
    pause = int(SPAN_PAUSE / SPAN_STEP)
    found = {SEALED: {"left": [], "right": []}, GRAVEL: {"left": [], "right": []}}
    for metre, i in zip(metres, rows):
        for side, sign in (("left", 1), ("right", -1)):
            edge = half[i] + (KERB_WIDTH if kerbed[side][i] else RUNOFF)
            wall = np.interp(metre / step, np.arange(len(s)), values[side]) if free[side][i] else values[side][i]
            limit = wall - (0.0 if free[side][i] else RUNOFF if side == "left" and paved[i] else WALL_GAP)
            if side == "right" and pit_rows[i]:
                limit = min(limit, values["lane"][i] - monza_pit.ENTRY_LANE / 2 - 0.5)
            if side == "right" and walled[i]:
                limit = edge
            lateral = np.arange(edge, max(limit, edge), SPAN_STEP)
            points = open_corner.across(xy, normal, metre / step if free[side][i] else i, sign, lateral)
            kinds = ground(points) if len(lateral) else np.zeros(0, int)
            if side == "left" and paved[i] and len(lateral):
                kinds = np.where(kinds == 0, pocket(points), kinds)
            for kind in (SEALED, GRAVEL):
                run = first_run(kinds == kind, pause)
                end = lateral[run[1]] + SPAN_STEP if run else edge
                found[kind][side].append((lateral[run[0]], min(end, wall) if free[side][i] else end) if run else (edge, edge))
    out = {SEALED: [], GRAVEL: []}
    for kind in (SEALED, GRAVEL):
        for side, sign in (("left", 1), ("right", -1)):
            seen = np.array(found[kind][side])
            exact = paved[rows] & (side == "left") | free[side][rows]
            near = np.where(exact, seen[:, 0], median_filter(seen[:, 0], SPAN_MEDIAN, mode="wrap"))
            far = np.where(exact, seen[:, 1], median_filter(seen[:, 1], SPAN_MEDIAN, mode="wrap"))
            for metre, a, b in zip(metres, near, far):
                if b - a >= SPAN_SHORTEST:
                    out[kind].append([float(metre), *sorted((sign * quarter(a), sign * quarter(b)))])
    mouths = on_arc(metres, pit["entry"], pit["entry"] + PIT_MOUTH, length) | on_arc(metres, pit["exit"] - PIT_MOUTH, pit["exit"] + PIT_MERGE, length)
    joined = [span for span in out[SEALED] if span[2] > 0 or not mouths[int(span[0])]]
    measured = {int(span[0]): -span[1] for span in out[SEALED] if span[2] < 0 and mouths[int(span[0])]}
    for metre, i in zip(metres[mouths], rows[mouths]):
        near = round(float(half[i]) - PIT_MOUTH_INSIDE, 3)
        far = min(values["real"][i] + monza_pit.ENTRY_LANE / 2 + PIT_MOUTH_BEYOND, values["right"][i] - RUNOFF)
        far = max(quarter(far), measured.get(int(metre), 0.0))
        if far - near >= SPAN_SHORTEST:
            joined.append([float(metre), -far, -float(near)])
    order = lambda span: (span[0], span[1] < 0)
    return sorted(joined, key=order), sorted(out[GRAVEL], key=order)


def inside_capped(left, right, kappa, floor):
    local = box(kappa, 8.0)
    cap = np.maximum(INSIDE_SHARE / np.maximum(np.abs(local), 1e-6), floor)
    return np.where(local > 0, np.minimum(left, cap), left), np.where(local < 0, np.minimum(right, cap), right)


def checked(track):
    rows = track["centerline"]
    xy = np.array([[row["x"], -row["z"]] for row in rows])
    normal = left_normals(xy)
    if not LineString(np.vstack([xy, xy[:1]])).is_simple:
        raise ValueError("the centreline crosses itself")
    for key, sign in (("wallLeft", 1), ("wallRight", -1)):
        stands = ~open_corner.wall_free(track, sign)
        wall = (xy + sign * normal * np.array([row[key] for row in rows])[:, None])[stands]
        path = xy[stands]
        forward = np.einsum("ij,ij->i", np.roll(wall, -1, 0) - wall, np.roll(path, -1, 0) - path)
        if forward.min() <= 0 or not LineString(np.vstack([wall, wall[:1]])).is_simple:
            raise ValueError(f"{key} folds back on itself")
    return track


def build(root):
    osm, survey, path, fine = surveyed(root)
    length = LAP_LENGTH
    if abs(perimeter(path) - length) > 0.01:
        raise ValueError("the centreline is not the lap length")
    step = length / len(path)
    at = Marks(fine["mark"], length)
    kappa = curvature(path, step)
    width = calm_width(fine["width"], np.arange(len(path)) * step, step, at)
    sealed_rings, gravel_rings = traced(root)
    turns = numbered(kappa, step, at)
    left, right = fine["wallLeft"] - fine["shift"], fine["wallRight"] + fine["shift"]
    left, right = (box(limited(wall, WALL_SLOPE * step), WALL_SMOOTHING) for wall in (left, right))
    floor = width / 2 + KERB_WIDTH + 1.0
    left, right = inside_capped(left, right, kappa, floor)
    left, right = apart(path, left, 1, step), apart(path, right, -1, step)
    left, right = np.maximum(left, floor), np.maximum(right, floor)
    s, xy, values = resample(
        path, {"width": width, "left": left, "right": right, "kappa": kappa, "level": fine["level"], "shift": fine["shift"]}, length
    )
    values["right"] = notched(xy, values["right"], turns[4]["distance"], -1, length / len(s))
    corners = open_corner.loaded(root)
    ground = Ground(xy, sealed_rings, gravel_rings)
    ground.pave(open_corner.paved(corners))
    escape = Escape(xy, values["left"], turns, length / len(s))
    values["left"] = escape.clear(xy, escape.walled(xy, values["left"]))
    paved, pocket = escape.span(s, length), Ground(xy, [escape.ring()], [])
    values["lane"] = monza_pit.lane_profile(s, values["width"] / 2, length, values["shift"], at)
    values["right"] = monza_pit.pit_side(s, values["right"], values["lane"], values["width"] / 2, length, values["shift"], at)
    pit = monza_pit.pit_lane(s, xy, values, length, values["shift"], at, blend=True)
    values["real"] = monza_pit.real_lane(s, length, values["shift"], at)[1]
    open_corners, free = open_corner.opened(corners, xy, values, length)
    surfaces = oasis.kerb_spans(survey, at, length)
    sealed, gravel = runoff(ground, s, xy, values, surfaces, length, pit, paved, pocket, free)
    beside = lambda name, scale=1.0: lambda metre: float(np.interp(metre, s, values[name], period=length)) * scale
    walls = {side: beside(side) for side in ("left", "right")}
    sealed, gravel, painted = monza_behind.laid(survey["behind"], sealed, gravel, beside("width", 0.5), walls, at, length)
    track = {
        "id": root.name,
        "name": "Monza Circuit",
        "length": round(length, 3),
        "width": WIDTH,
        "runoff": RUNOFF,
        "maxRadius": MAX_RADIUS,
        "local": {"station": "LIML", "precipitation": 1000, "timeOfDay": 15.0, "latitude": 45.6156, "longitude": 9.2811, "altitude": 185},
        "centerline": [
            {**row, "y": round(float(level), 3)} for row, level in zip(centerline_rows(xy, values), values["level"])
        ],
        "surfaces": surfaces,
        "gravel": gravel,
        "sealed": sealed,
        "painted": painted,
        "openCorners": open_corners,
        "pitLane": pit,
        "sectors": list(SECTORS),
        "startLine": monza_pit.start_lights(at),
        "grid": monza_pit.grid(at, monza_pit.straight_shift(s, values["shift"], length, at)),
        "turns": turns,
        "straights": straights(kappa, step, length),
        "speedTrap": round(turns[0]["distance"] - SPEED_TRAP_BEFORE_T1, 1),
    }
    report = {
        "length": round(length, 3),
        "scale": round(float(osm.scale), 6),
        "minRadius": round(float(1 / np.max(np.abs(box(kappa, 2.0)))), 1),
        "turns": [(t["number"], t["distance"], t["side"]) for t in turns],
        "width": [round(float(width.min()), 2), round(float(width.max()), 2)],
        "level": [round(float(values["level"].min()), 2), round(float(values["level"].max()), 2)],
        "walls": [round(float(v), 1) for v in (left.min(), np.median(left), left.max(), right.min(), np.median(right), right.max())],
        "pit": [pit["entry"], pit["wallStart"], pit["garageStart"], pit["garageEnd"], pit["wallEnd"], pit["exit"]],
        "straights": track["straights"],
        "sectors": track["sectors"],
        "speedTrap": track["speedTrap"],
        "kerbs": len(surfaces),
        "sealed": len(sealed),
        "gravel": len(gravel),
        "painted": len(painted),
    }
    return track, report


def main():
    root = Path(sys.argv[1] if len(sys.argv) > 1 else "content/tracks/monza")
    track, report = build(root)
    checked(track)
    (root / "track.json").write_text(json.dumps(track, indent=1) + "\n")
    print(json.dumps(report))


if __name__ == "__main__":
    main()
