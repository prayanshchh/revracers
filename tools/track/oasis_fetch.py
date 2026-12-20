import json
import sys
from pathlib import Path

from boulevard_fetch import bbox, overpass
from dunebay_fetch import slim
from oasis_geo import DETAIL_BOUNDS

DETAIL = (
    "way[building];way[highway];way[barrier];way[landuse];way[amenity];way[leisure];way[man_made];"
    "way[natural];way[\"area:highway\"];way[surface];way[raceway];node[natural=tree];"
)
TAGS = frozenset((
    "amenity", "area", "area:highway", "barrier", "bridge", "building", "building:levels", "height", "highway",
    "landuse", "layer", "leisure", "man_made", "natural", "oneway", "service", "sport", "surface",
    "tower:type", "tunnel", "width",
))
ORIGIN = (26.0325, 50.5106)


def fetch_osm(out):
    detail = overpass(f"[out:json][timeout:600]{bbox(DETAIL_BOUNDS)};({DETAIL});out geom;")
    elements = [slim(e, TAGS) for e in detail["elements"] if "geometry" in e or e["type"] == "node"]
    out.write_text(
        json.dumps({"copyright": "© OpenStreetMap contributors, ODbL", "origin": ORIGIN, "elements": elements},
                   separators=(",", ":"))
    )


def main():
    source = Path(sys.argv[1] if len(sys.argv) > 1 else "content/tracks/pearl-oasis/source")
    source.mkdir(parents=True, exist_ok=True)
    if not (source / "osm.json").exists():
        fetch_osm(source / "osm.json")


if __name__ == "__main__":
    main()
