import json
import sys
from pathlib import Path

import numpy as np
from shapely import contains_xy
from shapely.geometry import LineString, Polygon

from circuit_map import MAJOR_ROADS, MINOR_ROADS, SIMPLIFY, flat, line
from dunebay_map import dense, map_output, split_runs
from monza_venue_site import ROOT, ROW_DEPTH, Site, ring_of

REACH = 260.0
STEP = 6.0
TRACK_CLEAR = 4.0
OVAL_CLEAR = 6.0
PATHS = {"footway", "path", "cycleway", "pedestrian", "bridleway"}
SHORTEST = {"roads": 30.0, "lanes": 30.0, "aisles": 40.0}
STAND_BASE = 3.0
STAND_RISE = 0.45
STAND_ROOF = 4.0
RIVER_WIDTH = 14.0
STREAM_WIDTH = 6.0
WATERWAYS = {"river": RIVER_WIDTH, "stream": STREAM_WIDTH, "canal": STREAM_WIDTH}
SMALLEST_WATER = 60.0
OUTLINE = 0.5
LANDMARKS = ("podium", "tower")
STRAIGHT_MODE = ((11, 355.0, 1, 89.0), (3, 260.0, 4, 55.0), (7, 171.0, 8, 33.0), (10, 148.0, 11, 175.0))


def layer_of(tags):
    highway = tags.get("highway")
    if tags.get("area") == "yes":
        return None
    if highway in MAJOR_ROADS:
        return "roads"
    if tags.get("service") == "parking_aisle" or highway in PATHS:
        return "aisles"
    if highway in MINOR_ROADS:
        return "lanes"
    return None


def runs(points, keep, shortest=0.0):
    parts = [ring_of(run["line"]) for run in split_runs(points, keep, 0.0)]
    return [line(part) for part in parts if LineString(part).length >= shortest]


def surroundings(site):
    return Polygon(site.frame.centre).convex_hull.buffer(REACH)


def near(area, points):
    return contains_xy(area, points[:, 0], points[:, 1])


def ways(site, area):
    layers = {"roads": [], "lanes": [], "aisles": []}
    for way in site.ways("highway"):
        kind = layer_of(way["tags"])
        if kind is None:
            continue
        points = dense(site.points(way), STEP)
        keep = near(area, points) & (site.frame.outside(points) > TRACK_CLEAR)
        layers[kind] += runs(points, keep, SHORTEST[kind])
    return layers


def oval(site, venue):
    out = []
    for part in venue.get("oval", []):
        points = dense(ring_of(part["line"]), STEP)
        out += runs(points, site.frame.outside(points) > OVAL_CLEAR)
    return out


def outlines(shape, smallest=0.0):
    pieces = getattr(shape, "geoms", [shape])
    simple = [piece.simplify(OUTLINE) for piece in pieces if piece.geom_type == "Polygon" and piece.area > smallest]
    return [flat(np.array(piece.exterior.coords)[:-1]) for piece in simple if not piece.is_empty]


def water(site, area):
    shapes = []
    for way in site.ways("natural", "water"):
        ring = site.ring(way)
        if ring is not None:
            shapes.append(Polygon(ring).buffer(0))
    for way in site.ways("waterway", *WATERWAYS):
        points = dense(site.points(way), STEP)
        width = WATERWAYS[way["tags"]["waterway"]]
        for run in split_runs(points, near(area, points), width):
            shapes.append(LineString(ring_of(run["line"])).simplify(SIMPLIFY).buffer(width / 2, cap_style="flat"))
    out = []
    for shape in shapes:
        ring = np.array(getattr(shape, "geoms", [shape])[0].exterior.coords)
        if near(area, ring).any() and site.frame.outside(ring).min() > TRACK_CLEAR:
            out += outlines(shape, SMALLEST_WATER)
    return out


def stand_height(stand):
    rows = stand["rows"] if "rows" in stand else stand["depth"] / ROW_DEPTH
    return round(STAND_BASE + STAND_RISE * rows + (STAND_ROOF if stand.get("roof") else 0.0), 1)


def block(height, ring):
    return {"height": round(float(height), 1), "footprint": outlines(Polygon(ring_of(ring)).buffer(0))[0]}


def buildings(site, venue):
    stands = venue.get("stands", []) + venue.get("standLines", [])
    out = [block(venue["paddock"]["height"], site.paddock_ring(venue))]
    out += [block(venue[key]["height"], venue[key]["ring"]) for key in LANDMARKS if venue.get(key, {}).get("ring")]
    out += [block(stand_height(stand), ring) for stand, ring in zip(stands, site.stand_rings(venue))]
    out += [block(b["height"], b["ring"]) for b in venue.get("buildings", [])]
    return out


def straight_mode(track):
    at = {turn["number"]: turn["distance"] for turn in track["turns"]}
    zones = [((at[a] + lead) % track["length"], (at[b] - short) % track["length"]) for a, lead, b, short in STRAIGHT_MODE]
    return [[round(start, 1), round(end, 1)] for start, end in zones]


def circuit_map(site, venue):
    area = surroundings(site)
    layers = ways(site, area)
    layers["lanes"] += oval(site, venue)
    layers["parking"] = [flat(ring_of(lot["ring"])) for lot in venue.get("lots", [])]
    layers["water"] = water(site, area)
    layers["buildings"] = buildings(site, venue)
    return {**map_output(layers, site.track), "straights": straight_mode(site.track)}


def main():
    root = Path(sys.argv[1] if len(sys.argv) > 1 else ROOT)
    site = Site(root)
    output = circuit_map(site, site.venue())
    (root / "circuit-map.json").write_text(json.dumps(output, separators=(",", ":")) + "\n")
    print({k: len(v) for k, v in output.items() if isinstance(v, list)})


if __name__ == "__main__":
    main()
