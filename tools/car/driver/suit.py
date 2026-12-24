import math

import numpy as np
from cloth import settle
from grip import AXES, WHEEL
from human import Mesh, blend, smoothstep, unit
from pose import BODY_SIZE, CORE

SLEEVE_END = 0.060
NECK_TOP = 0.752
LEG_END = 0.62
STRAIGHT = math.radians(62)
ROUNDS = 520

class Arm:
    def __init__(self, body):
        head = body.head
        self.points = np.array([head["upperarm01.L"], head["lowerarm01.L"], head["wrist.L"]])
        a, b = np.diff(self.points, axis=0)
        self.spans = np.array([np.linalg.norm(a), np.linalg.norm(b)])
        self.ways = np.array([a / self.spans[0], b / self.spans[1]])
        side = np.array([1.0, 0.35, 0.0])
        self.side = np.array([unit(side - w * (side @ w)) for w in self.ways])
        self.front = np.cross(self.side, self.ways)

    def place(self, v):
        d0, d1 = v - self.points[0], v - self.points[1]
        t0, t1 = d0 @ self.ways[0], d1 @ self.ways[1]
        lean = smoothstep(-0.05, 0.05, (d1 @ unit(self.ways[0] + self.ways[1])))
        along = np.where(lean < 0.5, np.minimum(t0, self.spans[0]), self.spans[0] + np.maximum(t1, 0))
        q0 = d0 - np.outer(t0, self.ways[0])
        q1 = d1 - np.outer(t1, self.ways[1])
        x = (q0 @ self.side[0]) * (1 - lean) + (q1 @ self.side[1]) * lean
        y = (q0 @ self.front[0]) * (1 - lean) + (q1 @ self.front[1]) * lean
        return along, np.arctan2(y, x), np.hypot(x, y)

def suit_mesh(body):
    v = body.v
    human = body.human
    sleeve_way = unit(body.head["lowerarm01.L"] - body.head["wrist.L"])
    s = (v - body.head["wrist.L"]) @ sleeve_way
    arm = body.w[:, [CORE.index(b) for b in ("lower", "lower-twist", "wrist")]].sum(axis=1) > 0.5
    leg = body.w[:, CORE.index("leg")] > 0.5
    thigh = (body.head["upperleg01.L"][1] - v[:, 1]) / 0.42
    keep = (body.cover > 0.5) & (v[:, 0] > -1e-4)
    keep &= ~(arm & (s < SLEEVE_END - 0.006))
    keep &= v[:, 1] < NECK_TOP * BODY_SIZE
    keep &= ~(leg & (thigh > LEG_END))
    keep &= human.weight("wrist.L") < 0.6
    return Mesh(v.copy(), body.f, w=body.w).cut(keep)

def rims(mesh):
    unique, inverse, _, _ = mesh.edges()
    edge = unique[np.bincount(inverse, minlength=len(unique)) == 1]
    out = np.zeros(len(mesh.v), bool)
    out[edge.ravel()] = True
    return out

class Suit:
    def __init__(self, driver, unwrap):
        self.driver = driver
        self.arm = Arm(driver)
        self.coarse = suit_mesh(driver)
        self.uv, self.island, self.panel = self.cut(unwrap)
        self.fine = self.coarse.subdivide().subdivide()
        self.layers()
        frames = driver.split()
        self.posed = self.drape(*[blend(p, self.fine.channels["w"], *frames) for p in (self.start, self.body)])
        half = self.coarse.subdivide()
        self.runtime = Mesh(self.posed, self.fine.f).smooth(self.posed, 0.5, 2)[: len(half.v)]
        self.runtime[:, 0] = np.where(half.v[:, 0] < 1e-4, 0, self.runtime[:, 0])
        rotations, origins, targets, _ = driver.steered(STRAIGHT, WHEEL, AXES[:, 2])
        moved = (rotations, origins, targets)
        w = self.fine.channels["w"]
        self.reached = self.drape(blend(self.posed, w, *moved), blend(blend(self.body, w, *frames), w, *moved))
        self.runtime_reached = blend(self.runtime, half.channels["w"], *moved)

    def cut(self, unwrap):
        mesh = self.coarse
        n = mesh.normals()
        w = mesh.channels["w"]
        along, angle, _ = self.arm.place(mesh.v)
        arms = w[:, [CORE.index(b) for b in ("upper", "upper-twist", "lower", "lower-twist", "wrist")]].sum(axis=1)
        face = mesh.f
        sleeve = arms[face].mean(axis=1) > 0.5
        neck = w[face][:, :, CORE.index("neck")].mean(axis=1) > 0.5
        leg = w[face][:, :, CORE.index("leg")].mean(axis=1) > 0.5
        front = unit(n[face].mean(axis=1))[:, 2] > 0
        panel = np.select([sleeve, neck, leg & front, leg, front], [0, 1, 2, 3, 4], 5)
        turned = angle[face]
        middle = np.arctan2(np.sin(turned).mean(axis=1), np.cos(turned).mean(axis=1))
        owner = {}
        cuts = []
        for k, q in enumerate(face.tolist()):
            for a, b in zip(q, q[1:] + q[:1]):
                e = (min(a, b), max(a, b))
                if e in owner:
                    j = owner[e]
                    if sleeve[j] and sleeve[k] and abs(middle[j] - middle[k]) > math.pi:
                        cuts.append(e)
                owner[e] = k
        uv, island = unwrap("suit", v=mesh.v, f=mesh.f, panel=panel, cuts=np.array(cuts))
        return uv, island, panel

    def layers(self):
        mesh = self.fine
        w = mesh.channels["w"]
        n = mesh.normals()
        rim = rims(mesh)
        centre = mesh.v[:, 0] < 1e-4
        self.pinned = (rim | centre).astype(float)

        def share(*bones):
            return w[:, [CORE.index(b) for b in bones]].sum(axis=1)

        along, _, _ = self.arm.place(mesh.v)
        sleeve = share("upper", "upper-twist", "lower", "lower-twist")
        fore = share("lower", "lower-twist")
        span = self.arm.spans.sum()
        cuff = smoothstep(span - 0.100, span - 0.060, along) * fore
        neck = share("neck")
        skin = mesh.smooth(mesh.v, 0.5, 14, weight=1 - 0.8 * neck)
        skin[centre, 0] = 0
        body = skin + n * 0.003
        lift = 0.0070 + 0.0065 * sleeve * (1 - cuff) - 0.0045 * cuff - 0.0035 * neck
        soft = mesh.smooth(skin, 0.5, 20)
        rest = soft + mesh.smooth(n, 0.5, 6) * lift[:, None]
        body[centre, 0] = rest[centre, 0] = 0
        self.body, self.start, self.rest = body, rest, rest
        self.sleeve, self.cuff = sleeve, cuff

    def drape(self, start, body):
        mesh = self.fine
        centre = mesh.v[:, 0] < 1e-4
        start = start.copy()
        start[centre, 0] = 0
        return settle(
            start,
            mesh.f,
            self.rest,
            body,
            Mesh(body, mesh.f).normals(),
            self.pinned,
            0.0012,
            rounds=ROUNDS,
            scale=1.02 + 0.035 * self.sleeve,
            push=1.0,
            shear=0.4,
            bend=0.5,
            apart=0.0025,
        )
