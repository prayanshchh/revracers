import math
import sys
from pathlib import Path

import numpy as np
from human import Human, Mesh, axis_angle, frame, unit
from scipy.optimize import least_squares

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from design import WHEEL_HALF

WHEEL = np.array([0.0, 0.600, 0.535])
WHEEL_SCALE = 0.88
WHEEL_TILT = math.radians(14)
COS, SIN = math.cos(WHEEL_TILT), math.sin(WHEEL_TILT)
AXES = np.array([[1, 0, 0], [0, COS, -SIN], [0, SIN, COS]])
HAND_SIZE = 0.95
SKIN = 0.0012
GRIP = np.array([(0.132, 0.058), (0.150, 0.030), (0.160, -0.008), (0.157, -0.050), (0.138, -0.082)])
GRIP_DEPTH = 0.008
GRIP_RADIUS = 0.0245
HORN = np.array([(0.128, 0.052, -0.030), (0.138, 0.066, 0.010)])
HORN_RADIUS = 0.0145
PADDLE = np.array([(0.040, 0.030), (0.125, 0.048), (0.128, -0.022), (0.050, -0.036)])
HALF_FACE = np.array(WHEEL_HALF)
FACE = np.concatenate([HALF_FACE, HALF_FACE[-2:0:-1] * [-1, 1]])
FINGERS = [f"finger{a}-{b}.L" for a in range(1, 6) for b in range(1, 4)]
BONES = ["wrist.L"] + FINGERS + ["forearm"]
PALM = ["wrist.L"] + [f"metacarpal{k}.L" for k in range(1, 5)]
FOREARM = ["lowerarm01.L", "lowerarm02.L"]
START_WRIST = (0.200, -0.060, -0.075)
START_AHEAD = (-0.10, 0.34, 0.93)
START_DORSAL = (0.96, 0.20, 0.03)
BEND = {2: (58, 32, 18), 3: (62, 36, 18), 4: (62, 42, 20), 5: (58, 42, 20)}
REACH = {2: (0.100, 0.030, 0.044), 3: (0.096, 0.006, 0.044), 4: (0.100, -0.018, 0.040), 5: (0.116, -0.046, 0.034)}
KNUCKLES = {2: 0.044, 5: -0.040}
THUMB = (0.121, 0.022, -0.022)
THUMB_WAY = (-0.50, 0.85, 0.0)


def to_car(p):
    return WHEEL + (np.asarray(p, float) * WHEEL_SCALE) @ AXES.T


def to_wheel(g):
    return ((g - WHEEL) @ AXES) / WHEEL_SCALE


def parent(bone):
    if bone == "wrist.L":
        return None
    finger, joint = bone[6:-2].split("-")
    return "wrist.L" if joint == "1" else f"finger{finger}-{int(joint) - 1}.L"


def polygon_distance(p, outline):
    d = np.full(len(p), np.inf)
    inside = np.zeros(len(p), bool)
    for a, b in zip(outline, np.roll(outline, -1, axis=0)):
        e = b - a
        w = p - a
        t = np.clip((w @ e) / (e @ e), 0, 1)
        d = np.minimum(d, np.linalg.norm(w - t[:, None] * e, axis=1))
        crosses = (a[1] <= p[:, 1]) != (b[1] <= p[:, 1])
        with np.errstate(divide="ignore", invalid="ignore"):
            inside ^= crosses & (p[:, 0] < a[0] + (p[:, 1] - a[1]) / (b[1] - a[1]) * e[0])
    return np.where(inside, -d, d)


def slab(side, depth, low, high):
    q = np.stack([side, np.maximum(low - depth, depth - high)], axis=1)
    return np.minimum(q.max(axis=1), 0) + np.linalg.norm(np.maximum(q, 0), axis=1)


def segment(p, a, b):
    e = b - a
    t = np.clip(((p - a) @ e) / (e @ e), 0, 1)
    return np.linalg.norm(p - a - t[:, None] * e, axis=1)


def wheel_distance(g):
    p = to_wheel(g)
    spine = np.c_[GRIP, np.full(len(GRIP), GRIP_DEPTH)]
    grip = np.min([segment(p, a, b) for a, b in zip(spine[:-1], spine[1:])], axis=0) - GRIP_RADIUS
    horn = segment(p, *HORN) - HORN_RADIUS
    face = slab(polygon_distance(p[:, :2], FACE), p[:, 2], -0.014, 0.030)
    paddle = slab(polygon_distance(p[:, :2], PADDLE), p[:, 2], 0.034, 0.040)
    return np.min([grip, horn, face, paddle], axis=0) * WHEEL_SCALE


class Hand:
    def __init__(self):
        human = Human()
        wrist = human.head["wrist.L"]

        def size(p):
            return wrist + (p - wrist) * HAND_SIZE

        self.v = size(human.v)
        self.f = human.f
        self.normals = Mesh(human.v, human.f).normals()
        self.head = {b: size(p) for b, p in human.head.items()}
        self.tail = {b: size(p) for b, p in human.tail.items()}
        self.wrist = wrist
        self.weights = self.merge(human)
        self.reach = human.weight(*PALM, *FINGERS, *FOREARM)
        self.palm = human.weight(*PALM, *FINGERS)
        knuckle = {a: self.head[f"finger{a}-1.L"] for a in range(1, 6)}
        self.ahead = unit(knuckle[3] - wrist)
        self.dorsal = unit(np.cross(unit(knuckle[2] - knuckle[5]), self.ahead))
        self.dorsal *= np.sign(self.dorsal[0])
        self.back = unit(self.head["lowerarm01.L"] - self.head["lowerarm02.L"])
        self.axis = {}
        self.side = {}
        self.way = {b: unit(self.tail[b] - self.head[b]) for b in FINGERS}
        inward = unit(knuckle[3] + knuckle[4] - 2 * self.head["finger1-2.L"])
        for bone in FINGERS:
            thumb = bone.startswith("finger1")
            way = self.way[bone]
            self.axis[bone] = unit(np.cross(way, inward) if thumb else np.cross(self.dorsal, way))
            self.side[bone] = unit(np.cross(self.axis[bone], way)) * (1 if thumb else -1)

    def merge(self, human):
        groups = {"wrist.L": PALM, "forearm": FOREARM}
        out = np.stack([human.weight(*groups.get(b, [b])) for b in BONES], axis=1)
        return out / np.maximum(out.sum(axis=1, keepdims=True), 1e-9)

    def outward(self, bone):
        if bone in ("wrist.L", "forearm"):
            return self.dorsal
        way = self.way[bone]
        if bone.startswith("finger1"):
            return -unit(np.cross(self.axis[bone], way))
        return unit(self.dorsal - way * (self.dorsal @ way))

    def frames(self, joints, place, turn, arm=None):
        place = np.asarray(place, float)
        rotation = {"wrist.L": turn, "forearm": turn if arm is None else arm}
        origin = {"wrist.L": place, "forearm": place}
        for bone in FINGERS:
            up = parent(bone)
            bend, aside, twist = np.radians(joints.get(bone, (0, 0, 0)))
            local = axis_angle(self.axis[bone], bend) @ axis_angle(self.side[bone], aside) @ axis_angle(self.way[bone], twist)
            rotation[bone] = rotation[up] @ local
            origin[bone] = origin[up] + rotation[up] @ (self.head[bone] - self.head[up])
        heads = {**self.head, "forearm": self.wrist}
        return [rotation[b] for b in BONES], [heads[b] for b in BONES], [origin[b] for b in BONES]


def joints_of(x):
    out = {}
    for k, a in enumerate(range(2, 6)):
        q = x[4 * k : 4 * k + 4]
        out[f"finger{a}-1.L"] = (q[0] * 60, q[1] * 20, 0)
        out[f"finger{a}-2.L"] = (q[2] * 60, 0, 0)
        out[f"finger{a}-3.L"] = (q[3] * 60, 0, 0)
    q = x[16:]
    out["finger1-1.L"] = (q[0] * 40, q[1] * 40, q[2] * 30)
    out["finger1-2.L"] = (q[3] * 40, 0, 0)
    out["finger1-3.L"] = (q[4] * 40, 0, 0)
    return out


def turned(vector, base):
    angle = np.linalg.norm(vector)
    return (axis_angle(vector, angle) if angle > 1e-9 else np.eye(3)) @ base


def fit(hand):
    chosen = np.where(hand.palm > 0.5)[0]
    n = hand.normals[chosen]
    v = hand.v[chosen] + n * SKIN
    w = hand.weights[chosen]
    base = frame(START_AHEAD, START_DORSAL) @ frame(hand.ahead, hand.dorsal).T
    start = to_car(START_WRIST)

    def pad(bone):
        way = hand.way[bone]
        span = np.linalg.norm(hand.tail[bone] - hand.head[bone])
        t = (v - hand.head[bone]) @ way / span
        facing = n @ unit(np.cross(hand.axis[bone], way))
        return np.where((w[:, BONES.index(bone)] > 0.7) & (facing > 0.75) & (t > 0.3) & (t < 0.9))[0]

    tips = {a: pad(f"finger{a}-3.L") for a in range(1, 6)}
    roots = {a: pad(f"finger{a}-1.L") for a in range(2, 6)}
    knuckles = {a: np.argsort(np.linalg.norm(v - hand.head[f"finger{a}-1.L"], axis=1))[:12] for a in KNUCKLES}
    palm = np.where((w[:, 0] > 0.8) & (n @ -hand.dorsal > 0.7))[0]
    prior = np.concatenate([[BEND[a][0] / 60, 0, BEND[a][1] / 60, BEND[a][2] / 60] for a in range(2, 6)] + [[0.2, 0, 0, 0.3, 0.3]])
    low = np.concatenate([[-9] * 6, np.tile([0, -0.7, 0.1, 0.0], 4), [-1, -1, -1, -0.2, -0.3]])
    high = np.concatenate([[9] * 6, np.tile([1.6, 0.7, 1.8, 1.0], 4), [1, 1, 1, 1.2, 1.4]])

    def pose(x):
        return hand.frames(joints_of(x[6:]), x[:3], turned(x[3:6], base))

    def error(x, stage):
        rotations, origins, targets = pose(x)
        p = sum(w[:, k : k + 1] * ((v - origins[k]) @ rotations[k].T + targets[k]) for k in range(len(BONES)))
        d = wheel_distance(p)
        q = to_wheel(p)
        out = [np.minimum(d, 0) * (1600 if stage == 1 else 900) / math.sqrt(40)]
        for a in range(2, 6):
            out.append([d[tips[a]].mean() * 300 * (stage == 1), d[roots[a]].mean() * 60])
            out.append((q[tips[a]].mean(axis=0) - REACH[a]) * np.array([30, 60, 90 * stage]))
        out.append([np.sort(d[palm])[:40].mean() * 500])
        out.append([(q[knuckles[a]][:, 1].mean() - KNUCKLES[a]) * 40 for a in KNUCKLES])
        out.append((q[tips[1]].mean(axis=0) - THUMB) * 160)
        way = AXES.T @ rotations[BONES.index("finger1-3.L")] @ hand.way["finger1-3.L"]
        out.append((way - unit(np.array(THUMB_WAY))) * 2.2)
        out += [(x[6:] - prior) * 1.1, x[7:22:4] * 0.8, x[3:6] * 9, (x[:3] - start) * 18]
        return np.concatenate(out)

    scale = np.concatenate([np.full(3, 0.02), np.full(3, 0.2), np.full(len(prior), 0.3)])
    x = np.concatenate([start, np.zeros(3), prior])
    for stage in (0.6, 1):
        x = np.clip(x, low + 1e-6, high - 1e-6)
        x = least_squares(error, x, x_scale=scale, max_nfev=80, bounds=(low, high), args=(stage,)).x
        if stage < 1:
            x[6:10] = x[10:14]
    return joints_of(x[6:]), x[:3], turned(x[3:6], base)
