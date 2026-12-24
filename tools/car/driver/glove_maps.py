import numpy as np
from glove import BACK_DENSITY, BAND, CUFF, HALF, LINING, PALM_DENSITY, STRIP, TAB, along, corners, facing, seam_curves
from grip import BONES
from human import Mesh, smoothstep, unit
from relief import Chart, bent, pack, tangents
from scipy.spatial import cKDTree

RIB = 0.0027
STITCH = 0.0026
ZIGZAG = 0.0042
CELL = 0.0052


def ridge(distance, wide):
    return np.exp(-((distance / wide) ** 2))


def dash(run, pitch, filled):
    phase = np.abs((run / pitch) % 1 - 0.5) * 2
    return 1 - smoothstep(filled - 0.12, filled + 0.12, phase)


def fields(glove, uv):
    fine, hand = glove.fine, glove.hand
    half = glove.coarse.subdivide()
    low = glove.runtime
    normals = Mesh(low, half.f).normals()
    smooth = Mesh(low, half.f, n=normals).subdivide()
    uv = corners(corners(uv))
    t, b = {}, {}
    chart = Chart(HALF, uv)
    back = np.tile(glove.island == glove.back_island, 16)
    gu, gv = np.zeros((len(fine.f), 4, 3)), np.zeros((len(fine.f), 4, 3))
    for chosen in (back, ~back):
        t, b = tangents(smooth.v, fine.f[chosen], uv[chosen], len(fine.v))
        gu[chosen], gv[chosen] = t[fine.f[chosen]], b[fine.f[chosen]]
    high = Mesh(glove.posed, fine.f).normals()
    w = fine.channels["w"]
    fingers = np.stack([w[:, [BONES.index(f"finger{a}-{k}.L") for k in (1, 2, 3)]].sum(axis=1) for a in range(1, 6)], axis=1)
    rest = fine.normals()
    outward = unit(w @ np.array([hand.outward(b) for b in BONES]))
    chart.take(
        fine.f,
        p=fine.v,
        low=smooth.channels["n"],
        high=high,
        t=gu,
        b=gv,
        rise=(rest * outward).sum(axis=1),
        side=facing(hand, fine, 2) - 0.02,
        fingers=fingers,
        back=np.repeat(back[:, None], 4, axis=1).astype(float)[..., None],
        shade=glove.shade,
        posed=glove.posed,
    )
    return chart


def features(glove, chart):
    hand, fine, m = glove.hand, glove.fine, chart.maps
    p = m["p"]
    curve, share = seam_curves(fine, facing(hand, fine, 2) - 0.02)
    seam = along(curve, share, fine.v)
    run = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(seam, axis=0), axis=1))])
    dense = np.linspace(0, run[-1], int(run[-1] / 0.0004))
    points = np.stack([np.interp(dense, run, seam[:, k]) for k in range(3)], axis=1)
    distance, nearest = cKDTree(points).query(p)
    s = (p - hand.wrist) @ hand.back
    aside = unit(np.cross(hand.back, hand.dorsal))
    up = unit(np.cross(aside, hand.back))
    q = p - hand.wrist
    angle = np.arctan2(q @ aside, q @ up)
    joint = np.full(len(p), 1.0)
    across = np.zeros(len(p))
    finger = m["fingers"].argmax(axis=1) + 1
    for a in range(1, 6):
        chosen = finger == a
        bone, before = f"finger{a}-2.L", f"finger{a}-1.L"
        if a == 1:
            bone, before = "finger1-3.L", "finger1-2.L"
        d = p[chosen] - hand.head[bone]
        ahead, behind = d @ hand.way[bone], d @ hand.way[before]
        joint[chosen] = np.where(ahead + behind > 0, ahead, behind)
        across[chosen] = d @ unit(np.cross(hand.outward(bone), hand.way[bone]))
    knuckle = np.array([hand.head[f"finger{a}-1.L"] for a in range(2, 6)])
    row = unit(knuckle[3] - knuckle[0])
    order = np.argsort(knuckle @ row)
    line = np.interp(p @ row, (knuckle @ row)[order], (knuckle @ hand.ahead)[order])
    behind = p @ hand.ahead - line
    return dict(
        seam=distance,
        run=dense[nearest],
        s=s,
        girth=angle * 0.031,
        angle=angle,
        joint=joint,
        across=across,
        finger=finger,
        held=m["fingers"].max(axis=1),
        knuckle=behind,
        row=(p - knuckle[0]) @ row,
        rise=m["rise"][:, 0],
        side=m["side"][:, 0],
    )


def masks(x):
    top = smoothstep(0.25, 0.45, x["rise"])
    long = x["finger"] > 1
    reach = np.where(x["finger"] == 5, 0.0095, 0.0125)
    knuckle = smoothstep(reach + 0.0003, reach - 0.0003, np.abs(x["joint"])) * (x["held"] > 0.5) * long
    knuckle = knuckle * smoothstep(0.0016, 0.0022, x["seam"]) * (x["side"] > 0)
    centre = x["knuckle"] + 0.0105
    band = smoothstep(0.0056, 0.0050, np.abs(centre)) * (x["side"] > 0) * smoothstep(0.004, 0.005, x["seam"])
    band = band * smoothstep(0.62, 0.5, x["held"])
    palm = smoothstep(0.0006, -0.0006, x["side"] * 0.004)
    return dict(top=top, knuckle=knuckle, band=band, palm=palm, elastic=smoothstep(0.0105, 0.0095, np.abs(x["s"] - BAND)))


def lattice(u, v, cell):
    a = np.stack([u / cell, v / (cell * np.sqrt(3))], axis=1)
    first = np.abs(a - np.round(a))
    b = a + 0.5
    second = np.abs(b - np.round(b))
    scale = np.array([1, np.sqrt(3)])
    return np.minimum(np.linalg.norm(first * scale, axis=1), np.linalg.norm(second * scale, axis=1)) * cell


def heights(glove, x, k):
    seam = x["seam"]
    pucker = 0.5 + 0.5 * np.cos(2 * np.pi * x["run"] / STITCH)
    h = -0.45 * ridge(seam, 0.0011) - 0.16 * pucker * ridge(seam - 0.0012, 0.0011)
    ribs = 0.5 + 0.5 * np.cos(2 * np.pi * x["joint"] / RIB)
    h = h + k["knuckle"] * (0.55 * ribs**0.7 - 0.25)
    reach = np.where(x["finger"] == 5, 0.0095, 0.0125)
    edge = np.abs(np.abs(x["joint"]) - reach) + np.where((x["held"] > 0.5) & (x["finger"] > 1) & (x["side"] > 0), 0, 1)
    h = h - 0.30 * ridge(edge, 0.0005)
    sewn = edge - 0.0
    outside = np.abs(np.abs(x["joint"]) - reach - 0.0016) + np.where(sewn < 1, 0, 1)
    h = h + 0.22 * ridge(outside, 0.00036) * dash(x["across"], STITCH, 0.72)
    centre = np.abs(x["knuckle"] + 0.0105)
    held = (x["side"] > 0) & (x["held"] < 0.56)
    folds = 0.5 + 0.5 * np.cos(2 * np.pi * (x["knuckle"] + 0.0105) / RIB)
    h = h + k["band"] * (0.5 * folds**0.7 - 0.22)
    rim = np.where(held & (seam > 0.004), 0, 1)
    h = h - 0.28 * ridge(np.abs(centre - 0.0053) + rim, 0.0005)
    h = h + 0.22 * ridge(np.abs(centre - 0.0070) + rim, 0.00036) * dash(x["row"], STITCH, 0.72)
    wave = np.abs((x["girth"] / ZIGZAG) % 1 - 0.5) * 4 - 1
    for shift in (-0.0062, 0, 0.0062):
        line = x["s"] - BAND - shift - wave * 0.0014
        h = h + 0.26 * ridge(line, 0.00055)
        h = h - 0.30 * ridge(x["s"] - BAND - shift, 0.0021)
    for at in (0.0060, 0.0084):
        line = CUFF - x["s"] - at
        h = h + 0.22 * ridge(line, 0.00034) * dash(x["girth"], STITCH, 0.72) - 0.12 * ridge(line, 0.0009)
    h = h + 0.35 * smoothstep(0.0098, 0.0090, CUFF - x["s"])
    return h


def silicone(x, chart):
    row, column = np.nonzero(chart.inside)
    cell = CELL * PALM_DENSITY
    dots = smoothstep(cell * 0.40, cell * 0.33, lattice(column.astype(float), row.astype(float), cell))
    return dots * smoothstep(0.003, 0.0045, x["seam"]) * (x["side"] < 0) * smoothstep(-0.004, 0.004, -x["s"])


def strip(shape):
    x, y, w, h = STRIP
    column = np.arange(w)
    row = (np.arange(h) + 0.5) / h
    run = column / w * 0.180
    noise = np.random.default_rng(4).normal(0, 1, (h, w))
    dents = 0.5 + 0.5 * np.cos(2 * np.pi * run / STITCH)
    middle = np.exp(-(((row - 0.23) / 0.05) ** 2)) + np.exp(-(((row - 0.77) / 0.05) ** 2))
    height = 0.12 * noise - 0.22 * middle[:, None] * dents[None]
    return (x, y, w, h), height


def ribbon_normal(height, density):
    rise = np.gradient(height)
    n = unit(np.stack([-rise[1] * density, -rise[0] * density, np.ones_like(height)], axis=-1))
    return n


def glove_maps(glove, uv):
    chart = fields(glove, uv)
    x = features(glove, chart)
    k = masks(x)
    k["silicone"] = silicone(x, chart)
    h = heights(glove, x, k) + 0.30 * k["silicone"]
    density = np.where(chart.maps["back"][:, :1] > 0.5, BACK_DENSITY, PALM_DENSITY) / 1000
    shade = np.clip(chart.maps["shade"][:, 0], 0, 1)
    image = pack(chart, bent(chart), h, density, shade)
    (sx, sy, sw, sh), height = strip(HALF)
    n = ribbon_normal(height, 5.0)
    image[sy : sy + sh, sx : sx + sw] = np.round(np.concatenate([n[..., :2] * 0.5 + 0.5, np.full((sh, sw, 1), 0.92)], axis=-1) * 255)
    lx, ly, lw, lh = LINING
    dark = np.linspace(1, 0.35, lh)[:, None]
    image[ly : ly + lh, lx : lx + lw] = np.stack([np.full((lh, lw), 128), np.full((lh, lw), 128), np.broadcast_to(dark * 255, (lh, lw))], axis=-1)
    tx, ty, tw, th = TAB
    image[ty : ty + th, tx : tx + tw] = (128, 128, 245)
    return image, chart, x, k
