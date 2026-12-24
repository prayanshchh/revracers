import math

import numpy as np
from glove import along, corners, seam_curves
from glove_maps import dash, ribbon_normal, ridge
from harness import CARBON, COLLAR, FACE, HALF, METAL, SLEEVE, SMALL, TETHER, TORSO, WEB
from human import Mesh, smoothstep, unit
from pose import BODY_SIZE, CORE
from relief import Chart, bent, pack, tangents
from scipy.spatial import cKDTree

STITCH = 0.0028
FLAP = 0.019
STRAIGHT_ROWS = 1440
EPAULETTE = (np.array([0.088, 0.632, 0.010]) * BODY_SIZE, np.array([0.182, 0.606, 0.008]) * BODY_SIZE, 0.021)


def rows_of(suit, uv, posed, runtime):
    fine = suit.fine
    half = suit.coarse.subdivide()
    low = Mesh(runtime, half.f)
    smooth = Mesh(runtime, half.f, n=low.normals()).subdivide()
    chart = Chart(HALF, uv)
    gu, gv = np.zeros((len(fine.f), 4, 3)), np.zeros((len(fine.f), 4, 3))
    panel = np.tile(suit.panel, 16)
    for k in np.unique(panel):
        chosen = panel == k
        t, b = tangents(smooth.v, fine.f[chosen], uv[chosen], len(fine.v))
        gu[chosen], gv[chosen] = t[fine.f[chosen]], b[fine.f[chosen]]
    return chart, dict(low=smooth.channels["n"], high=Mesh(posed, fine.f).normals(), t=gu, b=gv)


def stitched(suit, field, p):
    curve, share = seam_curves(suit.fine, field)
    line = along(curve, share, suit.fine.v)
    run = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(line, axis=0), axis=1))])
    dense = np.linspace(0, run[-1], int(run[-1] / 0.0005))
    points = np.stack([np.interp(dense, run, line[:, k]) for k in range(3)], axis=1)
    distance, near = cKDTree(points).query(p)
    return distance, dense[near]


def features(suit, chart):
    p = chart.maps["p"]
    w = suit.fine.channels["w"]

    def share(*bones):
        return w[:, [CORE.index(b) for b in bones]].sum(axis=1)

    arms = share("upper", "upper-twist", "lower", "lower-twist", "wrist")
    armhole, armhole_run = stitched(suit, arms - 0.45, p)
    n = suit.fine.normals()
    side = np.where(arms > 0.5, 1.0, n[:, 2])
    flank, flank_run = stitched(suit, side - 0.02, p)
    along_arm, angle, radius = suit.arm.place(p)
    start, end, wide = EPAULETTE
    way = unit(end - start)
    u = (p - start) @ way
    across = np.cross(way, [0, 1.0, 0])
    x = (p - start) @ unit(across)
    return dict(
        p=p,
        n=unit(chart.maps["rest"]),
        sleeve=chart.maps["sleeve"][:, 0],
        neck=chart.maps["neck"][:, 0],
        armhole=armhole,
        armhole_run=armhole_run,
        flank=flank,
        flank_run=flank_run,
        along=along_arm,
        angle=angle,
        radius=radius,
        strap=u / np.linalg.norm(end - start),
        strap_run=u,
        strap_across=x,
        strap_wide=wide,
    )


def outline(x):
    ends = np.abs(x["strap"] - 0.5) * np.linalg.norm(EPAULETTE[1] - EPAULETTE[0]) - 0.5 * np.linalg.norm(EPAULETTE[1] - EPAULETTE[0])
    sides = np.abs(x["strap_across"]) - x["strap_wide"]
    off = np.where((x["n"][:, 1] > 0.35), 0, 1)
    return np.maximum(ends, sides) + off


def heights(x):
    sleeve = x["sleeve"] > 0.5
    h = np.zeros(len(x["p"]))
    for distance, run in ((x["armhole"], x["armhole_run"]), (x["flank"], x["flank_run"])):
        h -= 0.55 * ridge(distance, 0.0012)
        h += 0.10 * ridge(distance - 0.0040, 0.0020)
        for at in (0.0024, 0.0060):
            h += 0.24 * ridge(distance - at, 0.0005) * dash(run, STITCH, 0.7)
    under = np.abs(np.abs(x["angle"]) - math.pi) * x["radius"] + np.where(sleeve, 0, 1)
    h -= 0.55 * ridge(under, 0.0012)
    for at in (0.0024, 0.0060):
        h += 0.24 * ridge(under - at, 0.0005) * dash(x["along"], STITCH, 0.7)
    gusset = smoothstep(0.034, 0.032, under) * smoothstep(0.150, 0.146, x["along"]) * sleeve
    h += gusset * (0.55 * (0.5 + 0.5 * np.cos(2 * np.pi * x["along"] / 0.0034)) - 0.25)
    h -= 0.35 * ridge(np.abs(under - 0.033) + np.where(x["along"] < 0.148, 0, 1), 0.0007)
    front = (x["n"][:, 2] > 0.2) & (x["neck"] < 0.4) & ~sleeve
    middle = np.abs(x["p"][:, 0]) + np.where(front, 0, 1)
    h += 0.75 * smoothstep(FLAP + 0.0012, FLAP - 0.0004, middle)
    h += 0.24 * ridge(middle - FLAP + 0.0035, 0.0006) * dash(x["p"][:, 1], STITCH, 0.7)
    h -= 0.5 * ridge(middle, 0.0011)
    edge = outline(x)
    h += 0.9 * smoothstep(0.0006, -0.0010, edge)
    for at in (-0.0032, -0.0058):
        h += 0.26 * ridge(edge - at, 0.0006) * dash(x["strap_run"] + x["strap_across"], STITCH, 0.7)
    cross = np.minimum(np.abs(x["strap_across"] - x["strap_run"] + 0.016), np.abs(x["strap_across"] + x["strap_run"] - 0.016))
    h += 0.22 * ridge(cross, 0.0006) * smoothstep(-0.005, -0.007, edge) * smoothstep(0.036, 0.034, x["strap_run"])
    return h, dict(gusset=gusset, epaulette=smoothstep(0.0004, -0.0006, edge), flap=smoothstep(FLAP + 0.0006, FLAP - 0.0006, middle))


def webbing(image):
    x, y, w, h = WEB
    column, row = np.meshgrid(np.arange(w), np.arange(h))
    twill = 0.5 + 0.5 * np.cos(2 * np.pi * (column / 9 + np.abs((row / 7) % 2 - 1) * 0.5))
    edge = ridge(np.minimum(column, w - 1 - column) - 9.0, 5.0)
    n = ribbon_normal(0.16 * twill * (1 - edge) + 0.35 * edge + 0.05 * np.random.default_rng(3).normal(0, 1, (h, w)), 4.0)
    image[y : y + h, x : x + w, :2] = np.round((n[..., :2] * 0.5 + 0.5) * 255)
    image[y : y + h, x : x + w, 2] = 255
    x, y, w, h = CARBON
    image[y : y + h, x : x + w] = (128, 128, 255)
    for x, y, w, h in (METAL, FACE, TETHER, COLLAR):
        image[y : y + h, x : x + w] = (128, 128, 255)
    x, y, w, h = COLLAR
    column, row = np.meshgrid(np.arange(w), np.arange(h))
    seams = sum(ridge(row - at, 0.9) * dash(column, 3.0, 0.7) for at in (6, 40)) * 0.3
    n = ribbon_normal(seams, 1.0)
    image[y : y + h, x : x + w, :2] = np.round((n[..., :2] * 0.5 + 0.5) * 255)


def suit_maps(suit, uv):
    fine = suit.fine
    w = fine.channels["w"]
    spread = corners(corners(uv))
    arms = w[:, [CORE.index(b) for b in ("upper", "upper-twist", "lower", "lower-twist", "wrist")]].sum(axis=1)
    chart, layers = rows_of(suit, spread, suit.posed, suit.runtime)
    panel = np.tile(suit.panel, 16)
    chart.take(fine.f, p=fine.v, posed=suit.posed, rest=fine.normals(), sleeve=arms, neck=w[:, CORE.index("neck")], shade=suit.shade, panel=np.repeat(panel[:, None], 4, axis=1).astype(float)[..., None], **layers)
    x = features(suit, chart)
    h, masks = heights(x)
    size = np.round(chart.maps["panel"][:, 0])
    density = np.select([size == 0, (size == 4) | (size == 5)], [SLEEVE, TORSO], SMALL)[:, None] / 1000
    shade = np.clip(chart.maps["shade"][:, 0], 0, 1)
    first = pack(chart, bent(chart), h, density, shade)
    webbing(first)
    second_chart, layers = rows_of(suit, spread, suit.reached, suit.runtime_reached)
    second_chart.take(fine.f, **layers)
    second = pack(second_chart, bent(second_chart), h, density, shade)
    return first, second[:STRAIGHT_ROWS], chart, x, masks
