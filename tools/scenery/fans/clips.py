import math
from pathlib import Path

import numpy as np

RATE = 15
SOURCE_RATE = 30
BONES = 20
(PELVIS, SPINE, SPINE1, SPINE2, NECK, HEAD, L_CLAVICLE, L_UPPER, L_FORE, L_HAND, R_CLAVICLE, R_UPPER, R_FORE, R_HAND, L_THIGH, L_CALF, L_FOOT, R_THIGH, R_CALF, R_FOOT) = range(BONES)
PARENT = (-1, 0, 1, 2, 3, 4, 3, 6, 7, 8, 3, 10, 11, 12, 0, 14, 15, 0, 17, 18)
UPPER = (SPINE, SPINE1, SPINE2, NECK, HEAD, L_CLAVICLE, L_UPPER, L_FORE, L_HAND, R_CLAVICLE, R_UPPER, R_FORE, R_HAND)
ARMS = {"L": (L_UPPER, L_FORE, L_HAND), "R": (R_UPPER, R_FORE, R_HAND)}
LEGS = {"L": (L_THIGH, L_CALF, L_FOOT), "R": (R_THIGH, R_CALF, R_FOOT)}
SEAT_BACK = 0.42


def unit(v):
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-9)


def times(a, b):
    aw, ax, ay, az = np.moveaxis(np.broadcast_arrays(a, b)[0], -1, 0)
    bw, bx, by, bz = np.moveaxis(np.broadcast_arrays(a, b)[1], -1, 0)
    return np.stack(
        [
            aw * bw - ax * bx - ay * by - az * bz,
            aw * bx + ax * bw + ay * bz - az * by,
            aw * by - ax * bz + ay * bw + az * bx,
            aw * bz + ax * by - ay * bx + az * bw,
        ],
        -1,
    )


def inverse(q):
    return q * np.array([1, -1, -1, -1], np.float64)


def turn(q, v):
    q, v = np.asarray(q), np.asarray(v)
    axis = q[..., 1:]
    side = 2 * np.cross(axis, np.broadcast_to(v, np.broadcast_shapes(axis.shape, v.shape)))
    return v + q[..., :1] * side + np.cross(axis, side)


def about(axis, angle):
    angle = np.asarray(angle, np.float64)[..., None] / 2
    return np.concatenate([np.cos(angle), np.sin(angle) * unit(np.asarray(axis, np.float64))], -1)


def from_matrix(m):
    w = np.sqrt(np.maximum(0, 1 + m[..., 0, 0] + m[..., 1, 1] + m[..., 2, 2])) / 2
    x = np.copysign(np.sqrt(np.maximum(0, 1 + m[..., 0, 0] - m[..., 1, 1] - m[..., 2, 2])) / 2, m[..., 2, 1] - m[..., 1, 2])
    y = np.copysign(np.sqrt(np.maximum(0, 1 - m[..., 0, 0] + m[..., 1, 1] - m[..., 2, 2])) / 2, m[..., 0, 2] - m[..., 2, 0])
    z = np.copysign(np.sqrt(np.maximum(0, 1 - m[..., 0, 0] - m[..., 1, 1] + m[..., 2, 2])) / 2, m[..., 1, 0] - m[..., 0, 1])
    return unit(np.stack([w, x, y, z], -1))


def frame(main, hinge):
    main = unit(main)
    hinge = unit(hinge - (hinge * main).sum(-1, keepdims=True) * main)
    return np.stack([main, hinge, np.cross(main, hinge)], -1)


def mix(a, b, w):
    w = np.broadcast_to(np.asarray(w, np.float64)[..., None], a.shape[:-1] + (1,))
    sign = np.where((a * b).sum(-1, keepdims=True) < 0, -1.0, 1.0)
    return unit(a * (1 - w) + b * sign * w)


class Skeleton:
    def __init__(self, path):
        data = np.load(path)
        self.joints = data["joints"].astype(np.float64)
        self.rest = data["turns"].astype(np.float64)
        self.offsets = np.stack([self.joints[i] - self.joints[PARENT[i]] if i else self.joints[0] for i in range(BONES)])


class Pose:
    def __init__(self, turns, root):
        self.turns = turns.astype(np.float64)
        self.root = root.astype(np.float64)

    @property
    def count(self):
        return len(self.turns)

    def copy(self):
        return Pose(self.turns.copy(), self.root.copy())


class Studio:
    def __init__(self, work):
        self.work = Path(work)
        self.body = Skeleton(self.work / "avatars" / "Male_Adult_01.npz")

    def joints(self, pose):
        places = np.zeros((pose.count, BONES, 3))
        places[:, 0] = pose.root
        for bone in range(1, BONES):
            up = PARENT[bone]
            places[:, bone] = places[:, up] + turn(pose.turns[:, up], self.body.offsets[bone])
        return places

    def source(self, name):
        data = np.load(self.work / "clips" / f"{name}.npz")
        turns = times(data["turns"].astype(np.float64), inverse(self.body.rest)[None])
        for step in range(1, len(turns)):
            flip = (turns[step] * turns[step - 1]).sum(-1) < 0
            turns[step][flip] *= -1
        return Pose(turns, data["places"][:, 0].astype(np.float64))

    def take(self, name, first, last, loop=True, blend=12, seconds=None):
        whole = self.source(name)
        span = last - first
        count = round((seconds or span / SOURCE_RATE) * RATE)
        blend = min(blend, first) if loop else 0
        at = first + np.arange(count) * span / (count if loop else count - 1)
        turns, root = self.sample(whole, at)
        if blend:
            fade = np.clip((at - (last - blend)) / blend, 0, 1)
            early, base = self.sample(whole, np.maximum(at - span, 0))
            turns = mix(turns, early, np.repeat(fade[:, None], BONES, 1))
            root = root * (1 - fade[:, None]) + base * fade[:, None]
        return Pose(turns, root)

    def sample(self, pose, at):
        low = np.clip(np.floor(at).astype(int), 0, pose.count - 1)
        high = np.minimum(low + 1, pose.count - 1)
        part = at - low
        return (
            mix(pose.turns[low], pose.turns[high], np.repeat(part[:, None], BONES, 1)),
            pose.root[low] * (1 - part[:, None]) + pose.root[high] * part[:, None],
        )

    def grounded(self, pose, back=0.0):
        feet = self.joints(pose)[:, [L_FOOT, R_FOOT]].mean((0, 1))
        home = pose.copy()
        home.root[:, 0] -= feet[0]
        home.root[:, 1] += back - feet[1]
        return home

    def looped(self, pose, count):
        at = np.arange(count) % pose.count
        return Pose(pose.turns[at].copy(), pose.root[at].copy())

    def limb(self, pose, bones, goal, pole, twist=0.0):
        first, second, end = bones
        body = self.body.joints
        rest1, rest2 = body[second] - body[first], body[end] - body[second]
        rest_hinge = np.cross(rest1, rest2)
        if first in (L_THIGH, R_THIGH):
            rest_hinge = np.array([-1.0, 0, 0])
        long1, long2 = np.linalg.norm(rest1), np.linalg.norm(rest2)
        start = self.joints(pose)[:, first]
        reach = goal - start
        span = np.clip(np.linalg.norm(reach, axis=-1), abs(long1 - long2) + 1e-3, (long1 + long2) * 0.995)
        ahead = unit(reach)
        aside = unit(pole - (pole * ahead).sum(-1, keepdims=True) * ahead)
        along = (long1**2 - long2**2 + span**2) / (2 * span)
        off = np.sqrt(np.maximum(long1**2 - along**2, 0))
        middle = start + ahead * along[:, None] + aside * off[:, None]
        tip = start + ahead * span[:, None]
        u1, u2 = middle - start, tip - middle
        hinge = np.cross(u1, u2)
        straight = np.linalg.norm(hinge, axis=-1) < 1e-4
        hinge[straight] = -np.cross(ahead, aside)[straight]
        rest_frame1, rest_frame2 = frame(rest1, rest_hinge), frame(rest2, rest_hinge)
        pose.turns[:, first] = from_matrix(frame(u1, hinge) @ rest_frame1.T)
        lower = from_matrix(frame(u2, hinge) @ rest_frame2.T)
        spin = np.broadcast_to(np.asarray(twist, np.float64), (pose.count,))
        pose.turns[:, second] = times(about(u2, spin * 0.5), lower)
        pose.turns[:, end] = times(about(u2, spin), lower)
        return pose

    def hands(self, pose, left=None, right=None, wide=0.35, twist=0.0, drop=1.0):
        for name, goal, side in (("L", left, 1.0), ("R", right, -1.0)):
            if goal is None:
                continue
            goal = np.broadcast_to(goal, (pose.count, 3))
            pole = np.broadcast_to(np.array([side * wide, 0.12, -drop]), (pose.count, 3))
            self.limb(pose, ARMS[name], goal, pole, side * twist)
        return pose

    def swivel(self, pose, bones, axis, angles):
        for bone, angle in zip(bones, angles):
            spin = about(np.broadcast_to(np.asarray(axis, np.float64), (pose.count, 3)), np.broadcast_to(angle, (pose.count,)))
            for child in descendants(bone):
                pose.turns[:, child] = times(spin, pose.turns[:, child])
        return pose

    def nod(self, pose, down):
        return self.swivel(pose, (NECK, HEAD), (1, 0, 0), (down * 0.4, down * 0.6))

    def lean(self, pose, forward):
        return self.swivel(pose, (SPINE, SPINE1, SPINE2), (1, 0, 0), (forward * 0.4, forward * 0.3, forward * 0.3))

    def face(self, pose, yaw, body=0.4):
        self.swivel(pose, (SPINE, SPINE1, SPINE2), (0, 0, 1), (yaw * body / 3,) * 3)
        return self.swivel(pose, (NECK, HEAD), (0, 0, 1), (yaw * (1 - body) * 0.4, yaw * (1 - body) * 0.6))

    def upper(self, lower, upper):
        out = lower.copy()
        above = self.looped(upper, lower.count)
        for bone in UPPER:
            out.turns[:, bone] = above.turns[:, bone]
        return out


def descendants(bone):
    out = [bone]
    for child in range(bone + 1, BONES):
        if PARENT[child] in out:
            out.append(child)
    return out


def beat(count, cycles=1, phase=0.0):
    return 2 * math.pi * (cycles * np.arange(count) / count + phase)


def spots(count, x, y, z):
    return np.stack([np.broadcast_to(np.asarray(v, np.float64), (count,)) for v in (x, y, z)], -1)


def pulse(phase, sharp=2.0):
    return (0.5 - 0.5 * np.cos(phase)) ** sharp


def seated(studio):
    def chair(name, first, last, **more):
        pose = studio.take(name, first, last, **more)
        pose.root[:, 1] += SEAT_BACK
        return pose

    rest = chair("sit_chair_idle_neutral_01", 24, 204)
    lean = chair("sit_chair_idle_neutral_01", 690, 870)
    look = chair("sit_chair_idle_look_around", 14, 254)
    chin = chair("sit_chair_gestic_thoughtful", 110, 380, seconds=6)
    still = studio.looped(rest, 90)

    count = 60
    text = studio.looped(rest, count)
    sway = np.sin(beat(count))
    studio.lean(text, 0.12)
    studio.nod(text, 0.55)
    studio.hands(text, spots(count, 0.05, 0.1, 0.82 + 0.006 * sway), spots(count, -0.05, 0.1, 0.83 + 0.006 * sway), wide=0.8, twist=0.6)

    count = 90
    talk = still.copy()
    turned = np.sin(beat(count) * 0.5) ** 2
    studio.face(talk, 0.5 + 0.3 * turned, 0.45)
    wobble = np.sin(beat(count, 5)) * turned
    studio.hands(talk, right=spots(count, -0.24 + 0.05 * wobble, 0.02 - 0.16 * turned, 0.74 + 0.26 * turned + 0.05 * wobble), wide=0.8, twist=1.0)

    away = still.copy()
    studio.face(away, -0.55 - 0.25 * turned, 0.45)
    studio.lean(away, 0.06)

    drink = still.copy()
    lift = np.clip(np.sin(beat(count)) * 1.7, 0, 1) ** 1.5
    studio.nod(drink, -0.24 * lift)
    low, high = np.array([-0.2, 0.04, 0.74]), np.array([-0.09, 0.2, 1.2])
    studio.hands(drink, right=low + (high - low) * lift[:, None], wide=0.9, twist=1.2)

    clap = studio.take("claphands_01", 27, 131, seconds=3.4)
    sit_clap = studio.upper(studio.looped(rest, clap.count), clap)
    studio.lean(sit_clap, 0.05)

    count = 60
    film = studio.looped(rest, count)
    sway = np.sin(beat(count))
    pan = 0.05 * np.sin(beat(count, 1, 0.2))
    studio.hands(film, spots(count, 0.065 + pan, 0.02, 1.27 + 0.008 * sway), spots(count, -0.065 + pan, 0.02, 1.27 + 0.008 * sway), wide=0.8, twist=0.4)

    count = 45
    cheer = studio.looped(rest, count)
    up = pulse(beat(count, 3), 1.2)
    studio.lean(cheer, 0.1)
    studio.hands(cheer, spots(count, 0.36 + 0.03 * up, 0.06, 1.42 + 0.16 * up), spots(count, -0.34 - 0.03 * up, 0.06, 1.45 + 0.16 * up), wide=1.0, twist=0.3, drop=0.4)

    return {
        "sitRest": rest,
        "sitLean": lean,
        "sitLook": look,
        "sitChin": chin,
        "sitText": text,
        "sitTalk": talk,
        "sitAway": away,
        "sitDrink": drink,
        "sitClap": sit_clap,
        "sitFilm": film,
        "sitCheer": cheer,
    }


def rising(studio):
    rise = studio.take("sit_stand_up_chair_01", 4, 72, loop=False, seconds=1.6)
    rise.root[:, 1] += SEAT_BACK
    return {"rise": rise}


def staff(clip, phase):
    if clip == "swing":
        sway = 0.95 * math.sin(phase)
        nod = 0.32 * math.sin(2 * phase) + 0.12
    else:
        sway = 0.13 * math.sin(phase)
        nod = 0.08 * math.sin(phase * 2 + 0.6) + 0.08
    axis = np.array([math.sin(sway), math.cos(sway) * math.cos(nod), math.cos(sway) * math.sin(nod)])
    return axis / np.linalg.norm(axis)


def standing(studio):
    def stand(name, first, last, **more):
        return studio.grounded(studio.take(name, first, last, **more))

    idle = stand("idle_neutral_04", 80, 260)
    hips = stand("idle_waiting_01", 440, 600, seconds=4)
    look = stand("idle_look_around_01", 12, 132)

    count = 60
    folded = studio.looped(idle, count)
    breath = 0.006 * np.sin(beat(count))
    studio.hands(folded, spots(count, -0.12, -0.2, 1.2 + breath), spots(count, 0.12, -0.23, 1.17 + breath), wide=1.2, twist=0.2)
    studio.face(folded, 0.15 * np.sin(beat(count)), 0.3)

    count = 75
    rail = studio.looped(idle, count)
    rail.root[:, 1] += 0.1
    studio.lean(rail, 0.3)
    studio.nod(rail, -0.2)
    studio.hands(rail, spots(count, 0.24, -0.4, 1.07), spots(count, -0.24, -0.4, 1.07), wide=0.9)
    studio.face(rail, 0.25 * np.sin(beat(count)), 0.2)

    clap = stand("claphands_01", 27, 131, seconds=3.4)
    count = 45
    clap_high = studio.looped(idle, count)
    open_ = pulse(beat(count, 6), 1.0)
    studio.nod(clap_high, -0.1)
    studio.hands(clap_high, spots(count, 0.04 + 0.16 * open_, -0.16, 1.86 - 0.05 * open_), spots(count, -0.04 - 0.16 * open_, -0.16, 1.86 - 0.05 * open_), wide=1.2, twist=0.9, drop=0.3)

    arms_up = stand("wave_02", 40, 138, seconds=3.2)
    cheer = stand("cheer_04", 38, 102, seconds=2.2)

    count = 36
    jump = studio.looped(idle, count)
    hop = beat(count, 4)
    air = np.maximum(0, np.sin(hop)) ** 0.8 * 0.17
    crouch = np.maximum(0, -np.sin(hop)) * 0.12
    base = jump.root.copy()
    jump.root[:, 2] = base[:, 2] + air - crouch
    for name, side in (("L", 1), ("R", -1)):
        foot = studio.joints(studio.looped(idle, count))[:, LEGS[name][2]]
        goal = foot + spots(count, 0, 0, air)
        studio.limb(jump, LEGS[name], goal, spots(count, side * 0.1, -1, 0))
    studio.lean(jump, 0.06)
    studio.hands(jump, spots(count, 0.34, -0.12, 1.9 + air * 1.3 - crouch), spots(count, -0.32, -0.1, 1.94 + air * 1.3 - crouch), wide=1.0, twist=0.3, drop=0.4)

    pump = stand("cheer_05", 24, 84, seconds=2.0)
    count = 30
    fist = studio.looped(idle, count)
    push = pulse(beat(count, 3), 1.4)
    studio.lean(fist, 0.1 * push)
    studio.hands(fist, right=spots(count, -0.3, -0.18 - 0.05 * push, 1.68 + 0.26 * push), wide=0.9, twist=0.6, drop=0.6)

    count = 30
    wave = studio.looped(idle, count)
    side = np.sin(beat(count, 2))
    studio.swivel(wave, (SPINE, SPINE1, SPINE2), (0, 1, 0), (0.03 * side,) * 3)
    studio.hands(wave, right=spots(count, -0.26 - 0.2 * side, -0.1, 1.96 - 0.05 * side**2), wide=1.0, twist=0.2, drop=0.4)

    count = 60
    point = studio.looped(idle, count)
    sweep = np.sin(beat(count))
    studio.face(point, 0.25 * sweep, 0.5)
    studio.hands(point, right=spots(count, -0.16 + 0.24 * sweep, -0.62, 1.42 + 0.03 * np.sin(beat(count, 5))), wide=0.5, twist=0.5)

    count = 90
    film = studio.looped(idle, count)
    drift = np.sin(beat(count))
    shake = 0.006 * np.sin(beat(count, 5, 0.3))
    studio.nod(film, -0.12)
    studio.hands(film, spots(count, 0.065 + 0.05 * drift, -0.3, 1.8 + shake), spots(count, -0.065 + 0.05 * drift, -0.3, 1.8 + shake), wide=1.0, twist=0.4, drop=0.8)
    studio.face(film, 0.14 * drift, 0.6)

    count = 75
    film_one = studio.looped(idle, count)
    drift = np.sin(beat(count))
    studio.nod(film_one, -0.18)
    studio.hands(film_one, right=spots(count, -0.16 + 0.06 * drift, -0.24, 2.0 + 0.01 * np.sin(beat(count, 4))), wide=0.9, twist=0.5, drop=0.5)
    studio.face(film_one, 0.12 * drift, 0.6)

    drink = stand("drink_drinking", 100, 340, seconds=6)
    talk = stand("gestic_talk_excited_01", 100, 280, seconds=6)
    studio.face(talk, 0.65, 0.5)

    count = 45
    shout = studio.looped(idle, count)
    call = pulse(beat(count, 2), 0.8)
    studio.lean(shout, 0.08 + 0.12 * call)
    studio.hands(shout, spots(count, 0.075, -0.2 - 0.07 * call, 1.62 - 0.02 * call), spots(count, -0.075, -0.2 - 0.07 * call, 1.62 - 0.02 * call), wide=0.8, twist=0.8)

    def bearing(clip, count):
        pose = studio.looped(idle, count)
        axes = np.array([staff(clip, 2 * math.pi * (frame + 1) / count) for frame in range(count)])
        low = spots(count, 0.02, -0.34, 1.12)
        studio.swivel(pose, (SPINE, SPINE1, SPINE2), (0, 1, 0), (0.07 * axes[:, 0],) * 3)
        across, up, ahead = axes.T
        return studio.hands(pose, low, low + 0.36 * np.stack([across, -ahead, up], -1), wide=0.9)

    pole = bearing("swing", 48)
    hold = bearing("drift", 60)

    count = 45
    spread = studio.looped(idle, count)
    tug = np.sin(beat(count, 2))
    studio.nod(spread, -0.1)
    studio.hands(spread, spots(count, 0.52 + 0.02 * tug, -0.14, 1.88 + 0.05 * tug), spots(count, -0.52 + 0.02 * tug, -0.14, 1.88 - 0.05 * tug), wide=0.8, drop=0.8)

    walk = studio.take("walk_neutral_01", 1, 35, loop=False, seconds=1.2)
    walk = studio.grounded(walk)
    walk.root[:, 1] -= np.linspace(walk.root[0, 1], walk.root[-1, 1], walk.count) - walk.root[:, 1].mean()

    return {
        "idle": idle,
        "hips": hips,
        "look": look,
        "folded": folded,
        "rail": rail,
        "clap": clap,
        "clapHigh": clap_high,
        "armsUp": arms_up,
        "cheer": cheer,
        "jump": jump,
        "pump": pump,
        "fist": fist,
        "wave": wave,
        "point": point,
        "film": film,
        "filmOne": film_one,
        "drink": drink,
        "talk": talk,
        "shout": shout,
        "pole": pole,
        "hold": hold,
        "spread": spread,
        "walk": walk,
    }


def grass(studio, seats, stands):
    def lowered(source, count):
        pose = studio.looped(source, count)
        pose.root[:, 2] -= 0.47
        pose.root[:, 1] = 0.26
        for name, side in (("L", 1), ("R", -1)):
            studio.limb(pose, LEGS[name], spots(count, side * 0.13, -0.24, 0.1), spots(count, side * 0.25, -0.5, 1.0))
        return pose

    rest = lowered(seats["sitRest"], 90)
    drift = np.sin(beat(90))
    studio.lean(rest, 0.12)
    studio.hands(rest, spots(90, 0.1, -0.2, 0.52 + 0.004 * drift), spots(90, -0.06, -0.22, 0.5 + 0.004 * drift), wide=1.0)
    clap = lowered(seats["sitClap"], seats["sitClap"].count)
    return {"grass": rest, "grassClap": clap}


def everything(work):
    studio = Studio(work)
    seats = seated(studio)
    stands = standing(studio)
    return studio, {**seats, **rising(studio), **stands, **grass(studio, seats, stands)}
