import json
from pathlib import Path

import numpy as np

import dunebay_geo

DETAIL_BOUNDS = (50.498, 26.018, 50.532, 26.046)
CIRCUIT_RELATION = 284538
LAP_WAYS = (4818385, 881756729, 881756728)
PIT_WAY = 187123422


class Osm(dunebay_geo.Osm):
    def __init__(self, path):
        data = json.loads(Path(path).read_text())
        self.elements = data["elements"]
        self.shapes = {e["id"]: e for e in self.elements if e["type"] == "way"}
        self.origin = tuple(data["origin"])
        self.scale = 1.0

    def local(self, latlon):
        return super().local(latlon) * self.scale

    def latlon(self, points):
        return super().latlon(np.asarray(points, float) / self.scale)
