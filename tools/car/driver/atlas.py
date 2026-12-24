import numpy as np
from human import unit
from scipy.ndimage import distance_transform_edt


def area(p):
    n = np.cross(p[:, 2] - p[:, 0], p[:, 3] - p[:, 1])
    return np.abs(n if n.ndim == 1 else np.linalg.norm(n, axis=1)) / 2


def flat_area(uv):
    a, b = uv[:, 2] - uv[:, 0], uv[:, 3] - uv[:, 1]
    return np.abs(a[:, 0] * b[:, 1] - a[:, 1] * b[:, 0]) / 2


def lay(uv, chosen, solid, density, up, corner):
    part = uv[chosen]
    scale = density * np.sqrt(area(solid[chosen]).sum() / flat_area(part).sum())
    along = unit(np.asarray(up, float))
    basis = np.stack([[along[1], -along[0]], -along], axis=1)
    moved = part @ basis * scale
    low = moved.reshape(-1, 2).min(axis=0)
    out = uv.copy()
    out[chosen] = moved - low + np.asarray(corner, float)
    high = out[chosen].reshape(-1, 2).max(axis=0)
    return out, high


def gradients(p, uv):
    du, dv = p[:, 2] - p[:, 0], p[:, 3] - p[:, 1]
    a, b = uv[:, 2] - uv[:, 0], uv[:, 3] - uv[:, 1]
    n = unit(np.cross(du, dv))
    det = a[:, 0] * b[:, 1] - a[:, 1] * b[:, 0]
    first = np.cross(dv, n)
    second = np.cross(n, du)
    scale = np.einsum("ij,ij->i", first, du)
    gu = (first * a[:, :1] + second * b[:, :1]) / scale[:, None]
    gv = (first * a[:, 1:] + second * b[:, 1:]) / scale[:, None]
    return gu, gv, det


def scatter(size, uv, channels, chunk=1600000):
    width, height = size
    total = [np.zeros((width * height, c.shape[-1])) for c in channels]
    count = np.zeros(width * height)
    longest = np.linalg.norm(np.roll(uv, -1, axis=1) - uv, axis=-1).max(axis=1)
    level = np.clip(np.ceil(np.log2(np.maximum(longest * 2.6, 1))), 3, 8).astype(int)
    for steps in 2 ** np.unique(level):
        chosen = np.nonzero(2**level == steps)[0]
        t = (np.arange(steps) + 0.5) / steps
        s, r = np.meshgrid(t, t)
        share = np.stack([(1 - s) * (1 - r), s * (1 - r), s * r, (1 - s) * r], axis=-1).reshape(-1, 4)
        for part in np.array_split(chosen, len(chosen) * steps * steps // chunk + 1):
            at = np.einsum("sk,fkc->fsc", share, uv[part]).reshape(-1, 2)
            column, row = np.floor(at).astype(int).T
            keep = (column >= 0) & (row >= 0) & (column < width) & (row < height)
            cell = (row * width + column)[keep]
            count += np.bincount(cell, minlength=width * height)
            for k, c in enumerate(channels):
                values = np.einsum("sk,fkc->fsc", share, c[part]).reshape(-1, c.shape[-1])[keep]
                for q in range(values.shape[1]):
                    total[k][:, q] += np.bincount(cell, values[:, q], width * height)
    filled = count > 0
    _, (row, column) = distance_transform_edt(~filled.reshape(height, width), return_indices=True)
    nearest = (row * width + column).ravel()
    out = [(sums[nearest] / count[nearest][:, None]).reshape(height, width, -1) for sums in total]
    return out, filled.reshape(height, width)
