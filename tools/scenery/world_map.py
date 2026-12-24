import io
import json
import sys
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import gaussian_filter

ROOT = Path(__file__).resolve().parents[2]
CACHE = ROOT / "build/world-map"
OUT = ROOT / "content/scenery/world-map.webp"
TERRAIN = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/5/{x}/{y}.png"
LIGHTS = (
    "https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_Black_Marble/default/"
    "2016-01-01/GoogleMapsCompatible_Level8/5/{y}/{x}.png"
)
SHAPES = (
    "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/"
    "ne_50m_{name}.geojson"
)
PX_PER_DEGREE, ORIGIN_X, EQUATOR_Y = 5.07, 1104, 540
WIDTH, HEIGHT, SCALE = 1920, 1080, 2
WORLD, TOP_TILE, END_TILE, TILE = 8192, 6, 26, 256
EARTH_AROUND = 40075016


def cached(name: str, url: str) -> bytes:
    path = CACHE / name
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        with urllib.request.urlopen(url, timeout=60) as reply:
            path.write_bytes(reply.read())
    return path.read_bytes()


def mosaic(kind: str, url: str, read) -> np.ndarray:
    grid = np.zeros(((END_TILE - TOP_TILE) * TILE, WORLD), np.float32)

    def place(at: tuple[int, int]) -> None:
        x, y = at
        data = cached(f"{kind}/{x}_{y}.png", url.format(x=x, y=y))
        rgb = np.asarray(Image.open(io.BytesIO(data)).convert("RGB"), np.float32)
        top, left = (y - TOP_TILE) * TILE, x * TILE
        grid[top : top + TILE, left : left + TILE] = read(rgb)

    tiles = [(x, y) for x in range(32) for y in range(TOP_TILE, END_TILE)]
    with ThreadPoolExecutor(12) as pool:
        list(pool.map(place, tiles))
    return grid


def on_world(ring: list) -> list[tuple[float, float]]:
    at = np.asarray(ring, float)[:, :2]
    lat = np.radians(np.clip(at[:, 1], -84, 84))
    y = (1 - np.log(np.tan(np.pi / 4 + lat / 2)) / np.pi) / 2 * WORLD
    return list(zip((at[:, 0] + 180) / 360 * WORLD, y - TOP_TILE * TILE))


def filled(name: str, largest_only: bool) -> np.ndarray:
    image = Image.new("L", (WORLD, (END_TILE - TOP_TILE) * TILE), 0)
    draw = ImageDraw.Draw(image)
    for feature in json.loads(cached(f"{name}.json", SHAPES.format(name=name)))["features"]:
        if largest_only and feature["properties"].get("scalerank", 9) > 3:
            continue
        shape = feature["geometry"]
        parts = shape["coordinates"]
        for outer, *holes in [parts] if shape["type"] == "Polygon" else parts:
            draw.polygon(on_world(outer), fill=255)
            for hole in holes:
                draw.polygon(on_world(hole), fill=0)
    return np.asarray(image) > 0


def world_x(x: float) -> float:
    return ((x - ORIGIN_X) / PX_PER_DEGREE + 180) / 360 * WORLD


def world_y(y: float) -> float:
    mercator = (EQUATOR_Y - y) / np.degrees(PX_PER_DEGREE)
    return (1 - mercator / np.pi) / 2 * WORLD - TOP_TILE * TILE


def staged(grid: np.ndarray, resample: Image.Resampling) -> np.ndarray:
    wrap = int(-world_x(0)) + 8
    around = Image.fromarray(np.concatenate([grid[:, -wrap:], grid], 1).astype(np.float32))
    box = (world_x(0) + wrap, world_y(0), world_x(WIDTH) + wrap, world_y(HEIGHT))
    size = (WIDTH * SCALE, HEIGHT * SCALE)
    return np.asarray(around.resize(size, resample, box=box), np.float32)


def blur(grid: np.ndarray, sigma: float) -> np.ndarray:
    return gaussian_filter(grid, sigma, mode="nearest", truncate=3)


def moved(grid: np.ndarray, by: int) -> np.ndarray:
    return np.roll(grid, (by, by), (0, 1))


def colour(*rgb: float) -> np.ndarray:
    return np.array(rgb, np.float32)


def tint(amount: np.ndarray, rgb: np.ndarray) -> np.ndarray:
    return amount[..., None].astype(np.float32) * rgb


def picture(height: np.ndarray, lights: np.ndarray, land: np.ndarray) -> np.ndarray:
    rows = (np.arange(HEIGHT * SCALE, dtype=np.float32) + 0.5) / SCALE
    mercator = (EQUATOR_Y - rows) / np.degrees(PX_PER_DEGREE)
    metres = EARTH_AROUND / 360 / (PX_PER_DEGREE * SCALE) / np.cosh(mercator)
    cell = metres[:, None].astype(np.float32)
    up, down = np.maximum(height, 0) * land, np.minimum(height, 0) * (1 - land)

    def lit(grid, steep, compass, above, smooth):
        south, east = np.gradient(blur(grid, smooth))
        south, east = south * steep / cell, east * steep / cell
        a, e = np.radians(compass), np.radians(above)
        toward = np.cos(e) * (south * np.cos(a) - east * np.sin(a)) + np.sin(e)
        return toward / np.sqrt(1 + east * east + south * south)

    relief = 0.8 * lit(up, 24, 315, 34, 0.6) + 0.2 * lit(up, 24, 20, 30, 0.6)
    near = np.clip(0.5 + (up - blur(up, 5)) / 1200, 0, 1)
    far = np.clip(0.5 + (up - blur(up, 20)) / 2600, 0, 1)
    bright = np.clip((relief - 0.12) / 0.62, 0, 1.6) ** 1.9
    bright = bright * (0.45 + 0.48 * near + 0.32 * far)
    bright = bright * (1 + 0.75 * np.clip(up / 3200, 0, 1) ** 0.7)
    floor = np.clip((lit(down, 5, 315, 45, 1) - 0.35) / 0.65, 0, 1.2) ** 1.6
    floor = floor * (1.15 - 0.55 * np.clip(-down / 6000, 0, 1))

    land = land * np.clip((mercator + 1.26) / 0.08, 0, 1)[:, None] ** 2
    soft = blur(land, 0.5)
    shore, shadow = blur(land, 9) * (1 - soft), blur(moved(land, 5), 4) * (1 - soft)
    rim = np.clip(soft - blur(moved(land, 2), 0.8), 0, 1)
    ground = colour(0.040, 0.041, 0.054) + tint(bright, colour(0.215, 0.222, 0.262))
    ground += tint(rim, colour(0.21, 0.218, 0.25))
    sea = colour(0.020, 0.021, 0.034) + tint(floor, colour(0.036, 0.042, 0.064))
    sea = (sea + tint(shore, colour(0.038, 0.046, 0.068))) * (1 - 0.62 * shadow[..., None])
    image = sea * (1 - soft[..., None]) + ground * soft[..., None]

    glow = np.clip(lights / 150, 0, 1)
    image += tint(0.95 * glow**0.8, colour(1.0, 0.66, 0.34))
    image += tint(0.5 * blur(glow, 1.6), colour(1.0, 0.50, 0.20))
    image += tint(0.28 * blur(glow, 7), colour(0.9, 0.30, 0.12))

    y, x = np.mgrid[0 : HEIGHT * SCALE, 0 : WIDTH * SCALE].astype(np.float32) / SCALE
    edge = np.clip((np.hypot((x - 1130) / 1250, (y - 500) / 760) - 0.55) / 0.75, 0, 1)
    image *= 1 - 0.62 * edge[..., None] ** 1.4
    image = np.where(image > 0.7, 0.7 + 0.3 * np.tanh((image - 0.7) / 0.3), image)
    grain = np.random.default_rng(1).normal(0, 0.0035, image.shape[:2])
    return np.clip(image + grain[..., None].astype(np.float32), 0, 1)


def main() -> None:
    height = mosaic(
        "terrain", TERRAIN, lambda c: c[..., 0] * 256 + c[..., 1] + c[..., 2] / 256 - 32768
    )
    lights = mosaic(
        "lights", LIGHTS, lambda c: np.clip(c[..., 0] - 0.55 * c[..., 2] - 6, 0, None)
    )
    land = filled("land", False) & ~filled("lakes", True)
    image = picture(
        staged(height, Image.Resampling.BICUBIC),
        staged(lights, Image.Resampling.BOX),
        np.clip(staged(land, Image.Resampling.BOX), 0, 1),
    )
    out = Path(sys.argv[1]) if len(sys.argv) > 1 else OUT
    full = Image.fromarray((image * 255 + 0.5).astype(np.uint8))
    full.resize((2880, 1620), Image.Resampling.LANCZOS).save(out, quality=88, method=6)
    print(out, out.stat().st_size)


if __name__ == "__main__":
    main()
