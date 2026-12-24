import json
from pathlib import Path

import numpy as np

import dunebay_geo

BOUNDS = (9.269, 45.611, 9.301, 45.639)
DETAIL_BOUNDS = (9.2745, 45.6095, 9.3015, 45.6375)
CIRCUIT_RELATION = 284565
FINISH_NODE = 1828499259
LAP_WAYS = (
    19842206, 179968242, 179968264, 179968220, 179968262, 179968245, 179968263, 179968229, 179968251, 179968230,
    179968252, 179968228, 1443867792, 1443867793, 179968254, 179968226, 179968249, 179968239, 179968257, 179968234,
)
PIT_WAY = 38168747
UNDERPASS_WAY = 1443867793
OLD_BANKING_WAYS = (34404729, 725687995)


class Osm(dunebay_geo.Osm):
    def __init__(self, path):
        data = json.loads(Path(path).read_text())
        self.elements = data["elements"]
        self.shapes = {e["id"]: e for e in self.elements if e["type"] == "way"}
        self.origin = tuple(data["origin"])
        self.finish = tuple(data["finish"])
        self.scale = 1.0

    def local(self, latlon):
        return super().local(latlon) * self.scale

    def latlon(self, points):
        return super().latlon(np.asarray(points, float) / self.scale)
