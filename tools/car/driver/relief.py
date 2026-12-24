import numpy as np
from atlas import gradients, scatter
from human import unit
from scipy.ndimage import binary_dilation

PAD = 7


class Chart:
    def __init__(self, size, uv, chosen=None):
        self.size = size
        self.uv = uv
        self.inside = None
        self.maps = {}

    def take(self, faces, **channels):
        names = list(channels)
        values = [c[faces] if len(c) != len(faces) or c.ndim < 3 else c for c in channels.values()]
        values = [v[..., None] if v.ndim == 2 else v for v in values]
        maps, filled = scatter(self.size, self.uv, values)
        self.filled = filled
        self.inside = binary_dilation(filled, iterations=PAD)
        for name, m in zip(names, maps):
            self.maps[name] = m[self.inside]

    def spread(self, values, empty=0.0):
        out = np.full(self.inside.shape + values.shape[1:], empty, dtype=float)
        out[self.inside] = values
        return out


def tangents(posed, faces, uv, count):
    gu, gv, _ = gradients(posed[faces], uv)
    out = []
    for g in (gu, gv):
        total = np.zeros((count, 3))
        np.add.at(total, faces.ravel(), np.repeat(unit(g), 4, axis=0))
        out.append(total)
    return out


def bent(chart):
    n = unit(chart.maps["low"])
    t, b = chart.maps["t"], chart.maps["b"]
    t = unit(t - n * (t * n).sum(axis=1, keepdims=True))
    side = np.cross(n, t)
    b = side * np.sign((side * b).sum(axis=1, keepdims=True))
    high = unit(chart.maps["high"])
    return np.stack([(high * t).sum(axis=1), (high * b).sum(axis=1), np.maximum((high * n).sum(axis=1), 0.2)], axis=1)


def slopes(chart, height, density):
    full = chart.spread(height)
    rise = np.gradient(full)
    return np.stack([rise[1][chart.inside], rise[0][chart.inside]], axis=1) * density


def pack(chart, base, height, density, shade):
    n = base / base[:, 2:]
    n = n[:, :2] - slopes(chart, height, density)
    n = np.concatenate([n, np.ones((len(n), 1))], axis=1)
    n = unit(n)
    out = np.concatenate([n[:, :2] * 0.5 + 0.5, shade[:, None]], axis=1)
    image = chart.spread(out)
    image[~chart.inside] = (0.5, 0.5, 1.0)
    return np.round(np.clip(image, 0, 1) * 255).astype(np.uint8)
