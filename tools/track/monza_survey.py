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
        (953.4, 992.6), (2140.4, 2162.7), (2202.8, 2287.8), (2620.5, 2738.5), (2902.8, 3017.8),
        (3249.0, 3360.0), (3941.4, 3976.6), (4120.8, 4162.8), (5453.3, 5553.1),
    ),
    "right": (
        (924.3, 947.1), (994.0, 1105.1), (1318.5, 1537.2), (2182.6, 2197.7), (2498.2, 2596.3),
        (2862.6, 2908.3), (3978.0, 4118.5), (4177.0, 4282.3), (5115.6, 5252.5),
    ),
}
BEHIND = {
    "left": (
        (
            "asphalt",
            (
                (957.1, -1.25, 99.0), (991.7, -1.25, 99.0),
            ),
        ),
        (
            "green",
            (
                (931.7, -1.25, 1.2), (941.7, -1.25, 2.2), (944.3, -1.25, 2.6), (946.2, -1.25, 6.0),
                (950.0, -1.25, 6.5), (953.0, -1.25, 4.4), (955.0, -1.25, 2.4), (956.6, -1.25, 1.6),
                (959.1, -1.25, 2.5), (962.2, -1.25, 3.7), (975.3, -1.25, 3.7), (981.4, -1.25, 3.3),
                (985.5, -1.25, 2.2), (990.2, -1.25, -1.0),
            ),
        ),
        (
            "gravel",
            (
                (948.6, 7.0, 7.3), (951.0, 4.9, 7.6), (953.0, 3.3, 6.5), (955.0, 1.6, 5.4), (956.7, 0.5, 4.4),
                (959.1, 0.55, 2.9), (962.0, 0.95, 1.25),
            ),
        ),
        (
            "green",
            (
                (2141.1, -1.25, 0.0), (2144.1, -1.25, 1.3), (2147.1, -1.25, 2.3), (2151.0, -1.25, 2.8),
                (2155.0, -1.25, 2.3), (2157.9, -1.25, 1.4), (2161.9, -1.25, -0.2),
            ),
        ),
        (
            "gravel",
            (
                (2200.0, -1.25, None), (2286.2, -1.25, None),
            ),
        ),
        (
            "grass",
            (
                (2286.4, -1.25, None), (2301.9, -1.25, None),
            ),
        ),
        (
            "gravel",
            (
                (2617.3, -1.25, None), (2739.8, -1.25, None),
            ),
        ),
        (
            "gravel",
            (
                (2899.5, -1.25, None), (3021.8, -1.25, None),
            ),
        ),
        (
            "green",
            (
                (3945.3, -1.25, -0.3), (3949.3, -1.25, 1.5), (3966.3, -1.25, 1.5), (3971.8, -1.25, -0.3),
            ),
        ),
        (
            "gravel",
            (
                (4117.8, -1.25, None), (4167.1, -1.25, None),
            ),
        ),
        (
            "green",
            (
                (5126.2, -1.25, 1.3), (5229.7, -1.25, 1.3),
            ),
        ),
        (
            "asphalt",
            (
                (5212.3, -1.25, 14.5), (5216.3, -1.25, 13.6), (5220.3, -1.25, 12.6), (5224.3, -1.25, 10.8),
                (5227.3, -1.25, 8.6), (5229.7, -1.25, 7.0),
            ),
        ),
        (
            "asphalt",
            (
                (5230.0, -1.25, None), (5276.7, -1.25, None),
            ),
        ),
        (
            "asphalt",
            (
                (5277.5, -1.25, 5.7), (5281.5, -1.25, 4.9), (5286.5, -1.25, 3.8), (5291.5, -1.25, 2.8),
                (5300.5, -1.25, 2.2), (5305.5, -1.25, 1.5), (5310.5, -1.25, 1.0), (5315.5, -1.25, 0.7),
                (5320.5, -1.25, 0.4),
            ),
        ),
        (
            "green",
            (
                (5276.8, -1.25, 0.6), (5310.5, -1.25, 0.6), (5320.5, -1.25, 0.4), (5330.5, -1.25, 0.2),
                (5345.5, -1.25, 0.1), (5370.5, -1.25, -0.05), (5395.5, -1.25, 0.15), (5410.5, -1.25, 0.2),
                (5420.4, -1.25, 0.1), (5430.4, -1.25, -0.1), (5440.4, -1.25, -0.2), (5453.8, -1.25, 0.0),
            ),
        ),
        (
            "gravel",
            (
                (5212.3, 14.5, None), (5216.3, 13.6, None), (5220.3, 12.6, None), (5224.3, 10.8, None),
                (5227.3, 8.6, None), (5229.7, 7.0, None), (5230.4, 6.41, None), (5236.4, 6.46, None),
                (5242.4, 6.5, None), (5248.5, 6.29, None), (5254.5, 6.3, None), (5260.5, 6.53, None),
                (5266.5, 6.51, None), (5272.5, 6.27, None), (5276.5, 5.76, None), (5277.5, 5.7, None),
                (5281.5, 4.9, None), (5286.5, 3.8, None), (5291.5, 2.8, None), (5300.5, 2.2, None),
                (5305.5, 1.5, None), (5310.5, 1.0, None), (5315.5, 0.7, None), (5320.5, 0.4, None),
                (5330.5, 0.2, None), (5345.5, 0.1, None), (5370.5, -0.05, None), (5395.5, 0.15, None),
                (5410.5, 0.2, None), (5420.4, 0.1, None), (5430.4, -0.1, None), (5440.4, -0.2, None),
                (5453.8, 0.0, None), (5454.4, -1.25, None), (5549.9, -1.25, None),
            ),
        ),
        (
            "asphalt",
            (
                (5550.0, -1.25, 13.0), (5557.3, -1.25, 13.0),
            ),
        ),
        (
            "asphalt",
            (
                (5557.5, -1.25, None), (5723.5, -1.25, None),
            ),
        ),
    ),
    "right": (
        (
            "green",
            (
                (921.3, -1.25, 0.35), (926.7, -1.25, 0.6), (944.3, -1.25, 0.6), (949.6, -1.25, 0.35),
            ),
        ),
        (
            "gravel",
            (
                (990.2, -1.25, None), (1080.6, -1.25, None),
            ),
        ),
        (
            "gravel",
            (
                (1080.6, -1.25, 3.2), (1088.1, -1.25, 2.2),
            ),
        ),
        (
            "grass",
            (
                (1088.3, -1.25, None), (1106.7, -1.25, None),
            ),
        ),
        (
            "green",
            (
                (2144.5, -1.25, 1.0), (2146.1, -1.25, 4.0), (2148.1, -1.25, 6.5), (2151.0, -1.25, 5.5),
                (2155.0, -1.25, 3.3), (2159.9, -1.25, 1.9), (2183.6, -1.25, 2.0), (2186.5, -1.25, 2.9),
                (2191.3, -1.25, 3.1), (2194.2, -1.25, 2.4), (2197.1, -1.25, 1.5), (2200.0, -1.25, 0.85),
                (2231.3, -1.25, 0.7), (2271.7, -1.25, 0.9), (2280.8, -1.25, 0.3), (2289.9, -1.25, -1.0),
            ),
        ),
        (
            "gravel",
            (
                (2166.4, -0.8, 1.6), (2169.8, -0.8, 1.8), (2181.7, -0.8, 1.8), (2183.8, -0.8, 1.2),
                (2185.4, 0.5, 0.75),
            ),
        ),
        (
            "green",
            (
                (2866.2, -1.25, -0.3), (2869.7, -1.25, 1.9), (2894.5, -1.25, 1.9), (2900.5, -1.25, -0.3),
            ),
        ),
        (
            "grass",
            (
                (3966.8, -1.25, 2.6), (4061.9, -1.25, 2.6), (4066.9, -1.25, 3.6),
            ),
        ),
        (
            "grass",
            (
                (4067.1, -1.25, 20.0), (4120.8, -1.25, 12.0),
            ),
        ),
        (
            "gravel",
            (
                (4173.1, -1.25, None), (4234.1, -1.25, None),
            ),
        ),
        (
            "gravel",
            (
                (4234.1, -1.25, 3.6), (4246.4, -1.25, 3.4),
            ),
        ),
        (
            "asphalt",
            (
                (4246.6, -1.25, 8.0), (4291.0, -1.25, 6.0), (4301.0, -1.25, 5.8), (4311.0, -1.25, 4.5),
                (4321.0, -1.25, 3.2), (4331.0, -1.25, 1.7), (4341.0, -1.25, 0.6), (4351.0, -1.25, -0.2),
                (4361.0, -1.25, -1.0),
            ),
        ),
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
    "the large run-offs were traced by hand. Kerb spans were read from the 2025 image. The ground right behind each "
    "kerb was read from the same image and from 2026 onboard footage, also as reference only: each row holds a mark "
    "and the near and far edge of that ground in metres from the kerb's outer edge, an empty far edge keeps the "
    "surveyed one."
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
        "behind": {
            side: [{"kind": kind, "rows": [list(row) for row in rows]} for kind, rows in BEHIND[side]]
            for side in ("left", "right")
        },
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
