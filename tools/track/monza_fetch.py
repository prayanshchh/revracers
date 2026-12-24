import json
import sys
from pathlib import Path

from boulevard_fetch import get
from monza_geo import BOUNDS, CIRCUIT_RELATION, DETAIL_BOUNDS, FINISH_NODE

MAP = "https://api.openstreetmap.org/api/0.6/map.json?bbox={},{},{},{}"
KEYS = (
    "amenity", "area:highway", "barrier", "building", "highway", "landuse", "leisure", "man_made", "natural",
    "power", "railway", "waterway",
)
TAGS = frozenset((
    *KEYS, "area", "bridge", "building:levels", "covered", "height", "layer", "leaf_type", "name", "old_name",
    "oneway", "roof:shape", "service", "sport", "surface", "tower:type", "tunnel", "water", "width",
))
ORIGIN = (45.6215, 9.2895)


def inside(geometry):
    west, south, east, north = DETAIL_BOUNDS
    return any(south <= lat <= north and west <= lon <= east for lat, lon in geometry)


def slim(way, nodes):
    geometry = [[round(v, 7) for v in nodes[ref]] for ref in way["nodes"] if ref in nodes]
    tags = {k: v for k, v in way.get("tags", {}).items() if k in TAGS}
    return {"type": "way", "id": way["id"], "tags": tags, "geometry": geometry}


def extract(raw):
    nodes = {e["id"]: (e["lat"], e["lon"]) for e in raw["elements"] if e["type"] == "node"}
    ways = {e["id"]: e for e in raw["elements"] if e["type"] == "way"}
    circuit = next(e for e in raw["elements"] if e["type"] == "relation" and e["id"] == CIRCUIT_RELATION)
    members = {m["ref"] for m in circuit["members"] if m["type"] == "way"}
    outers = {}
    for relation in (e for e in raw["elements"] if e["type"] == "relation"):
        tags = relation.get("tags", {})
        if tags.get("type") != "multipolygon" or not any(k in tags for k in KEYS):
            continue
        for member in relation["members"]:
            if member["type"] == "way" and member.get("role") == "outer" and member["ref"] in ways:
                outers.setdefault(member["ref"], {}).update({k: v for k, v in tags.items() if k in TAGS})
    elements = []
    for way in sorted(ways.values(), key=lambda w: w["id"]):
        tags = {**outers.get(way["id"], {}), **way.get("tags", {})}
        wanted = way["id"] in members or any(k in tags for k in KEYS)
        shape = slim({**way, "tags": tags}, nodes)
        if wanted and len(shape["geometry"]) > 1 and inside(shape["geometry"]):
            elements.append(shape)
    trees = [
        {"type": "node", "id": e["id"], "lat": round(e["lat"], 7), "lon": round(e["lon"], 7), "tags": {"natural": "tree"}}
        for e in raw["elements"]
        if e["type"] == "node" and e.get("tags", {}).get("natural") == "tree" and inside([(e["lat"], e["lon"])])
    ]
    return {
        "copyright": "© OpenStreetMap contributors, ODbL",
        "origin": ORIGIN,
        "finish": [round(v, 7) for v in nodes[FINISH_NODE]],
        "lap": [m["ref"] for m in circuit["members"] if m["type"] == "way"],
        "elements": elements + sorted(trees, key=lambda e: e["id"]),
    }


def main():
    source = Path(sys.argv[1] if len(sys.argv) > 1 else "content/tracks/monza/source")
    source.mkdir(parents=True, exist_ok=True)
    out = source / "osm.json"
    if out.exists():
        return
    raw = Path(sys.argv[2]).read_bytes() if len(sys.argv) > 2 else get(MAP.format(*BOUNDS))
    out.write_text(json.dumps(extract(json.loads(raw)), separators=(",", ":")))


if __name__ == "__main__":
    main()
