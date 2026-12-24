import json
import os
import sys
from pathlib import Path

import numpy as np
from scipy.ndimage import gaussian_filter1d, median_filter

import monza
import monza_survey_edges as edges
import monza_survey_runoff as ground
import monza_survey_walls as walls
from monza_survey_imagery import Imagery

ROOT = "content/tracks/monza"
CACHE = "/tmp/monza-track-work/survey/tiles"
CACHE_VARIABLE = "MONZA_SURVEY_CACHE"
STATIONS = 2896
ESRI_SHIFT = (-0.24, -2.16)
LINE_WINDOWS = (
    ("right", 380.0, 900.0, 3.8, 8.2),
    ("right", 395.0, 490.0, 5.0, 8.2),
)
SEEN = {"agea": (8.0, 20.0), "esri": (20.0, 50.0)}
SAME_WIDTH = 0.4
WARP_MEDIAN = 80.0
WARP_SIGMA = 25.0
WOBBLE = 0.45
WOBBLE_SPAN = 30.0
KERBS = {
    "left": (
        (954, 992), (2141, 2162), (2203, 2288), (2605, 2743), (2893, 3020), (3250, 3284), (3304, 3362),
        (3942, 3977), (4120, 4164), (5452, 5554),
    ),
    "right": (
        (927, 945), (993, 1106), (1318, 1537), (2182, 2200), (2496, 2570), (2862, 2910), (3978, 4119),
        (4177, 4282), (5115, 5254),
    ),
}
NOTES = (
    "Measured on two aerial sources used as references only: Esri World Imagery zoom 19 (Vantor WorldView-2, "
    "3 July 2025, after the 2024 resurfacing) for the white lines, kerbs, barriers and run-off, and the Regione "
    "Lombardia AGEA 2021 orthophoto (0.2 m) for position. The OSM-fitted base lap sits within 0.2 m east and 0.3 m "
    "north of the 2021 orthophoto; the Esri mosaic lies 0.24 m west and 2.16 m south of it with a further local "
    "warp of up to 2 m, which is measured from the road centre in both sources and removed. Edges are the outer "
    "side of the white lines, tracked along a ribbon straightened on the base lap (0.5 m by 0.2 m cells), "
    "bridged under trees and bridges and marked with low confidence there. Walls follow the first barrier line; "
    "the large run-offs were traced by hand. Kerb spans were read from the 2025 image."
)
CHECKED = ((915.0, 1000.0), (2130.0, 2210.0))
HIDDEN = {
    "left": ((3105.0, 3150.0), (3590.0, 3626.0), (3700.0, 3765.0)),
    "right": ((3410.0, 3480.0), (3590.0, 3626.0)),
}


def columns_of(metres):
    return int(round(metres / edges.ALONG))


def measured(strip, source):
    out = {}
    for side, sign in (("left", 1), ("right", -1)):
        offset, strength = edges.edge(strip, sign, LINE_WINDOWS, side)
        low, high = SEEN[source]
        out[side] = (offset, np.clip((strength - low) / (high - low), 0.0, 1.0))
    return out


def warp(agea, esri):
    seen = np.minimum.reduce([agea["left"][1], agea["right"][1], esri["left"][1], esri["right"][1]]) > 0.5
    width_agea = agea["left"][0] - agea["right"][0]
    width_esri = esri["left"][0] - esri["right"][0]
    valid = seen & (np.abs(width_esri - width_agea) < SAME_WIDTH)
    shift = (esri["left"][0] + esri["right"][0] - agea["left"][0] - agea["right"][0]) / 2
    index = np.arange(len(shift))
    filled = np.interp(index, index[valid], shift[valid], period=len(shift))
    calm = median_filter(filled, columns_of(WARP_MEDIAN) | 1, mode="wrap")
    return gaussian_filter1d(calm, columns_of(WARP_SIGMA), mode="wrap")


def steady(offset, trust):
    calm = median_filter(offset, columns_of(WOBBLE_SPAN) | 1, mode="wrap")
    return np.where(np.abs(offset - calm) > WOBBLE, 0.0, trust)


def fused_edge(esri, shift, side):
    offset, trust = esri[side]
    offset = offset - shift
    trust = np.where(edges.hidden_columns(len(offset), CHECKED), 1.0, steady(offset, trust))
    hidden = edges.hidden_columns(len(offset), HIDDEN[side])
    offset, trust = edges.bridged(offset, trust, hidden)
    return edges.smoothed(offset), median_filter(trust, 9, mode="wrap")


def at_stations(values):
    columns = len(values)
    where = np.arange(STATIONS) * columns / STATIONS
    return np.interp(where, np.arange(columns), values, period=columns)


def strips(cache, osm, base, normal):
    out = {}
    for source, shift in (("agea", (0.0, 0.0)), ("esri", ESRI_SHIFT)):
        imagery = Imagery(cache, source, osm)
        out[source] = edges.ribbon(imagery, base, normal, monza.LAP_LENGTH, shift)
    return out


def survey(strip):
    agea = measured(strip["agea"], "agea")
    esri = measured(strip["esri"], "esri")
    shift = warp(agea, esri)
    left, left_trust = fused_edge(esri, shift, "left")
    right, right_trust = fused_edge(esri, shift, "right")
    return {
        "left": left,
        "right": right,
        "trust": np.minimum(left_trust, right_trust),
        "shift": shift,
    }


def barriers(strip, found):
    lines = walls.line_map(strip["esri"])
    shift = found["shift"]
    left = walls.wall(lines, found["left"] + shift, 1, "left")
    right = walls.wall(lines, found["right"] + shift, -1, "right")
    return left, right


def rounded(values, digits=2):
    return [round(float(value), digits) for value in values]


def survey_file(found, wall_left, wall_right):
    shift = found["shift"]
    return {
        "step": 2.0,
        "left": rounded(at_stations(found["left"])),
        "right": rounded(at_stations(found["right"])),
        "wallLeft": rounded(np.clip(at_stations(wall_left - shift), 0.0, walls.REACH), 1),
        "wallRight": rounded(np.clip(at_stations(wall_right + shift), 0.0, walls.REACH), 1),
        "confidence": rounded(at_stations(found["trust"])),
        "kerbs": {side: [list(span) for span in KERBS[side]] for side in ("left", "right")},
        "notes": NOTES,
    }


def runoff_file(strip, base, normal, found, wall_left, wall_right):
    shift = found["shift"]
    left, right = found["left"] + shift, found["right"] + shift
    shapes = ground.areas(strip["esri"], base, normal, left, right, wall_left, wall_right, shift)
    return {"areas": {name: [ground.flat(shape) for shape in shapes[name]] for name in ("asphalt", "gravel")}}


def saved(path, data):
    path.write_text(json.dumps(data, separators=(",", ":")) + "\n")


def measure(strip, base, normal):
    found = survey(strip)
    wall_left, wall_right = barriers(strip, found)
    return survey_file(found, wall_left, wall_right), runoff_file(strip, base, normal, found, wall_left, wall_right)


def main():
    root = Path(sys.argv[1] if len(sys.argv) > 1 else ROOT)
    cache = Path(sys.argv[2] if len(sys.argv) > 2 else os.environ.get(CACHE_VARIABLE, CACHE))
    osm, base = monza.survey_lap(root)
    normal = monza.left_normals(base)
    survey_data, runoff_data = measure(strips(cache, osm, base, normal), base, normal)
    saved(root / "source" / "survey.json", survey_data)
    saved(root / "source" / "runoff.json", runoff_data)


if __name__ == "__main__":
    main()
