import numpy as np
from scipy.ndimage import binary_closing, binary_opening, gaussian_filter1d, median_filter
from shapely.geometry import Polygon
from shapely.ops import unary_union

from monza_survey_edges import CELL, HALF

VERGE = 0.6
WALL_GAP = 0.5
EVERY = 2
INSIDE_BEND = 0.85
BEND_SIGMA = 6.0
CLEAN = (5, 5)
CLOSE_CELLS = 11
OPEN_CELLS = 7
SEAM = 0.6
SIMPLIFY = 0.4
SMALLEST = {"asphalt": 60.0, "gravel": 80.0}
HOLE = 150.0


def gravel(red, green, blue):
    return (red > 183) & (red < 228) & (red - blue > 10) & (red - blue < 42) & (red - green < 16)


def paved(red, green, blue):
    grey = (red + green + blue) / 3
    dark = (grey > 42) & (grey < 112) & (np.abs(green - blue) < 15) & (red < green + 7)
    green_paint = (green - red > 20) & (blue - red > 18)
    red_paint = (red - green > 70) & (red > 150)
    white_paint = grey > 236
    return dark | green_paint | red_paint | white_paint


def bend_limit(base, count):
    tangent = np.roll(base, -1, 0) - np.roll(base, 1, 0)
    heading = np.unwrap(np.arctan2(tangent[:, 1], tangent[:, 0]))
    step = np.linalg.norm(base[1] - base[0])
    kappa = gaussian_filter1d(np.gradient(heading), BEND_SIGMA / step, mode="wrap") / step
    rows = np.clip(np.round(np.arange(count) * len(base) / count).astype(int), 0, len(base) - 1)
    return kappa[rows]


def side_masks(strip, edge, wall, kappa, sign):
    lateral = sign * np.arange(0.0, HALF - 1.0, CELL)
    rows = np.round((HALF - lateral) / CELL).astype(int)
    band = strip[rows]
    red, green, blue = band[..., 0], band[..., 1], band[..., 2]
    reach = np.abs(lateral)[:, None]
    bend = np.where(sign * kappa > 1e-4, INSIDE_BEND / np.maximum(sign * kappa, 1e-4), HALF)
    open_ground = (reach > np.abs(edge)[None] + VERGE) & (reach < np.minimum(wall, bend)[None] - WALL_GAP)
    out = {}
    for name, rule in (("gravel", gravel), ("asphalt", paved)):
        mask = median_filter(rule(red, green, blue) & open_ground, CLEAN, mode="wrap")
        mask = binary_closing(mask, np.ones((CLOSE_CELLS, 3), bool))
        out[name] = binary_opening(mask, np.ones((OPEN_CELLS, 3), bool)) & open_ground
    out["asphalt"] &= ~out["gravel"]
    return lateral, out


def spans(column):
    on = np.flatnonzero(column)
    if len(on) == 0:
        return []
    breaks = np.flatnonzero(np.diff(on) > 1)
    starts = np.concatenate([[on[0]], on[breaks + 1]])
    ends = np.concatenate([on[breaks], [on[-1]]])
    return list(zip(starts, ends))


def quads(mask, lateral, points):
    out = []
    columns = mask.shape[1]
    for column in range(0, columns, EVERY):
        after = (column + EVERY) % columns
        for start, end in spans(mask[:, column]):
            near, far = lateral[start], lateral[end] + np.sign(lateral[-1]) * CELL
            ring = [points(column, near), points(column, far), points(after, far), points(after, near)]
            shape = Polygon(ring)
            if shape.is_valid and shape.area > 0.01:
                out.append(shape)
    return out


def rings(shapes, smallest):
    if not shapes:
        return []
    merged = unary_union(shapes).buffer(SEAM).buffer(-SEAM).simplify(SIMPLIFY)
    parts = list(merged.geoms) if hasattr(merged, "geoms") else [merged]
    out = []
    for part in sorted(parts, key=lambda shape: -shape.area):
        if part.area < smallest:
            continue
        kept = [hole for hole in part.interiors if Polygon(hole).area > HOLE]
        out.append(Polygon(part.exterior, kept))
    return out


def areas(strip, base, normal, left, right, wall_left, wall_right, shift):
    columns = strip.shape[1]
    rows = np.clip(np.round(np.arange(columns) * len(base) / columns).astype(int), 0, len(base) - 1)
    kappa = bend_limit(base, columns)

    def points(column, lateral):
        return tuple(base[rows[column]] + normal[rows[column]] * (lateral - shift[column]))

    found = {"asphalt": [], "gravel": []}
    for sign, edge, wall in ((1, left, wall_left), (-1, right, wall_right)):
        lateral, masks = side_masks(strip, edge, wall, kappa, sign)
        for name, mask in masks.items():
            found[name] += quads(mask, lateral, points)
    return {name: rings(shapes, SMALLEST[name]) for name, shapes in found.items()}


def flat(shape):
    return [round(float(value), 2) for x, y in list(shape.exterior.coords)[:-1] for value in (x, -y)]
