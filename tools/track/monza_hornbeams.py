import json

import numpy as np
from shapely.geometry import LineString, Point, Polygon
from shapely.ops import unary_union

from dunebay_flora import SPECIES, STRIDE
from monza_tents import marquees, tent_ground, yard
from monza_trees import SINK, Cutting, Park
from monza_venue_site import ROOT, Site

SEED = 20261223
HEIGHT = (5.1, 5.9)
SMALL = 0.8
CLIPPED = (0.5, 0.62)
ROAD_CLEAR, TENT_CLEAR, TREE_CLEAR = 0.5, 1.2, 3.0
SEEN_2021_AND_2025 = {
    "east": (
        (-417.4, 395.9), (-417.9, 402.6), (-418.7, 409.2), (-419.5, 416.5), (-420.3, 423.7), (-420.9, 430.3), (-421.9, 436.7),
        (-422.5, 444.3), (-423.2, 451.1), (-423.9, 458.5), (-424.7, 465.3), (-425.3, 472.5), (-426.9, 487.0), (-427.4, 494.0),
        (-428.2, 501.2), (-429.0, 508.0), (-429.7, 515.2), (-430.4, 522.1), (-431.2, 528.9), (-432.1, 535.9), (-432.6, 543.6),
        (-433.4, 549.9), (-434.0, 556.7), (-434.8, 563.7),
    ),
    "north": (
        (-426.2, 387.6), (-433.6, 386.9), (-441.7, 385.7), (-449.9, 384.6), (-457.4, 383.8), (-465.9, 382.8), (-473.9, 381.9),
        (-481.3, 381.1), (-489.1, 379.9), (-497.7, 378.9), (-505.7, 378.0),
    ),
    "west": (
        (-510.4, 390.7), (-511.3, 398.8), (-512.0, 406.7), (-513.3, 414.7), (-515.9, 435.4), (-516.4, 443.4), (-517.1, 451.1),
        (-518.3, 459.5), (-521.1, 481.8), (-522.7, 497.7), (-524.0, 505.7), (-524.9, 513.7), (-526.0, 522.0),
    ),
    "south": (
        (-437.4, 571.1), (-441.5, 572.4), (-448.5, 575.1), (-455.2, 577.2), (-462.4, 578.3), (-475.1, 583.8), (-488.2, 587.6),
        (-498.0, 585.9), (-509.0, 584.9), (-517.8, 584.4),
    ),
}
YOUNG = {(-512.0, 406.7), (-522.7, 497.7), (-437.4, 571.1), (-481.3, 381.1)}


def blocked(site):
    venue, camp = site.venue(), yard()
    roads = [LineString(np.reshape(r["line"], (-1, 2))).buffer(r["width"] / 2 + ROAD_CLEAR, cap_style="flat") for r in venue["roads"]]
    tents = [tent_ground(tent).buffer(TENT_CLEAR) for tent in marquees()]
    boxes = [tent_ground({"deep": 2.55, **box}).buffer(TENT_CLEAR) for box in camp["trucks"] + camp["cabins"]]
    screens = [LineString(np.reshape(line, (-1, 2))).buffer(TENT_CLEAR) for line in camp["screens"]]
    houses = [Polygon(np.reshape(b["ring"], (-1, 2))).buffer(TENT_CLEAR) for b in venue["buildings"]]
    return {"road": unary_union(roads), "tent": unary_union(tents + boxes + screens), "building": unary_union(houses)}


def planted(site, standing):
    solid = blocked(site)
    kept, left_out = [], []
    for row, places in SEEN_2021_AND_2025.items():
        for place in places:
            why = next((name for name, shape in solid.items() if shape.covers(Point(place))), None)
            if why is None and np.linalg.norm(standing - place, axis=1).min() < TREE_CLEAR:
                why = "tree already there"
            (left_out.append((row, *place, why)) if why else kept.append(place))
    return kept, left_out


def rows_of(site, places):
    rng = np.random.default_rng(SEED)
    spots = np.array(places)
    out = np.zeros((len(spots), STRIDE), np.float32)
    out[:, 0], out[:, 1] = spots[:, 0], -spots[:, 1]
    out[:, 2] = Park(site.frame).height(spots) + Cutting(site.frame, site.root).lift(spots) - SINK
    size = np.array([SMALL if place in YOUNG else 1.0 for place in places])
    out[:, 3] = rng.uniform(*HEIGHT, len(spots)) * size
    out[:, 4] = SPECIES.index("elm")
    out[:, 5] = rng.random(len(spots))
    out[:, 7] = rng.uniform(*CLIPPED, len(spots))
    return out


def main():
    site = Site(ROOT)
    path = ROOT / "trees.bin"
    trees = np.frombuffer(path.read_bytes(), np.float32).reshape(-1, STRIDE)
    ours = {(np.float32(x), np.float32(-z)) for places in SEEN_2021_AND_2025.values() for x, z in places}
    others = trees[[(row[0], row[1]) not in ours for row in trees]]
    places, left_out = planted(site, others[:, :2] * np.array([1.0, -1.0]))
    path.write_bytes(others.tobytes() + rows_of(site, places).tobytes())
    print(json.dumps({"standing": len(others), "hornbeams": len(places), "left out": left_out}))


if __name__ == "__main__":
    main()
