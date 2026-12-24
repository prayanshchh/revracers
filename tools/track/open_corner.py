import json

import numpy as np
from scipy.spatial import cKDTree

DENSE = 0.05
SCAN = 0.05
CLOSER = 0.01
FARTHEST = 70.0
INSET = 0.05
KERB = 2.0
FADE = 16.0
CURVE = 1.0
LEVEL_ROWS = 2


def loaded(root):
    path = root / "source" / "open-corners.json"
    return json.loads(path.read_text()) if path.exists() else []


def paved(corners):
    return [[value for point in ring for value in point] for corner in corners for ring in corner.get("paved", [])]


def normals(xy):
    tangent = np.roll(xy, -1, 0) - np.roll(xy, 1, 0)
    tangent /= np.linalg.norm(tangent, axis=1)[:, None]
    return np.stack([-tangent[:, 1], tangent[:, 0]], 1)


def across(xy, normal, row, sign, lateral):
    first = int(row)
    share = row - first
    second = (first + 1) % len(xy)
    side = normal[first] * (1 - share) + normal[second] * share
    return xy[first] * (1 - share) + xy[second] * share + sign * side / np.hypot(*side) * lateral[:, None]


def struck(origin, ray, line):
    best = np.inf
    for a, b in zip(line, line[1:]):
        along = b - a
        cross = ray[0] * along[1] - ray[1] * along[0]
        if abs(cross) < 1e-9:
            continue
        offset = a - origin
        reach = (offset[0] * along[1] - offset[1] * along[0]) / cross
        share = (offset[0] * ray[1] - offset[1] * ray[0]) / cross
        if reach > 0 and -1e-6 <= share <= 1 + 1e-6:
            best = min(best, reach)
    return best


def curved(xy, every):
    before, after, beyond = np.roll(xy, 1, 0), np.roll(xy, -1, 0), np.roll(xy, -2, 0)
    t = (np.arange(every) / every)[None, :, None]
    a, b, c, d = (points[:, None] for points in (before, xy, after, beyond))
    path = 2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t**2 + (3 * b - a - 3 * c + d) * t**3
    return (path / 2).reshape(-1, 2)


class Path:
    def __init__(self, xy, step):
        self.every = max(1, int(round(step / DENSE)))
        self.tree = cKDTree(curved(xy, self.every))

    def meeting(self, origin, ray):
        reach = np.arange(SCAN, FARTHEST, SCAN)
        gap, found = self.tree.query(origin + ray * reach[:, None])
        nearer = np.flatnonzero(gap < reach - CLOSER)
        if not len(nearer):
            return FARTHEST, None
        first = nearer[0]
        return float(reach[first]), found[first] / self.every


def smoothed(line):
    ends = np.vstack([2 * line[0] - line[1], line, 2 * line[-1] - line[-2]])
    out = []
    for a, b, c, d in zip(ends, ends[1:], ends[2:], ends[3:]):
        t = np.arange(0, 1, CURVE / np.linalg.norm(c - b))[:, None]
        out.append((2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t**2 + (3 * b - a - 3 * c + d) * t**3) / 2)
    return np.vstack([*out, line[-1:]])


def rowed(corner, xy, normal, values, step, path):
    count = len(xy)
    sign, key = (1, "left") if corner["side"] == "left" else (-1, "right")
    first, last = (int(round(corner[end] / step)) for end in ("from", "to"))
    rows = np.arange(first, last + 1) % count
    ends = [xy[i] + sign * normal[i] * values[key][i] for i in (rows[0], rows[-1])]
    traced = np.array([[x, -z] for x, z in corner["wall"]])
    line = np.vstack([ends[0], smoothed(traced) if corner.get("curved") else traced, ends[1]])
    barrier = np.array([struck(xy[i], sign * normal[i], line) for i in rows])
    barrier[[0, -1]] = values[key][rows[[0, -1]]]
    seams = [path.meeting(xy[i], sign * normal[i]) for i in rows]
    seam = np.array([reach for reach, _ in seams])
    opened = seam < barrier
    for end, outward in ((0, -1), (-1, 1)) if corner.get("overlap") else ():
        edge = np.flatnonzero(opened)[end]
        if not np.isfinite(barrier[edge]):
            opened[edge + outward] = True
    if not np.isfinite(np.minimum(seam, barrier)).all():
        raise ValueError("a row reaches neither the barrier nor the other side of the corner")
    inside = np.flatnonzero(opened)
    if len(inside) != inside[-1] - inside[0] + 1:
        raise ValueError("the open part of the corner is not in one piece")
    values[key][rows] = np.where(opened, seam - INSET, barrier)
    return rows, line, opened, seam, [other for _, other in seams]


def described(corner, xy, values, step, rows, line, opened, seam, others):
    count = len(xy)
    level = values["level"]
    side = corner["side"]
    drawn = values["edge"][:, 0 if side == "left" else 1] if "edge" in values else values.get(f"{side}Edge", values["width"] / 2)
    beside = drawn + KERB
    inside = np.flatnonzero(opened)
    first, last = inside[0] - LEVEL_ROWS, inside[-1] + LEVEL_ROWS
    paired = np.flatnonzero([other is not None for other in others])
    out = []
    for k, (i, reach, other) in enumerate(zip(rows, seam, others)):
        beyond = max(first - k, k - last, 0)
        fade = 1.0 - beyond / np.ceil(FADE / step)
        near = beside[i]
        if fade < 0 or reach <= near:
            continue
        other = others[paired[np.argmin(np.abs(paired - k))]] if other is None else other
        across = np.interp(other % count, np.arange(count + 1), np.append(level, level[0]))
        room = reach - np.array([near, np.interp(other % count, np.arange(count + 1), np.append(beside, beside[0]))])
        room = np.maximum(room, INSET)
        share = room[0] / room.sum() if "edge" in values else 0.5
        out.append(
            [
                round(float(i * step), 3),
                round(float(near), 3),
                round(reach, 3),
                round(float(other * step), 3),
                round(float((across - level[i]) * share * fade), 4),
                int(opened[k]),
            ]
        )
    return {
        "side": corner["side"],
        "from": round(float(rows[0] * step), 3),
        "to": round(float(rows[-1] * step), 3),
        "wall": [[round(float(x), 3), round(float(-y), 3)] for x, y in line],
        "rows": out,
    }


def opened(corners, xy, values, length):
    step = length / len(xy)
    normal = normals(xy)
    path = Path(xy, step)
    done, free = [], {"left": np.zeros(len(xy), bool), "right": np.zeros(len(xy), bool)}
    for corner in corners:
        rows, line, wide, seam, others = rowed(corner, xy, normal, values, step, path)
        free[corner["side"]][rows] = wide
        done.append(described(corner, xy, values, step, rows, line, wide, seam, others))
    return done, free


class Rise:
    def __init__(self, corners, count, step):
        self.near = np.full((count, 2), np.inf)
        self.slope = np.zeros((count, 2))
        for corner in corners:
            side = 0 if corner["side"] == "left" else 1
            for s, near, seam, _, rise, _ in corner["rows"]:
                row = int(round(s / step)) % count
                self.near[row, side] = near
                self.slope[row, side] = rise / (seam - near)

    def __call__(self, rows, lateral):
        side = np.where(lateral >= 0, 0, 1)
        return self.slope[rows, side] * np.maximum(np.abs(lateral) - self.near[rows, side], 0)


def wall_free(track, sign):
    count = len(track["centerline"])
    step = track["length"] / count
    free = np.zeros(count, bool)
    for corner in track["openCorners"]:
        if corner["side"] == ("left" if sign > 0 else "right"):
            free[[int(round(row[0] / step)) % count for row in corner["rows"] if row[5]]] = True
    return free
