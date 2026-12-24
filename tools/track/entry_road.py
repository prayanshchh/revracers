import json
import sys
from pathlib import Path

import numpy as np
from scipy.interpolate import CubicHermiteSpline, splev, splprep
from scipy.ndimage import gaussian_filter1d
from scipy.optimize import brentq
from scipy.spatial import cKDTree

import open_corner

ROW = 2.0
DENSE = 0.05
SMOOTHING = 0.0004
TRUE_UNTIL = 8.0
TRUE_AGAIN = 110.0
STRETCH_RAMP = 12.0
PLANE_UNTIL = 6.0
PLANE_AGAIN = 80.0
LEVEL_REACH = 4.0
KERB = 2.0
LENGTHENED = 5.0
OPEN_LEAST = 0.5
OVERLAP = 0.3
NOSE_COVER = 1.0
FADE = 10.0
MEETING = 1.0
WALL_EASE = 25.0
WALL_STEEPEST = 0.4
APPROACH = (5110.0, 5215.0)
LANE_FROM = 5190.0
LANE_CENTRE = 6.9
LANE_SMOOTH = 3.0
LANE_JOIN = 44.0
WALL_FROM = 5137.0
EDGE_ROWS = 4
LINES = ("leadLine", "leftLine", "rightLine", "goreLine", "dashes", "pitWall", "nose", "trackWall")


def eased(t):
    return t * t * (3 - 2 * t)


def flat(points):
    return np.array([[x, -z] for x, z, *_ in points])


def lengthened(line):
    before, after = line[0] - line[1], line[-1] - line[-2]
    ends = [at + LENGTHENED * way / np.hypot(*way) for at, way in ((line[0], before), (line[-1], after))]
    return np.vstack([ends[0], line, ends[1]])


def reached(line):
    return np.r_[0, np.cumsum(np.hypot(*np.diff(line, axis=0).T))]


class Lap:
    def __init__(self, track):
        rows = track["centerline"]
        self.length = track["length"]
        self.count = len(rows)
        self.step = self.length / self.count
        self.xy = flat([(p["x"], p["z"]) for p in rows])
        self.normal = open_corner.normals(self.xy)
        self.half = np.array([p["width"] for p in rows]) / 2
        self.level = np.array([p["y"] for p in rows])
        self.camber = np.array([p["camber"] for p in rows])
        self.wall = np.array([p["wallLeft"] for p in rows])
        self.every = int(round(self.step / DENSE))
        self.dense = open_corner.curved(self.xy, self.every)
        self.tree = cKDTree(self.dense)
        self.path = open_corner.Path(self.xy, self.step)

    def at(self, values, s):
        return np.interp(np.asarray(s) / self.step % self.count, np.arange(self.count + 1), np.append(values, values[0]))

    def place(self, points):
        points = np.atleast_2d(points)
        _, k = self.tree.query(points)
        ahead = self.dense[(k + 1) % len(self.dense)] - self.dense[k - 1]
        ahead /= np.linalg.norm(ahead, axis=1)[:, None]
        away = points - self.dense[k]
        along = np.einsum("ij,ij->i", away, ahead)
        lateral = ahead[:, 0] * away[:, 1] - ahead[:, 1] * away[:, 0]
        return (k / self.every) * self.step + along, lateral

    def plane(self, points):
        s, lateral = self.place(points)
        return self.at(self.level, s) + self.at(self.camber, s) * lateral

    def world(self, s, lateral):
        row = np.asarray(s) / self.step
        first = np.floor(row).astype(int)
        share = (row - first)[:, None]
        a, b = first % self.count, (first + 1) % self.count
        side = self.normal[a] * (1 - share) + self.normal[b] * share
        side /= np.linalg.norm(side, axis=1)[:, None]
        return self.xy[a] * (1 - share) + self.xy[b] * share + side * np.asarray(lateral)[:, None]


class Road:
    def __init__(self, source, lap):
        line = flat(source["centre"])
        spline, u = splprep(line.T, s=len(line) * SMOOTHING)
        fine = np.linspace(0, 1, 20001)
        xy = np.stack(splev(fine, spline), 1)
        run = reached(xy)
        tip = run[cKDTree(xy).query(flat(source["rightLine"])[0])[1]]
        rows = int(round((run[-1] - tip) / ROW)) + 1
        self.run = np.linspace(0, run[-1] - tip, rows)
        at = np.interp(self.run + tip, run, fine)
        self.xy = np.stack(splev(at, spline), 1)
        ahead = np.stack(splev(at, spline, der=1), 1)
        self.ahead = ahead / np.linalg.norm(ahead, axis=1)[:, None]
        self.normal = np.stack([-self.ahead[:, 1], self.ahead[:, 0]], 1)
        self.tree = cKDTree(xy)
        self.fine_run = run - tip
        self.lap = lap
        self.levels(source["levels"])
        self.stretched()

    def runs(self, points):
        return self.fine_run[self.tree.query(points)[1]]

    def levels(self, measured):
        plane = self.lap.plane(self.xy)
        known = self.runs(flat(measured))
        heights = np.array([h for *_, h in measured])
        inside = (known > PLANE_UNTIL) & (known < PLANE_AGAIN)
        ends = np.interp([PLANE_UNTIL, PLANE_AGAIN], self.run, plane)
        off = ends - np.interp([PLANE_UNTIL, PLANE_AGAIN], known, heights)
        shifted = heights[inside] + np.interp(known[inside], [PLANE_UNTIL, PLANE_AGAIN], off)
        far = (self.run < PLANE_UNTIL) | (self.run > PLANE_AGAIN)
        marks = np.r_[self.run[far], known[inside]]
        values = np.r_[plane[far], shifted]
        order = np.argsort(marks)
        slopes = np.gradient(values[order], marks[order])
        self.level = CubicHermiteSpline(marks[order], values[order], slopes)(self.run)
        reach = np.array([-1.0, 1.0]) * LEVEL_REACH
        sides = [self.lap.plane(self.xy + self.normal * r) for r in reach]
        slope = (sides[1] - sides[0]) / (2 * LEVEL_REACH)
        first, last = (np.interp(at, self.run, slope) for at in (PLANE_UNTIL, PLANE_AGAIN))
        t = np.clip((self.run - PLANE_UNTIL) / (PLANE_AGAIN - PLANE_UNTIL), 0, 1)
        self.camber = np.where(far, slope, first + (last - first) * eased(t))

    def stretched(self):
        s, lateral = self.lap.place(self.xy)
        run = self.run
        ends = np.array([np.interp(at, run, s) for at in (TRUE_UNTIL, TRUE_AGAIN)])
        shape = lambda x: np.clip(np.minimum(x - TRUE_UNTIL, TRUE_AGAIN - x) / STRETCH_RAMP, 0, 1)
        fine = np.linspace(TRUE_UNTIL, TRUE_AGAIN, 4001)
        area = np.r_[0, np.cumsum((shape(fine[1:]) + shape(fine[:-1])) / 2 * np.diff(fine))]
        extra = (ends[1] - ends[0] - (TRUE_AGAIN - TRUE_UNTIL)) / area[-1]
        between = (run > TRUE_UNTIL) & (run < TRUE_AGAIN)
        self.s = np.where(between, ends[0] + (run - TRUE_UNTIL) + extra * np.interp(run, fine, area), s)
        sides = [np.interp(at, run, lateral) for at in (TRUE_UNTIL, TRUE_AGAIN)]
        slopes = [(np.interp(at + d, run, lateral) - np.interp(at - 2 + d, run, lateral)) / 2 for at, d in ((TRUE_UNTIL, 0), (TRUE_AGAIN, 2))]
        self.lateral = np.where(between, CubicHermiteSpline((TRUE_UNTIL, TRUE_AGAIN), sides, slopes)(run), lateral)
        self.extra = extra

    def offsets(self, sign, line):
        return np.array([sign * open_corner.struck(p, sign * n, line) for p, n in zip(self.xy, self.normal)])

    def height(self, points):
        run = self.runs(points)
        k = np.interp(run, self.run, np.arange(len(self.run)))
        foot = np.stack([np.interp(run, self.run, self.xy[:, i]) for i in (0, 1)], 1)
        side = self.normal[np.round(k).astype(int)]
        offset = np.einsum("ij,ij->i", points - foot, side)
        return np.interp(run, self.run, self.level) + np.interp(run, self.run, self.camber) * offset


def walls(source, road, beyond):
    outer = flat(source["outerWall"])
    left = road.offsets(1, outer)
    open_from = road.runs(outer[-1:])[0]
    past = (road.run > open_from) | ~np.isfinite(left)
    left[past] = beyond - road.lateral[past]
    x, z, _ = source["noseCircle"]
    nose = road.runs(np.array([[x, -z]]))[0]
    walled = road.run >= nose
    solid = np.vstack([flat(source["nose"])[::-1], lengthened(flat(source["pitWall"]))[1:]])
    line = road.offsets(-1, lengthened(flat(source["rightLine"])))
    edge = road.offsets(-1, road.lap.xy + road.lap.normal * road.lap.half[:, None])
    line = np.where(road.run < STRETCH_RAMP, np.maximum(line, edge), line)
    right = np.where(walled, road.offsets(-1, solid), line)
    if not np.isfinite(right).all():
        raise ValueError("the right side of the entry road is not closed")
    return left, right, walled


def before_nose(right, walled, lap, road, closed, circle):
    i = int(round(closed / lap.step))
    foot, side = lap.xy[i], lap.normal[i]
    s, _ = lap.place(road.xy + road.normal * right[:, None])
    across = side[0] * road.normal[:, 1] - side[1] * road.normal[:, 0]
    away = foot - road.xy
    reach = (side[0] * away[:, 1] - side[1] * away[:, 0]) / across
    centre = np.array([circle[0], -circle[1]]) - road.xy
    beside = np.einsum("ij,ij->i", centre, road.normal)
    hidden = np.sqrt(np.maximum(np.einsum("ij,ij->i", centre, centre) - beside**2, 0)) < circle[2] - NOSE_COVER
    reach = np.where(hidden, np.maximum(reach, beside), reach)
    return np.where(~walled & (s > closed), np.minimum(reach - OVERLAP, right), right)


def lap_wall(source, lap, entry, joined, pit_wall):
    outer = flat(source["outerWall"])
    island = np.vstack([flat(source["nose"]), flat(source["trackWall"])])
    out = []
    for i in range(int(np.ceil(WALL_FROM / lap.step)), int(joined / lap.step) + 1):
        s = i * lap.step
        reach = open_corner.struck(lap.xy[i], lap.normal[i], outer if s < entry else island)
        if s < entry and np.isfinite(reach):
            out.append([s, min(reach, lap.wall[i])])
        elif s > entry and np.isfinite(reach):
            out.append([s, reach])
    behind = [k for k in range(1, len(out)) if out[k][0] > entry and abs(out[k][1] - out[k - 1][1]) > WALL_STEEPEST * lap.step]
    start = max(behind) if behind else next(k for k in range(len(out)) if out[k][0] > entry)
    out = [row for k, row in enumerate(out) if row[0] < entry or k >= start]
    for row in out:
        if row[0] > entry:
            t = np.clip((row[0] - joined + WALL_EASE) / WALL_EASE, 0, 1)
            row[1] += (pit_wall - row[1]) * eased(t)
    return out


def gore(source, lap, road, entry, closed):
    line = lengthened(flat(source["rightLine"]))
    rows = range(int(np.ceil(entry / lap.step)), int(closed / lap.step) + 1)
    found = []
    for i in rows:
        reach = open_corner.struck(lap.xy[i], lap.normal[i], line)
        middle, other = lap.path.meeting(lap.xy[i], lap.normal[i])
        found.append((i, min(reach, middle), other if middle < reach else None))
    seams = np.array([seam for _, seam, _ in found])
    points = np.array([lap.xy[i] + lap.normal[i] * seam for i, seam, _ in found])
    own = np.array([lap.level[i] + lap.camber[i] * seam for i, seam, _ in found])
    across = np.array([np.nan if other is None else lap.at(lap.level, other * lap.step) + lap.at(lap.camber, other * lap.step) * seam for _, seam, other in found])
    paired = np.isfinite(across)
    target = np.where(paired, (own + across) / 2, road.height(points))
    gaps = np.linalg.norm(points[:, None] - points[None], axis=2)
    share = np.exp(-0.5 * (gaps / MEETING) ** 2)
    target = share @ target / share.sum(1)
    if paired.any():
        farthest = np.flatnonzero(paired)[np.argmax(seams[paired])]
        off = road.height(points[farthest : farthest + 1])[0] - target[farthest]
        least = seams[paired].min()
        target[paired] += off * (seams[paired] - least) / (seams[farthest] - least)
    out = []
    for (i, seam, other), rise in zip(found, target - own):
        half = lap.half[i]
        reach = max(seam, half + 1)
        near = min(half + KERB, reach - OPEN_LEAST)
        s = i * lap.step
        partner = s if other is None else other * lap.step
        out.append([*(round(float(v), 3) for v in (s, near, reach, partner)), round(float(rise), 4) if seam > half + KERB else 0.0, 1])
    return out


def beside_nose(rows, wall, lap):
    last, near, seam, _, rise, _ = rows[-1]
    out = []
    for s, reach in wall:
        if not 0 < s - last <= FADE:
            continue
        near = float(lap.half[int(round(s / lap.step))]) + KERB
        slope = rise / (seam - near) * (1 - (s - last) / FADE)
        reach = max(reach, near + OPEN_LEAST)
        out.append([*(round(float(v), 3) for v in (s, near, reach, s)), round(float(slope * (reach - near)), 4), 0])
    return rows + out


def lane(source, lap, road, fast_lane):
    left, right = (lengthened(flat(source[key])) for key in ("leftLine", "rightLine"))
    solid = np.vstack([right[:-2], lengthened(flat(source["pitWall"]))[1:]])
    middle = np.array([(open_corner.struck(p, n, left) - open_corner.struck(p, -n, solid)) / 2 for p, n in zip(road.xy, road.normal)])
    middle = gaussian_filter1d(middle, LANE_SMOOTH / ROW, mode="nearest")
    t = np.clip((road.run - road.run[-1]) / LANE_JOIN + 1, 0, 1)
    joining = eased(t) * (fast_lane - (road.lateral + middle))
    path = road.xy + road.normal * (middle + np.where(t > 0, joining, 0))[:, None]
    s = np.arange(LANE_FROM, road.s[0], ROW)
    _, end = lap.place(path[:1])
    t = np.clip((s - APPROACH[1]) / (road.s[0] - APPROACH[1]), 0, 1)
    before = lap.world(s, LANE_CENTRE + (end[0] - LANE_CENTRE) * eased(t))
    return np.vstack([before, path])


def edges(road, right, least):
    lateral = road.lateral + right
    first = int(np.argmax(lateral > least)) - 1
    return [[round(float(road.s[i]), 3), round(float(lateral[i]), 3)] for i in range(first, len(lateral), EDGE_ROWS)]


def line_gap(source, lap):
    left, _ = lap.place(flat(source["leadLine"][:1]))
    s, lateral = lap.place(curve(flat(source["rightLine"])))
    out = int(np.argmax(lateral > lap.at(lap.half, s)))
    return [round(float(left[0]), 3), round(float(s[out]), 3)]


def curve(points):
    run = reached(points)
    fine = np.arange(0, run[-1], DENSE)
    return np.stack([np.interp(fine, run, points[:, i]) for i in (0, 1)], 1)


def world(points):
    return [[round(float(x), 2), round(float(-y), 2)] for x, y in points]


def described(track, source):
    pit = track["pitLane"]
    lap = Lap(track)
    road = Road(source, lap)
    left, right, walled = walls(source, road, pit["pitBarrier"])
    entry = float(road.s[0])
    wall = lap_wall(source, lap, entry, pit["wallStart"], pit["pitWall"])
    closed = next(s for s, _ in wall if s > entry)
    edge = edges(road, right, pit["pitWall"])
    right = before_nose(right, walled, lap, road, closed, source["noseCircle"])
    limit, _ = lap.place(flat([source["limitLine"]]))
    rows = [
        [round(float(p[0]), 3), round(float(-p[1]), 3), round(float(y), 3), round(float(c), 4), round(float(a), 3), round(float(b), 3), round(float(s), 3), round(float(k), 3), int(w)]
        for p, y, c, a, b, s, k, w in zip(road.xy, road.level, road.camber, left, right, road.s, road.lateral, walled)
    ]
    return {
        "entry": round(entry, 3),
        "limitStart": round(float(limit[0]), 3),
        "deckStart": pit["wallStart"],
        "entryRoad": {
            "approach": list(APPROACH),
            "laneFrom": LANE_FROM + ROW,
            "rows": rows,
            "edge": edge,
            "path": world(lane(source, lap, road, pit["fastLane"])),
            "lapWall": [[round(s, 3), round(float(v), 3)] for s, v in wall],
            "nose": source["noseCircle"],
            "lineGap": line_gap(source, lap),
            "lines": {key: source[key] for key in LINES},
        },
    }, {
        "side": "left",
        "from": round(entry, 3),
        "to": round(closed, 3),
        "wall": source["rightLine"],
        "rows": beside_nose(gore(source, lap, road, entry, closed + lap.step / 2), wall, lap),
    }


def applied(track, root):
    path = root / "source" / "entry-road.json"
    if not path.exists():
        return track
    pit = track["pitLane"]
    built = pit.pop("roadStart", pit["entry"])
    pit.pop("deckStart", None)
    fields, corner = described(track, json.loads(path.read_text()))
    pit.update(fields)
    pit["roadStart"] = built
    track["openCorners"] = [corner, *(each for each in track.get("openCorners", []) if each["from"] != corner["from"])]
    return track


def main():
    root = Path(sys.argv[1] if len(sys.argv) > 1 else "content/tracks/hill-country")
    path = root / "track.json"
    track = applied(json.loads(path.read_text()), root)
    path.write_text(json.dumps(track, separators=(",", ":")) + "\n")


if __name__ == "__main__":
    main()
