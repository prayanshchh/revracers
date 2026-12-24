import io
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor

import numpy as np
from PIL import Image

AGENT = "revracers-track-builder"
ZOOM = 19
TILE = 256
EARTH = 6378137.0
SOURCES = {
    "esri": "https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
    "agea": (
        "https://www.cartografia.servizirl.it/arcgis2/rest/services/BaseMap/Ortofoto2021/ImageServer/exportImage"
        "?bbox={west},{south},{east},{north}&bboxSR=3857&imageSR=3857&size={size},{size}&format=jpg&f=image"
    ),
}
DETAIL = {"esri": 1, "agea": 2}
WORKERS = {"esri": 8, "agea": 3}
ATTEMPTS = 8
TIMEOUT = 60


def pixels(lat, lon):
    scale = TILE * 2**ZOOM
    x = (np.asarray(lon) + 180.0) / 360.0 * scale
    y = (1.0 - np.arcsinh(np.tan(np.radians(lat))) / np.pi) / 2.0 * scale
    return x, y


def mercator(tile_x, tile_y):
    span = 2 * np.pi * EARTH / 2**ZOOM
    west = tile_x * span - np.pi * EARTH
    north = np.pi * EARTH - tile_y * span
    return west, north - span, west + span, north


def address(source, tile_x, tile_y):
    west, south, east, north = mercator(tile_x, tile_y)
    return SOURCES[source].format(
        z=ZOOM, x=tile_x, y=tile_y, west=west, south=south, east=east, north=north, size=TILE * DETAIL[source]
    )


def downloaded(url):
    request = urllib.request.Request(url, headers={"User-Agent": AGENT})
    for attempt in range(ATTEMPTS):
        try:
            data = urllib.request.urlopen(request, timeout=TIMEOUT).read()
            Image.open(io.BytesIO(data)).verify()
            return data
        except Exception:
            if attempt == ATTEMPTS - 1:
                raise
            time.sleep(1 + attempt)


def cached(cache, source, tile_x, tile_y):
    path = cache / source / f"{ZOOM}-{tile_x}-{tile_y}.jpg"
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(downloaded(address(source, tile_x, tile_y)))
    return path


class Imagery:
    def __init__(self, cache, source, osm):
        self.cache = cache
        self.source = source
        self.osm = osm
        self.detail = DETAIL[source]
        self.tiles = {}

    def fetch(self, keys):
        missing = [key for key in keys if key not in self.tiles]
        with ThreadPoolExecutor(WORKERS[self.source]) as pool:
            paths = list(pool.map(lambda key: cached(self.cache, self.source, *key), missing))
        for key, path in zip(missing, paths):
            self.tiles[key] = np.asarray(Image.open(path).convert("RGB"), np.float32)

    def position(self, points):
        lat, lon = self.osm.latlon(points)
        x, y = pixels(lat, lon)
        return x * self.detail - 0.5, y * self.detail - 0.5

    def texel(self, column, row):
        size = TILE * self.detail
        tile_x, tile_y = column // size, row // size
        keys = np.stack([tile_x, tile_y], 1)
        unique, inverse = np.unique(keys, axis=0, return_inverse=True)
        self.fetch([tuple(int(v) for v in key) for key in unique])
        out = np.zeros((len(column), 3), np.float32)
        for index, key in enumerate(unique):
            chosen = np.flatnonzero(inverse.ravel() == index)
            tile = self.tiles[(int(key[0]), int(key[1]))]
            out[chosen] = tile[row[chosen] - key[1] * size, column[chosen] - key[0] * size]
        return out

    def __call__(self, points):
        points = np.asarray(points, float)
        flat = points.reshape(-1, 2)
        x, y = self.position(flat)
        left, top = np.floor(x).astype(np.int64), np.floor(y).astype(np.int64)
        fx, fy = (x - left)[:, None], (y - top)[:, None]
        upper = self.texel(left, top) * (1 - fx) + self.texel(left + 1, top) * fx
        lower = self.texel(left, top + 1) * (1 - fx) + self.texel(left + 1, top + 1) * fx
        return (upper * (1 - fy) + lower * fy).reshape(*points.shape[:-1], 3)
