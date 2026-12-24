import numpy as np
from scipy.ndimage import gaussian_filter1d, grey_closing, grey_opening, median_filter, uniform_filter1d

import monza_survey_edges as edges
from monza_survey_edges import ALONG, CELL, HALF

REACH = 110.0
VERGE = 2.5
LINE_CELLS = 7
LINE_ALONG = 9
LINE_FLOOR = 10.0
LINE_CEILING = 60.0
INNER_COST = 0.25
SNAP = 2.5
SNAP_FLOOR = 8.0
WALL_MEDIAN = 15
WALL_SIGMA = 2.0
GUIDES = {
    "left": (
        ((560, 10.8), (680, 10.5)),
        (
            (915, 11), (922, 110), (955, 110), (975, 62), (1000, 50), (1050, 36), (1100, 22), (1140, 17), (1200, 15),
            (1300, 15), (1350, 19.5), (1375, 22), (1395, 27), (1410, 31), (1430, 25.5), (1450, 27), (1500, 31.5),
            (1550, 37), (1600, 38.5), (1650, 38), (1700, 35.5), (1750, 31.5), (1800, 25),
        ),
        (
            (2490, 19.5), (2530, 20.5), (2560, 24), (2575, 27), (2590, 40), (2600, 49), (2610, 43.5), (2650, 39),
            (2700, 37), (2740, 36), (2800, 32.5), (2850, 30.5), (2880, 29.5), (2897, 34), (2900, 44.5), (2925, 39),
            (2950, 35), (2975, 27), (3000, 18.5), (3015, 11),
        ),
        ((3290, 8.5), (3600, 8.5)),
        (
            (5100, 10), (5126, 11), (5130, 15), (5140, 22), (5150, 30), (5165, 41), (5178, 51), (5190, 70),
            (5197, 80), (5206, 67), (5215, 55), (5232, 40), (5250, 37), (5300, 25), (5325, 22), (5350, 27),
            (5400, 29), (5440, 19.5), (5485, 18.5), (5492, 28), (5550, 24), (5590, 21), (5600, 29), (5650, 22),
            (5700, 15), (5750, 11),
        ),
    ),
    "right": (
        ((345, 13.7), (350, 16.5), (450, 16.5), (600, 12), (640, 8.5)),
        (
            (2100, 9), (2145, 11), (2158, 72), (2185, 73), (2195, 60), (2238, 59), (2250, 46), (2262, 30),
            (2275, 21), (2290, 15), (2305, 12), (2350, 13), (2400, 8.5),
        ),
        ((3460, 9.5), (3600, 10)),
        (
            (3940, 10), (3952, 12), (3962, 22), (3975, 40), (3984, 51), (4070, 54), (4090, 57), (4110, 50),
            (4125, 38), (4140, 26), (4152, 21), (4220, 21), (4245, 11),
        ),
        ((4800, 9.5), (5400, 9.5), (5560, 10.5), (5700, 13)),
    ),
}


def line_map(strip):
    grey = strip.mean(2)
    bright = grey - grey_opening(grey, size=(LINE_CELLS, 1))
    dark = grey_closing(grey, size=(LINE_CELLS, 1)) - grey
    lines = uniform_filter1d(np.maximum(bright, dark), LINE_ALONG, axis=1, mode="wrap")
    return np.clip(lines - LINE_FLOOR, 0, LINE_CEILING - LINE_FLOOR)


def outward(lines, sign):
    reach = np.arange(0.0, REACH + CELL / 2, CELL)
    rows = np.round((HALF - sign * reach) / CELL).astype(int)
    return reach, lines[rows]


def tracked(reach, band, edge):
    inside = reach[:, None] < (np.abs(edge) + VERGE)[None]
    seen = np.where(inside, 0.0, band)
    emission = seen - INNER_COST * (np.cumsum(seen, 0) - seen)
    emission = np.where(inside, -1e5, emission)
    emission[-1] = np.maximum(emission[-1], 1.0)
    return reach[edges.best_path(emission)]


def guided(columns, guides):
    out = np.full(columns, np.nan)
    where = np.arange(columns) * ALONG
    for guide in guides:
        along, distance = np.array(guide, float).T
        span = (where >= along[0]) & (where <= along[-1])
        out[span] = np.interp(where[span], along, distance)
    return out


def snapped(reach, band, guide):
    out = guide.copy()
    cells = int(SNAP / CELL)
    for column in np.flatnonzero(np.isfinite(guide) & (guide < REACH - SNAP)):
        centre = int(round(guide[column] / CELL))
        window = band[centre - cells : centre + cells + 1, column]
        if len(window) and window.max() > SNAP_FLOOR:
            out[column] = reach[centre - cells + int(np.argmax(window))]
    return out


def wall(lines, edge, sign, side):
    reach, band = outward(lines, sign)
    guide = snapped(reach, band, guided(lines.shape[1], GUIDES[side]))
    free = tracked(reach, band, edge)
    raw = np.where(np.isfinite(guide), guide, free)
    calm = median_filter(raw, WALL_MEDIAN, mode="wrap")
    smooth = gaussian_filter1d(calm, WALL_SIGMA / ALONG, mode="wrap")
    return np.clip(np.maximum(smooth, np.abs(edge) + 1.0), 0.0, REACH)
