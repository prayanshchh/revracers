import json
import sys
from pathlib import Path

import numpy as np
from scipy.spatial import cKDTree
from shapely import contains_xy
from shapely.geometry import LineString, Point, Polygon
from shapely.ops import unary_union

from oasis import fitted_lap
from oasis_terrain import Terrain
from circuit_map import flat, tag_height
from dunebay_flora import SPECIES, STRIDE, along, pack, scattered, shadow_column
from dunebay_map import ROAD_WIDTHS as DUNE_ROADS
from dunebay_map import classify as dune_classify
from dunebay_map import dense, frame_points, map_output, on_arc, split_runs

SEED = 20261219
BUILDING_HEIGHT = 8.0
PIT_BUILDING = 187123415
TOWER_WAY = 187123438
STANDS = (
    (187123419, "oasis prix", True, 34),
    (187123414, "oasis tag", True, 26),
    (271535967, "oasis prix", True, 24),
    (271535984, "oasis tag", False, 20),
    (271535959, "oasis prix", False, 20),
    (271535961, "oasis tag", False, 20),
    (271535964, "oasis prix", True, 22),
    (271535981, "oasis tag", False, 18),
)
STAND_REACH = 140.0
STAND_GAP = (3.0, 60.0)
ROW_DEPTH = 0.8
PADDOCK_TAIL = 62.0
PADDOCK_DEPTH = 31.9
PADDOCK_HEIGHT = 19.5
TOWER_ALONG = 43.0
TOWER_OUT = 30.0
TOWER_CLEAR = 46.0
PADDOCK_CLEAR = 20.0
PADDOCK_BEHIND = 22.0
LOW_SUNS = ((85.4, 7.2), (274.6, 13.1))
BRANDS = (
    "northwind", "voltara", "aurenne", "kestrel", "marlowe", "torqua", "cordave", "verdale", "albaren", "nimbara",
    "maison", "halden",
)


def ring_of(osm, way):
    points = frame_points(osm, way)
    if len(points) < 4 or np.linalg.norm(points[0] - points[-1]) > 0.01:
        return None
    return points[:-1]


def area(ring):
    return 0.5 * abs(float(np.dot(ring[:, 0], np.roll(ring[:, 1], 1)) - np.dot(ring[:, 1], np.roll(ring[:, 0], 1))))


class Frame:
    def __init__(self, track):
        self.track = track
        self.length = track["length"]
        self.points = track["centerline"]
        self.centre = np.array([[p["x"], p["z"]] for p in self.points])
        tangent = np.roll(self.centre, -1, 0) - self.centre
        self.tangent = tangent / np.linalg.norm(tangent, axis=1)[:, None]
        self.left = np.stack([self.tangent[:, 1], -self.tangent[:, 0]], 1)
        self.walls = {1: np.array([p["wallLeft"] for p in self.points]), -1: np.array([p["wallRight"] for p in self.points])}
        self.spacing = self.length / len(self.points)
        self.tree = cKDTree(self.centre)
        pit = track["pitLane"]
        self.pit_sign = -1 if pit.get("side") == "right" else 1

    def index(self, s):
        return int(round((s % self.length) / self.spacing)) % len(self.points)

    def at(self, s, lateral):
        i = self.index(s)
        return self.centre[i] + self.left[i] * lateral

    def wall(self, s, side):
        return float(self.walls[side][self.index(s)])

    def project(self, points):
        points = np.asarray(points, float).reshape(-1, 2)
        _, nearest = self.tree.query(points)
        lateral = np.einsum("ij,ij->i", points - self.centre[nearest], self.left[nearest])
        return nearest * self.spacing, lateral, nearest

    def outside(self, points):
        s, lateral, nearest = self.project(points)
        wall = np.where(lateral > 0, self.walls[1][nearest], self.walls[-1][nearest])
        return np.abs(lateral) - wall

    def curvature(self):
        heading = np.unwrap(np.arctan2(self.tangent[:, 1], self.tangent[:, 0]))
        kappa = np.gradient(heading) / self.spacing
        window = max(3, int(30 / self.spacing))
        kernel = np.ones(window) / window
        padded = np.r_[kappa[-window:], kappa, kappa[:window]]
        return np.convolve(padded, kernel, "same")[window:-window]


def arc_cover(values, length):
    values = np.sort(np.mod(values, length))
    gaps = np.diff(np.r_[values, values[0] + length])
    k = int(np.argmax(gaps))
    start = values[(k + 1) % len(values)]
    end = values[k]
    return float(start), float(end)


def dense_ring(ring, step=2.0):
    closed = np.vstack([ring, ring[:1]])
    out = []
    for a, b in zip(closed, closed[1:]):
        count = max(1, int(np.ceil(np.linalg.norm(b - a) / step)))
        out += [a + (b - a) * (k / count) for k in range(count)]
    return np.array(out)


def stands(osm, frame):
    out = []
    for way_id, board, roof, most in STANDS:
        ring = ring_of(osm, osm.shapes[way_id])
        edge = dense_ring(ring)
        s, lateral, nearest = frame.project(edge)
        side = 1 if np.median(lateral) > 0 else -1
        near = np.abs(lateral).min()
        if near > STAND_REACH:
            continue
        start, end = arc_cover(s, frame.length)
        mid = (start + ((end - start) % frame.length) / 2) % frame.length
        wall = frame.wall(mid, side)
        gap = float(np.clip(near - wall, *STAND_GAP))
        rows = int(np.clip((np.abs(lateral).max() - near) / ROW_DEPTH, 10, most))
        spec = {"from": round(start), "to": round(end), "side": side, "rows": rows}
        if roof:
            spec["roof"] = True
        spec["gap"] = round(gap, 1)
        spec["board"] = board
        out.append(spec)
    return out


def paddock(track):
    pit = track["pitLane"]
    start, end = pit["garageStart"], pit["garageEnd"]
    return {
        "from": start,
        "to": end,
        "front": pit["garageFront"],
        "bay": pit["baySpacing"],
        "end": round((end + PADDOCK_TAIL) % track["length"], 2),
        "depth": PADDOCK_DEPTH,
        "height": PADDOCK_HEIGHT,
    }


def tower_spot(frame, pad):
    return frame.at(pad["end"] + TOWER_ALONG, frame.pit_sign * (pad["front"] + TOWER_OUT))


def paddock_zone(frame, pad):
    length = frame.length
    run = (pad["end"] + PADDOCK_CLEAR - (pad["from"] - PADDOCK_CLEAR)) % length
    stations = np.arange(0, run + 1, 4.0) + pad["from"] - PADDOCK_CLEAR
    reach = pad["front"] + pad["depth"] + PADDOCK_BEHIND
    near = [frame.at(s, frame.pit_sign * 2.0) for s in stations]
    far = [frame.at(s, frame.pit_sign * reach) for s in stations]
    zone = Polygon(np.vstack([near, far[::-1]])).buffer(0)
    return unary_union([zone, Point(tower_spot(frame, pad)).buffer(TOWER_CLEAR)])


SCENERY_REACH = 2600.0
SCENERY_CLEAR = 18.0
SHADES = ("carport", "roof")
TALL = {"hangar": 15.0, "university": 14.0, "hotel": 22.0, "industrial": 10.0, "warehouse": 10.0}
MARQUEE_AREA = (120.0, 1400.0)
MARQUEE_EAVE = 4.0
LONGEST = 520.0
SMALLEST = 12.0
PIT_PLOT = ((-6.0, -200.0), (175.0, -200.0), (175.0, 205.0), (36.0, 205.0), (36.0, 272.0), (-6.0, 272.0))
TOWER_GARDEN = ((77.0, -340.0), 48.0)
AIRFIELD_EAST = 780.0
BOWL_HEIGHT = 13.0


def built_out():
    centre, radius = TOWER_GARDEN
    return unary_union([Polygon(PIT_PLOT), Point(centre).buffer(radius)])


def storeys(size, kind):
    if kind in TALL:
        return TALL[kind]
    if size < 90:
        return 3.4
    if size < 400:
        return 4.6
    if size < 1500:
        return 7.8
    if size < 6000:
        return 10.5
    return 13.0


def style(ring, size, kind, tags):
    centre = ring.mean(0)
    if kind == "hangar" or (centre[0] > AIRFIELD_EAST and size > 1800):
        return "hangar"
    if size > 9000:
        return "hall"
    if tags.get("amenity") in ("place_of_worship",) or tags.get("building") == "mosque":
        return "mosque"
    if size < 90:
        return "kiosk"
    return "block"


def scenery(osm, frame, keep_out):
    out = []
    modelled = {way_id for way_id, *_ in STANDS} | {PIT_BUILDING, TOWER_WAY}
    plot = unary_union([keep_out, built_out()])
    for way in sorted(osm.shapes.values(), key=lambda w: w["id"]):
        tags = way.get("tags", {})
        bowl = tags.get("amenity") == "theatre" and "building" not in tags
        if ("building" not in tags and not bowl) or way["id"] in modelled or tags.get("building") == "grandstand":
            continue
        ring = ring_of(osm, way)
        if ring is None:
            continue
        gaps = frame.outside(dense_ring(ring, 4.0))
        distance, _ = frame.tree.query(ring)
        if distance.min() > SCENERY_REACH or gaps.min() < SCENERY_CLEAR:
            continue
        if Polygon(ring).buffer(0).intersects(plot):
            continue
        if (ring.max(0) - ring.min(0)).max() > LONGEST:
            continue
        if bowl and ring is not None:
            out.append({"height": BOWL_HEIGHT, "ring": flat(ring), "style": "bowl"})
            continue
        kind = tags["building"]
        size = area(ring)
        if size < SMALLEST:
            continue
        if kind in SHADES:
            out.append({"height": 3.5 if kind == "carport" else 4.5, "ring": flat(ring), "kind": "carport"})
            continue
        if kind == "tent" or (kind == "yes" and MARQUEE_AREA[0] < size < MARQUEE_AREA[1] and is_marquee(ring)):
            out.append({"height": MARQUEE_EAVE, "ring": flat(ring), "kind": "marquee"})
            continue
        look = style(ring, size, kind, tags)
        out.append({"height": round(tag_height(tags, storeys(size, kind)), 1), "ring": flat(ring), "style": look})
    return out


def is_marquee(ring):
    if len(ring) != 4:
        return False
    # The client fits the ridge along the longer pair of opposing walls.
    walls = np.linalg.norm(np.roll(ring, -1, axis=0) - ring, axis=1)
    sides = walls[:2] + walls[2:]
    return max(sides) > 3.0 * min(sides)


def blocked_spans(track, venue):
    spans = [(stand["from"] - 20, stand["to"] + 20, stand["side"]) for stand in venue["stands"]]
    pit = track["pitLane"]
    sign = -1 if pit.get("side") == "right" else 1
    spans.append((pit["entry"] - 40, pit["exit"] + 60, sign))
    pad = venue["paddock"]
    spans.append((pad["from"] - 30, pad["end"] + TOWER_ALONG + TOWER_CLEAR, sign))
    return spans


LOT_REACH = 1300.0
LOT_CLEAR = 30.0


def lots(osm, frame, keep_out):
    out = []
    for way in sorted(osm.shapes.values(), key=lambda w: w["id"]):
        tags = way.get("tags", {})
        if tags.get("amenity") != "parking" or "building" in tags:
            continue
        ring = ring_of(osm, way)
        if ring is None:
            continue
        distance, _ = frame.tree.query(ring)
        if distance.min() > LOT_REACH or frame.outside(dense_ring(ring, 4.0)).min() < LOT_CLEAR:
            continue
        if Polygon(ring).buffer(0).intersects(keep_out):
            continue
        out.append({"ring": flat(ring)})
    return out


ROAD_WIDTHS = {**DUNE_ROADS, "secondary": 10.0, "secondary_link": 7.0, "tertiary_link": 6.5, "living_street": 5.0,
               "footway": 2.6, "pedestrian": 4.0, "cycleway": 2.6}
ROAD_REACH = 950.0
ROAD_CLEAR = 9.0
ROAD_STEP = 6.0


def roads(osm, frame, keep_out):
    out = []
    for way in sorted(osm.shapes.values(), key=lambda w: w["id"]):
        tags = way.get("tags", {})
        width = ROAD_WIDTHS.get(tags.get("highway"))
        if width is None or tags.get("service") == "parking_aisle" or tags.get("area") == "yes":
            continue
        points = frame_points(osm, way)
        if len(points) < 2:
            continue
        points = dense(points, ROAD_STEP)
        keep = (frame.outside(points) > ROAD_CLEAR + width / 2) & (frame.tree.query(points)[0] < ROAD_REACH)
        keep &= ~contains_xy(keep_out, points[:, 0], points[:, 1])
        out += split_runs(points, keep, width)
    return out


RACEWAY_WIDTH = {"karting": 8.0}
RACEWAY_CLEAR = 3.0
RACEWAY_STEP = 3.0


def raceways(osm, frame):
    out = []
    for way in sorted(osm.shapes.values(), key=lambda w: w["id"]):
        tags = way.get("tags", {})
        if tags.get("highway") != "raceway" or tags.get("tunnel") == "yes":
            continue
        points = frame_points(osm, way)
        if len(points) < 2:
            continue
        points = dense(points, RACEWAY_STEP)
        sport = tags.get("sport", "motor")
        width = RACEWAY_WIDTH.get(sport, 12.0)
        keep = frame.outside(points) > RACEWAY_CLEAR
        if keep.mean() < 0.05:
            continue
        for run in split_runs(points, keep, width):
            run["kind"] = "karting" if sport == "karting" else "circuit"
            out.append(run)
    return out


SUPPORT_YARDS = (
    ("concrete", ((4, 276), (80, 276), (80, 490), (4, 490))),
    ("concrete", ((36, 196), (82, 196), (82, 276), (36, 276))),
    ("concrete", ((82, 118), (131, 118), (131, 268), (82, 268))),
    ("heli", ((84, 268), (129, 268), (129, 334), (84, 334))),
    ("asphalt", ((80, 284), (89, 284), (89, 490), (80, 490))),
    ("asphalt", ((89, 395), (110, 395), (110, 412), (89, 412))),
    ("concrete", ((89, 418), (112, 418), (112, 490), (89, 490))),
)
HELIPADS = ((109.0, 296.0, 9.0), (108.5, 320.5, 9.0))
CABIN, SHED, TRAILER, VAN, CONTAINER = "cabin", "shed", "trailer", "van", "container"
SUPPORT_BOXES = (
    *[(x, 373.0, 14.0, 4.0, CABIN) for x in (22.0, 28.0, 34.3, 42.5, 52.0, 58.0)],
    (67.5, 366.0, 12.0, 11.0, SHED),
    (30.5, 387.0, 14.0, 9.0, CABIN), (42.0, 387.0, 14.0, 4.0, CABIN), (51.8, 387.0, 14.0, 3.5, CABIN),
    (59.5, 387.0, 14.0, 7.0, CABIN), (18.0, 397.5, 21.0, 4.0, CABIN), (13.0, 405.0, 12.0, 3.0, CABIN),
    *[(x, 409.5, 17.0, 4.0, CABIN) for x in (27.0, 41.8, 51.0, 64.0)],
    (32.0, 406.0, 8.0, 4.0, CABIN), (56.0, 414.0, 9.0, 4.0, CABIN),
    *[(x, 427.0, 17.0, w, CABIN) for x, w in ((17.5, 5.0), (24.5, 5.0), (32.0, 4.0), (41.0, 4.0), (50.0, 4.0),
                                               (56.0, 4.0), (63.5, 5.0))],
    (70.5, 436.0, 24.0, 6.0, CABIN),
    (16.0, 313.0, 17.0, 2.5, TRAILER), (76.0, 318.0, 12.0, 2.4, TRAILER), (76.0, 305.0, 8.0, 2.4, VAN),
    (76.0, 335.0, 8.0, 2.4, VAN), (76.0, 343.0, 6.0, 2.2, VAN), (38.0, 331.0, 5.0, 2.0, VAN), (36.0, 316.0, 5.0, 2.0, VAN),
    (54.0, 341.0, 5.0, 2.0, VAN), (57.0, 341.0, 5.0, 2.0, VAN), (60.0, 341.0, 5.0, 2.0, VAN),
    (91.0, 403.0, 5.0, 2.0, VAN), (95.0, 402.0, 5.0, 2.0, VAN), (98.0, 407.0, 5.0, 2.0, VAN),
    (104.0, 400.0, 5.0, 2.0, VAN), (106.0, 407.0, 5.0, 2.0, VAN),
    (98.0, 170.0, 5.0, 2.0, VAN), (102.0, 152.0, 5.0, 2.0, VAN), (120.0, 140.0, 5.0, 2.0, VAN),
    (124.0, 210.0, 12.0, 2.5, TRAILER), (112.0, 226.0, 5.0, 2.0, VAN),
)
SUPPORT_CROSS = (
    (29.0, 324.5, 20.0, 2.5, TRAILER), (24.0, 455.0, 12.0, 4.0, TRAILER), (53.0, 455.0, 13.0, 4.0, TRAILER),
    *[(97.0, z, 12.0, 2.44, CONTAINER) for z in (426.0, 428.6, 431.2, 438.0, 440.6, 443.2, 445.8, 455.0, 457.6,
                                                    460.2, 462.8)],
)
SUPPORT_WALLS = (((8, 300), (44, 300)), ((53, 300), (75, 300), (75, 392)), ((75, 400), (75, 449), (45, 449)),
                 ((32, 449), (8, 449), (8, 300)))
SUPPORT_CLEAR = 5.0


def track_zone(frame, margin):
    quads = []
    n = len(frame.centre)
    for i in range(n):
        j = (i + 1) % n
        a = [frame.centre[k] + frame.left[k] * (frame.walls[1][k] + margin) for k in (i, j)]
        b = [frame.centre[k] - frame.left[k] * (frame.walls[-1][k] + margin) for k in (j, i)]
        quads.append(Polygon([*a, *b]).buffer(0.05))
    return unary_union(quads)


def clipped(ring, blocked):
    shape = Polygon(ring).buffer(0).difference(blocked)
    return [flat(np.array(piece.exterior.coords)[:-1].round(2)) for piece in getattr(shape, "geoms", [shape])
            if piece.area > 20]


POND_CLEAR = 4.0


def ponds(osm, frame):
    blocked = track_zone(frame, POND_CLEAR)
    out = []
    for way in sorted(osm.shapes.values(), key=lambda w: w["id"]):
        if way.get("tags", {}).get("natural") != "water":
            continue
        ring = ring_of(osm, way)
        if ring is not None:
            out += clipped(ring, blocked)
    return out


def support(frame, keep_out):
    blocked = unary_union([track_zone(frame, SUPPORT_CLEAR), built_out(), keep_out])
    yards = [{"kind": kind, "ring": ring} for kind, outline in SUPPORT_YARDS for ring in clipped(outline, blocked)]
    boxes = [[x, z, length, width, 0, kind] for x, z, length, width, kind in SUPPORT_BOXES]
    boxes += [[x, z, length, width, 90, kind] for x, z, length, width, kind in SUPPORT_CROSS]
    boxes = [b for b in boxes if not Point(b[0], b[1]).buffer(max(b[2], b[3]) / 2).intersects(blocked)]
    walls = [flat(np.array(line, float)) for line in SUPPORT_WALLS if not LineString(line).intersects(blocked)]
    pads = [list(p) for p in HELIPADS if not Point(p[:2]).buffer(p[2]).intersects(blocked)]
    return {"yards": yards, "boxes": boxes, "walls": walls, "helipads": pads}


LAWN_KEYS = (("leisure", "garden"), ("landuse", "grass"), ("landuse", "greenery"), ("leisure", "park"))
LAWN_CLEAR = 6.0


def lawns(osm, frame, keep_out):
    out = []
    blocked = unary_union([track_zone(frame, LAWN_CLEAR), keep_out])
    for way in sorted(osm.shapes.values(), key=lambda w: w["id"]):
        tags = way.get("tags", {})
        if not any(tags.get(k) == v for k, v in LAWN_KEYS):
            continue
        ring = ring_of(osm, way)
        if ring is None:
            continue
        if frame.tree.query(ring)[0].min() > ROAD_REACH:
            continue
        out += [{"ring": piece} for piece in clipped(ring, blocked)]
    return out


def turn_at(track, number):
    for turn in track["turns"]:
        if turn["number"] == number:
            return turn
    return None


BRAKING = ((1, 105.0, True), (4, 95.0, True), (8, 80.0, False), (10, 85.0, False), (11, 90.0, True),
           (13, 80.0, False), (14, 85.0, True))


def markers(track):
    out = []
    length = track["length"]
    for number, lead, far in BRAKING:
        turn = turn_at(track, number)
        if turn is None:
            continue
        for metres in (200, 150, 100, 50) if far else (150, 100, 50):
            at = round((turn["distance"] - lead - metres) % length)
            out += [{"at": at, "side": 1, "metres": metres}, {"at": at, "side": -1, "metres": metres}]
    return sorted(out, key=lambda m: (m["at"], -m["side"]))


BOARD_EVERY = (260.0, 420.0)


def boards(track, rng):
    length = track["length"]
    cuts = sorted({0.0} | {round((t["distance"] + 60) % length) for t in track["turns"]})
    spans = []
    for a, b in zip(cuts, cuts[1:] + [length]):
        spans.append(a)
        at = a + rng.uniform(*BOARD_EVERY)
        while at < b - 120:
            spans.append(round(at))
            at += rng.uniform(*BOARD_EVERY)
    out = []
    previous = (None, None)
    for start in spans:
        left = BRANDS[int(rng.integers(len(BRANDS)))]
        right = left if rng.random() < 0.4 else BRANDS[int(rng.integers(len(BRANDS)))]
        while left in previous:
            left = BRANDS[int(rng.integers(len(BRANDS)))]
        while right in previous and right != left:
            right = BRANDS[int(rng.integers(len(BRANDS)))]
        previous = (left, right)
        out.append({"from": int(start), "left": left, "right": right})
    return out


GANTRY_EVERY = 430.0
GANTRY_STRAIGHT = 0.004
GANTRY_NEAR = 4.0
GANTRY_WIDE = 16.0


def gantries(frame, venue, rng):
    track = frame.track
    length = frame.length
    start = track.get("startLine", 0.0)
    out = [{"at": round(start + 5), "board": "oasis prix", "kind": "sign", "height": 5.0}]
    exit_at = track["pitLane"]["exit"]
    out.append({"at": round(exit_at + 40), "board": "oasis tag", "kind": "sign", "height": 3.0})
    kappa = np.abs(frame.curvature())
    blocked = blocked_spans(track, venue)
    taken = [out[0]["at"], out[1]["at"]]
    brands = list(BRANDS)
    rng.shuffle(brands)
    at = 200.0
    while at < length - 150:
        at += GANTRY_EVERY * rng.uniform(0.8, 1.2)
        best = None
        for probe in np.arange(at - 120, at + 120, 10.0):
            i = frame.index(probe)
            if kappa[i] > GANTRY_STRAIGHT or min(abs((probe - t + length / 2) % length - length / 2) for t in taken) < 220:
                continue
            sides = [sd for sd in (1, -1) if not any(on_arc(probe, a, b, length) and sd == side for a, b, side in blocked)]
            if sides:
                best = (probe, sides)
                break
        if best is None:
            continue
        probe, sides = best
        side = max(sides, key=lambda sd: frame.wall(probe, sd))
        near = frame.wall(probe, side) + GANTRY_NEAR
        reach = {"left": round(near + GANTRY_WIDE, 1), "right": round(-near, 1)}
        if side < 0:
            reach = {"left": round(-near, 1), "right": round(near + GANTRY_WIDE, 1)}
        taken.append(round(probe))
        out.append({"at": round(probe), "board": brands[len(out) % len(brands)], "kind": "sign", "height": 3.4, **reach})
    return sorted(out, key=lambda g: g["at"])


POST_EVERY = 330.0


def posts(frame, venue):
    length = frame.length
    blocked = blocked_spans(frame.track, venue)
    out = []
    for k in range(int(length // POST_EVERY)):
        at = round((k + 0.5) * POST_EVERY)
        side = 1 if k % 2 == 0 else -1
        if any(on_arc(at, a, b, length) and side == sd for a, b, sd in blocked):
            side = -side
        if any(on_arc(at, a, b, length) and side == sd for a, b, sd in blocked):
            continue
        out.append({"at": at, "side": side, **({"shelter": True} if k % 3 == 0 else {})})
    return out


RECOVERY = ((1, 14), (4, 12), (8, 10), (10, 16), (11, 12), (13, 10), (14, 14))


def cranes(frame, venue):
    out = []
    length = frame.length
    blocked = blocked_spans(frame.track, venue)
    for number, back in RECOVERY:
        turn = turn_at(frame.track, number)
        if turn is None:
            continue
        side = 1 if turn["side"] == "right" else -1
        at = round((turn["distance"] + 25) % length)
        if any(on_arc(at, a, b, length) and side == sd for a, b, sd in blocked):
            continue
        out.append({"at": at, "side": side, "back": back})
    return out


TENT_SPAN = 120.0
TENT_LATERAL = (48.0, 72.0)
TENT_DEEP = 12.0
TENT_TURNS = (1, 4, 10, 13, 15)


def tents(frame, venue, keep_out):
    length = frame.length
    blocked = blocked_spans(frame.track, venue)
    rings = [Polygon(np.array(b["ring"]).reshape(-1, 2)).buffer(6) for b in venue["buildings"]]
    rings += [Polygon(np.array(l["ring"]).reshape(-1, 2)).buffer(6) for l in venue["lots"]]
    rings += [LineString(np.array(r["line"]).reshape(-1, 2)).buffer(r["width"] / 2 + 3) for r in venue["roads"]]
    solid = unary_union(rings + [keep_out])
    out = []
    for number in TENT_TURNS:
        turn = turn_at(frame.track, number)
        if turn is None:
            continue
        for shift in (-260, -140, 140, 260):
            start = (turn["distance"] + shift) % length
            end = (start + TENT_SPAN) % length
            for side in (1, -1):
                if any(on_arc(start, a, b, length) or on_arc(end, a, b, length) for a, b, sd in blocked if sd == side):
                    continue
                for lateral in TENT_LATERAL:
                    strip = [frame.at(start + d, side * (lateral + o)) for d in np.arange(0, TENT_SPAN + 1, 10.0)
                             for o in (0.0, TENT_DEEP)]
                    points = np.array(strip)
                    if contains_xy(solid, points[:, 0], points[:, 1]).any() or frame.outside(points).min() < 20:
                        continue
                    out.append({"from": round(start), "to": round(end), "side": side, "lateral": lateral,
                                "deep": TENT_DEEP})
                    break
                else:
                    continue
                break
            else:
                continue
            break
    return out


def venue_plan(osm, track):
    frame = Frame(track)
    rng = np.random.default_rng(SEED)
    pad = paddock(track)
    keep_out = paddock_zone(frame, pad)
    venue = {"stands": stands(osm, frame), "paddock": pad}
    venue["boards"] = boards(track, rng)
    venue["buildings"] = scenery(osm, frame, keep_out)
    venue["lots"] = lots(osm, frame, keep_out)
    venue["roads"] = roads(osm, frame, keep_out)
    venue["lawns"] = lawns(osm, frame, keep_out)
    venue["gantries"] = gantries(frame, venue, rng)
    venue["markers"] = markers(track)
    venue["posts"] = posts(frame, venue)
    venue["cranes"] = cranes(frame, venue)
    venue["tents"] = tents(frame, venue, keep_out)
    venue["raceways"] = raceways(osm, frame)
    venue["support"] = support(frame, keep_out)
    venue["ponds"] = ponds(osm, frame)
    return venue, frame, keep_out


PALM, SHRUB = SPECIES.index("palm"), SPECIES.index("shrub")
PALM_SPACING = 8.0
PALM_HEIGHT = (6.0, 11.0)
GROVE_HEIGHT = (2.6, 5.2)
GROVE_PALM_REACH = 22.0
GARDEN_AREA = 55.0
GARDEN_HEIGHT = (1.2, 3.0)
WOOD_AREA = 260.0
MESQUITE = 7
DESERT_TREE = (2.2, 6.0)
DESERT_PALM = (5.0, 9.5)
DESERT_DUPLICATE = 4.0
PLANTED_REACH = 60.0
PLANTED_PALMS = 0.8
AVENUE_HEIGHT = (6.5, 9.5)
AVENUE_DUPLICATE = 3.0
TOWER_PALMS = (
    *[(x, -392.0) for x in (68.0, 76.6, 84.0, 93.0, 102.0, 110.0, 117.0, 124.0, 132.0)],
    (41.0, -330.0), (58.0, -319.0), (48.0, -304.0), (35.0, -302.0), (55.0, -311.0), (30.0, -318.0), (38.0, -290.0),
    (100.0, -312.0), (108.0, -303.0), (116.0, -322.0), (124.0, -300.0), (128.0, -314.0),
)
TOWER_HOLD = 24.0
WALL_CLEAR = 5.0
PIT_CLEAR = 40.0
BUILDING_CLEAR = 3.0
ROAD_CLEAR_TREES = 4.0
GARDENS = {("leisure", "garden"), ("landuse", "greenery"), ("landuse", "grass"), ("natural", "shrubbery"),
           ("leisure", "park")}
TREE_ROADS = set(ROAD_WIDTHS) - {"footway", "cycleway"}


def flora_shapes(osm):
    rows, gardens, woods, blocked, built = [], [], [], [], []
    for way in sorted(osm.shapes.values(), key=lambda w: w["id"]):
        tags = way.get("tags", {})
        points = frame_points(osm, way)
        if len(points) < 2:
            continue
        closed = len(points) >= 4 and np.linalg.norm(points[0] - points[-1]) < 0.01
        if tags.get("natural") == "tree_row":
            rows.append(LineString(points))
        elif closed and tags.get("natural") in ("wood", "scrub") or closed and tags.get("landuse") == "orchard":
            woods.append(Polygon(points).buffer(0))
        elif closed and any(tags.get(k) == v for k, v in GARDENS):
            gardens.append(Polygon(points).buffer(0))
        elif closed and ("building" in tags or tags.get("amenity") == "parking"):
            shape = Polygon(points).buffer(BUILDING_CLEAR)
            blocked.append(shape)
            built.append(shape)
        elif tags.get("highway") in TREE_ROADS:
            blocked.append(LineString(points).buffer(ROAD_CLEAR_TREES))
    nodes = [e for e in osm.elements if e["type"] == "node" and e.get("tags", {}).get("natural") == "tree"]
    trees = osm.local([[e["lat"], e["lon"]] for e in nodes]) * np.array([1.0, -1.0]) if nodes else np.zeros((0, 2))
    return rows, gardens, woods, unary_union(blocked), unary_union(built), trees


def planted(frame, points):
    hull = Polygon(frame.centre).convex_hull.buffer(PLANTED_REACH)
    inside = contains_xy(hull, points[:, 0], points[:, 1])
    roll = np.modf(np.abs(np.sin(points[:, 0] * 12.9898 + points[:, 1] * 78.233)) * 43758.5453)[0]
    return inside & (roll < PLANTED_PALMS)


def desert_trees(venue, frame):
    values = np.array(venue.get("shrubs", []), float).reshape(-1, 4)
    palm = (values[:, 3] > 0.5) | planted(frame, values[:, :2])
    height = np.where(palm, np.clip(0.8 * values[:, 2] + 3.5, *DESERT_PALM), np.clip(0.55 * values[:, 2] + 1.3, *DESERT_TREE))
    kind = np.where(palm, PALM, MESQUITE)
    return values[:, :2], height, kind


def flora(osm, frame, venue, keep_out, rng):
    rows, gardens, woods, blocked, built, trees = flora_shapes(osm)
    near_built = cKDTree(np.vstack([np.array(g.exterior.coords) for g in getattr(built, "geoms", [built])]))
    groves = near_built.query(trees)[0] > GROVE_PALM_REACH if len(trees) else np.zeros(0, bool)
    desert, desert_height, desert_kind = desert_trees(venue, frame)
    avenue = np.array(venue.get("avenues", []), float).reshape(-1, 2)
    lined = along(rows, rng)
    known = np.vstack([lined, trees, desert])
    if len(avenue) and len(known):
        avenue = avenue[cKDTree(known).query(avenue)[0] > AVENUE_DUPLICATE]
    grove = trees[groves]
    if len(desert) and len(grove):
        grove = grove[cKDTree(desert).query(grove)[0] > DESERT_DUPLICATE]
    groups = [
        (np.vstack([lined, trees[~groves]]), PALM, PALM_HEIGHT, PALM_HEIGHT, True),
        (avenue, PALM, AVENUE_HEIGHT, AVENUE_HEIGHT, True),
        (np.array(TOWER_PALMS), PALM, PALM_HEIGHT, PALM_HEIGHT, True),
        (grove, MESQUITE, GROVE_HEIGHT, GROVE_HEIGHT, True),
        (np.vstack([scattered(w, WOOD_AREA, rng) for w in woods] or [np.zeros((0, 2))]), SHRUB, GROVE_HEIGHT,
         GROVE_HEIGHT, False),
        (np.vstack([scattered(g, GARDEN_AREA, rng) for g in gardens] or [np.zeros((0, 2))]), SHRUB, GARDEN_HEIGHT,
         GARDEN_HEIGHT, False),
    ]
    points = np.vstack([g[0] for g in groups] + [desert])
    kind = np.concatenate([np.full(len(g[0]), g[1]) for g in groups] + [desert_kind])
    low = np.concatenate([np.full(len(g[0]), g[2][0]) for g in groups] + [desert_height * 0.92])
    high = np.concatenate([np.full(len(g[0]), g[3][1]) for g in groups] + [desert_height * 1.08])
    exempt = np.concatenate([np.full(len(g[0]), g[4]) for g in groups] + [np.ones(len(desert), bool)])
    keep = frame.outside(points) > WALL_CLEAR
    pit = np.array([[p["x"], p["z"]] for p in frame.track["pitLane"]["centerline"]])
    keep &= cKDTree(pit).query(points)[0] > PIT_CLEAR
    garden_centre, garden_reach = TOWER_GARDEN
    first = len(groups[0][0])
    planted_here = np.zeros(len(points), bool)
    planted_here[first:first + len(groups[1][0]) + len(groups[2][0])] = True
    distance = np.linalg.norm(points - np.array(garden_centre), axis=1)
    garden = planted_here & (distance > TOWER_HOLD) & (distance < garden_reach + 20)
    keep &= ~contains_xy(keep_out, points[:, 0], points[:, 1]) | garden
    keep &= ~contains_xy(blocked, points[:, 0], points[:, 1]) | exempt
    keep &= ~contains_xy(built, points[:, 0], points[:, 1])
    paved = paved_shapes(venue)
    if paved is not None:
        keep &= ~contains_xy(paved, points[:, 0], points[:, 1])
    stand_rings = [shape for shape in stand_shapes(osm)]
    if stand_rings:
        keep &= ~contains_xy(unary_union(stand_rings), points[:, 0], points[:, 1])
    return pack(points[keep], kind[keep], low[keep], high[keep], rng)


def paved_shapes(venue):
    shapes = [LineString(np.array(r["line"]).reshape(-1, 2)).buffer(r["width"] / 2 + 1.5) for r in venue["raceways"]]
    shapes += [Polygon(np.array(b["ring"]).reshape(-1, 2)).buffer(2) for b in venue["buildings"]]
    shapes += [Polygon(np.array(ring).reshape(-1, 2)).buffer(1.5) for ring in venue.get("ponds", [])]
    return unary_union(shapes) if shapes else None


def stand_shapes(osm):
    out = []
    for way_id, *_ in STANDS:
        ring = ring_of(osm, osm.shapes[way_id])
        if ring is not None:
            out.append(Polygon(ring).buffer(4))
    return out


def circuit_map(osm, track):
    layers = dune_classify(osm)
    for way in sorted(osm.shapes.values(), key=lambda w: w["id"]):
        tags = way.get("tags", {})
        ring = ring_of(osm, way) if tags.get("natural") == "water" or tags.get("leisure") == "swimming_pool" else None
        if ring is not None:
            layers["water"].append(flat(ring))
    return map_output(layers, track)


SHRUB_ROUND = 1
RELIEF_BOX = (1500.0, -3000.0, 4500.0, 2200.0)
RELIEF_CELL = 40.0


def lab_shrubs(lab):
    values = np.load(lab / "shrubs.npy")
    return [round(float(v), SHRUB_ROUND) for v in values.reshape(-1)]


def lab_avenues(lab):
    values = np.load(lab / "avenues.npy")
    return [round(float(v), SHRUB_ROUND) for v in values.reshape(-1)]


def lab_relief(lab):
    meta = json.loads((lab / "dem.json").read_text())
    dem = np.load(lab / "dem.npy")
    x0, z0, x1, z1 = RELIEF_BOX
    xs = np.arange(x0, x1 + 1, RELIEF_CELL)
    zs = np.arange(z0, z1 + 1, RELIEF_CELL)
    cols = np.clip(((xs - meta["x0"]) / meta["res"] - 0.5).round().astype(int), 0, dem.shape[1] - 1)
    rows = np.clip(((zs - meta["z0"]) / meta["res"] - 0.5).round().astype(int), 0, dem.shape[0] - 1)
    grid = dem[np.ix_(rows, cols)]
    return {"x0": x0, "z0": z0, "cell": RELIEF_CELL, "columns": len(xs), "rows": len(zs),
            "heights": [int(round(float(v) * 10)) for v in grid.reshape(-1)]}


def main():
    args = sys.argv[1:]
    lab = Path(args[args.index("--lab") + 1]) if "--lab" in args else None
    places = [a for i, a in enumerate(args) if a != "--lab" and (i == 0 or args[i - 1] != "--lab")]
    root = Path(places[0] if places else "content/tracks/pearl-oasis")
    previous = json.loads((root / "venue.json").read_text()) if (root / "venue.json").exists() else {}
    osm, _, _, _ = fitted_lap(root)
    track = json.loads((root / "track.json").read_text())
    output = circuit_map(osm, track)
    (root / "circuit-map.json").write_text(json.dumps(output, separators=(",", ":")) + "\n")
    venue, frame, keep_out = venue_plan(osm, track)
    venue["shrubs"] = lab_shrubs(lab) if lab else previous.get("shrubs", [])
    venue["relief"] = lab_relief(lab) if lab else previous.get("relief")
    venue["avenues"] = lab_avenues(lab) if lab else previous.get("avenues", [])
    (root / "venue.json").write_text(json.dumps(venue, indent=1) + "\n")
    trees, counts = flora(osm, frame, venue, keep_out, np.random.default_rng(SEED + 1))
    assert trees.shape[1] == STRIDE
    trees[:, 2] += Terrain(root)(trees[:, 0], -trees[:, 1])
    trees[:, 6] = shadow_column(trees, LOW_SUNS, frame.outside)
    (root / "trees.bin").write_bytes(trees.tobytes())
    print({k: len(v) for k, v in {**output, **venue}.items() if isinstance(v, list)})
    print(f"flora {len(trees)} {counts}")


if __name__ == "__main__":
    main()
