import numpy as np
from shapely import contains_xy
from shapely.geometry import LineString, Polygon
from shapely.ops import unary_union

from circuit_map import flat, tag_height
from dunebay_map import ROAD_WIDTHS as DUNE_ROADS
from dunebay_map import dense, split_runs
from oasis_map import area, clipped, dense_ring, storeys, track_zone

PIT_BUILDING = 34404652
HOSPITALITY = 194458105
PODIUM = 219396377
MODELLED = (PIT_BUILDING, HOSPITALITY, PODIUM)
OVAL_NAMES = ("Sopraelevata", "anello alta velocit")
OVAL_WIDTH = 9.0
OVAL_BANK = 38.0
OVAL_CLEAR = 5.0
OVAL_STEP = 4.0
DECK_CLEAR = 4.8
CROSSING = 2.0
FOOTBRIDGE_WIDTH = 3.0
BUILDING_REACH = 320.0
BUILDING_CLEAR = 10.0
SMALLEST = 14.0
SHADE_HEIGHT = 4.5
LOT_REACH = 420.0
LOT_CLEAR = 14.0
LOT_SMALLEST = 250.0
ROAD_WIDTHS = {**DUNE_ROADS, "secondary": 9.0, "living_street": 5.0, "track": 3.4, "pedestrian": 4.0,
               "footway": 2.6, "path": 2.2, "cycleway": 2.6}
ROAD_REACH = 420.0
ROAD_CLEAR = 4.0
ROAD_STEP = 6.0
LAWN_KEYS = (("landuse", "grass"), ("landuse", "meadow"), ("leisure", "pitch"), ("leisure", "garden"))
LAWN_REACH = 380.0
LAWN_CLEAR = 6.0
LAWN_SMALLEST = 120.0


def slug(name):
    return name.lower().replace("tribuna ", "").replace(" - ", " ").replace("à", "a")


def oval(site):
    frame = site.frame
    out = []
    for way in site.ways("highway", "raceway"):
        name = way["tags"].get("name", "")
        if not any(part in name for part in OVAL_NAMES):
            continue
        bridge = way["tags"].get("bridge") == "yes"
        points = dense(site.points(way), OVAL_STEP)
        keep = np.full(len(points), True) if bridge else frame.outside(points) > OVAL_CLEAR
        for run in split_runs(points, keep, OVAL_WIDTH):
            banked = "Sopraelevata" in name or bridge
            out.append({"name": slug(name), "way": way["id"], "banked": banked, "bridge": bridge,
                        **({"bank": OVAL_BANK} if banked else {}), **run})
    return out


def crossing(site, way):
    frame = site.frame
    points = dense(site.points(way), 0.5)
    s, lateral, nearest = frame.project(points)
    if lateral.min() > -CROSSING or lateral.max() < CROSSING:
        return None
    k = int(np.argmin(np.abs(lateral)))
    if np.linalg.norm(points[k] - frame.centre[nearest[k]]) > CROSSING:
        return None
    ends = site.points(way)[[0, -1]]
    heading = (ends[1] - ends[0]) / np.linalg.norm(ends[1] - ends[0])
    return {"at": round(float(s[k]), 1), "line": flat(ends), "heading": [round(float(v), 4) for v in heading],
            "left": round(float(lateral.max()), 1), "right": round(float(-lateral.min()), 1)}


def bridges(site):
    out = []
    for way in site.ways("bridge", "yes"):
        tags = way["tags"]
        if tags.get("highway") not in ("raceway", "footway", "path"):
            continue
        found = crossing(site, way)
        if found is None:
            continue
        banking = tags["highway"] == "raceway"
        out.append({
            "name": "oval-overpass" if banking else "footbridge",
            "kind": "oval-overpass" if banking else "footbridge",
            "way": way["id"],
            **found,
            "width": OVAL_WIDTH if banking else FOOTBRIDGE_WIDTH,
            "clear": DECK_CLEAR,
            **({"covered": True} if tags.get("covered") == "yes" else {}),
        })
    return sorted(out, key=lambda b: b["at"])


def footprint(site, way_id):
    ring = site.ring(site.way(way_id))
    s, lateral, _ = site.frame.project(dense_ring(ring, 1.0))
    return ring, s, lateral


def buildings(site, keep_out):
    frame = site.frame
    out = []
    for way in site.ways("building"):
        tags = way["tags"]
        if tags["building"] == "grandstand" or way["id"] in MODELLED:
            continue
        ring = site.ring(way)
        if ring is None or area(ring) < SMALLEST:
            continue
        if frame.tree.query(ring)[0].min() > BUILDING_REACH or frame.outside(dense_ring(ring, 4.0)).min() < BUILDING_CLEAR:
            continue
        if Polygon(ring).buffer(0).intersects(keep_out):
            continue
        if tags["building"] in ("roof", "carport"):
            out.append({"height": SHADE_HEIGHT, "ring": flat(ring), "kind": "carport"})
            continue
        height = tag_height(tags, storeys(area(ring), tags["building"]))
        out.append({"height": round(height, 1), "ring": flat(ring)})
    return out


def lots(site, keep_out):
    frame = site.frame
    out = []
    for way in site.ways("amenity", "parking"):
        ring = site.ring(way)
        if ring is None or "building" in way["tags"] or area(ring) < LOT_SMALLEST:
            continue
        if frame.tree.query(ring)[0].min() > LOT_REACH or frame.outside(dense_ring(ring, 4.0)).min() < LOT_CLEAR:
            continue
        if Polygon(ring).buffer(0).intersects(keep_out):
            continue
        out.append({"ring": flat(ring)})
    return out


def buried(tags):
    return tags.get("tunnel") in ("yes", "building_passage") or tags.get("layer", "0").startswith("-")


def road_runs(site, way, width, keep_out):
    if len(way["geometry"]) < 2:
        return []
    points = dense(site.points(way), ROAD_STEP)
    beyond = site.frame.outside(points) > ROAD_CLEAR + width / 2
    near = site.frame.tree.query(points)[0] < ROAD_REACH
    return split_runs(points, beyond & near & ~contains_xy(keep_out, points[:, 0], points[:, 1]), width)


def roads(site, keep_out):
    out = []
    for way in site.ways("highway"):
        tags = way["tags"]
        width = ROAD_WIDTHS.get(tags["highway"])
        if width is None or tags.get("service") == "parking_aisle" or tags.get("area") == "yes" or buried(tags):
            continue
        if tags.get("bridge") == "yes" and crossing(site, way) is not None:
            continue
        out += road_runs(site, way, width, keep_out)
    return out


def open_ground(site):
    wanted = [way for way in site.osm.shapes.values() if any(way["tags"].get(k) == v for k, v in LAWN_KEYS)]
    for way in sorted(wanted, key=lambda w: w["id"]):
        ring = site.ring(way)
        if ring is not None and area(ring) >= LAWN_SMALLEST and site.frame.tree.query(ring)[0].min() <= LAWN_REACH:
            yield ring


def lawns(site, keep_out):
    blocked = unary_union([track_zone(site.frame, LAWN_CLEAR), keep_out])
    return [{"ring": piece} for ring in open_ground(site) for piece in clipped(ring, blocked)]


def paved(venue):
    shapes = [Polygon(np.array(b["ring"]).reshape(-1, 2)).buffer(0) for b in venue["buildings"]]
    shapes += [Polygon(np.array(lot["ring"]).reshape(-1, 2)).buffer(0) for lot in venue["lots"]]
    shapes += [LineString(np.array(r["line"]).reshape(-1, 2)).buffer(r["width"] / 2) for r in venue["roads"]]
    shapes += [LineString(np.array(o["line"]).reshape(-1, 2)).buffer(o["width"] / 2) for o in venue["oval"]]
    return unary_union(shapes)
