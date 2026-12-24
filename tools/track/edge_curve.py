import numpy as np


def dense_edges(edges, owns, factor):
    p0, p1, p2, p3 = (np.roll(edges, -k, 0)[:, None] for k in (-1, 0, 1, 2))
    t = (np.arange(factor) / factor)[None, :, None]
    straight = p1 + (p2 - p1) * t
    curved = 0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t**2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t**3)
    both = (owns & np.roll(owns, -1, 0))[:, None]
    return np.where(both, curved, straight).reshape(-1, edges.shape[1])
