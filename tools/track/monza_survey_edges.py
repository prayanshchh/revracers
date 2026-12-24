import numpy as np
from scipy.ndimage import gaussian_filter1d, median_filter

ALONG = 0.5
HALF = 130.0
CELL = 0.2
LINE_WIDEST = 6
LINE_ALONG = 7
COLOURED = 45.0
COLOURED_WEIGHT = 0.3
NOISE = 14.0
SEARCH = (1.5, 16.0)
STEP_COST = 3.0
STEPS = 2
INNER_COST = 0.6
LINE_HALF = 0.1
EDGE_MEDIAN = 7
EDGE_SIGMA = 2.0


def stations(count, length):
    columns = int(round(length / ALONG))
    return np.clip(np.round(np.arange(columns) * count / columns).astype(int), 0, count - 1)


def laterals():
    return np.arange(HALF, -HALF - CELL / 2, -CELL)


def ribbon(imagery, base, normal, length, shift=(0.0, 0.0)):
    rows = stations(len(base), length)
    lateral = laterals()
    out = np.zeros((len(lateral), len(rows), 3), np.float32)
    for start in range(0, len(rows), 400):
        chunk = rows[start : start + 400]
        points = base[chunk][None] + normal[chunk][None] * lateral[:, None, None] + np.asarray(shift)
        out[:, start : start + 400] = imagery(points)
    return out


def row_of(lateral):
    return int(round((HALF - lateral) / CELL))


def windows(columns, side, overrides):
    near = np.full(columns, SEARCH[0])
    far = np.full(columns, SEARCH[1])
    for which, start, end, low, high in overrides:
        if which == side:
            near[int(start / ALONG) : int(end / ALONG)] = low
            far[int(start / ALONG) : int(end / ALONG)] = high
    return near, far


def line_score(grey, colour):
    reach_cells = len(grey)
    lowest = np.stack([grey[max(0, k - LINE_WIDEST) : k + 1].min(0) for k in range(reach_cells)])
    top = grey - lowest
    top = np.where(colour < COLOURED, top, top * COLOURED_WEIGHT)
    return np.clip(median_filter(top, size=(1, LINE_ALONG), mode="wrap") - NOISE, 0, None)


def band(strip, sign, near, far):
    reach = np.arange(0.0, SEARCH[1] + 8.0 + CELL / 2, CELL)
    rows = np.array([row_of(sign * value) for value in reach])
    side = strip[rows]
    raw = line_score(side.mean(2), side.max(2) - side.min(2))
    cumulative = np.cumsum(raw, 0) - raw
    out = raw - INNER_COST * cumulative
    outside = (reach[:, None] < near[None]) | (reach[:, None] > far[None])
    return reach, np.where(outside, -1e6, out), raw


def moved(cost, move):
    out = np.full(len(cost), -1e12)
    if move > 0:
        out[move:] = cost[:-move]
    elif move < 0:
        out[:move] = cost[-move:]
    else:
        out = cost
    return out - STEP_COST * abs(move)


def best_path(emission):
    count, columns = emission.shape
    back = np.zeros((count, columns), np.int8)
    moves = [0] + [step * way for step in range(1, STEPS + 1) for way in (1, -1)]

    def sweep(cost):
        for column in range(columns):
            stacked = np.stack([moved(cost, move) for move in moves])
            choice = np.argmax(stacked, 0)
            back[:, column] = np.array(moves, np.int8)[choice]
            cost = stacked[choice, np.arange(count)] + np.maximum(emission[:, column], -1e5)
        return cost

    cost = sweep(np.zeros(count))
    cost = sweep(cost - cost.max())
    path = np.zeros(columns, int)
    row = int(np.argmax(cost))
    for column in range(columns - 1, -1, -1):
        path[column] = row
        row -= int(back[row, column])
    return path


def refined(reach, raw, path):
    columns = np.arange(len(path))
    inner = raw[np.clip(path - 1, 0, len(reach) - 1), columns]
    here = raw[path, columns]
    outer = raw[np.clip(path + 1, 0, len(reach) - 1), columns]
    bend = inner - 2 * here + outer
    shift = np.where(bend < -1e-6, 0.5 * (inner - outer) / np.where(bend < -1e-6, bend, 1.0), 0.0)
    return reach[path] + np.clip(shift, -0.5, 0.5) * CELL, here


def edge(strip, sign, overrides, side):
    near, far = windows(strip.shape[1], side, overrides)
    reach, emission, raw = band(strip, sign, near, far)
    path = best_path(emission)
    offset, strength = refined(reach, raw, path)
    return sign * (offset + LINE_HALF), median_filter(strength, 9, mode="wrap")


def bridged(values, trust, hidden):
    columns = len(values)
    good = (trust > 0.5) & ~hidden
    index = np.arange(columns)
    known = index[good]
    filled = np.interp(index, known, values[good], period=columns)
    return np.where(good, values, filled), np.where(good, trust, np.minimum(trust, 0.3))


def smoothed(values):
    return gaussian_filter1d(median_filter(values, EDGE_MEDIAN, mode="wrap"), EDGE_SIGMA / ALONG, mode="wrap")


def hidden_columns(columns, spans):
    out = np.zeros(columns, bool)
    for start, end in spans:
        out[int(start / ALONG) : int(end / ALONG)] = True
    return out
