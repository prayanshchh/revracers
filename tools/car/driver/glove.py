import numpy as np
from atlas import lay
from cloth import settle
from grip import BONES, Hand, fit, wheel_distance
from human import Mesh, blend, smoothstep, unit
from pose import Body
from scipy.ndimage import gaussian_filter1d

CUFF = 0.080
SLACK = 1.03
GATHER = 0.30
BAND = 0.014
ROUNDS = 600


def harmonics(d):
    x, y, z = d.T
    return np.stack(
        [
            np.ones_like(x),
            x,
            y,
            z,
            x * y,
            y * z,
            z * x,
            x * x - y * y,
            3 * z * z - 1,
            z * (5 * z * z - 3),
            x * (5 * z * z - 1),
            y * (5 * z * z - 1),
            x * y * z,
            z * (x * x - y * y),
        ],
        axis=1,
    )


def round_tips(mesh, hand):
    w = mesh.channels["w"]
    for a in range(1, 6):
        bone = f"finger{a}-3.L"
        head = hand.head[bone]
        span = np.linalg.norm(hand.tail[bone] - head)
        way = hand.way[bone]
        last = w[:, BONES.index(bone)]
        t = (mesh.v - head) @ way / span
        near = np.where((last + w[:, BONES.index(f"finger{a}-2.L")] > 0.6) & (t > -0.55))[0]
        centre = mesh.v[(last > 0.6) & (t > 0.1) & (t < 0.8)].mean(axis=0)
        centre = centre + way * span * (0.42 - (centre - head) @ way / span)
        aside = unit(np.cross(way, hand.dorsal))
        basis = np.stack([aside, np.cross(way, aside), way], axis=1)
        q = mesh.v[near] - centre
        r = np.linalg.norm(q, axis=1)
        table = harmonics(q / r[:, None] @ basis)
        hold = np.diag([0.0] * 4 + [0.2] * 5 + [1.0] * 5)
        trust = np.ones(len(near))
        for turn in range(16):
            rows = np.concatenate([table * trust[:, None], hold])
            shape = np.linalg.lstsq(rows, np.concatenate([r * trust, np.zeros(14)]), rcond=None)[0]
            miss = r - table @ shape
            trust = 1 / (1 + (miss / max(0.0012, 0.006 * 0.8**turn)) ** 2)
        share = smoothstep(0.05, 0.45, t[near])[:, None]
        mesh.v[near] += q / r[:, None] * (table @ shape - r)[:, None] * share
        moving = np.zeros(len(mesh.v))
        moving[near] = share[:, 0]
        for _ in range(160):
            mesh.v = mesh.smooth(mesh.v, 0.5, 1, weight=moving)
            q = mesh.v[near] - centre
            r = np.linalg.norm(q, axis=1, keepdims=True)
            mesh.v[near] += q / r * ((harmonics(q / r @ basis) @ shape)[:, None] - r) * share


def rest_glove(hand):
    s = (hand.v - hand.wrist) @ hand.back
    mesh = Mesh(hand.v.copy(), hand.f, w=hand.weights).cut((hand.reach > 0.6) & (s < CUFF + 0.004))
    unique, inverse, _, _ = mesh.edges()
    rim = np.unique(unique[np.bincount(inverse, minlength=len(unique)) == 1])
    s = (mesh.v - hand.wrist) @ hand.back
    mesh.v[rim] += np.outer(CUFF - s[rim], hand.back)
    round_tips(mesh, hand)
    return mesh


def along_arm(hand, v):
    return (v - hand.wrist) @ hand.back


def outward_field(hand, mesh):
    table = np.array([hand.outward(b) for b in BONES])
    arm = smoothstep(-0.01, 0.02, along_arm(hand, mesh.v))[:, None]
    side = unit(hand.dorsal - hand.back * (hand.dorsal @ hand.back))
    return unit(mesh.channels["w"] @ table * (1 - arm) + side * arm)


def facing(hand, mesh, rounds):
    s = (mesh.normals() * outward_field(hand, mesh)).sum(axis=1)
    return mesh.smooth(s, 0.3, rounds)


class Glove:
    def __init__(self, unwrap):
        self.hand = hand = Hand()
        self.joints, self.place, self.turn = fit(hand)
        self.driver = Body(self.place, self.turn, hand)
        self.coarse = rest_glove(hand)
        up = facing(hand, self.coarse, 2)[self.coarse.f].mean(axis=1) > 0.02
        self.uv, self.island = unwrap("glove", v=self.coarse.v, f=self.coarse.f, panel=up)
        self.back_island = np.bincount(self.island[up]).argmax()
        self.fine = self.coarse.subdivide().subdivide()
        self.frames = hand.frames(self.joints, self.place, self.turn, self.driver.forearm)
        self.body, self.start, self.rest = self.layers()
        self.posed = self.drape()
        half = self.coarse.subdivide()
        self.runtime = Mesh(self.posed, self.fine.f).smooth(self.posed, 0.5, 2)[: len(half.v)]

    def pose(self, v, w):
        return blend(v, w, *self.frames)

    def layers(self):
        hand, mesh = self.hand, self.fine
        n = mesh.normals()
        s = along_arm(hand, mesh.v)
        sleeve = smoothstep(0.018, 0.045, s)
        tip = sum(mesh.channels["w"][:, BONES.index(f"finger{a}-3.L")] for a in range(1, 6))
        skin = mesh.smooth(mesh.v, 0.5, 6, weight=smoothstep(0.3, 0.8, tip))
        body = skin + n * (0.0045 * sleeve)[:, None]
        wrist = np.exp(-(((s - 0.012) / 0.016) ** 2))
        lift = 0.0013 + 0.0009 * (mesh.channels["w"][:, 0] + mesh.channels["w"][:, -1]) + 0.0030 * wrist + 0.0050 * sleeve + 0.0035 * smoothstep(0.05, 0.08, s)
        rest = mesh.smooth(skin, 0.5, 4) + n * lift[:, None]
        w = mesh.channels["w"]
        return self.pose(body, w), self.pose(rest, w), rest

    def drape(self):
        mesh = self.fine
        s = along_arm(self.hand, mesh.v)
        band = np.exp(-(((s - BAND) / 0.0065) ** 2))

        def clear(p, room=0.0004, step=1e-4):
            d = wheel_distance(p)
            hit = np.where(d < room)[0]
            out = np.zeros_like(p)
            if len(hit):
                slope = np.stack([(wheel_distance(p[hit] + step * e) - d[hit]) / step for e in np.eye(3)], axis=1)
                out[hit] = unit(slope) * (room - d[hit])[:, None] * 0.5
            return out

        return settle(
            self.start,
            mesh.f,
            self.rest,
            self.body,
            Mesh(self.body, mesh.f).normals(),
            (s > CUFF - 0.0003).astype(float),
            0.0009,
            rounds=ROUNDS,
            scale=SLACK - GATHER * band,
            push=1.0,
            shear=0.4,
            bend=0.5,
            obstacle=clear,
            apart=0.0011,
        )


def seam_curves(mesh, field):
    unique, inverse, real, _ = mesh.edges()
    a, b = field[unique[:, 0]], field[unique[:, 1]]
    cut = (a > 0) != (b > 0)
    share = np.where(cut, a / np.where(cut, a - b, 1), 0)
    around = inverse.reshape(-1, 4)
    links = {}
    for face in around[cut[around].sum(axis=1) == 2]:
        p, q = [e for e in face.tolist() if cut[e]][:2]
        links.setdefault(p, []).append(q)
        links.setdefault(q, []).append(p)
    seen = set()
    curves = []
    starts = [e for e in links if len(links[e]) == 1] + list(links)
    for first in starts:
        if first in seen:
            continue
        chain = [first]
        seen.add(first)
        while True:
            following = [e for e in links[chain[-1]] if e not in seen]
            if not following:
                break
            chain.append(following[0])
            seen.add(following[0])
        curves.append(np.array(chain))
    longest = max(curves, key=len)
    return unique[longest], share[longest]


def along(curve, share, channel):
    shape = (-1,) + (1,) * (channel.ndim - 1)
    t = share.reshape(shape)
    return channel[curve[:, 0]] * (1 - t) + channel[curve[:, 1]] * t


def corners(uv):
    ahead = np.roll(uv, -1, axis=1)
    mid = (uv + ahead) / 2
    middle = np.repeat(uv.mean(axis=1, keepdims=True), 4, axis=1)
    parts = np.stack([uv, mid, middle, np.roll(mid, 1, axis=1)], axis=2)
    return np.concatenate([parts[:, k] for k in range(4)])


HALF = (1152, 2048)
BACK_DENSITY = 4800
PALM_DENSITY = 3000
PALM_AT = (8, 1440)
STRIP = (8, 2014, 1136, 26)
LINING = (880, 1470, 250, 120)
TAB = (880, 1620, 250, 330)
FLANGE_STEP = 0.0030
FLANGE_TALL = 0.0015
FLANGE_WIDE = 0.00055
STRIP_SPAN = 0.180
HEM_IN = 0.016


def nearest_corner(uv, solid, chosen, p):
    q = solid[chosen].reshape(-1, 3)
    return uv[chosen].reshape(-1, 2)[np.argmin(np.linalg.norm(q - p, axis=1))]


def panels(glove):
    hand = glove.hand
    back = glove.island == glove.back_island
    solid = glove.coarse.v[glove.coarse.f]

    def rise(chosen, side):
        lift = hand.dorsal * side
        tip = nearest_corner(glove.uv, solid, chosen, hand.head["finger3-2.L"] + lift * 0.01)
        return tip - nearest_corner(glove.uv, solid, chosen, hand.wrist + lift * 0.02)

    uv, _ = lay(glove.uv, back, solid, BACK_DENSITY, rise(back, 1), (4, 6))
    palm = rise(~back, -1)
    uv, _ = lay(uv, ~back, solid, PALM_DENSITY, (-palm[1], palm[0]), PALM_AT)
    return uv, back


def strip_uv(length, across):
    turn = np.abs(((length / STRIP_SPAN) % 2) - 1)
    x, y, w, h = STRIP
    return np.stack([x + turn * w, np.full_like(turn, y + 3 + across * (h - 6))], axis=-1)


def rough(count, seed, spread):
    noise = np.random.default_rng(seed).normal(0, 1, count)
    return gaussian_filter1d(noise, spread, mode="nearest")


def flange(glove, field):
    curve, share = seam_curves(glove.fine, field)
    points = along(curve, share, glove.posed)
    length = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(points, axis=0), axis=1))])
    at = np.linspace(0, length[-1], int(length[-1] / FLANGE_STEP))

    def sample(channel):
        return np.stack([np.interp(at, length, channel[:, k]) for k in range(channel.shape[1])], axis=1)

    normals = Mesh(glove.posed, glove.fine.f).normals()
    p = gaussian_filter1d(sample(points), 0.7, axis=0, mode="nearest")
    out = unit(gaussian_filter1d(sample(along(curve, share, normals)), 1.2, axis=0, mode="nearest"))
    way = unit(np.gradient(p, axis=0))
    aside = unit(np.cross(out, way))
    weights = sample(along(curve, share, glove.fine.channels["w"]))
    ends = np.minimum(smoothstep(0, 0.004, at), smoothstep(0, 0.004, at[-1] - at))
    tall = FLANGE_TALL * (1 + 0.16 * rough(len(at), 5, 0.6)) * (0.2 + 0.8 * ends)
    lean = 0.0003 * rough(len(at), 9, 2.0)
    profile = ((-1.7, -0.7, 0.1), (-0.8, 1.0, 0.36), (0.8, 1.0, 0.64), (1.7, -0.7, 0.9))
    v = []
    for side, rise, _ in profile:
        shift = side * FLANGE_WIDE + (lean if rise > 0 else 0)
        v.append(p + aside * np.broadcast_to(shift, len(at))[:, None] + out * (rise * tall)[:, None])
    n = [unit(aside * a + out * b) for a, b in ((-1, 0.25), (-0.6, 0.8), (0.6, 0.8), (1, 0.25))]
    uv = [strip_uv(at, across) for _, _, across in profile]
    m = len(at)
    k = np.arange(m - 1)
    faces = np.concatenate([np.stack([k + m * q, k + 1 + m * q, k + 1 + m * (q + 1), k + m * (q + 1)], axis=1) for q in range(3)])
    return dict(v=np.concatenate(v), n=np.concatenate(n), uv=np.concatenate(uv), w=np.tile(weights, (4, 1)), f=faces), points


def hem(glove, mesh, v, normals):
    unique, inverse, _, _ = mesh.edges()
    edge = unique[np.bincount(inverse, minlength=len(unique)) == 1]
    near = {}
    for a, b in edge.tolist():
        near.setdefault(a, []).append(b)
        near.setdefault(b, []).append(a)
    ring = [int(edge[0, 0]), near[int(edge[0, 0])][0]]
    while len(ring) < len(near):
        ring.append(next(n for n in near[ring[-1]] if n != ring[-2]))
    ring = np.array(ring)
    turn = glove.driver.forearm
    back = turn @ glove.hand.back
    p = v[ring]
    centre = p.mean(axis=0)
    out = p - centre
    out = unit(out - np.outer(out @ back, back))
    if np.cross(p[1] - p[0], out[0]) @ back < 0:
        ring, p, out = ring[::-1], p[::-1], out[::-1]
    count = len(ring)
    rows = [
        (p + out * 0.0005 + back * 0.0002, out),
        (p + out * 0.0004 + back * 0.0012, unit(out + back)),
        (p - out * 0.0004 + back * 0.0015, np.tile(back, (count, 1))),
        (p - out * 0.0010 + back * 0.0008, unit(back - out)),
        (p - out * 0.0052 - back * HEM_IN, -out),
    ]
    x, y, w, h = LINING
    t = np.abs(np.linspace(-1, 1, count))
    uv = [np.stack([x + 6 + t * (w - 12), np.full(count, y + 6 + (h - 12) * q / 4)], axis=1) for q in range(5)]
    k = np.arange(count)
    j = (k + 1) % count
    faces = np.concatenate([np.stack([k + count * q, k + count * (q + 1), j + count * (q + 1), j + count * q], axis=1) for q in range(4)])
    weights = np.zeros((count, len(BONES)))
    weights[:, BONES.index("forearm")] = 1
    return dict(v=np.concatenate([r[0] for r in rows]), n=np.concatenate([r[1] for r in rows]), uv=np.concatenate(uv), w=np.tile(weights, (5, 1)), f=faces)


def tab(glove, ring):
    arm = glove.driver.forearm
    back = arm @ glove.hand.back
    inner = unit(arm @ (unit(np.cross(glove.hand.dorsal, glove.hand.ahead)) * 0.8 - glove.hand.dorsal))
    centre = ring.mean(axis=0)
    spoke = ring - centre
    at = ring[np.argmax(spoke @ inner)]
    out = unit((at - centre) - back * ((at - centre) @ back))
    side = np.cross(back, out)
    path = [(-0.0120, 0.0009), (-0.0060, 0.0012), (0.0010, 0.0014), (0.0090, 0.0030), (0.0140, 0.0026), (0.0152, 0.0008), (0.0130, -0.0006), (0.0050, -0.0012), (-0.0060, -0.0030)]
    p = np.array([at + back * a + out * b for a, b in path])
    way = unit(np.gradient(p, axis=0))
    n = np.cross(side, way)
    n *= np.sign((n[0] @ out))
    x, y, w, h = TAB
    run = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))])
    v, m, uv = [], [], []
    for face in (1, -1):
        for s in (-1, 1):
            v.append(p + side * s * 0.0055 + n * face * 0.0004)
            m.append(n * face)
            uv.append(np.stack([x + 6 + run * 6000, np.full(len(p), y + 34 + s * 26)], axis=1))
    count = len(p)
    k = np.arange(count - 1)
    faces = np.concatenate([np.stack([k, k + 1, k + 1 + count, k + count], axis=1), np.stack([k + 2 * count, k + 3 * count, k + 1 + 3 * count, k + 1 + 2 * count], axis=1)])
    a, b, c = (v[0][0], v[0][1], v[1][1])
    if np.cross(b - a, c - a) @ n[0] < 0:
        faces = faces[:, ::-1]
    weights = np.zeros((count * 4, len(BONES)))
    weights[:, BONES.index("forearm")] = 1
    return dict(v=np.concatenate(v), n=np.concatenate(m), uv=np.concatenate(uv), w=weights, f=faces)
