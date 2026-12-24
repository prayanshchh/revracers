import json
import os
import sys
from pathlib import Path

import numpy as np
import tifffile
from PIL import Image
from pyproj import Transformer
from scipy.ndimage import map_coordinates, uniform_filter1d

from boulevard_fetch import get
from monza import LAP_LENGTH, survey_lap

SERVICE = "https://www.cartografia.servizirl.it/arcgis2/rest/services/BaseMap/DTM5_RL_img/ImageServer/exportImage"
SOURCE = "Regione Lombardia, DTM 5X5 - Modello digitale del terreno (ed. 2015)"
LICENCE = "CC BY 4.0"
CACHE_VARIABLE = "MONZA_ELEVATION_CACHE"
CACHE_DEFAULT = "/tmp/monza-track-work/elevation/cache"
RAW_NAME = "dtm5.tif"
RAW_EPSG = 32632
RAW_CELL = 5.0
RAW_WEST = 520501.8694
RAW_NORTH = 5054901.2481
RAW_SIZE = (900, 1100)
REGISTRATION = (5.0, -13.0)
SURVEYED_SPANS = ((1480.0, 3355.0), (3525.0, 4130.0))
VOID_SPANS = (
    (0.0, 60.0),
    (425.0, 485.0),
    (2635.0, 2695.0),
    (3345.0, 3535.0),
    (3590.0, 3625.0),
    (5330.0, 5420.0),
)
STATIONS = 2896
STEP = 2.0
ACROSS = (-4.0, -2.0, 0.0, 2.0, 4.0)
TANGENT_ROWS = 8
STIFFNESS = 60000.0
DEM_X0 = -1300.0
DEM_Z0 = -1700.0
DEM_CELL = 10.0
DEM_SIZE = (250, 340)
DEM_OFFSET = 50.0
DEM_UNIT = 0.01
DEM_SUBCELL = (-2.5, 2.5)
NOTES = (
    "Bare-earth heights of the regional 5 m model sampled along the surveyed lap centre line (median of five points "
    "across the road), averaged to 2 m stations and fitted with a periodic second-difference smoother. Where the model "
    "is the 1 m lidar survey its features lie 13 m south-east of the road in the 2021 orthophoto, so those spans are "
    "read with that offset. Spans where the model shows service tunnels under the road, the abutment of the old "
    "banking bridge, a flat patch on the approach to the Serraglio cutting and a 1.6 m seam between two source patches "
    "at the Parabolica are left out and bridged by the smoother. The Serraglio dip is the surveyed floor of the "
    "cutting under the old banking, not an assumed shape."
)


def fetch_raw(out):
    width, height = RAW_SIZE
    east, south = RAW_WEST + width * RAW_CELL, RAW_NORTH - height * RAW_CELL
    body = get(
        f"{SERVICE}?bbox={RAW_WEST},{south},{east},{RAW_NORTH}&bboxSR={RAW_EPSG}&imageSR={RAW_EPSG}"
        f"&size={width},{height}&format=tiff&pixelType=F32&interpolation=RSP_NearestNeighbor&f=image"
    )
    if body[:2] not in (b"II", b"MM"):
        raise RuntimeError("elevation service refused the request")
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_bytes(body)


class Model:
    def __init__(self, path, osm):
        self.heights = tifffile.imread(path).astype(float)
        if self.heights.shape != RAW_SIZE[::-1]:
            raise RuntimeError("cached elevation raster has the wrong size")
        self.osm = osm
        self.project = Transformer.from_crs(4326, RAW_EPSG, always_xy=True)

    def metres(self, local):
        lat, lon = self.osm.latlon(local)
        east, north = self.project.transform(lon, lat)
        return np.stack([east, north], 1)

    def __call__(self, metres, shift=(0.0, 0.0)):
        col = (metres[:, 0] + shift[0] - RAW_WEST) / RAW_CELL - 0.5
        row = (RAW_NORTH - metres[:, 1] - shift[1]) / RAW_CELL - 0.5
        if col.min() < 0 or row.min() < 0 or col.max() > RAW_SIZE[0] - 1 or row.max() > RAW_SIZE[1] - 1:
            raise RuntimeError("elevation raster does not cover the request")
        return map_coordinates(self.heights, [row, col], order=1)


def within(distance, spans):
    return np.any([(distance >= start) & (distance < end) for start, end in spans], axis=0)


def left_of(path):
    forward = np.roll(path, -TANGENT_ROWS, 0) - np.roll(path, TANGENT_ROWS, 0)
    forward /= np.linalg.norm(forward, axis=1)[:, None]
    return np.stack([-forward[:, 1], forward[:, 0]], 1)


def road_heights(model, base):
    path = model.metres(base)
    left = left_of(path)
    distance = np.arange(len(base)) * LAP_LENGTH / len(base)
    surveyed = within(distance, SURVEYED_SPANS)
    plain = np.median([model(path + offset * left) for offset in ACROSS], axis=0)
    moved = np.median([model(path + offset * left, REGISTRATION) for offset in ACROSS], axis=0)
    return np.where(surveyed, moved, plain)


def stations(heights):
    rows = len(heights)
    averaged = uniform_filter1d(heights, int(round(rows / STATIONS)), mode="wrap")
    at = np.arange(STATIONS) * rows / STATIONS
    return np.interp(at, np.arange(rows + 1), np.append(averaged, averaged[0]))


def curvature_matrix(count):
    eye = np.eye(count)
    return np.roll(eye, -1, 1) - 2 * eye + np.roll(eye, 1, 1)


def fitted(heights):
    distance = np.arange(STATIONS) * LAP_LENGTH / STATIONS
    weight = np.where(within(distance, VOID_SPANS), 0.0, 1.0)
    bend = curvature_matrix(STATIONS)
    return np.linalg.solve(np.diag(weight) + STIFFNESS * bend.T @ bend, weight * heights)


def profile(model, base):
    absolute = fitted(stations(road_heights(model, base)))
    datum = float(absolute.min())
    return absolute - datum, datum


def terrain(model, datum):
    width, height = DEM_SIZE
    xs = DEM_X0 + (np.arange(width) + 0.5) * DEM_CELL
    zs = DEM_Z0 + (np.arange(height) + 0.5) * DEM_CELL
    x, z = (grid.ravel() for grid in np.meshgrid(xs, zs))
    samples = [
        model(model.metres(np.stack([x + dx, -(z + dz)], 1)), REGISTRATION)
        for dx in DEM_SUBCELL
        for dz in DEM_SUBCELL
    ]
    return np.mean(samples, axis=0).reshape(height, width) - datum


def save_profile(relative, datum, out):
    out.write_text(
        json.dumps(
            {
                "step": STEP,
                "elevation": [round(float(value), 3) for value in relative],
                "datum": round(datum, 3),
                "source": SOURCE,
                "licence": LICENCE,
                "notes": NOTES,
            },
            separators=(",", ":"),
        )
    )


def save_terrain(heights, source):
    levels = np.round((heights + DEM_OFFSET) / DEM_UNIT)
    if levels.min() < 0 or levels.max() > 65535:
        raise RuntimeError("terrain outside the PNG range")
    Image.fromarray(levels.astype(np.uint16)).save(source / "dem.png")
    meta = {"x0": DEM_X0, "z0": DEM_Z0, "cell": DEM_CELL, "offset": DEM_OFFSET, "unit": DEM_UNIT}
    (source / "dem.json").write_text(json.dumps(meta, indent=1))


def main():
    root = Path(sys.argv[1])
    cache = Path(sys.argv[2] if len(sys.argv) > 2 else os.environ.get(CACHE_VARIABLE, CACHE_DEFAULT))
    raw = cache / RAW_NAME
    if not raw.exists():
        fetch_raw(raw)
    osm, base = survey_lap(root)
    model = Model(raw, osm)
    relative, datum = profile(model, base)
    save_profile(relative, datum, root / "source" / "elevation.json")
    save_terrain(terrain(model, datum), root / "source")


if __name__ == "__main__":
    main()
