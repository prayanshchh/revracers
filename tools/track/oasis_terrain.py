import base64
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import binary_dilation, gaussian_filter, map_coordinates
from shapely import contains_xy
from shapely.geometry import Polygon

CELL = 8.0
MARGIN = 208.0
GROWTH = 1.35
FAR_CELL = 160.0
FAR_REACH = 3400.0
REACH = 7000.0
VERGE = 6.0
REACH_PAST = 24.0
FAR_PAST = 84.0
SMOOTHING = 1.0
PASSES = 3
FEATHER = 2.0
PAD_MARGIN = 12.0
PAD_SHARE = 30
STAND_ROW = 0.9
STAND_BACK = 10.0
PADDOCK_BEFORE = 260.0
PADDOCK_AFTER = 80.0
PADDOCK_FRONT = 6.0
PADDOCK_BACK = 80.0
ROAD_STEP = 2.0
ROAD_EDGE = 1.0
DIAGONAL = 1.42
UNIT = 0.01
LEVEL_UNIT = 0.001


def eased(t):
    t = np.clip(t, 0.0, 1.0)
    return t * t * (3 - 2 * t)


class Land:
    def __init__(self, root):
        meta = json.loads((root / "source" / "dem.json").read_text())
        raw = np.asarray(Image.open(root / "source" / "dem.png")).astype(float)
        self.heights = raw * meta["unit"] - meta["offset"]
        self.x0, self.z0, self.cell = meta["x0"], meta["z0"], meta["cell"]

    def __call__(self, x, z):
        where = [(z - self.z0) / self.cell - 0.5, (x - self.x0) / self.cell - 0.5]
        return map_coordinates(self.heights, where, order=1, mode="nearest")


class Lap:
    def __init__(self, track):
        rows = track["centerline"]
        self.length = track["length"]
        self.xz = np.array([[p["x"], p["z"]] for p in rows])
        self.level = np.array([p["y"] for p in rows])
        self.walls = np.array([[p["wallLeft"], p["wallRight"]] for p in rows])
        forward = np.roll(self.xz, -1, 0) - np.roll(self.xz, 1, 0)
        forward /= np.linalg.norm(forward, axis=1)[:, None]
        self.left = np.stack([forward[:, 1], -forward[:, 0]], 1)
        self.corners = [{"side": corner["side"], "rows": corner["rows"]} for corner in track["openCorners"]]

    def rises(self, side):
        out = np.tile([0.0, 1.0, 0.0], (len(self.xz), 1))
        for corner in self.corners:
            if corner["side"] == side:
                for s, near, seam, _, rise, _ in corner["rows"]:
                    out[int(round(s / self.length * len(self.xz)))] = near, seam, rise
        return out

    def cover(self, xs, zs):
        count = len(self.xz)
        shape = (len(zs), len(xs))
        inner = np.zeros(shape)
        deepest = np.full(shape, np.inf)
        nearest = np.full(shape, np.inf)
        total = np.zeros(shape)
        weight = np.zeros(shape)
        cell = xs[1] - xs[0]
        for side, sign in ((0, 1.0), (1, -1.0)):
            walls = self.walls[:, side]
            rises = self.rises(("left", "right")[side])
            rim = self.xz + self.left * (sign * (walls + FAR_PAST))[:, None]
            for a in range(count):
                b = (a + 1) % count
                for corners, ahead, out in (
                    ((self.xz[a], self.xz[b], rim[b]), (0.0, 1.0, 1.0), (0.0, 0.0, 1.0)),
                    ((self.xz[a], rim[b], rim[a]), (0.0, 1.0, 0.0), (0.0, 1.0, 1.0)),
                ):
                    (ax, az), (bx, bz), (cx, cz) = corners
                    whole = (bx - ax) * (cz - az) - (bz - az) * (cx - ax)
                    if abs(whole) < 1e-9:
                        continue
                    i0 = max(int(np.ceil((min(ax, bx, cx) - xs[0]) / cell)), 0)
                    i1 = min(int(np.floor((max(ax, bx, cx) - xs[0]) / cell)), len(xs) - 1)
                    j0 = max(int(np.ceil((min(az, bz, cz) - zs[0]) / cell)), 0)
                    j1 = min(int(np.floor((max(az, bz, cz) - zs[0]) / cell)), len(zs) - 1)
                    if i1 < i0 or j1 < j0:
                        continue
                    x, z = np.meshgrid(xs[i0 : i1 + 1], zs[j0 : j1 + 1])
                    wb = ((x - ax) * (cz - az) - (z - az) * (cx - ax)) / whole
                    wc = ((bx - ax) * (z - az) - (bz - az) * (x - ax)) / whole
                    wa = 1 - wb - wc
                    held = (wa >= -1e-6) & (wb >= -1e-6) & (wc >= -1e-6)
                    if not held.any():
                        continue
                    front = wa * ahead[0] + wb * ahead[1] + wc * ahead[2]
                    wall = walls[a] * (1 - front) + walls[b] * front
                    lateral = (wa * out[0] + wb * out[1] + wc * out[2]) * (wall + FAR_PAST)
                    beyond = lateral - wall
                    level = self.level[a] * (1 - front) + self.level[b] * front
                    if rises[a][2] or rises[b][2]:
                        near, seam, rise = (p * (1 - front) + q * front for p, q in zip(rises[a], rises[b]))
                        level = level + rise * np.maximum(lateral - near, 0) / (seam - near)
                    block = (slice(j0, j1 + 1), slice(i0, i1 + 1))
                    deeper = held & (beyond <= 0) & (beyond < deepest[block])
                    deepest[block] = np.where(deeper, beyond, deepest[block])
                    inner[block] = np.where(deeper, level, inner[block])
                    pull = np.where(held & (beyond > 0), 1 / np.maximum(beyond, 1e-6) - 1 / FAR_PAST, 0.0)
                    total[block] += pull * level
                    weight[block] += pull
                    nearest[block] = np.where(held, np.minimum(nearest[block], beyond), nearest[block])
        return np.where(np.isfinite(deepest), inner, total / np.maximum(weight, 1e-12)), nearest

    def band(self, start, end, side, near, far):
        count = len(self.xz)
        step = self.length / count
        rows = (int(start // step) + np.arange(int(((end - start) % self.length) // step) + 1)) % count
        wall = self.walls[rows, 0 if side > 0 else 1]
        inner = self.xz[rows] + self.left[rows] * (side * near(wall))[:, None]
        outer = self.xz[rows] + self.left[rows] * (side * far(wall))[:, None]
        return np.vstack([inner, outer[::-1]]), self.level[rows]

    def behind(self, a, b, depth):
        middle = (a + b) / 2
        away = middle - self.xz[np.argmin(np.linalg.norm(self.xz - middle, axis=1))]
        across = np.array([b[1] - a[1], a[0] - b[0]]) / np.linalg.norm(b - a)
        back = across * depth * np.sign(across @ away)
        return np.array([a, b, b + back, a + back])


def ringed(flat):
    return np.array(flat, float).reshape(-1, 2)


def lined(flat):
    points = ringed(flat)
    lengths = np.linalg.norm(np.diff(points, axis=0), axis=1)
    along = np.concatenate([[0.0], np.cumsum(lengths)])
    if along[-1] <= 0:
        return points[:1], np.zeros((1, 2))
    at = np.linspace(0.0, along[-1], int(along[-1] // ROAD_STEP) + 2)
    path = np.stack([np.interp(at, along, points[:, 0]), np.interp(at, along, points[:, 1])], 1)
    forward = np.gradient(path, axis=0)
    forward /= np.maximum(np.linalg.norm(forward, axis=1), 1e-9)[:, None]
    return path, np.stack([forward[:, 1], -forward[:, 0]], 1)


class Plan:
    def __init__(self, root, lap):
        plan = root / "venue.json"
        venue = json.loads(plan.read_text()) if plan.exists() else {}
        self.follow = self.stands(root, venue, lap)
        ponds = [ringed(pond) for pond in venue.get("ponds") or []]
        yards = [ringed(yard["ring"]) for yard in (venue.get("support") or {}).get("yards") or []]
        self.level = [(pond, None) for pond in ponds]
        self.paved = [ringed(shape["ring"]) for key in ("lots", "lawns") for shape in venue.get(key) or []]
        self.paved += ponds + yards
        paddock = venue.get("paddock")
        if paddock:
            front = paddock["front"] - PADDOCK_FRONT
            back = paddock["front"] + paddock["depth"] + PADDOCK_BACK
            ring, level = lap.band(
                paddock["from"] - PADDOCK_BEFORE,
                paddock["end"] + PADDOCK_AFTER,
                -1,
                lambda wall: np.full(len(wall), front),
                lambda wall: np.full(len(wall), back),
            )
            self.level.append((ring, float(level.min())))
            self.paved.append(ring)
        extra = root / "source" / "pads.json"
        if extra.exists():
            self.level += [(ringed(pad["ring"]), pad.get("level")) for pad in json.loads(extra.read_text())]
        self.roads = [
            (lined(road["line"]), road["width"])
            for key in ("roads", "raceways")
            for road in venue.get(key) or []
        ]

    def stands(self, root, venue, lap):
        built = root / "stands.json"
        if not built.exists():
            return [
                lap.band(
                    stand["from"],
                    stand["to"],
                    stand["side"],
                    lambda wall: wall,
                    lambda wall, deep=stand["gap"] + stand["rows"] * STAND_ROW + STAND_BACK: wall + deep,
                )[0]
                for stand in venue.get("stands") or []
            ]
        plan = json.loads(built.read_text())
        rings = []
        main = plan.get("main")
        if main:
            a, b = np.array(main["front"], float)
            rings.append(lap.behind(a, b, main["depth"]))
        for stand in plan.get("light") or []:
            a, b = np.array(stand["front"], float)
            back = np.array(stand["back"], float) - a
            rings.append(np.array([a, b, b + back, a + back]))
        return rings


def covered(ring, margin, xs, zs):
    if len(ring) < 3:
        return None
    shape = Polygon(ring).buffer(margin)
    x0, z0, x1, z1 = shape.bounds
    columns = np.flatnonzero((xs >= x0) & (xs <= x1))
    rows = np.flatnonzero((zs >= z0) & (zs <= z1))
    if not len(columns) or not len(rows):
        return None
    gx, gz = np.meshgrid(xs[columns], zs[rows])
    inside = contains_xy(shape, gx, gz)
    if not inside.any():
        return None
    return (slice(rows[0], rows[-1] + 1), slice(columns[0], columns[-1] + 1)), inside


def slot(lines, values):
    return np.clip(np.searchsorted(lines, values, side="right") - 1, 0, len(lines) - 2)


def edge():
    out, gap, total = [], CELL, 0.0
    while total < REACH:
        gap *= GROWTH
        if total < FAR_REACH:
            gap = min(gap, FAR_CELL)
        total += gap
        out.append(round(total, 2))
    return np.array(out)


def lines(low, count, rim):
    high = low + (count - 1) * CELL
    return np.concatenate([low - rim[::-1], low + np.arange(count) * CELL, high + rim])


def packed(values, unit):
    whole = np.round(np.asarray(values, float).ravel() / unit).astype(np.int64)
    steps = np.diff(whole, prepend=0)
    if np.abs(steps).max() > 32767:
        raise ValueError("a step does not fit sixteen bits")
    return base64.b64encode(steps.astype("<i2").tobytes()).decode()


def bits(mask):
    return base64.b64encode(np.packbits(mask.ravel()).tobytes()).decode()


class Terrain:
    def __init__(self, root):
        self.track = json.loads((root / "track.json").read_text())
        self.lap = Lap(self.track)
        land = Land(root)
        plan = Plan(root, self.lap)
        low = np.floor((self.lap.xz.min(0) - MARGIN) / CELL) * CELL
        high = np.ceil((self.lap.xz.max(0) + MARGIN) / CELL) * CELL
        self.low = low
        self.columns, self.rows = (np.round((high - low) / CELL).astype(int) + 1).tolist()
        self.rim = edge()
        self.xs = lines(low[0], self.columns, self.rim)
        self.zs = lines(low[1], self.rows, self.rim)
        x, z = np.meshgrid(self.xs, self.zs)
        self.ground = land(x.ravel(), z.ravel()).reshape(x.shape)
        self.shelf = np.zeros(x.shape, bool)
        self.under = np.zeros(x.shape, bool)
        self.paved = np.zeros(x.shape, bool)
        self.shape_core(plan, land)
        self.pave(plan)

    def shape_core(self, plan, land):
        n = len(self.rim)
        core = (slice(n, n + self.rows), slice(n, n + self.columns))
        xs, zs = self.xs[core[1]], self.zs[core[0]]
        x, z = np.meshgrid(xs, zs)
        level, beyond = self.lap.cover(xs, zs)
        share = eased((beyond - REACH_PAST) / (FAR_PAST - REACH_PAST))
        shelf = binary_dilation(beyond <= REACH_PAST, np.ones((3, 3), bool))
        held = shelf.copy()
        verge = binary_dilation(beyond <= VERGE, np.ones((3, 3), bool), iterations=2)
        road = binary_dilation(beyond <= VERGE, np.ones((3, 3), bool))
        for ring in plan.follow:
            found = covered(ring, PAD_MARGIN, xs, zs)
            if found:
                block, inside = found
                share[block] = np.where(inside & np.isfinite(beyond[block]), 0.0, share[block])
                held[block] |= inside
        share = np.where(held, share, gaussian_filter(share, FEATHER, mode="nearest"))
        ground = level * (1 - share) + land(x.ravel(), z.ravel()).reshape(x.shape) * share
        for ring, chosen in plan.level:
            found = covered(ring, PAD_MARGIN, xs, zs)
            if not found:
                continue
            block, inside = found
            free = inside & ~road[block]
            if not free.any():
                continue
            flat = np.percentile(ground[block][free], PAD_SHARE) if chosen is None else chosen
            ground[block] = np.where(free, flat, ground[block])
            held[block] |= inside
        for _ in range(PASSES):
            ground = np.where(held, ground, gaussian_filter(ground, SMOOTHING, mode="nearest"))
        self.ground[core] = ground
        self.shelf[core] = verge
        self.under[core] = beyond <= VERGE

    def pave(self, plan):
        spans = np.maximum(np.gradient(self.xs)[None, :], np.gradient(self.zs)[:, None])
        for ring in plan.paved:
            centre = ring.mean(0)
            size = spans[slot(self.zs, centre[1]), slot(self.xs, centre[0])]
            found = covered(ring, DIAGONAL * size, self.xs, self.zs)
            if found:
                block, inside = found
                self.paved[block] |= inside
        for (path, left), width in plan.roads:
            for lateral in np.linspace(-width / 2 - ROAD_EDGE, width / 2 + ROAD_EDGE, 5):
                points = path + left * lateral
                i = slot(self.xs, points[:, 0])
                j = slot(self.zs, points[:, 1])
                for di in (0, 1):
                    for dj in (0, 1):
                        self.paved[j + dj, i + di] = True
        self.paved &= ~self.under

    def __call__(self, x, z):
        x, z = np.asarray(x, float), np.asarray(z, float)
        i, j = slot(self.xs, x), slot(self.zs, z)
        a = np.clip((x - self.xs[i]) / (self.xs[i + 1] - self.xs[i]), 0.0, 1.0)
        b = np.clip((z - self.zs[j]) / (self.zs[j + 1] - self.zs[j]), 0.0, 1.0)
        here, east, south, across = (
            self.ground[j, i],
            self.ground[j, i + 1],
            self.ground[j + 1, i],
            self.ground[j + 1, i + 1],
        )
        return np.where(
            a + b <= 1.0,
            here + (east - here) * a + (south - here) * b,
            across + (south - across) * (1.0 - a) + (east - across) * (1.0 - b),
        )

    def document(self):
        lap = self.lap
        return {
            "unit": UNIT,
            "x": float(self.low[0]),
            "z": float(self.low[1]),
            "cell": CELL,
            "columns": self.columns,
            "rows": self.rows,
            "edge": self.rim.tolist(),
            "heights": packed(self.ground, UNIT),
            "shelf": bits(self.shelf),
            "under": bits(self.under),
            "paved": bits(self.paved),
            "lap": {
                "verge": VERGE,
                "length": lap.length,
                "corners": lap.corners,
                "levelUnit": LEVEL_UNIT,
                "x": packed(lap.xz[:, 0], UNIT),
                "z": packed(lap.xz[:, 1], UNIT),
                "level": packed(lap.level, LEVEL_UNIT),
                "left": packed(lap.walls[:, 0], UNIT),
                "right": packed(lap.walls[:, 1], UNIT),
            },
        }


def main():
    root = Path(sys.argv[1] if len(sys.argv) > 1 else "content/tracks/pearl-oasis")
    terrain = Terrain(root)
    text = json.dumps(terrain.document(), separators=(",", ":")) + "\n"
    (root / "terrain.json").write_text(text)
    print(json.dumps({
        "bytes": len(text),
        "nodes": list(terrain.ground.shape[::-1]),
        "core": [terrain.columns, terrain.rows],
        "lowest": round(float(terrain.ground.min()), 2),
        "highest": round(float(terrain.ground.max()), 2),
        "under": int(terrain.under.sum()),
        "paved": int(terrain.paved.sum()),
    }))


if __name__ == "__main__":
    main()
