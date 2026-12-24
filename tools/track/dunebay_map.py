import json
import sys
from pathlib import Path

import numpy as np
from scipy.spatial import cKDTree

from circuit_map import MAJOR_ROADS, MINOR_ROADS, ROUND, TRACK_STRIDE, flat, line, tag_height
from dunebay_geo import Osm

BUILDING_HEIGHT = 8.0
STAND_HEIGHT = 18.0


def frame_points(osm, way):
    return osm.local(way["geometry"]) * np.array([1.0, -1.0])


def classify(osm):
    layers = {"roads": [], "lanes": [], "aisles": [], "parking": [], "water": [], "buildings": []}
    for way in osm.shapes.values():
        tags = way.get("tags", {})
        points = frame_points(osm, way)
        if len(points) < 2:
            continue
        highway = tags.get("highway")
        closed = np.linalg.norm(points[0] - points[-1]) < 0.01 and len(points) >= 4
        if highway in MAJOR_ROADS:
            layers["roads"].append(line(points))
        elif tags.get("service") == "parking_aisle":
            layers["aisles"].append(line(points))
        elif highway in MINOR_ROADS:
            layers["lanes"].append(line(points))
        elif closed and ("building" in tags or tags.get("leisure") == "bleachers"):
            stand = tags.get("building") == "grandstand" or tags.get("leisure") == "bleachers"
            height = tag_height(tags, STAND_HEIGHT if stand else BUILDING_HEIGHT)
            layers["buildings"].append({"height": round(height, 1), "footprint": flat(points[:-1])})
        elif closed and tags.get("amenity") == "parking":
            layers["parking"].append(flat(points[:-1]))
    return layers


SCENERY_REACH = 900.0
SCENERY_CLEAR = 24.0
ARENA = 322578389
TOWER = 1316236404
ARENA_HEIGHT = 68.0
ARENA_SCALE = 1.2
TOWER_PLINTH = (-161.7, -421.6, 31.0)
BANK_FOOT = ((-180.8, -392.2), (-183.4, -384.6), (-178.0, -365.0), (-173.1, -354.6), (-110.6, -260.2))
BANK_CREST = (
    (-146.0, -392.5), (-146.7, -383.3), (-142.0, -360.5), (-136.8, -340.0), (-128.6, -317.3), (-119.6, -298.0),
    (-121.1, -290.5), (-111.6, -283.8), (-98.9, -269.9), (-98.7, -262.0),
)
MODELLED = (152483596, 1567982803, 1037707301, ARENA, TOWER)
PAVILION = 1316253593
PAVILION_HEIGHT = 5.4
TERRACE_HALL = 1316039486
TERRACE_HEIGHT = 5.7
PAVILION_CANOPY = {"at": (460.0, 63.0), "radius": 16.0, "under": 8.2}
PADDOCK_CANOPIES = (
    (324.0, 71.9, 12.1, 0.0), (319.0, 64.0, 13.45, 0.0), (312.5, 70.4, 9.95, 48.0),
    (151.2, 71.8, 12.1, 0.0), (146.6, 64.0, 13.45, 0.0), (140.2, 71.2, 9.95, 0.0),
)
PADDOCK_PAVING = (
    (302.8, 337.0, 65.7, 73.5), (313.8, 326.3, 73.5, 94.0),
    (128.6, 163.4, 65.7, 75.7), (139.1, 152.3, 75.7, 97.9),
    (438.8, 478.4, 47.0, 78.9), (583.4, 589.4, 32.8, 40.2),
)
PADDOCK_BEDS = ((327.2, 336.8, 65.9, 69.9), (153.9, 163.2, 66.3, 70.7), (128.8, 137.2, 66.0, 70.4))
PADDOCK_POSTS = (
    (327.7, 66.4), (336.4, 66.3), (303.2, 63.6), (154.4, 66.9), (162.7, 66.9), (129.3, 66.5), (136.7, 66.4),
)
PADDOCK_BOLLARDS = (
    (329.7, 66.2), (332.8, 66.2), (327.6, 69.4), (306.0, 63.8), (303.4, 66.0), (310.4, 64.2),
    (157.0, 66.7), (159.6, 66.7), (154.3, 70.2), (132.6, 66.4), (134.6, 66.3), (129.3, 70.0),
    (316.6, 74.4), (323.0, 74.4), (142.6, 76.6), (149.0, 76.6),
)
PADDOCK_BENCHES = ((332.0, 65.0), (307.0, 62.0), (158.6, 65.4), (133.0, 65.1))
PADDOCK_PLANTS = (
    (330.9, 68.6, 3.5), (334.6, 68.4, 2.9), (305.4, 68.1, 3.7), (308.7, 65.6, 2.9),
    (156.9, 69.1, 3.5), (161.0, 69.0, 2.9), (131.4, 68.9, 3.1), (135.0, 68.7, 3.5),
    (448.4, 76.2, 2.4), (473.2, 72.4, 2.3), (472.8, 56.4, 1.9), (447.6, 51.2, 1.7), (467.4, 76.4, 1.8),
)
MARQUEES = (1442338650,)
MARQUEE_EAVE = 4.0


def scenery(osm, track):
    centre = np.array([[p["x"], p["z"]] for p in track["centerline"]])
    out = []
    for way in osm.shapes.values():
        tags = way.get("tags", {})
        if "building" not in tags or way["id"] in MODELLED:
            continue
        points = frame_points(osm, way)
        if len(points) < 4 or np.linalg.norm(points[0] - points[-1]) > 0.01:
            continue
        ring = points[:-1]
        gaps = np.sqrt(((ring[:, None, :] - centre[None, ::4, :]) ** 2).sum(-1)).min(1)
        if gaps.min() > SCENERY_REACH or gaps.min() < SCENERY_CLEAR:
            continue
        area = 0.5 * abs(float(np.dot(ring[:, 0], np.roll(ring[:, 1], 1)) - np.dot(ring[:, 1], np.roll(ring[:, 0], 1))))
        carport = tags.get("building") == "carport"
        if way["id"] in MARQUEES:
            out.append({"height": MARQUEE_EAVE, "ring": flat(ring), "kind": "marquee"})
            continue
        fallback = 3.5 if carport else 16.0 if area > 5000 else 12.0 if area > 1500 else BUILDING_HEIGHT
        height = tag_height(tags, fallback)
        if way["id"] == PAVILION:
            out.append({"height": PAVILION_HEIGHT, "ring": flat(ring), "kind": "pavilion"})
            continue
        if way["id"] == TERRACE_HALL:
            out.append({"height": TERRACE_HEIGHT, "ring": flat(ring), "kind": "terrace"})
            continue
        out.append({"height": round(height, 1), "ring": flat(ring), **({"kind": "carport"} if carport else {})})
    return out


SERVICE_EVERY = 62.0
SERVICE_BACK = (4.0, 16.0)
SERVICE_CLEAR = 14.0
SERVICE_SEED = 20261114
SERVICE_SETS = (
    ("cabin", "van"),
    ("cabin", "generator", "tower"),
    ("truck", "van"),
    ("container", "container", "cabin"),
    ("cabin", "cabin", "generator"),
    ("van", "tower"),
    ("cabin", "van", "van"),
    ("tower", "cabin"),
    ("cabin",),
    ("cabin", "tower", "van"),
    ("tower",),
    ("cabin", "cabin"),
)


def on_arc(s, start, end, length):
    return (s - start) % length <= (end - start) % length


def service(osm, track, venue):
    rng = np.random.default_rng(SERVICE_SEED)
    length = track["length"]
    points = track["centerline"]
    centre = np.array([[p["x"], p["z"]] for p in points])
    blocked = [
        (stand["from"] - 20, stand["to"] + 20, stand["side"]) for stand in venue["stands"]
    ]
    pit = track["pitLane"]
    pit_side = -1 if pit.get("side") == "right" else 1
    blocked.append((pit["entry"] - 40, pit["exit"] + 60, pit_side))
    rings = [np.array(b["ring"]).reshape(-1, 2) for b in venue["buildings"]]
    out = []
    count = int(length // SERVICE_EVERY)
    for k in range(count):
        at = (k + 0.5) * SERVICE_EVERY + rng.uniform(-25, 25)
        side = 1 if k % 2 == 0 else -1
        if any(on_arc(at, a, b, length) and side == sd for a, b, sd in blocked):
            side = -side
        if any(on_arc(at, a, b, length) and side == sd for a, b, sd in blocked):
            continue
        i = int(at / length * len(points)) % len(points)
        tangent = centre[(i + 1) % len(centre)] - centre[i]
        tangent /= np.linalg.norm(tangent)
        left = np.array([tangent[1], -tangent[0]])
        wall = points[i]["wallLeft" if side > 0 else "wallRight"]
        back = float(rng.uniform(*SERVICE_BACK))
        spot = centre[i] + left * side * (wall + back + 2)
        if any(np.min(np.linalg.norm(r - spot, axis=1)) < SERVICE_CLEAR for r in rings):
            continue
        kinds = list(SERVICE_SETS[int(rng.integers(len(SERVICE_SETS)))])
        out.append({"at": round(at, 1), "side": side, "back": round(back, 1), "kinds": kinds})
    return out


LOT_REACH = 1300.0
LOT_CLEAR = 30.0


def lots(osm, track):
    centre = np.array([[p["x"], p["z"]] for p in track["centerline"]])
    out = []
    for way in osm.shapes.values():
        tags = way.get("tags", {})
        if tags.get("amenity") != "parking" or "building" in tags:
            continue
        points = frame_points(osm, way)
        if len(points) < 4 or np.linalg.norm(points[0] - points[-1]) > 0.01:
            continue
        ring = points[:-1]
        gaps = np.sqrt(((ring[:, None, :] - centre[None, ::4, :]) ** 2).sum(-1)).min(1)
        if gaps.min() > LOT_REACH or gaps.min() < LOT_CLEAR:
            continue
        out.append({"ring": flat(ring)})
    return out


ROAD_WIDTHS = {
    "motorway": 14.0, "motorway_link": 8.0, "trunk": 12.0, "primary": 10.0, "secondary": 9.0, "tertiary": 8.0,
    "residential": 7.0, "unclassified": 7.0, "service": 5.5,
}
ROAD_REACH = 900.0
ROAD_CLEAR = 9.0
ROAD_STEP = 6.0
LAWN_KEYS = (("leisure", "garden"), ("landuse", "grass"), ("landuse", "greenery"))
LAWN_CLEAR = 6.0


def clearance(track):
    centre = np.array([[p["x"], p["z"]] for p in track["centerline"]])
    walls = np.array([max(p["wallLeft"], p["wallRight"]) for p in track["centerline"]])
    tree = cKDTree(centre)

    def gap(points):
        distance, nearest = tree.query(points)
        return distance - walls[nearest]

    return gap, tree


def dense(points, step):
    out = [points[0]]
    for a, b in zip(points, points[1:]):
        count = max(1, int(np.ceil(np.linalg.norm(b - a) / step)))
        out += [a + (b - a) * (k / count) for k in range(1, count + 1)]
    return np.array(out)


def roads(osm, track):
    gap, tree = clearance(track)
    out = []
    for way in osm.shapes.values():
        tags = way.get("tags", {})
        width = ROAD_WIDTHS.get(tags.get("highway"))
        if width is None or tags.get("service") == "parking_aisle" or tags.get("area") == "yes":
            continue
        points = frame_points(osm, way)
        if len(points) < 2:
            continue
        points = dense(points, ROAD_STEP)
        keep = (gap(points) > ROAD_CLEAR + width / 2) & (tree.query(points)[0] < ROAD_REACH)
        out += split_runs(points, keep, width)
    return out


def split_runs(points, keep, width):
    out = []
    run = []
    for point, ok in zip(points, keep):
        if ok:
            run.append(point)
            continue
        if len(run) >= 2:
            out.append({"width": width, "line": flat(run)})
        run = []
    if len(run) >= 2:
        out.append({"width": width, "line": flat(run)})
    return out


def lawns(osm, track):
    gap, tree = clearance(track)
    out = []
    for way in osm.shapes.values():
        tags = way.get("tags", {})
        if not any(tags.get(k) == v for k, v in LAWN_KEYS):
            continue
        points = frame_points(osm, way)
        if len(points) < 4 or np.linalg.norm(points[0] - points[-1]) > 0.01:
            continue
        ring = points[:-1]
        if gap(ring).min() < LAWN_CLEAR or tree.query(ring)[0].min() > ROAD_REACH:
            continue
        out.append({"ring": flat(ring)})
    return out


def beside(track, s, lat):
    points = track["centerline"]
    index = round(s / track["length"] * len(points)) % len(points)
    here, after = (np.array([points[(index + k) % len(points)][axis] for axis in ("x", "z")]) for k in (0, 1))
    way = (after - here) / np.linalg.norm(after - here)
    return here + way * (s - index * track["length"] / len(points)) + np.array([-way[1], way[0]]) * lat, way


def canopies(osm, track):
    def spot(s, lat, *more):
        return [*flat(beside(track, s, lat)[0][None]), *more]

    def slab(start, end, near, far):
        return spot((start + end) / 2, (near + far) / 2, round((end - start) / 2, 2), round((far - near) / 2, 2))

    way = beside(track, 300.0, 0.0)[1]
    large = PAVILION_CANOPY
    return {
        "heading": round(float(np.arctan2(way[1], way[0])), 4),
        "small": [spot(*place) for place in PADDOCK_CANOPIES],
        "large": {
            "spot": spot(*large["at"], large["radius"]),
            "under": large["under"],
            "ring": flat(frame_points(osm, osm.shapes[PAVILION])[:-1]),
            "roof": PAVILION_HEIGHT,
        },
        "paving": [slab(*area) for area in PADDOCK_PAVING],
        "beds": [slab(*area) for area in PADDOCK_BEDS],
        "posts": [spot(*place) for place in PADDOCK_POSTS],
        "bollards": [spot(*place) for place in PADDOCK_BOLLARDS],
        "benches": [spot(*place) for place in PADDOCK_BENCHES],
        "plants": [spot(*place) for place in PADDOCK_PLANTS],
        "hall": flat(frame_points(osm, osm.shapes[TERRACE_HALL])[:-1]),
    }


def landmarks(osm, track):
    def ring(way_id, scale=1.0):
        points = frame_points(osm, osm.shapes[way_id])[:-1]
        centre = points.mean(axis=0)
        return flat(centre + (points - centre) * scale)

    return {
        "arena": {"ring": ring(ARENA, ARENA_SCALE), "height": ARENA_HEIGHT},
        "tower": {
            "ring": ring(TOWER),
            "plinth": list(TOWER_PLINTH),
            "foot": flat(np.array(BANK_FOOT)),
            "crest": flat(np.array(BANK_CREST)),
        },
        "canopies": canopies(osm, track),
    }


def map_output(layers, track):
    points = track["centerline"][::TRACK_STRIDE]
    return {
        **layers,
        "track": {
            "length": track["length"],
            "points": [v for p in points for v in (round(p["x"], ROUND), round(p["y"], ROUND), round(p["z"], ROUND))],
        },
        "turns": track["turns"],
        "sectors": track["sectors"],
        "straights": track["straights"],
        "speedTrap": track["speedTrap"],
    }


def main():
    root = Path(sys.argv[1] if len(sys.argv) > 1 else "content/tracks/dune-bay")
    osm = Osm(root / "source" / "osm.json")
    track = json.loads((root / "track.json").read_text())
    output = map_output(classify(osm), track)
    (root / "circuit-map.json").write_text(json.dumps(output, separators=(",", ":")) + "\n")
    venue_path = root / "venue.json"
    venue = json.loads(venue_path.read_text())
    venue["buildings"] = scenery(osm, track)
    venue["landmarks"] = landmarks(osm, track)
    venue["service"] = service(osm, track, venue)
    venue["lots"] = lots(osm, track)
    venue["roads"] = roads(osm, track)
    venue["lawns"] = lawns(osm, track)
    venue_path.write_text(json.dumps(venue, indent=1) + "\n")
    print({k: len(v) for k, v in output.items() if isinstance(v, list)})


if __name__ == "__main__":
    main()
