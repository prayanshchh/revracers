import json

import numpy as np
from scipy.ndimage import gaussian_filter1d
from scipy.spatial import cKDTree

SIDES = ("left", "right")
SPACING = 0.25
EDGE_SPACING = 0.1
STREET_LENGTH = 6204.135
STREET_JOIN = (760.0, 820.0)
PIT_JOIN = (5790.0, 5985.0)
CENTRE_SMOOTHING = 4.1
ASIDE_SMOOTHING = 8.0
WIDTH_SMOOTHING = 3.0
WALL_SMOOTHING = 1.5
HEIGHT_JOIN = 120.0
LINE_GAP = 0.6
LINE_EASE = 5.0
LINE_SMOOTHING = 1.5
WALL_FOOT = 0.05
WALL_ROOM = 0.5
RADIUS_SHARE = 0.86
RADIUS_SMOOTHING = 2.0


def smoothstep(t):
    t = np.clip(t, 0, 1)
    return t * t * (3 - 2 * t)


def distances(points):
    return np.concatenate([[0.0], np.cumsum(np.linalg.norm(np.diff(points, axis=0), axis=1))])


def spaced(points, count):
    s = distances(points)
    at = np.linspace(0, s[-1], count)
    return np.stack([np.interp(at, s, points[:, k]) for k in range(2)], 1)


def every(points, spacing):
    return spaced(points, int(round(distances(points)[-1] / spacing)) + 1)


def calm(values, metres, step):
    return gaussian_filter1d(values, metres / step, axis=0, mode="nearest")


def normals(path):
    along = np.gradient(path, axis=0)
    along /= np.linalg.norm(along, axis=1)[:, None]
    return np.stack([-along[:, 1], along[:, 0]], 1)


def bend(path, step):
    along = np.gradient(path, axis=0)
    return np.gradient(np.unwrap(np.arctan2(along[:, 1], along[:, 0]))) / step


def lap_metre(street_metre, length):
    longer = length - STREET_LENGTH
    joins = (0.0, STREET_JOIN[0], PIT_JOIN[1], STREET_LENGTH)
    return float(np.interp(street_metre % STREET_LENGTH, joins, (0.0, joins[1], joins[2] + longer, length)))


def profile(table, s):
    return np.interp(s, *np.array(table, float).T) if table else np.zeros(len(s))


def joined(road, survey, rows, share):
    nearest = [int(np.argmin(np.sum((survey - road[i]) ** 2, 1))) for i in rows]
    along = np.arange(rows[0], rows[1])
    t = (along - rows[0]) / (rows[1] - rows[0])
    at = nearest[0] + t * (nearest[1] - nearest[0])
    beside = np.stack([np.interp(at, np.arange(len(survey)), survey[:, k]) for k in range(2)], 1)
    weight = share(t)[:, None]
    return road[along] * (1 - weight) + beside * weight, nearest


def route(road, step, survey):
    start = [int(round(s / step)) for s in STREET_JOIN]
    end = [int(round(s / step)) for s in PIT_JOIN]
    first, (_, leaves) = joined(road, survey, start, smoothstep)
    last, (meets, _) = joined(road, survey, end, lambda t: 1 - smoothstep(t))
    path = np.vstack([first, survey[leaves:meets], last, road[end[1]][None]])
    reach = distances(path)
    ramps = reach[len(first)], reach[-1] - reach[len(path) - 1 - len(last)]
    return path, start[0], end[1], ramps


def line_gap(s, kerbs, step):
    beside = np.zeros(len(s))
    foot = np.zeros(len(s))
    for start, end, *width in kerbs:
        inside = np.clip(np.minimum(s - start, end - s) / LINE_EASE + 1, 0, 1)
        if width:
            foot = np.maximum(foot, (width[0] + WALL_FOOT - LINE_GAP) * inside)
        else:
            beside = np.maximum(beside, inside)
    return calm(LINE_GAP * (1 - beside) + foot, LINE_SMOOTHING, step)


class Stretch:
    def __init__(self, root, road, step, row, kerbs, openings):
        data = json.loads((root / "source" / "survey.json").read_text())
        edges = [np.array(data[side]) for side in SIDES]
        middle = every(sum(edges) / 2, SPACING)
        path, self.first, self.last, self.ramps = route(road["path"], step, calm(middle, CENTRE_SMOOTHING, SPACING))
        self.step = step
        self.row = row
        self.end = road["path"][self.last]
        self.sampled(path)
        gaps = [line_gap(self.s, kerbs[side], step) for side in SIDES]
        aside = calm(self.weight * (gaps[1] - gaps[0]) / 2, ASIDE_SMOOTHING, step)
        self.sampled(self.path + normals(self.path) * aside[:, None])
        gaps = [line_gap(self.s, kerbs[side], step) for side in SIDES]
        reach = [cKDTree(every(edge, EDGE_SPACING)).query(self.path)[0] for edge in edges]
        turn = calm(bend(self.path, step), RADIUS_SMOOTHING, step)
        self.half = calm((sum(reach) - sum(gaps)) / 2, WIDTH_SMOOTHING, step)
        self.walls = {
            side: self.wall(distance + profile(openings[side], self.s), sign * turn)
            for side, sign, distance in zip(SIDES, (1, -1), reach)
        }

    def sampled(self, points):
        points = np.vstack([points, self.end[None]])
        before = (self.last - self.first) * self.step
        self.longer = round((distances(points)[-1] - before) / self.row) * self.row
        length = before + self.longer
        count = int(round(length / self.step))
        gone = np.arange(count) * length / count
        self.path = spaced(points, count + 1)[:-1]
        self.s = self.first * self.step + gone
        self.weight = smoothstep(gone / self.ramps[0]) * smoothstep((length - gone) / self.ramps[1])

    def wall(self, reach, turn):
        wall = np.maximum(calm(reach, WALL_SMOOTHING, self.step), self.half + WALL_ROOM)
        return np.minimum(wall, RADIUS_SHARE / np.maximum(turn, 1e-6))

    def spliced(self, road, own, weight):
        beside = np.interp(np.linspace(self.first, self.last, len(own), endpoint=False), np.arange(len(road)), road)
        return np.concatenate([road[: self.first], beside + (own - beside) * weight, road[self.last :]])

    def road(self, street):
        along = np.arange(len(street["path"])) * self.step
        out = {
            "s": np.concatenate([along[: self.first], self.s, along[self.last :] + self.longer]),
            "path": np.vstack([street["path"][: self.first], self.path, street["path"][self.last :]]),
            "half": self.spliced(street["half"], self.half, self.weight),
        }
        for side in SIDES:
            out[side] = self.spliced(street[side], self.walls[side], self.weight)
        return out

    def heights(self, street, own):
        count = len(self.path)
        ramp = np.minimum(np.arange(count), count - np.arange(count)) * self.step / HEIGHT_JOIN
        return self.spliced(street, own[self.first : self.first + count], smoothstep(ramp))

    def holds(self, distance):
        return self.s[0] <= distance <= self.s[-1]
