import numpy as np
from scipy.sparse import csr_matrix
from scipy.spatial import cKDTree


def pairs_of(faces, count):
    ring = np.stack([faces, np.roll(faces, -1, axis=1)], axis=-1).reshape(-1, 2)
    ring = np.sort(ring[ring[:, 0] != ring[:, 1]], axis=1)
    edges = np.unique(ring, axis=0)
    cross = np.concatenate([faces[:, [0, 2]], faces[:, [1, 3]]])
    shear = np.unique(np.sort(cross, axis=1), axis=0)
    quads = [[] for _ in range(count)]
    for q, face in enumerate(faces):
        for v in set(face.tolist()):
            quads[v].append(q)
    near = [[] for _ in range(count)]
    for a, b in edges:
        near[a].append(b)
        near[b].append(a)
    skip = []
    for v in range(count):
        if len(near[v]) != 4 or len(quads[v]) != 4:
            continue
        sets = {n: {q for q in quads[v] if n in faces[q]} for n in near[v]}
        first = near[v][0]
        other = next((n for n in near[v][1:] if not sets[first] & sets[n]), None)
        if other is None:
            continue
        rest = [n for n in near[v][1:] if n != other]
        skip.append((first, other))
        skip.append(tuple(rest))
    return edges, shear, np.array(skip)


class Springs:
    def __init__(self, pairs, rest, count, push, pull):
        self.i, self.j = pairs[:, 0], pairs[:, 1]
        self.rest = rest
        self.push = push
        self.pull = pull
        n = len(pairs)
        rows = np.concatenate([self.i, self.j])
        cols = np.concatenate([np.arange(n), np.arange(n)])
        self.gather = csr_matrix((np.concatenate([np.ones(n), -np.ones(n)]), (rows, cols)), shape=(count, n))
        self.weight = np.bincount(rows, minlength=count) * max(push, pull)

    def correction(self, x):
        d = x[self.i] - x[self.j]
        length = np.linalg.norm(d, axis=1)
        gap = length - self.rest
        stiff = np.where(gap > 0, self.pull, self.push)
        move = (-0.5 * stiff * gap / np.maximum(length, 1e-9))[:, None] * d
        return self.gather @ move


def settle(
    start,
    faces,
    rest,
    body,
    normals,
    pinned,
    gap,
    rounds=900,
    scale=None,
    push=0.75,
    shear=0.25,
    bend=0.06,
    obstacle=None,
    apart=0.0,
    seed=7,
    relax=1.35,
    drag=0.9,
):
    count = len(start)
    edges, cross, skip = pairs_of(faces, count)
    scale = np.ones(count) if scale is None else scale

    def lengths(pairs):
        return np.linalg.norm(rest[pairs[:, 0]] - rest[pairs[:, 1]], axis=1) * (scale[pairs[:, 0]] + scale[pairs[:, 1]]) / 2

    springs = [
        Springs(edges, lengths(edges), count, push, 1.0),
        Springs(cross, lengths(cross), count, shear * 0.7, shear),
        Springs(skip, lengths(skip), count, bend, bend * 0.3),
    ]
    total = sum(s.weight for s in springs)
    tree = cKDTree(body)
    rng = np.random.default_rng(seed)
    x = start + rng.normal(0, 1, start.shape) * 1e-4
    free = 1 - pinned[:, None]
    speed = np.zeros_like(x)
    near = None
    rest_tree_rounds = max(rounds - 250, 0)
    for k in range(rounds):
        moved = sum(s.correction(x) for s in springs) * (2 * relax / np.maximum(total, 1e-9))[:, None]
        speed = speed * drag + moved * (1 - drag) * 1.0
        x = x + (moved * 0.6 + speed) * free
        if k % 4 == 0:
            _, near = tree.query(x, k=3)
        depth = ((x[:, None] - body[near]) * normals[near]).sum(axis=-1).mean(axis=1)
        normal = normals[near].mean(axis=1)
        short = np.maximum(gap - depth, 0)
        x = x + normal * (short * 0.9)[:, None] * free
        if obstacle is not None:
            x = x + obstacle(x) * free
        if apart and k >= rest_tree_rounds and k % 5 == 0:
            own = cKDTree(x).query_pairs(apart, output_type="ndarray")
            own = own[np.linalg.norm(rest[own[:, 0]] - rest[own[:, 1]], axis=1) > apart * 3]
            if len(own):
                d = x[own[:, 0]] - x[own[:, 1]]
                length = np.maximum(np.linalg.norm(d, axis=1, keepdims=True), 1e-9)
                move = d / length * (apart - length) * 0.25
                for axis in range(3):
                    x[:, axis] += np.bincount(own[:, 0], move[:, axis], count) - np.bincount(own[:, 1], move[:, axis], count)
    return x
