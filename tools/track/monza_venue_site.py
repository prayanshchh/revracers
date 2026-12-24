import json
from pathlib import Path

import numpy as np
from scipy.spatial import cKDTree
from shapely.geometry import LineString, Point, Polygon
from shapely.ops import unary_union

from dunebay_map import dense
from monza_geo import LAP_WAYS, Osm
from monza_tents import tent_ground
from oasis_map import Frame

ROOT = Path("content/tracks/monza")
FLIP = np.array([1.0, -1.0])
FIT_STEP = 2.0
FIT_PASSES = 20
FIT_WORST = 8.0
ROW_DEPTH = 0.8
WALKWAY = 1.4
STAND_BEHIND = 4.0
STAND_ENDS = 4.0
SIGHT_FROM = 1.0
STRIP_STEP = 4.0
PADDOCK_BEFORE = 24.0
PADDOCK_AFTER = 24.0
PADDOCK_BEHIND = 14.0
GANTRY_CLEAR = 4.0
GANTRY_FOOT = 3.0
PROP_CLEAR = 5.0
SERVICE_CLEAR = 14.0
TENT_ROOM = 2.0
OVAL_CLEAR = 3.0


def similarity(source, target):
    a, b = source.mean(0), target.mean(0)
    p, q = source - a, target - b
    u, sizes, vt = np.linalg.svd(q.T @ p)
    sign = np.sign(np.linalg.det(u @ vt))
    turn = u @ np.diag([1.0, sign]) @ vt
    scale = float((sizes * [1.0, sign]).sum() / (p**2).sum())
    return scale, turn, b - scale * turn @ a


def joined(parts):
    path = [parts[0]]
    for part in parts[1:]:
        if np.linalg.norm(path[-1][-1] - part[0]) > np.linalg.norm(path[-1][-1] - part[-1]):
            part = part[::-1]
        path.append(part[1:])
    path = np.vstack(path)
    return path[:-1] if np.linalg.norm(path[0] - path[-1]) < 0.5 else path


def evenly(path, count, start):
    closed = np.vstack([path, path[:1]])
    walked = np.concatenate([[0.0], np.cumsum(np.linalg.norm(np.diff(closed, axis=0), axis=1))])
    even = np.arange(count) * walked[-1] / count
    points = np.stack([np.interp(even, walked, closed[:, k]) for k in range(2)], 1)
    return np.roll(points, -int(np.argmin(np.linalg.norm(points - start, axis=1))), 0)


def strip(frame, start, end, near, far, step=STRIP_STEP):
    run = (end - start) % frame.length
    stations = start + np.linspace(0.0, run, max(2, int(np.ceil(run / step)) + 1))
    inner = [frame.at(s, near) for s in stations]
    outer = [frame.at(s, far) for s in stations]
    return Polygon(np.vstack([inner, outer[::-1]])).buffer(0)


def stretch(frame, s, lateral, step=STRIP_STEP):
    return float(np.linalg.norm(frame.at(s + step / 2, lateral) - frame.at(s - step / 2, lateral)) / step)


def line_ring(line, behind=0.0, ends=0.0, ahead=0.0):
    a, b = np.asarray(line["from"], float), np.asarray(line["to"], float)
    along = (b - a) / np.linalg.norm(b - a)
    back = np.array([-along[1], along[0]])
    a, b = a - along * ends, b + along * ends
    return np.array([a - back * ahead, b - back * ahead, b + back * (line["depth"] + behind), a + back * (line["depth"] + behind)])


def ring_of(values):
    return np.asarray(values, float).reshape(-1, 2)


class Site:
    def __init__(self, root=ROOT):
        self.root = Path(root)
        self.track = json.loads((self.root / "track.json").read_text())
        self.frame = Frame(self.track)
        self.osm = Osm(self.root / "source" / "osm.json")
        self.scale, self.turn, self.shift = 1.0, np.eye(2), np.zeros(2)
        self.fit = self.aligned()

    def raw(self, latlon):
        return self.osm.local(latlon) * FLIP

    def placed(self, raw):
        return self.scale * raw @ self.turn.T + self.shift

    def aligned(self):
        lap = joined([self.raw(self.osm.shapes[way]["geometry"]) for way in LAP_WAYS])
        centre = self.frame.centre
        source = evenly(lap, len(centre), self.raw([self.osm.finish])[0])
        self.scale, self.turn, self.shift = similarity(source, centre)
        fine = dense(np.vstack([centre, centre[:1]]), 0.5)
        tree = cKDTree(fine)
        source = dense(np.vstack([lap, lap[:1]]), FIT_STEP)
        for _ in range(FIT_PASSES):
            _, nearest = tree.query(self.placed(source))
            self.scale, self.turn, self.shift = similarity(source, fine[nearest])
        gap, _ = tree.query(self.placed(source))
        fit = {
            "scale": round(self.scale, 6),
            "turn": round(float(np.degrees(np.arctan2(self.turn[1, 0], self.turn[0, 0]))), 4),
            "shift": [round(float(v), 2) for v in self.shift],
            "rms": round(float(np.sqrt((gap**2).mean())), 2),
            "worst": round(float(gap.max()), 2),
        }
        if fit["worst"] > FIT_WORST:
            raise ValueError(f"the OpenStreetMap lap does not sit on the track: {fit}")
        return fit

    def points(self, way):
        return self.placed(self.raw(way["geometry"]))

    def ring(self, way):
        points = self.points(way)
        if len(points) < 4 or np.linalg.norm(points[0] - points[-1]) > 0.01:
            return None
        return points[:-1]

    def way(self, way_id):
        return self.osm.shapes[way_id]

    def ways(self, key, *values):
        return [
            way
            for way in sorted(self.osm.shapes.values(), key=lambda w: w["id"])
            if key in way.get("tags", {}) and (not values or way["tags"][key] in values)
        ]

    def tree_nodes(self):
        nodes = [e for e in self.osm.elements if e["type"] == "node" and e.get("tags", {}).get("natural") == "tree"]
        if not nodes:
            return np.zeros((0, 2))
        return self.placed(self.raw([[e["lat"], e["lon"]] for e in sorted(nodes, key=lambda e: e["id"])]))

    def venue(self):
        return json.loads((self.root / "venue.json").read_text())

    def stand_base(self, stand):
        if "lateral" in stand:
            return stand["lateral"]
        middle = stand["from"] + ((stand["to"] - stand["from"]) % self.frame.length) / 2
        return self.frame.wall(middle, stand["side"]) + stand.get("gap", 3.4)

    def stand_depth(self, stand):
        return WALKWAY + stand["rows"] * ROW_DEPTH

    def stand_strip(self, stand, near=None, behind=0.0, ends=0.0):
        base = self.stand_base(stand)
        side = stand["side"]
        near = base if near is None else near
        return strip(self.frame, stand["from"] - ends, stand["to"] + ends, side * near,
                     side * (base + self.stand_depth(stand) + behind))

    def stand_rings(self, venue):
        rings = [np.array(self.stand_strip(stand).exterior.coords)[:-1] for stand in venue.get("stands", [])]
        return rings + [line_ring(line) for line in venue.get("standLines", [])]

    def sight(self, line):
        ring = line_ring(line, STAND_BEHIND, STAND_ENDS)
        _, lateral, nearest = self.frame.project(ring[:2])
        toward = [self.frame.centre[i] + self.frame.left[i] * np.sign(v) * SIGHT_FROM for i, v in zip(nearest, lateral)]
        return Polygon([*ring, toward[0], toward[1]]).convex_hull

    def paddock_strip(self, venue, before=0.0, after=0.0, near=None, behind=0.0):
        pad = venue.get("paddock")
        if not pad:
            return Polygon()
        sign = self.frame.pit_sign
        near = pad["front"] if near is None else near
        return strip(self.frame, pad["from"] - before, pad["end"] + after, sign * near,
                     sign * (pad["front"] + pad["depth"] + behind))

    def paddock_ring(self, venue):
        return np.array(self.paddock_strip(venue).exterior.coords)[:-1]

    def gantry_line(self, gantry):
        i = self.frame.index(gantry["at"])
        left = gantry.get("left", self.frame.walls[1][i] + GANTRY_FOOT)
        right = gantry.get("right", self.frame.walls[-1][i] + GANTRY_FOOT)
        return LineString([self.frame.at(gantry["at"], left), self.frame.at(gantry["at"], -right)])

    def prop(self, item, back=0.0, clear=PROP_CLEAR):
        wall = self.frame.wall(item["at"], item["side"])
        return Point(self.frame.at(item["at"], item["side"] * (wall + back))).buffer(clear)

    def structures(self, venue, margin=0.0):
        shapes = [self.stand_strip(stand, SIGHT_FROM, STAND_BEHIND, STAND_ENDS) for stand in venue.get("stands", [])]
        shapes += [self.sight(line) for line in venue.get("standLines", [])]
        shapes.append(self.paddock_strip(venue, PADDOCK_BEFORE, PADDOCK_AFTER, SIGHT_FROM, PADDOCK_BEHIND))
        shapes += [Polygon(ring_of(b["ring"])).buffer(0) for b in venue.get("buildings", [])]
        shapes += [Polygon(ring_of(lot["ring"])).buffer(0) for lot in venue.get("lots", [])]
        shapes += [LineString(ring_of(r["line"])).buffer(r["width"] / 2) for r in venue.get("roads", [])]
        shapes += [LineString(ring_of(o["line"])).buffer(o["width"] / 2 + OVAL_CLEAR) for o in venue.get("oval", [])]
        shapes += [self.gantry_line(g).buffer(GANTRY_CLEAR) for g in venue.get("gantries", [])]
        shapes += [LineString(ring_of(b["line"])).buffer(b["width"] / 2 + GANTRY_CLEAR)
                   for b in venue.get("bridges", []) if "line" in b]
        for key in ("podium", "tower"):
            if venue.get(key, {}).get("ring"):
                shapes.append(Polygon(ring_of(venue[key]["ring"])).buffer(PROP_CLEAR))
        shapes += [Point(self.frame.at(s["at"], s["side"] * s["lateral"])).buffer(s["width"] / 2 + PROP_CLEAR)
                   for s in venue.get("screens", [])]
        shapes += [tent_ground(t).buffer(TENT_ROOM) for t in venue.get("marquees", [])]
        shapes += [strip(self.frame, t["from"], t["to"], t["side"] * SIGHT_FROM, t["side"] * t["far"])
                   for t in venue.get("terraces", [])]
        shapes += [self.prop(c, c["back"] + 2.0, SERVICE_CLEAR) for c in venue.get("service", [])]
        shapes += [self.prop(c, c["back"], 2 * PROP_CLEAR) for c in venue.get("cranes", [])]
        shapes += [self.prop(p, 2.0) for p in venue.get("posts", [])]
        solid = unary_union([shape for shape in shapes if not shape.is_empty])
        return solid.buffer(margin) if margin else solid
