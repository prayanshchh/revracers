import numpy as np
from scipy.ndimage import binary_dilation, label

LATERAL_STEP = 0.3
SPECK_AREA = 20.0
SPECK_GAP = 3
SPECK_BORDER = 2
SPECK_FADE = 4


def _spread(mask, reach):
    padded = np.pad(mask, ((reach, reach), (0, 0)), mode="wrap")
    return binary_dilation(padded, np.ones((2 * reach + 1,) * 2, bool))[reach:-reach]


def _groups(mask):
    found, count = label(mask, np.ones((3, 3), bool))
    parent = np.arange(count + 1)

    def root(k):
        while parent[k] != k:
            k = parent[k]
        return k

    for column in np.flatnonzero(found[0]):
        for other in found[-1, max(0, column - 1) : column + 2]:
            if other:
                parent[root(found[0, column])] = root(other)
    return np.array([root(k) for k in range(count + 1)])[found], count + 1


def lonely(ground, other_ground, painted, row_metres):
    company = _spread(painted | other_ground, SPECK_GAP)
    company[:, :SPECK_BORDER] = True
    company[:, -SPECK_BORDER:] = True
    groups, count = _groups(ground)
    area = np.bincount(groups.ravel(), minlength=count) * row_metres * LATERAL_STEP
    joined = np.bincount(groups[company], minlength=count) > 0
    small = (area <= SPECK_AREA) & ~joined
    small[0] = False
    return small[groups]


def clear_specks(paint, ground, designs, row_metres):
    painted = (paint > 0.5).any(-1) | (designs[..., [0, 2]] > 0.5).any(-1) | (ground[..., 3] > 0.5)
    solid = ground[..., :2] > 0.5
    out = ground.copy()
    for channel in (0, 1):
        speck = lonely(solid[..., channel], solid[..., 1 - channel], painted, row_metres)
        fade = _spread(speck, SPECK_FADE) & ~_spread(solid[..., channel] & ~speck, SPECK_FADE)
        out[..., channel][speck | fade] = 0
    return out
