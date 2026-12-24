import json
import math
import sys
from pathlib import Path

import numpy as np

from clips import staff

COLUMNS, ROWS = 12, 8
WIDE, TALL = 1.5, 1.0
RATE = 15
STEPS = 16
GRAVITY = np.array([0, -9.81, 0])
AIR = 1.7
MASS = 0.13
CLIPS = {"swing": (48, 5), "drift": (60, 4), "spread": (60, 4)}


def edges():
    pairs, soft = [], []
    at = lambda i, j: j * (COLUMNS + 1) + i
    for j in range(ROWS + 1):
        for i in range(COLUMNS + 1):
            for di, dj, give in ((1, 0, 0.0), (0, 1, 0.0), (1, 1, 2e-6), (1, -1, 2e-6), (2, 0, 6e-5), (0, 2, 6e-5)):
                a, b = i + di, j + dj
                if 0 <= a <= COLUMNS and 0 <= b <= ROWS:
                    pairs.append((at(i, j), at(a, b)))
                    soft.append(give)
    return np.array(pairs), np.array(soft)


def coloured(pairs):
    groups, used = [], []
    for index, (a, b) in enumerate(pairs):
        for group, taken in zip(groups, used):
            if a not in taken and b not in taken:
                group.append(index)
                taken.update((a, b))
                break
        else:
            groups.append([index])
            used.append({a, b})
    return [np.array(group) for group in groups]


def anchors(clip, phase):
    rows = np.linspace(0, TALL, ROWS + 1)
    if clip == "spread":
        across = np.linspace(-WIDE / 2, WIDE / 2, COLUMNS + 1)
        tug = 0.03 * np.sin(phase * 2)
        held = np.stack([across * 0.88, tug * across, 0 * across], 1)
        return np.array([ROWS * (COLUMNS + 1), ROWS * (COLUMNS + 1) + COLUMNS]), held[[0, -1]]
    axis = staff(clip, phase)
    reach = 2.6
    held = axis * (reach - TALL + rows)[:, None]
    return np.arange(ROWS + 1) * (COLUMNS + 1), held


def simulate(clip, frames, periods):
    pairs, soft = edges()
    groups = coloured(pairs)
    u = np.linspace(0, WIDE, COLUMNS + 1)
    v = np.linspace(0, TALL, ROWS + 1)
    rest = np.array([[a, b, 0] for b in v for a in u], float)
    length = np.linalg.norm(rest[pairs[:, 0]] - rest[pairs[:, 1]], axis=1)
    pinned, held = anchors(clip, 0.0)
    if clip == "spread":
        places = rest - [WIDE / 2, TALL, 0]
    else:
        side = np.array([1.0, 0, 0])
        places = np.array([held[j] + side * a for j in range(ROWS + 1) for a in u])
    places[:, 2] += 0.01 * np.sin(rest[:, 0] * 9 + rest[:, 1] * 4)
    weight = np.ones(len(rest))
    weight[pinned] = 0
    speed = np.zeros_like(places)
    dt = 1 / RATE / STEPS
    area = WIDE * TALL / (COLUMNS * ROWS)
    taken = []
    grid = lambda p: p.reshape(ROWS + 1, COLUMNS + 1, 3)
    for frame in range(frames * periods):
        for step in range(STEPS):
            phase = 2 * math.pi * (frame + (step + 1) / STEPS) / frames
            wind = {"swing": np.array([0.5, 0, 0.5]), "drift": np.array([2.6, 0.2, 0.9]), "spread": np.array([0.25, 0.05, 0.4])}[clip]
            gust = 1 + 0.35 * math.sin(phase * 3) + 0.2 * math.sin(phase * 5 + 1)
            shaped = grid(places)
            across = np.gradient(shaped, axis=1)
            up = np.gradient(shaped, axis=0)
            normal = np.cross(across, up)
            size = np.linalg.norm(normal, axis=-1, keepdims=True)
            normal = (normal / np.maximum(size, 1e-9)).reshape(-1, 3)
            ripple = 0.5 * np.sin(rest[:, 0] * 5.5 - phase * 8)[:, None] * normal
            flow = wind * gust + ripple - speed
            push = (flow * normal).sum(1, keepdims=True)
            force = AIR * area * (push * np.abs(push)) * normal * 1.1 + 0.05 * area * flow
            speed += dt * (GRAVITY * (0.75 if clip != "spread" else 1) + force / (MASS * area)) * weight[:, None]
            speed *= 0.9992
            before = places.copy()
            places = places + dt * speed
            pinned, held = anchors(clip, phase)
            places[pinned] = held
            for _ in range(2):
                for group in groups:
                    a, b = pairs[group, 0], pairs[group, 1]
                    gap = places[a] - places[b]
                    now = np.linalg.norm(gap, axis=1)
                    total = weight[a] + weight[b] + soft[group] / dt**2
                    fix = ((now - length[group]) / np.maximum(total * now, 1e-9))[:, None] * gap
                    places[a] -= weight[a][:, None] * fix
                    places[b] += weight[b][:, None] * fix
            speed = (places - before) / dt
            if clip == "spread":
                places[:, 2] = np.maximum(places[:, 2], -0.1)
        taken.append(places.copy())
    last = np.array(taken[-frames - frames // 4 :])
    loop = last[-frames:].copy()
    early = last[: frames // 4]
    fade = np.linspace(0, 1, frames // 4, endpoint=True)[:, None, None]
    fade = fade * fade * (3 - 2 * fade)
    loop[-(frames // 4) :] = loop[-(frames // 4) :] * (1 - fade) + early * fade
    return loop


def main(out):
    header, blobs, at = {"columns": COLUMNS, "rows": ROWS, "wide": WIDE, "tall": TALL, "rate": RATE, "scale": 8000, "clips": {}}, [], 0
    for clip, (frames, periods) in CLIPS.items():
        loop = simulate(clip, frames, periods)
        print(clip, loop.shape, loop.min((0, 1)).round(2), loop.max((0, 1)).round(2))
        header["clips"][clip] = [at, frames]
        whole = np.round(loop * header["scale"]).astype(np.int64).reshape(frames, -1)
        step = np.diff(whole, axis=0, prepend=np.zeros((1, whole.shape[1]), np.int64))
        blobs.append(step.astype("<i2").T.tobytes())
        at += frames
    text = json.dumps(header, separators=(",", ":")).encode()
    text += b" " * (-len(text) % 4)
    Path(out).write_bytes(len(text).to_bytes(4, "little") + text + b"".join(blobs))


if __name__ == "__main__":
    main(sys.argv[1])
