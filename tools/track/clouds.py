import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import binary_closing, binary_dilation, binary_erosion, binary_fill_holes, center_of_mass, distance_transform_edt, gaussian_filter, gaussian_filter1d, label, map_coordinates

import sky

HEIGHT_POWER = 0.7
LUMA = np.array([0.2126, 0.7152, 0.0722], np.float32)
COVER_FROM = 0.12
COVER_TO = {"solid": 0.7, "glowing": 0.85, "fine": 1.0}
HAZE_LINE = 4.0
SMEAR = 2.2
SUN_FLARE = 9.0
SUN_BIN = 10.0
SUN_PATCH = (7.0, 13.0)
SUN_HOLE = (2.5, 4.5)
SUN_RING = (13.0, 17.0)
LIT = 93
BRIGHTEST = 1.15
BLUEST = 97
LEAST_BLUE = 0.16
CLOUD_BLUE = -0.1
LEAST_PIXELS = 60
WORKING = 2048
LAYER_WORKING = 4096
BAND = 128
NEAR = 1.3
FAR = 7.7
UNSEEN = 0.7
LARGEST_HOLE = {"solid": 12000, "glowing": 2600}
TRUST = (0.8, 0.98)
FIRM = {"solid": 0.3, "glowing": 0.72}
SLICED = 0.5
CLOSING = {"solid": 9, "glowing": 1}
RIM = 3
LOW = (7.0, 16.0)
SOLID_FROM = {"solid": (12.0, 17.0), "glowing": (5.0, 9.0)}
HAZY = 74.0
GROUPS = (30, 60)
SEED = 11
NECK = 6
DECK_ROWS = 9.0
DECK_COLUMNS = 40.0
DECK_SPREAD = 0.623
QUALITY = {"cover": 62, "deck": 58}


def photo(file):
    data = Path(file).read_bytes()
    offset, width, _ = sky.read_header(data)
    rgbe = np.empty((width // 4, width, 4), np.uint8)
    for y in range(len(rgbe)):
        rgbe[y], offset = sky.scanline(data, offset, width)
    return rgbe


def angles(rows, columns):
    latitudes = (0.5 - (np.arange(rows) + 0.5) / (2 * rows)) * np.pi
    longitudes = ((np.arange(columns) + 0.5) / columns - 0.5) * 2 * np.pi
    return latitudes, longitudes


def reduced(rgbe, columns):
    step = rgbe.shape[1] // columns
    return np.stack([sky.decode(rgbe[y : y + step]).reshape(step, columns, step, 3).mean(axis=(0, 2)) for y in range(0, len(rgbe), step)]).astype(np.float32)


def load(rgbe, columns):
    image = reduced(rgbe, columns)
    latitudes, longitudes = angles(*image.shape[:2])
    luminance = gaussian_filter(np.minimum(image @ LUMA, 2000), 1.5)
    y, x = np.unravel_index(np.argmax(luminance), luminance.shape)
    sun = sky.toward(latitudes[y], longitudes[x])
    return image, latitudes, longitudes, sun, sky.clear_sky(image, latitudes, sun)[0]


def spread(field, rows, columns, inside=slice(None)):
    grid = np.meshgrid(
        (np.arange(rows)[inside] + 0.5) * field.shape[0] / rows - 0.5,
        (np.arange(columns) + 0.5) * field.shape[1] / columns - 0.5,
        indexing="ij",
    )
    return map_coordinates(field, grid, order=1, mode="nearest").astype(np.float32)


def colours(field, rows, columns, inside=slice(None)):
    return np.stack([spread(field[..., c], rows, columns, inside) for c in range(3)], -1)


def ramp(low, high, value):
    t = np.clip((value - low) / (high - low), 0, 1)
    return t * t * (3 - 2 * t)


def dome(layer, latitudes, sun_azimuth, size):
    width, height = size
    rows, columns = layer.shape
    z = ((np.arange(height) + 0.5) / height)[::-1] ** (1 / HEIGHT_POWER)
    latitude = np.arcsin(np.clip(z, 0, 1))
    y = (latitudes[0] - latitude) / (latitudes[0] - latitudes[-1]) * (rows - 1)
    shift = sun_azimuth / (2 * np.pi) * columns
    x = (np.arange(width) + 0.5) / width * columns - 0.5 + shift
    grid = np.meshgrid(y, x, indexing="ij")
    ratio = columns / width
    source = gaussian_filter(layer, 0.35 * ratio, mode=("nearest", "wrap")) if ratio > 1.2 else layer
    return map_coordinates(source, grid, order=1, mode="grid-wrap")


def blueness(rgb):
    return (rgb[..., 2] - rgb[..., 0]) / np.maximum(rgb[..., 2], 1e-6)


def by_sun_angle(values, usable, angle, percentile):
    edges = np.arange(0, 181, SUN_BIN)
    middles = edges[:-1] + SUN_BIN / 2
    levels = np.full(len(middles), np.nan)
    for at, start in enumerate(edges[:-1]):
        inside = usable & (angle >= start) & (angle < start + SUN_BIN)
        if inside.sum() > LEAST_PIXELS:
            levels[at] = np.percentile(values[inside], percentile)
    known = np.isfinite(levels)
    return middles, gaussian_filter1d(np.interp(middles, middles[known], levels[known]), 1.0, mode="nearest")


def covered(image, clear, angle, bluest, kind):
    open_sky = np.maximum(blueness(clear), 0.05)
    blue = blueness(image)
    if bluest is None:
        return ramp(COVER_FROM, COVER_TO[kind], 1 - blue / open_sky)
    open_sky = np.minimum(open_sky, np.maximum(np.interp(angle, *bluest), LEAST_BLUE))
    return ramp(COVER_FROM, COVER_TO[kind], (open_sky - blue) / (open_sky - CLOUD_BLUE))


def own_light(image, clear, cover):
    return np.where(cover > 0.02, (image @ LUMA - (1 - cover) * (clear @ LUMA)) / np.maximum(cover, 0.02), 0)


def cores(cover, kind):
    cloud = cover > FIRM[kind]
    closed = binary_closing(cloud, iterations=CLOSING[kind])
    holes, count = label(binary_fill_holes(closed) & ~closed)
    small = np.bincount(holes.ravel(), minlength=count + 1) < LARGEST_HOLE[kind]
    small[0] = False
    filled = binary_dilation(small[holes], iterations=CLOSING[kind] + 1) & (closed | small[holes])
    if kind == "solid":
        filled |= binary_fill_holes(cloud) & closed
        whole = binary_fill_holes(binary_closing(filled | cloud, iterations=3))
        filled |= cloud | (whole & binary_dilation(filled, iterations=4))
    else:
        filled |= binary_erosion(binary_closing(cloud | small[holes], iterations=2), iterations=RIM)
    return gaussian_filter(filled.astype(np.float32), 1.0, mode=("nearest", "wrap"))


def chosen(cover, share, degrees, angle):
    if share >= 1:
        return np.ones_like(cover)
    seeds, count = label(distance_transform_edt(cover > 0.35) > NECK)
    nearest = distance_transform_edt(seeds == 0, return_distances=False, return_indices=True)
    clouds = seeds[tuple(nearest)]
    field = gaussian_filter(np.random.default_rng(SEED).normal(size=cover.shape), GROUPS, mode=("nearest", "wrap"))
    middles = np.rint(center_of_mass(seeds > 0, seeds, np.arange(1, count + 1))).astype(int)
    kept = np.concatenate([[True], (field[middles[:, 0], middles[:, 1]] > np.quantile(field, 1 - share)) | (angle[middles[:, 0], middles[:, 1]] < HAZY)])
    print("clouds", count, "kept", kept.sum() - 1)
    stays = kept[clouds]
    cloud = cover > 0.3
    pieces, count = label(cloud & stays)
    edge = binary_dilation(cloud & ~stays, iterations=2)
    cut = np.bincount(pieces[edge], minlength=count + 1)
    sliced = cut > SLICED * np.sqrt(np.bincount(pieces.ravel(), minlength=count + 1))
    sliced[0] = False
    lost = binary_dilation(sliced[pieces] & (degrees > LOW[0]), iterations=4)
    room = (stays & ~lost).astype(np.float32)
    close, wide = (gaussian_filter(room, sigma, mode=("nearest", "wrap")) for sigma in (0.8, (3, 34)))
    return wide + (close - wide) * ramp(*LOW, degrees)


def without_sun(cover, shade, angle, kind, level):
    if kind != "fine":
        return cover, shade
    near = 1 - ramp(*SUN_PATCH, angle)
    return np.maximum(cover, 1 - ramp(*SUN_HOLE, angle)), shade * (1 - near) + level * near


def puffs(file, size, share, kind):
    rgbe = photo(file)
    rows, columns = rgbe.shape[:2]
    image, latitudes, longitudes, sun, field = load(rgbe, WORKING)
    clear = colours(field, *image.shape[:2])
    angle = np.degrees(sky.sun_angle(latitudes[:, None], longitudes[None, :], sun))
    high = np.degrees(latitudes)[:, None] > HAZE_LINE * 2
    bluest = by_sun_angle(blueness(image), high, angle, BLUEST) if kind == "glowing" else None
    cover = covered(image, clear, angle, bluest, kind)
    core = np.zeros_like(cover) if kind == "fine" else cores(cover, kind) * ramp(*SOLID_FROM[kind], np.degrees(latitudes)[:, None])
    cover = np.maximum(cover, core)
    own = own_light(image, clear, cover)
    bright = by_sun_angle(own, high & (cover > 0.9), angle, LIT)
    ratio = np.clip(own / np.interp(angle, *bright), 0, BRIGHTEST)
    trust = ramp(*TRUST, cover)
    wrapped = lambda values, sigma: gaussian_filter(values, sigma, mode=("nearest", "wrap"))
    near, far = ((wrapped(ratio * trust, sigma) / np.maximum(wrapped(trust, sigma), 1e-4)) for sigma in (NEAR, FAR))
    filled = np.where(wrapped(trust, NEAR) > 0.02, near, far)
    filled = np.where(wrapped(trust, FAR) > 1e-3, filled, UNSEEN)
    room = chosen(cover, share, np.degrees(latitudes)[:, None], angle)
    ring = (angle > SUN_RING[0]) & (angle < SUN_RING[1]) & (cover > 0.9)
    veiled = float(np.median(ratio[ring])) if ring.any() else UNSEEN
    latitudes, longitudes = angles(rows, columns)
    covers, shades = (np.empty((rows, columns), np.float16) for _ in range(2))
    for y in range(0, rows, BAND):
        inside = slice(y, y + BAND)
        image = sky.decode(rgbe[inside]).astype(np.float32)
        clear = colours(field, rows, columns, inside)
        angle = np.degrees(sky.sun_angle(latitudes[inside, None], longitudes[None, :], sun))
        cover = np.maximum(covered(image, clear, angle, bluest, kind), spread(core, rows, columns, inside))
        trust = ramp(*TRUST, cover)
        ratio = np.clip(own_light(image, clear, cover) / np.interp(angle, *bright), 0, BRIGHTEST)
        around = spread(filled, rows, columns, inside)
        shade = np.maximum(ratio, around) * (1 - trust) + ratio * trust
        cover, shade = without_sun(cover, shade, angle, kind, veiled)
        shades[inside] = np.clip(shade, 0, BRIGHTEST) / BRIGHTEST
        covers[inside] = cover * spread(room, rows, columns, inside) * ramp(SMEAR, HAZE_LINE, np.degrees(latitudes[inside]))[:, None]
    azimuth = np.arctan2(sun[1], sun[0])
    return tuple(dome(layer.astype(np.float32), latitudes, azimuth, size) for layer in (covers, shades))


def streaks(file, size):
    image, latitudes, longitudes, sun, field = load(photo(file), LAYER_WORKING)
    clear = colours(field, *image.shape[:2])
    luminance = np.log(np.maximum(image @ LUMA, 1e-5))
    columns = image.shape[1]
    coarse = gaussian_filter(luminance, (columns / 60, columns / 24), mode=("nearest", "wrap"))
    detail = luminance - coarse
    white = np.clip(1 - blueness(image) / np.maximum(blueness(clear), 0.05), 0, 1)
    angle = np.degrees(sky.sun_angle(latitudes[:, None], longitudes[None, :], sun))
    veil = np.clip(detail * 2.2 + white * 0.55, 0, 1) * ramp(2, SUN_FLARE, angle)
    veil *= ramp(1.5, 6, np.degrees(latitudes)[:, None])
    return dome(veil.astype(np.float32), latitudes, np.arctan2(sun[1], sun[0]), size)


def deck(file, size):
    image, latitudes, _, sun, _ = load(photo(file), LAYER_WORKING)
    luminance = np.log(np.maximum(image @ LUMA, 1e-5))
    rows_per_degree = image.shape[0] / 90
    coarse = gaussian_filter(luminance, (DECK_ROWS * rows_per_degree, DECK_COLUMNS * rows_per_degree), mode=("nearest", "wrap"))
    ratio = luminance - coarse
    fade = ramp(1.0, 4.0, np.degrees(latitudes)[:, None])
    return dome((ratio * fade).astype(np.float32), latitudes, np.arctan2(sun[1], sun[0]), size)


def grey(values):
    return Image.fromarray(np.clip(np.rint(values * 255), 0, 255).astype(np.uint8), "L")


def stacked(top, bottom, target, quality):
    picture = Image.new("L", (top.width, top.height * 2))
    picture.paste(top, (0, 0))
    picture.paste(bottom, (0, top.height))
    picture.save(target, "WEBP", quality=quality, method=6)
    print(target.name, picture.size, target.stat().st_size)


def main():
    kind, out = sys.argv[1], Path(sys.argv[2])
    if kind == "puffs":
        size = (int(sys.argv[4]), int(sys.argv[5]))
        cover, shade = puffs(sys.argv[3], size, float(sys.argv[6]), sys.argv[7])
        print("cover", cover.mean(), "shade", np.percentile(shade[cover > 0.8], [2, 25, 50, 75, 98]))
        stacked(grey(cover), grey(shade), out, QUALITY["cover"])
    else:
        size = (int(sys.argv[5]), int(sys.argv[6]))
        ratio = deck(sys.argv[4], size)
        stacked(grey(streaks(sys.argv[3], size)), grey(ratio / DECK_SPREAD * 0.5 + 0.5), out, QUALITY["deck"])


if __name__ == "__main__":
    main()
