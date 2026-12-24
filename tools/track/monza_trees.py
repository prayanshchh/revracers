import json
import sys
from pathlib import Path

import numpy as np
import shapely
from scipy.spatial import cKDTree
from shapely import contains_xy
from shapely.geometry import LineString, MultiPoint, Polygon
from shapely.ops import polygonize, unary_union

from dunebay_flora import SPECIES, STRIDE, along, pack
from monza_venue_site import ROOT, Site
from noise import value_noise

SEED = 20261220
OAK, ELM, ASH, SHRUB = (SPECIES.index(name) for name in ("oak", "elm", "ash", "shrub"))
SPREAD = {OAK: 0.7965, ELM: 0.5492, ASH: 0.5785, SHRUB: 0.7894}
REACH = 600.0
CELL = 4.0
DENSITY = 1.0
RANK_AT = (0.0, 16.0, 40.0, 80.0, 150.0, 300.0, REACH)
RANK_AREA = (7.0, 8.5, 15.0, 31.0, 66.0, 150.0, 300.0)
RANK_GAP = (3.2, 3.6, 4.6, 5.6, 7.0, 9.0, 11.0)
RANK_LOW = (7.0, 10.0, 11.0, 12.0, 13.0, 15.0, 17.0)
RANK_HIGH = (12.5, 16.0, 17.5, 19.0, 20.0, 22.0, 24.0)
TALL = {OAK: 0.8, ELM: 1.08, ASH: 1.0}
FRONT = 16.0
FRONT_FILL = 24.0
EDGE = 10.0
WALL_CLEAR = 4.5
SHRUB_CLEAR = 2.5
HEM = 9.0
LINED = ((2, 200.0, 8, -150.0),)
LINED_REACH = 110.0
SERVICE_ROOM = 8.0
WALL_STEP = 0.5
OVERHANG = 1.0
PIT_CLEAR = 30.0
TRUNK_CLEAR = 3.0
RUN_OFF_CLEAR = 3.0
CROWN_STEPS = (6.0, 10.0, 15.0)
CROWN_SLACK = 1.5
TREE_FLOOR = 5.5
SHRUB_HEIGHT = (1.6, 4.6)
SHRUB_GAP = 2.4
SHRUB_SHARE = {"hem": 0.62, "front": 0.34, "edge": 0.42, "wood": 0.05, "scrub": 0.62, "park": 0.16, "town": 0.1}
SHRUB_MOST = max(SHRUB_SHARE.values())
CLASS_SHARE = {"wood": 1.0, "scrub": 0.55, "park": 0.3, "town": 0.07}
CLASS_HEIGHT = {"wood": 1.0, "scrub": 0.6, "park": 0.92, "town": 0.75}
CLEARING = (1 / 85.0, 0.7, 0.8)
CLEARING_FROM = (18.0, 32.0)
PATCHES = (1 / 38.0, 0.55, 0.9)
CLUMPS = (1 / 70.0, 0.45, 0.7)
OAK_FIELD = (1 / 210.0, 0.38, 0.4)
ELM_FIELD = (1 / 140.0, 0.25, 0.5)
FRONT_OAK = 0.6
PLANTED_HEIGHT = (9.0, 15.0)
CASTER_REACH = 20.0
CASTER_HEIGHT = 10.0
CASTER_SHARE = 0.3
SINK = 0.1
PARK_STEP = 12.0
PARK_PAD = 300.0
PARK_EVERY = 12
PARK_SOFT = 130.0
PARK_RELIEF = (42.0, 125.0)
PARK_WAVES = (1.85, 59.0, 2.7, 72.0)
PARK_UNDER = (0.22, 0.35, 36.0)
ZONES = (60.0, 150.0)
BUILDING_CLEAR = 3.0
WATER_CLEAR = 2.0
SNAP = 2
ROADS = {
    "motorway": 8.0, "trunk": 7.0, "primary": 6.5, "secondary": 5.5, "tertiary": 5.0, "unclassified": 4.0,
    "residential": 4.0, "living_street": 3.5, "service": 3.0, "raceway": 7.0, "construction": 4.0, "pedestrian": 3.0,
    "track": 2.2, "cycleway": 1.8, "footway": 1.5, "path": 1.5, "steps": 1.5,
}
OPEN = {
    "landuse": ("grass", "meadow", "farmland", "farmyard", "cemetery", "allotments", "construction", "brownfield"),
    "leisure": ("pitch", "swimming_pool", "track", "stadium", "sports_centre", "playground"),
    "amenity": ("parking",),
    "natural": ("sand", "water", "grassland"),
    "sport": (),
    "surface": ("asphalt", "concrete", "paved", "paving_stones", "sett", "grass"),
    "area:highway": (),
}
SETTLED = ("residential", "industrial", "commercial", "retail", "railway")
SECTIONS = (
    ("main straight", 11, 250.0, 1, -80.0),
    ("curva grande", 2, 60.0, 4, -250.0),
    ("roggia approach", 4, -250.0, 4, 0.0),
    ("lesmos", 5, 150.0, 7, 120.0),
    ("serraglio", 7, 120.0, 8, -120.0),
    ("ascari", 8, -120.0, 10, 100.0),
    ("back straight", 10, 100.0, 11, -80.0),
    ("parabolica", 11, -80.0, 11, 250.0),
)


def rings(site, key, *values):
    found = [site.ring(way) for way in site.ways(key, *values)]
    return [Polygon(ring).buffer(0) for ring in found if ring is not None]


def pieced(site, key, *values):
    lines = [LineString(site.points(way).round(SNAP)) for way in site.ways(key, *values) if site.ring(way) is None]
    return list(polygonize(unary_union(lines))) if lines else []


def masks(site):
    wood = unary_union(rings(site, "landuse", "forest") + pieced(site, "landuse", "forest") + rings(site, "natural", "wood"))
    scrub = unary_union(rings(site, "natural", "scrub"))
    course = unary_union(rings(site, "leisure", "golf_course"))
    plain = [Polygon(site.ring(way)).buffer(0) for key, values in OPEN.items() for way in site.ways(key, *values)
             if site.ring(way) is not None and way["tags"].get("leisure") != "golf_course"]
    ground = unary_union(plain + [course.difference(wood)])
    settled = unary_union(rings(site, "landuse", *SETTLED))
    built = [shape.buffer(BUILDING_CLEAR) for shape in rings(site, "building")]
    built += [shape.buffer(WATER_CLEAR) for shape in rings(site, "natural", "water")]
    built += [LineString(site.points(way)).buffer(WATER_CLEAR) for way in site.ways("waterway")]
    for way in site.ways("highway", *ROADS):
        ring = site.ring(way)
        line = LineString(site.points(way)).buffer(ROADS[way["tags"]["highway"]])
        built.append(line if ring is None or "area" not in way["tags"] else line.union(Polygon(ring).buffer(0)))
    return wood, scrub, ground, settled, unary_union(built)


class Corridor:
    def __init__(self, frame, pit):
        sides = [frame.centre + side * frame.left * frame.walls[side][:, None] for side in (1, -1)]
        ahead = [np.roll(side, -1, 0) for side in sides]
        self.shape = unary_union([
            MultiPoint([a, b, c, d]).convex_hull for a, b, c, d in zip(*sides, *ahead)
        ])
        self.walls = cKDTree(shapely.get_coordinates(shapely.segmentize(self.shape.boundary, WALL_STEP)))
        self.pit = cKDTree(np.array([[p["x"], p["z"]] for p in pit["centerline"]]))

    def beyond(self, points):
        return self.walls.query(points)[0]

    def exact(self, points):
        return shapely.distance(shapely.points(points), self.shape)


def stepped(value, low, high):
    t = np.clip((value - low) / (high - low), 0.0, 1.0)
    return t * t * (3 - 2 * t)


def ranked(d, values):
    return np.interp(d, RANK_AT, values)


def within(shape, points):
    return contains_xy(shape, points[:, 0], points[:, 1])


def spaced(points, gap, keep_first):
    keep = np.ones(len(points), bool)
    pairs = cKDTree(points).query_pairs(float(gap.max()), output_type="ndarray")
    pairs = pairs[np.lexsort((pairs[:, 1], pairs[:, 0]))]
    apart = np.linalg.norm(points[pairs[:, 0]] - points[pairs[:, 1]], axis=1)
    close = apart < np.minimum(gap[pairs[:, 0]], gap[pairs[:, 1]])
    for a, b in pairs[close]:
        if keep[a] and keep[b]:
            keep[a if a >= keep_first and b < keep_first else b] = False
    return keep


class Cutting:
    def __init__(self, frame, root):
        self.plan = json.loads((root / "cutting.json").read_text())
        self.at, self.high = np.array(self.plan["rise"], float).T
        centre = halfway(frame.centre, [-1 / 16, 9 / 16, 9 / 16, -1 / 16])
        walls = halfway(np.array([[p["wallLeft"], p["wallRight"]] for p in frame.points]), [0, 0.5, 0.5, 0])
        s = np.arange(len(centre)) * frame.length / len(centre)
        rows = np.flatnonzero((s >= self.at[0]) & (s <= self.at[-1]))
        self.s, self.centre, self.walls = s[rows], centre[rows], walls[rows]
        ahead = np.roll(centre, -1, 0)[rows] - np.roll(centre, 1, 0)[rows]
        ahead /= np.linalg.norm(ahead, axis=1)[:, None]
        self.left = np.stack([ahead[:, 1], -ahead[:, 0]], 1)

    def lift(self, points):
        plan, out = self.plan, np.zeros(len(points))
        near, far = plan["level"]
        gap, row = cKDTree(self.centre).query(points)
        close = np.flatnonzero(gap < far)
        gap, row, step = gap[close], row[close], points[close] - self.centre[row[close]]
        lateral = (step * self.left[row]).sum(1)
        side = np.where(lateral > 0, 1.0, -1.0)
        s = self.s[row] - step[:, 0] * self.left[row][:, 1] + step[:, 1] * self.left[row][:, 0]
        toe = np.full(len(close), plan["toe"])
        for bay in plan["bays"]:
            toe += (side == bay["side"]) * bay["deep"] * eased(bay["half"] + 2.2, bay["half"], np.abs(s - bay["at"]))
        climb = np.abs(lateral) - self.walls[row, np.where(side > 0, 0, 1)] - toe
        rise = np.interp(s, self.at, self.high, 0.0, 0.0)
        slope = np.sin(np.clip(climb / plan["run"], 0, 1) * np.pi / 2)
        share = np.clip(climb / (plan["run"] * 1.8), 0, 1)
        uneven = np.sin(s / 4.7 + side) + np.sin(s / 11.3 + climb / 3.1 - side)
        full = np.minimum(1.0, rise / 1.5)
        bank = (rise * slope + plan["bed"] * full) * eased(far, near, gap)
        out[close] = np.where(rise > 0, bank + plan["rough"] * full * uneven * np.sin(share * np.pi), 0.0)
        return out


def halfway(values, weights):
    between = sum(w * np.roll(values, 1 - k, 0) for k, w in enumerate(weights))
    return np.stack([values, between], 1).reshape(-1, values.shape[1])


def eased(start, end, value):
    t = np.clip((value - start) / (end - start), 0.0, 1.0)
    return t * t * (3 - 2 * t)


class Park:
    def __init__(self, frame):
        low, high = frame.centre.min(0) - PARK_PAD, frame.centre.max(0) + PARK_PAD
        self.low = low
        self.size = np.ceil((high - low) / PARK_STEP).astype(int) + 1
        rows = np.arange(0, len(frame.centre), PARK_EVERY)
        y = np.array([frame.points[i]["y"] for i in rows])
        px, pz = np.meshgrid(low[0] + np.arange(self.size[0]) * PARK_STEP, low[1] + np.arange(self.size[1]) * PARK_STEP)
        sq = (px[..., None] - frame.centre[rows, 0]) ** 2 + (pz[..., None] - frame.centre[rows, 1]) ** 2
        weight = 1 / (sq + PARK_SOFT) ** 2
        distance = np.sqrt(sq.min(2))
        relief = np.clip((distance - PARK_RELIEF[0]) / PARK_RELIEF[1], 0.0, 1.0)
        waves = PARK_WAVES[0] * np.cos(px / PARK_WAVES[1]) + PARK_WAVES[2] * np.sin(pz / PARK_WAVES[3])
        under = PARK_UNDER[0] + PARK_UNDER[1] * np.maximum(0.0, 1 - distance / PARK_UNDER[2])
        self.heights = ((weight * y).sum(2) / weight.sum(2) + relief * waves - under).astype(np.float32).astype(float)

    def covers(self, points):
        cell = (points - self.low) / PARK_STEP
        return ((cell > 0) & (cell < self.size - 1.001)).all(1)

    def height(self, points):
        cell = np.clip((points - self.low) / PARK_STEP, 0.0, self.size - 1.001)
        i, j = np.floor(cell).astype(int).T
        a, b = (cell - np.floor(cell)).T
        h = self.heights
        return (h[j, i] * (1 - a) + h[j, i + 1] * a) * (1 - b) + (h[j + 1, i] * (1 - a) + h[j + 1, i + 1] * a) * b


def crown_room(site, venue, camps, points):
    solid = {key: value for key, value in venue.items() if key not in ("roads", "lots", "lawns")}
    room = np.full(len(points), np.inf)
    for margin in sorted(CROWN_STEPS, reverse=True):
        room[within(unary_union([site.structures(solid, margin), camps.buffer(margin)]), points)] = margin
    steps = (TRUNK_CLEAR, *sorted(CROWN_STEPS))
    lower = {margin: steps[k] for k, margin in enumerate(sorted(CROWN_STEPS))}
    return np.array([lower.get(value, np.inf) for value in room]) + CROWN_SLACK


def sown(site, corridor, rng):
    x0, z0, x1, z1 = corridor.shape.buffer(REACH).bounds
    count = int((x1 - x0) * (z1 - z0) / CELL)
    points = np.stack([rng.uniform(x0, x1, count), rng.uniform(z0, z1, count)], 1)
    d = corridor.beyond(points)
    keep = (d > SHRUB_CLEAR) & (d < REACH) & (rng.random(count) < DENSITY * CELL / ranked(d, RANK_AREA) / (1 - SHRUB_MOST))
    return points[keep], d[keep]


def in_woods(site, s):
    out = np.zeros(len(s), bool)
    for start, lead, end, trail in LINED:
        a, b = arc(site.track, start, lead, end, trail)
        out |= (s - a) % site.frame.length <= (b - a) % site.frame.length
    return out


def lined(site, points, d):
    out = np.zeros(len(points), bool)
    near = np.flatnonzero(d < LINED_REACH)
    out[near] = in_woods(site, site.frame.project(points[near])[0])
    return out


def obstacles(site, venue):
    terraces = venue.get("terraces", [])
    open_air = ~in_woods(site, np.array([t["from"] for t in terraces], float))
    solid = {**venue, "terraces": [t for t, keep in zip(terraces, open_air) if keep], "service": []}
    camps = [site.prop(c, c["back"] + 2.0, SERVICE_ROOM) for c in venue.get("service", [])]
    return solid, unary_union(camps)


def classed(site, points, d, corridor, wood, scrub, ground, settled):
    front = wood.buffer(FRONT_FILL).intersection(corridor.shape.buffer(FRONT + WALL_CLEAR))
    row = lined(site, points, d)
    in_wood = (within(wood, points) | within(front, points) | row) & ~within(ground, points)
    in_scrub = within(scrub, points) & ~in_wood & ~within(ground, points)
    in_town = within(settled, points) & ~in_wood & ~in_scrub
    in_park = ~(in_wood | in_scrub | in_town | within(ground, points))
    edge = in_wood & (d > FRONT) & ~row & ~within(wood.buffer(-EDGE), points)
    kind = np.full(len(points), "", dtype="U5")
    for name, mask in (("wood", in_wood), ("scrub", in_scrub), ("town", in_town), ("park", in_park)):
        kind[mask] = name
    return kind, edge


def field(points, spec, seed):
    scale, base, swing = spec
    return base + swing * value_noise(points, scale, seed)


def planted(site, rng):
    rows = [LineString(site.points(way)) for way in site.ways("natural", "tree_row")]
    return np.vstack([along(rows, rng), site.tree_nodes()])


def species(points, d, shrub_share, rng):
    oak = field(points, OAK_FIELD, SEED + 3) * np.where(d < FRONT, FRONT_OAK, 1.0)
    elm = field(points, ELM_FIELD, SEED + 4)
    roll, pick = rng.random(len(points)), rng.random(len(points))
    kind = np.where(pick < oak, OAK, np.where((pick - oak) / (1 - oak) < elm, ELM, ASH))
    return np.where(roll < shrub_share, SHRUB, kind)


def run_off(site):
    areas = json.loads((site.root / "source" / "runoff.json").read_text())["areas"]
    shapes = [Polygon(np.reshape(ring, (-1, 2))).buffer(0) for kind in ("asphalt", "gravel") for ring in areas[kind]]
    return unary_union(shapes).buffer(RUN_OFF_CLEAR)


def woodland(site, venue, rng):
    frame = site.frame
    corridor = Corridor(frame, site.track["pitLane"])
    park = Park(frame)
    wood, scrub, ground, settled, built = masks(site)
    venue, camps = obstacles(site, venue)
    hard = unary_union([built, site.structures(venue, TRUNK_CLEAR), camps.buffer(TRUNK_CLEAR), run_off(site)])
    known = planted(site, rng)
    known = known[corridor.beyond(known) < REACH]
    points, d = sown(site, corridor, rng)
    zone, edge = classed(site, points, d, corridor, wood, scrub, ground, settled)
    share = np.zeros(len(points))
    for name, value in CLASS_SHARE.items():
        share[zone == name] = value
    glade = stepped(value_noise(points, CLEARING[0], SEED + 1), *CLEARING[1:]) * stepped(d, *CLEARING_FROM)
    share *= np.where(zone == "wood", 1 - glade, 1.0) * field(points, PATCHES, SEED + 2)
    share *= np.where(np.isin(zone, ("park", "town")), stepped(value_noise(points, CLUMPS[0], SEED + 5), *CLUMPS[1:]), 1.0)
    shrubs = np.zeros(len(points))
    for name in ("wood", "scrub", "park", "town"):
        shrubs[zone == name] = SHRUB_SHARE[name]
    shrubs[edge] = SHRUB_SHARE["edge"]
    shrubs[(zone == "wood") & (d < FRONT)] = SHRUB_SHARE["front"]
    shrubs[(zone == "wood") & (d < HEM)] = SHRUB_SHARE["hem"]
    keep = rng.random(len(points)) < share * (1 - SHRUB_MOST) / (1 - shrubs)
    points, d, zone, edge, shrubs = points[keep], d[keep], zone[keep], edge[keep], shrubs[keep]
    kind = species(points, d, shrubs, rng)
    tall = np.array([CLASS_HEIGHT[name] for name in zone]) * np.array([TALL.get(k, 1.0) for k in kind])
    low = ranked(d, RANK_LOW) * tall * np.where(edge, 0.7, 1.0)
    high = ranked(d, RANK_HIGH) * tall
    gap = np.where(kind == SHRUB, SHRUB_GAP, ranked(d, RANK_GAP))
    points = np.vstack([known, points])
    d = np.r_[corridor.beyond(known), d]
    kind = np.r_[species(known, np.full(len(known), REACH), np.zeros(len(known)), rng), kind]
    low = np.r_[np.full(len(known), PLANTED_HEIGHT[0]), low]
    high = np.r_[np.full(len(known), PLANTED_HEIGHT[1]), high]
    gap = np.r_[np.full(len(known), RANK_GAP[0]), gap]
    keep = (d > SHRUB_CLEAR) & park.covers(points) & ~within(corridor.shape, points) & ~within(hard, points)
    keep &= frame.outside(points) > SHRUB_CLEAR
    keep &= corridor.pit.query(points)[0] > PIT_CLEAR
    points, d, kind, low, high, gap = points[keep], d[keep], kind[keep], low[keep], high[keep], gap[keep]
    spread = np.array([SPREAD[k] for k in kind])
    room = np.minimum(d + OVERHANG, crown_room(site, venue, camps, points)) / spread
    short = (kind != SHRUB) & ((room < TREE_FLOOR) | (d < WALL_CLEAR))
    kind = np.where(short, SHRUB, kind)
    low = np.where(kind == SHRUB, SHRUB_HEIGHT[0], low)
    high = np.minimum(np.where(kind == SHRUB, SHRUB_HEIGHT[1], high), room)
    low = np.minimum(low, 0.85 * high)
    gap = np.where(kind == SHRUB, SHRUB_GAP, gap)
    keep = spaced(points, gap, int(keep[: len(known)].sum()))
    trees, counts = pack(points[keep], kind[keep], low[keep], high[keep], rng)
    assert len(trees) == keep.sum()
    spots = trees[:, :2] * np.array([1.0, -1.0])
    trees[:, 2] = park.height(spots) + Cutting(frame, site.root).lift(spots) - SINK
    lit = (d[keep] < CASTER_REACH) & (trees[:, 3] > CASTER_HEIGHT) & (rng.random(len(trees)) < CASTER_SHARE)
    trees[:, 6] = lit
    return trees, counts, corridor, unary_union([site.structures(venue, 0), camps])


def arc(track, start, lead, end, trail):
    turns = {turn["number"]: turn["distance"] for turn in track["turns"]}
    return (turns[start] + lead) % track["length"], (turns[end] + trail) % track["length"]


def report(site, solid, trees, counts, corridor):
    frame, track = site.frame, site.track
    spots = trees[:, :2].astype(float) * np.array([1.0, -1.0])
    d = corridor.exact(spots)
    s, lateral, _ = frame.project(spots)
    crown = trees[:, 3] * np.array([SPREAD[int(k)] for k in trees[:, 4]])
    sections = {}
    for name, start, lead, end, trail in SECTIONS:
        a, b = arc(track, start, lead, end, trail)
        run = (b - a) % frame.length
        on = ((s - a) % frame.length <= run) & (d < ZONES[0])
        sections[name] = {
            side: round(float((on & (np.sign(lateral) == sign)).sum() / run * 100), 1)
            for side, sign in (("left", 1), ("right", -1))
        }
    return {
        "count": len(trees),
        "species": counts,
        "bytes": int(trees.nbytes),
        "clearance": round(float(d.min()), 2),
        "crown over wall": round(float((crown - d).max()), 2),
        "in track": int(within(corridor.shape, spots).sum()),
        "in structures": int(within(solid, spots).sum()),
        "pit clearance": round(float(corridor.pit.query(spots)[0].min()), 1),
        "zones": {
            f"under {ZONES[0]:.0f} m": int((d < ZONES[0]).sum()),
            f"under {ZONES[1]:.0f} m": int(((d >= ZONES[0]) & (d < ZONES[1])).sum()),
            "beyond": int((d >= ZONES[1]).sum()),
        },
        "per 100 m": sections,
        "casters": int(trees[:, 6].sum()),
        "height": [round(float(v), 1) for v in np.percentile(trees[:, 3], (0, 50, 100))],
        "ground": [round(float(trees[:, 2].min()), 2), round(float(trees[:, 2].max()), 2)],
        "fit": site.fit,
    }


def main():
    root = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT
    site = Site(root)
    venue = site.venue() if (root / "venue.json").exists() else {}
    trees, counts, corridor, solid = woodland(site, venue, np.random.default_rng(SEED))
    assert trees.shape[1] == STRIDE and np.isfinite(trees).all()
    (root / "trees.bin").write_bytes(trees.tobytes())
    print(json.dumps(report(site, solid, trees, counts, corridor)))


if __name__ == "__main__":
    main()
