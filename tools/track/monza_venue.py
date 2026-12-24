import json
import sys
from pathlib import Path

import numpy as np
from shapely.geometry import Point, Polygon
from shapely.ops import unary_union

from circuit_map import flat
from dunebay_map import on_arc
from monza_tents import marquees, pitched, tent_ground
from monza_venue_park import HOSPITALITY, PIT_BUILDING, PODIUM, bridges, buildings, footprint, lawns, lots, oval, paved, roads, slug
from monza_venue_props import apart, boards, cranes, gantries, markers, posts, screens, service, terraces
from monza_venue_site import ROOT, ROW_DEPTH, WALKWAY, Site, line_ring, stretch, strip

SEED = 20261220
STAND_REACH = 120.0
STAND_CLEAR = 2.5
STAND_ROWS = (4, 46)
STAND_STRETCH = (0.72, 1.45)
STAND_MATCH = 0.45
STAND_PUSH = 9.0
STAND_OVERLAP = 0.2
LINE_CLEAR = 1.5
ROOFED = (193647796, 34404645, 193647795, 179794158)
FLAGGED = {193647796: 14, 34404645: 10, 193647795: 8}
STRAIGHT_BOARD = "monza"
STAND_BOARDS = ("revracers", "italia", "revracers 26", "monza")
BLOCK_ENDS = 20.0
PADDOCK_DEPTH = (18.0, 30.0)
PADDOCK_HEIGHT = 14.0
PADDOCK_TAIL = (20.0, 110.0)
PODIUM_HEIGHT = 9.0
PODIUM_DECK = 6.4
TOWER_ALONG = 16.0
TOWER_SIZE = 9.0
TOWER_HEIGHT = 24.0
QUIET = 80.0
FIXED = ("stands", "standLines", "paddock", "podium", "tower", "oval", "bridges", "buildings", "lots")


def measured(site, way):
    frame = site.frame
    ring = site.ring(way)
    box = np.array(Polygon(ring).minimum_rotated_rectangle.exterior.coords)[:-1]
    sizes = np.linalg.norm(np.roll(box, -1, 0) - box, axis=1)
    k = 0 if sizes[0] >= sizes[1] else 1
    fronts = [(box[i % 4], box[(i + 1) % 4]) for i in (k, k + 2)]
    a, b = min(fronts, key=lambda edge: frame.tree.query((edge[0] + edge[1]) / 2)[0])
    centre = box.mean(0)
    back = centre - (a + b) / 2
    if np.dot([-(b - a)[1], (b - a)[0]], back) < 0:
        a, b = b, a
    s, lateral, _ = frame.project(np.array([centre, (a + b) / 2]))
    return {
        "way": way["id"], "name": slug(way["tags"].get("name", "tribune")), "box": box, "from": a, "to": b,
        "length": float(sizes[k]), "depth": float(sizes[1 - k]), "s": float(s[0]), "side": 1 if lateral[0] > 0 else -1,
        "front": float(abs(lateral[1])), "roof": way["id"] in ROOFED,
    }


def rows_of(depth):
    return int(np.clip(round((depth - WALKWAY) / ROW_DEPTH), *STAND_ROWS))


def station_stand(site, real):
    frame = site.frame
    start = (real["s"] - real["length"] / 2) % frame.length
    stations = start + np.arange(0.0, real["length"] + 1.0, 2.0)
    wall = max(frame.wall(s, real["side"]) for s in stations)
    lateral = max(real["front"], wall + STAND_CLEAR)
    rows = rows_of(real["depth"])
    back = real["side"] * (lateral + WALKWAY + rows * ROW_DEPTH)
    spread = [stretch(frame, s, back) for s in stations]
    shape = strip(frame, start, start + real["length"], real["side"] * lateral, back)
    truth = Polygon(real["box"])
    match = shape.intersection(truth).area / truth.area if shape.is_valid else 0.0
    spec = {"from": round(start, 1), "to": round((start + real["length"]) % frame.length, 1), "side": real["side"], "rows": rows,
            **({"roof": True} if real["roof"] else {}), "lateral": round(lateral, 1),
            "gap": round(lateral - frame.wall(real["s"], real["side"]), 1)}
    regular = STAND_STRETCH[0] <= min(spread) and max(spread) <= STAND_STRETCH[1]
    return spec, shape, regular and (match >= STAND_MATCH or lateral - real["front"] > 0.5) and lateral - real["front"] <= STAND_PUSH


def line_stand(site, real):
    frame = site.frame
    a, b = real["from"], real["to"]
    along = (b - a) / np.linalg.norm(b - a)
    back = np.array([-along[1], along[0]])
    front = a + (b - a) * np.linspace(0, 1, 12)[:, None]
    short = max(0.0, LINE_CLEAR - float(frame.outside(front).min()))
    if short > STAND_PUSH:
        return None
    a, b = a + back * short, b + back * short
    i = frame.index(real["s"])
    line = {"from": [round(float(v), 2) for v in a], "to": [round(float(v), 2) for v in b], "depth": round(real["depth"], 1),
            "base": round(float(frame.points[i]["y"]), 2), "roof": real["roof"], "side": real["side"],
            "at": round(real["s"], 1)}
    return line, Polygon(line_ring(line))


def stands(site, keep_out):
    frame = site.frame
    reals = [measured(site, way) for way in site.ways("building", "grandstand")]
    reals = [r for r in reals if r["front"] <= STAND_REACH]
    specs, lines, shapes, dropped, pushed = [], [], [], [], []
    for real in sorted(reals, key=lambda r: (-r["length"] * r["depth"], r["way"])):
        spec, shape, regular = station_stand(site, real)
        found = (spec, shape) if regular else line_stand(site, real)
        if found is None:
            dropped.append((real["name"], "inside the wall"))
            continue
        item, shape = found
        if shape.intersects(keep_out):
            dropped.append((real["name"], "pit side"))
            continue
        if any(shape.intersection(other).area > STAND_OVERLAP * min(shape.area, other.area) for other in shapes):
            dropped.append((real["name"], "overlap"))
            continue
        shapes.append(shape)
        item["name"] = real["name"]
        item["way"] = real["way"]
        if real["way"] in FLAGGED:
            item["flags"] = FLAGGED[real["way"]]
        (specs if regular else lines).append(item)
        if regular and spec["lateral"] - real["front"] > 0.5:
            pushed.append((real["name"], round(spec["lateral"] - real["front"], 1)))
    specs.sort(key=lambda spec: (spec["from"], spec["side"]))
    lines.sort(key=lambda line: (line["at"], line["side"]))
    pit = frame.track["pitLane"]
    straight = (pit["entry"], pit["exit"])
    for k, item in enumerate(specs + lines):
        at = item.get("at", item["from"])
        item["board"] = STRAIGHT_BOARD if on_arc(at, *straight, frame.length) else STAND_BOARDS[k % len(STAND_BOARDS)]
    return specs, lines, {"dropped": dropped, "pushed": pushed}


def paddock(site):
    frame, pit = site.frame, site.track["pitLane"]
    length = frame.length
    _, s, lateral = footprint(site, PIT_BUILDING)
    depth = float(np.clip(np.abs(lateral).max() - pit["garageFront"], *PADDOCK_DEPTH))
    _, hospitality, _ = footprint(site, HOSPITALITY)
    real_end = max((v - pit["garageEnd"] + length / 2) % length - length / 2 for v in hospitality)
    return {
        "from": pit["garageStart"], "to": pit["garageEnd"], "front": pit["garageFront"], "bay": pit["baySpacing"],
        "end": round((pit["garageEnd"] + float(np.clip(real_end, *PADDOCK_TAIL))) % length, 2),
        "depth": round(depth, 1), "height": PADDOCK_HEIGHT,
    }


def podium(site, pad):
    frame = site.frame
    ring, s, lateral = footprint(site, PODIUM)
    middle = (s.min() + s.max()) / 2 if s.max() - s.min() < frame.length / 2 else 0.0
    out = {
        "at": round(float(middle), 1), "side": frame.pit_sign, "near": round(float(np.abs(lateral).min()), 1),
        "far": round(float(np.abs(lateral).max()), 1), "width": round(float(s.max() - s.min()), 1),
        "deck": PODIUM_DECK, "height": PODIUM_HEIGHT, "ring": flat(ring), "way": PODIUM,
    }
    at = (out["at"] + TOWER_ALONG) % frame.length
    lateral = pad["front"] + TOWER_SIZE / 2 + 1.0
    centre = frame.at(at, frame.pit_sign * lateral)
    tower = {"at": round(at, 1), "side": frame.pit_sign, "lateral": round(lateral, 1), "size": TOWER_SIZE,
             "height": TOWER_HEIGHT, "ring": flat(np.array(Point(centre).buffer(TOWER_SIZE / 2, 1).exterior.coords)[:-1])}
    return out, tower


def spans_of(site, venue):
    frame, pit = site.frame, site.track["pitLane"]
    spans = [(s["from"] - BLOCK_ENDS, s["to"] + BLOCK_ENDS, s["side"]) for s in venue["stands"]]
    for line in venue["standLines"]:
        half = np.linalg.norm(np.subtract(line["to"], line["from"])) / 2 + BLOCK_ENDS
        spans.append((line["at"] - half, line["at"] + half, line["side"]))
    spans.append((pit["entry"] - 40.0, pit["exit"] + 60.0, frame.pit_sign))
    return spans


def plan(site):
    frame, track = site.frame, site.track
    rng = np.random.default_rng(SEED)
    pad = paddock(site)
    venue = {"stands": [], "paddock": pad}
    pit_zone = site.paddock_strip(venue, 24.0, 24.0, 1.0, 14.0)
    pitches = unary_union([tent_ground(tent) for tent in marquees()])
    venue["stands"], venue["standLines"], notes = stands(site, unary_union([pit_zone, pitches]))
    venue["podium"], venue["tower"] = podium(site, pad)
    venue["oval"] = oval(site)
    venue["bridges"] = bridges(site)
    venue["bridges"].append({"name": "podium", "kind": "podium", "at": venue["podium"]["at"], "way": PODIUM})
    keep_out = unary_union([pit_zone, site.structures(venue)])
    venue["buildings"] = buildings(site, keep_out)
    venue["lots"] = lots(site, keep_out)
    venue["roads"] = roads(site, keep_out)
    venue["lawns"] = lawns(site, keep_out)
    spans = spans_of(site, venue)
    quiet = [b["at"] for b in venue["bridges"] if b["kind"] != "footbridge"] + [track["startLine"]]
    venue["boards"] = boards(track, rng)
    venue["gantries"] = gantries(frame, spans, venue["bridges"], quiet)
    venue["markers"] = markers(track)
    venue["posts"] = posts(frame, spans)
    venue["cranes"] = cranes(frame, spans)
    solid = unary_union([keep_out, paved(venue), pitches])
    venue["service"] = service(frame, spans, solid, rng)
    venue["terraces"] = terraces(frame, spans, site.structures({k: venue[k] for k in FIXED}))
    watchers = [(s["from"] + ((s["to"] - s["from"]) % frame.length) / 2, s["side"], s["rows"]) for s in venue["stands"]]
    watchers += [(line["at"], line["side"], int((line["depth"] - WALKWAY) / ROW_DEPTH)) for line in venue["standLines"]]
    venue["screens"] = screens(frame, watchers, spans)
    return pitched(venue), notes


def checked(site, venue):
    frame = site.frame
    length = frame.length
    rings = site.stand_rings(venue)
    shapes = [Polygon(ring).buffer(0) for ring in rings]
    clear = min(float(frame.outside(ring).min()) for ring in rings)
    overlap = max((a.intersection(b).area for i, a in enumerate(shapes) for b in shapes[i + 1:]), default=0.0)
    special = [b["at"] for b in venue["bridges"] if b["kind"] in ("oval-overpass", "podium")]
    quiet = min(apart(g["at"], at, length) for g in venue["gantries"] for at in special)
    built = [np.array(b["ring"]).reshape(-1, 2) for b in venue["buildings"] + venue["lots"]]
    roads_clear = min(float(frame.outside(np.array(r["line"]).reshape(-1, 2)).min()) for r in venue["roads"])
    pit_zone = site.paddock_strip(venue, 0.0, 0.0, 1.0, 0.0)
    if clear < LINE_CLEAR - 0.05 or overlap > 30.0 or quiet < QUIET or any(shape.intersects(pit_zone) for shape in shapes):
        raise ValueError(f"venue check failed: stands {clear:.2f} m beyond the wall, overlap {overlap:.1f} m2, gantry {quiet:.0f} m")
    return {
        "standsBeyondWall": round(clear, 2), "standOverlap": round(overlap, 1), "gantryToPodiumOrOval": round(quiet, 1),
        "builtBeyondWall": round(min(float(frame.outside(ring).min()) for ring in built), 1), "roadsBeyondWall": round(roads_clear, 1),
        "seats": int(sum(s["rows"] * ((s["to"] - s["from"]) % length) / 0.52 for s in venue["stands"])),
    }


def main():
    root = Path(sys.argv[1] if len(sys.argv) > 1 else ROOT)
    site = Site(root)
    venue, notes = plan(site)
    report = {
        "fit": site.fit, **{k: len(v) for k, v in venue.items() if isinstance(v, list)}, **checked(site, venue), **notes,
        "podium": venue["podium"]["at"], "bridges": [(b["name"], b["at"]) for b in venue["bridges"]],
        "paddock": [venue["paddock"][k] for k in ("from", "to", "end", "depth", "height")],
    }
    (root / "venue.json").write_text(json.dumps(venue, indent=1) + "\n")
    print(json.dumps(report))


if __name__ == "__main__":
    main()
