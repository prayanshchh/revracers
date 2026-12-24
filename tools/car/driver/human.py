from pathlib import Path

import numpy as np

SOURCE = Path(__file__).resolve().parent / "human.npz"


def unit(v):
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-12)


def smoothstep(low, high, x):
    t = np.clip((x - low) / (high - low), 0, 1)
    return t * t * (3 - 2 * t)


def axis_angle(axis, angle):
    x, y, z = unit(np.asarray(axis, float))
    c, s = np.cos(angle), np.sin(angle)
    k = 1 - c
    return np.array(
        [
            [c + x * x * k, x * y * k - z * s, x * z * k + y * s],
            [y * x * k + z * s, c + y * y * k, y * z * k - x * s],
            [z * x * k - y * s, z * y * k + x * s, c + z * z * k],
        ]
    )


def frame(forward, up):
    z = unit(np.asarray(forward, float))
    x = unit(np.cross(up, z))
    return np.stack([x, np.cross(z, x), z], axis=1)


def quaternion(m):
    k = np.array(
        [
            [m[0, 0] - m[1, 1] - m[2, 2], 0, 0, 0],
            [m[0, 1] + m[1, 0], m[1, 1] - m[0, 0] - m[2, 2], 0, 0],
            [m[0, 2] + m[2, 0], m[1, 2] + m[2, 1], m[2, 2] - m[0, 0] - m[1, 1], 0],
            [m[2, 1] - m[1, 2], m[0, 2] - m[2, 0], m[1, 0] - m[0, 1], m[0, 0] + m[1, 1] + m[2, 2]],
        ]
    )
    values, vectors = np.linalg.eigh(k)
    q = vectors[:, np.argmax(values)]
    return q if q[3] >= 0 else -q


class Human:
    def __init__(self):
        data = np.load(SOURCE)
        self.v = data["v"].astype(float)
        self.f = data["f"]
        self.w = data["w"].astype(float)
        self.names = [str(n) for n in data["bones"]]
        self.head = {n: data["head"][i] for i, n in enumerate(self.names)}
        self.tail = {n: data["tail"][i] for i, n in enumerate(self.names)}

    def weight(self, *bones):
        return self.w[:, [self.names.index(b) for b in bones]].sum(axis=1)


class Mesh:
    def __init__(self, v, f, **channels):
        self.v = v
        self.f = f
        self.channels = channels

    def cut(self, keep):
        faces = self.f[keep[self.f].all(axis=1)]
        used = np.unique(faces)
        remap = np.full(len(self.v), -1)
        remap[used] = np.arange(len(used))
        return Mesh(self.v[used], remap[faces], **{k: c[used] for k, c in self.channels.items()})

    def edges(self):
        f = self.f
        pairs = np.stack([f, np.roll(f, -1, axis=1)], axis=-1).reshape(-1, 2)
        pairs = np.sort(pairs, axis=1)
        real = pairs[:, 0] != pairs[:, 1]
        unique, inverse = np.unique(pairs, axis=0, return_inverse=True)
        return unique, inverse.reshape(-1), real, pairs

    def subdivide(self):
        f = self.f
        n = len(self.v)
        unique, inverse, _, _ = self.edges()
        faces = np.repeat(np.arange(len(f)), 4)
        count = np.bincount(inverse, minlength=len(unique))
        border = count == 1

        def step(c, smooth):
            shape = (-1,) + (1,) * (c.ndim - 1)
            middle = c[f].mean(axis=1)
            mid = c[unique].mean(axis=1)
            if not smooth:
                return np.concatenate([c, mid, middle])
            around = np.zeros((len(unique),) + c.shape[1:])
            np.add.at(around, inverse, middle[faces])
            edge = np.where(border.reshape(shape), mid, (mid * 2 + around) / 4)
            valence = np.bincount(f.ravel(), minlength=n).astype(float)
            fsum = np.zeros_like(c)
            np.add.at(fsum, f.ravel(), middle[faces])
            esum = np.zeros_like(c)
            ecount = np.zeros(n)
            for k in (0, 1):
                np.add.at(esum, unique[:, k], mid)
                np.add.at(ecount, unique[:, k], 1)
            val = np.maximum(valence, 1).reshape(shape)
            inner = (fsum / val + 2 * esum / np.maximum(ecount, 1).reshape(shape) + (val - 3) * c) / val
            bsum = np.zeros_like(c)
            on = np.zeros(n)
            for k in (0, 1):
                np.add.at(bsum, unique[border, k], mid[border])
                np.add.at(on, unique[border, k], 1)
            rim = (c * 2 + bsum) / 4
            moved = np.where((on > 0).reshape(shape), rim, inner)
            return np.concatenate([moved, edge, middle])

        e = inverse.reshape(-1, 4) + n
        m = np.arange(len(f)) + n + len(unique)
        quads = np.concatenate([np.stack([f[:, k], e[:, k], m, e[:, k - 1]], axis=1) for k in range(4)])
        return Mesh(step(self.v, True), quads, **{k: step(c, False) for k, c in self.channels.items()})

    def normals(self, v=None):
        v = self.v if v is None else v
        p = v[self.f]
        n = np.cross(p[:, 2] - p[:, 0], p[:, 3] - p[:, 1])
        out = np.zeros_like(v)
        np.add.at(out, self.f.ravel(), np.repeat(n, 4, axis=0))
        return unit(out)

    def neighbours(self):
        unique, _, _, _ = self.edges()
        unique = unique[unique[:, 0] != unique[:, 1]]
        a = np.concatenate([unique[:, 0], unique[:, 1]])
        b = np.concatenate([unique[:, 1], unique[:, 0]])
        return a, b, np.maximum(np.bincount(a, minlength=len(self.v)), 1)

    def smooth(self, c, share, rounds, weight=None):
        a, b, count = self.neighbours()
        shape = (-1,) + (1,) * (c.ndim - 1)
        share = share if weight is None else (share * weight).reshape(shape)
        for _ in range(rounds):
            total = np.zeros_like(c, dtype=float)
            np.add.at(total, a, c[b])
            c = c + (total / count.reshape(shape) - c) * share
        return c

    def slope(self, c, v=None):
        v = self.v if v is None else v
        a, b, count = self.neighbours()
        rise = np.abs(c[b] - c[a]) / np.maximum(np.linalg.norm(v[b] - v[a], axis=1), 1e-9)
        out = np.zeros(len(v))
        np.maximum.at(out, a, rise)
        return out


def blend(v, w, rotations, origins, targets):
    q = np.stack([quaternion(r) for r in rotations])
    t = np.stack([target - r @ origin for r, origin, target in zip(rotations, origins, targets)])
    dual = np.empty_like(q)
    dual[:, 0] = 0.5 * (t[:, 0] * q[:, 3] + t[:, 1] * q[:, 2] - t[:, 2] * q[:, 1])
    dual[:, 1] = 0.5 * (-t[:, 0] * q[:, 2] + t[:, 1] * q[:, 3] + t[:, 2] * q[:, 0])
    dual[:, 2] = 0.5 * (t[:, 0] * q[:, 1] - t[:, 1] * q[:, 0] + t[:, 2] * q[:, 3])
    dual[:, 3] = -0.5 * (t[:, 0] * q[:, 0] + t[:, 1] * q[:, 1] + t[:, 2] * q[:, 2])
    lead = q[np.argmax(w, axis=1)]
    sign = np.where(lead @ q.T < 0, -1.0, 1.0)
    real = np.einsum("vb,bk->vk", w * sign, q)
    part = np.einsum("vb,bk->vk", w * sign, dual)
    size = np.linalg.norm(real, axis=1, keepdims=True)
    real /= size
    part /= size
    xyz, s = real[:, :3], real[:, 3:]
    turned = v + 2 * np.cross(xyz, np.cross(xyz, v) + s * v)
    shift = 2 * (s * part[:, :3] - part[:, 3:] * xyz + np.cross(xyz, part[:, :3]))
    return turned + shift
