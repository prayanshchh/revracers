import math

import numpy as np
from human import Human, axis_angle, unit

BODY_SIZE = 0.96
SHOULDER = np.array([0.180, 0.490, 0.060])
RECLINE = math.radians(-36)
UPPER_BACK = math.radians(9)
NECK = math.radians(20)
THIGH = math.radians(-108)
KNEES_OUT = math.radians(4)
CLAVICLE = math.radians(8)
SWIVEL = math.radians(26)
CORE = ["pelvis", "chest", "neck", "clavicle", "upper", "upper-twist", "lower", "lower-twist", "wrist", "leg"]
RIG = {
    "pelvis": ["root", "pelvis.L", "pelvis.R", "spine05", "spine04", "spine03"],
    "chest": ["spine02", "spine01", "breast.L", "breast.R", "clavicle.R", "shoulder01.R"],
    "neck": ["neck01", "neck02", "neck03", "head"],
    "clavicle": ["clavicle.L", "shoulder01.L"],
    "upper": ["upperarm01.L"],
    "upper-twist": ["upperarm02.L"],
    "lower": ["lowerarm01.L"],
    "lower-twist": ["lowerarm02.L"],
    "wrist": ["wrist.L"],
    "leg": ["upperleg01.L", "upperleg02.L", "lowerleg01.L"],
}


def between(a, b):
    a, b = unit(a), unit(b)
    axis = np.cross(a, b)
    size = np.linalg.norm(axis)
    if size < 1e-9:
        return np.eye(3)
    return axis_angle(axis, math.atan2(size, a @ b))


COMFORT = 0.455
PROTRACT = 0.095
SWIVEL_LOWERED, SWIVEL_RAISED = 0.45, -0.62
SWIVEL_RANGE = math.radians(-10), math.radians(72)
ARM = ["clavicle", "upper", "upper-twist", "lower", "lower-twist", "wrist"]


def elbow_at(shoulder, wrist, upper, lower, swivel):
    reach = wrist - shoulder
    d = np.linalg.norm(reach)
    way = reach / d
    a = (upper**2 - lower**2 + d**2) / (2 * d)
    tall = math.sqrt(max(upper**2 - a**2, 0))
    down = unit(np.array([0, -1.0, 0]) + way * way[1])
    out = np.cross(way, down)
    out *= np.sign(out[0])
    return shoulder + way * a + (down * math.cos(swivel) + out * math.sin(swivel)) * tall


class Body:
    def __init__(self, wrist, turn, hand):
        human = Human()
        centre = human.head["upperarm01.L"]
        self.human = human
        self.f = human.f
        self.v = human.v * BODY_SIZE
        head = {b: p * BODY_SIZE for b, p in human.head.items()}
        self.head = head
        w = np.stack([human.weight(*RIG[b]) for b in CORE], axis=1)
        self.cover = w.sum(axis=1)
        self.w = w / np.maximum(self.cover[:, None], 1e-9)
        x = np.array([1.0, 0, 0])
        lean = axis_angle(x, RECLINE)
        anchor = centre * BODY_SIZE
        pelvis = (lean, head["spine03"], SHOULDER + lean @ (head["spine03"] - anchor))

        def under(parent, joint, local):
            turned, origin, target = parent
            return turned @ local, joint, target + turned @ (joint - origin)

        chest = under(pelvis, head["spine02"], axis_angle(x, UPPER_BACK))
        neck = under(chest, head["neck01"], axis_angle(x, NECK))
        leg = under(pelvis, head["upperleg01.L"], axis_angle([0, 1, 0], KNEES_OUT) @ axis_angle(x, THIGH - RECLINE))
        clavicle = under(chest, head["clavicle.L"], axis_angle([0, 1, 0], -CLAVICLE))
        at = under(clavicle, anchor, np.eye(3))[2]
        shift = SHOULDER - at
        pelvis, chest, neck, leg, clavicle = [(r, o, t + shift) for r, o, t in (pelvis, chest, neck, leg, clavicle)]
        elbow, wrist0 = head["lowerarm01.L"], head["wrist.L"]
        upper, lower = np.linalg.norm(elbow - anchor), np.linalg.norm(wrist0 - elbow)
        bend = elbow_at(SHOULDER, wrist, upper, lower, SWIVEL)
        first = between(clavicle[0] @ (elbow - anchor), bend - SHOULDER) @ clavicle[0]
        self.elbow, self.shoulder, self.wrist = bend, SHOULDER, wrist
        rest_hinge = first.T @ np.cross(bend - SHOULDER, wrist - bend)
        natural = np.cross(elbow - anchor, wrist0 - elbow)
        arm = unit(elbow - anchor)
        a, b = unit(natural - arm * (natural @ arm)), unit(rest_hinge - arm * (rest_hinge @ arm))
        roll = math.atan2(np.cross(a, b) @ arm, a @ b)
        half = axis_angle(arm, roll * 0.5)
        whole = axis_angle(arm, roll)
        self.roll = math.degrees(roll)
        upper0 = (first @ half, anchor, SHOULDER)
        upper1 = under((first @ half, anchor, SHOULDER), head["upperarm02.L"], half)
        fore = unit(wrist0 - elbow)
        turned = between(first @ whole @ fore, wrist - bend) @ first @ whole
        dorsal = unit(np.cross(fore, np.cross(hand.dorsal, fore)))
        now, goal = turned @ dorsal, turn @ hand.dorsal
        way = unit(wrist - bend)
        now, goal = unit(now - way * (now @ way)), unit(goal - way * (goal @ way))
        twist = math.atan2(np.cross(now, goal) @ way, now @ goal)
        self.twist = math.degrees(twist)
        lower0 = (axis_angle(way, twist * 0.4) @ turned, elbow, bend)
        lower1 = under((axis_angle(way, twist * 0.4) @ turned, elbow, bend), head["lowerarm02.L"], np.eye(3))
        lower1 = (axis_angle(way, twist) @ turned, lower1[1], lower1[2])
        self.forearm = between(turn @ hand.back, bend - wrist) @ turn
        self.deviation = math.degrees(math.acos((turn @ hand.back) @ unit(bend - wrist)))
        palm = (turn, wrist0, wrist)
        self.frames = dict(zip(CORE, (pelvis, chest, neck, clavicle, upper0, upper1, lower0, lower1, palm, leg)))

        self.lengths = (upper, lower)
        self.clavicle = clavicle[2]
        self.turn = turn

    def split(self):
        parts = [self.frames[b] for b in CORE]
        return [p[0] for p in parts], [p[1] for p in parts], [p[2] for p in parts]

    def steered(self, angle, centre, column):
        spin = axis_angle(column, angle)
        wrist = centre + spin @ (self.wrist - centre)
        reach = wrist - self.shoulder
        far = np.linalg.norm(reach)
        shoulder = self.shoulder + reach / far * min(max(far - COMFORT, 0) * 0.9, PROTRACT)
        upper, lower = self.lengths
        stretch = max(1, np.linalg.norm(wrist - shoulder) / ((upper + lower) * 0.997))
        swivel = np.clip(SWIVEL + angle * (SWIVEL_RAISED if angle > 0 else -SWIVEL_LOWERED), *SWIVEL_RANGE)
        elbow = elbow_at(shoulder, wrist, upper * stretch, lower * stretch, swivel)
        blade = between(self.shoulder - self.clavicle, shoulder - self.clavicle)
        first = between(self.elbow - self.shoulder, elbow - shoulder)
        second = between(first @ (self.wrist - self.elbow), wrist - elbow) @ first
        way = unit(wrist - elbow)
        now, goal = second @ self.forearm_side(), spin @ self.forearm_side()
        now, goal = unit(now - way * (now @ way)), unit(goal - way * (goal @ way))
        twist = math.atan2(np.cross(now, goal) @ way, now @ goal)
        near, far_part = axis_angle(way, twist * 0.4) @ second, axis_angle(way, twist) @ second
        moves = {
            "clavicle": (blade, self.shoulder, shoulder),
            "upper": (first, self.shoulder, shoulder),
            "upper-twist": (first, self.elbow, elbow),
            "lower": (near, self.elbow, elbow),
            "lower-twist": (far_part, self.wrist, wrist),
            "wrist": (spin, self.wrist, wrist),
        }
        still = (np.eye(3), np.zeros(3), np.zeros(3))
        parts = [moves.get(b, still) for b in CORE]
        return [p[0] for p in parts], [p[1] for p in parts], [p[2] for p in parts], elbow

    def forearm_side(self):
        way = unit(self.wrist - self.elbow)
        side = self.turn[:, 0]
        return unit(side - way * (side @ way))
