import type { Point } from "./open-corner.ts";

interface Solid {
  position: ArrayLike<number>;
  index: ArrayLike<number>;
}

export function* corners({
  position,
  index,
}: Solid): Generator<[Point, number][]> {
  for (let k = 0; k < index.length; k += 3)
    yield [0, 1, 2].map((n) => {
      const at = (index[k + n] ?? 0) * 3;
      return [
        [position[at] ?? 0, position[at + 2] ?? 0],
        position[at + 1] ?? 0,
      ];
    });
}

const cell = 4;

function* cellsUnder(xs: number[], zs: number[]): Generator<string> {
  const at = (v: number) => Math.floor(v / cell);
  for (let i = at(Math.min(...xs)); i <= at(Math.max(...xs)); i++)
    for (let j = at(Math.min(...zs)); j <= at(Math.max(...zs)); j++)
      yield `${String(i)} ${String(j)}`;
}

function heightOn(triangle: [Point, number][], [x, z]: Point): number {
  const [a, b, c] = triangle;
  if (!a || !b || !c) return -Infinity;
  const [ux, uz] = [b[0][0] - a[0][0], b[0][1] - a[0][1]];
  const [vx, vz] = [c[0][0] - a[0][0], c[0][1] - a[0][1]];
  const whole = ux * vz - uz * vx;
  const [dx, dz] = [x - a[0][0], z - a[0][1]];
  const s = (dx * vz - dz * vx) / whole;
  const t = (ux * dz - uz * dx) / whole;
  const within = Math.min(s, t, 1 - s - t) >= -1e-6;
  return within ? a[1] + s * (b[1] - a[1]) + t * (c[1] - a[1]) : -Infinity;
}

export function drawnHeights(part: Solid, points: Point[]): number[] {
  const cells = new Map<string, number[]>();
  points.forEach(([x, z], i) => {
    for (const key of cellsUnder([x], [z]))
      cells.set(key, [...(cells.get(key) ?? []), i]);
  });
  const heights = points.map(() => -Infinity);
  for (const triangle of corners(part)) {
    const xs = triangle.map(([[x]]) => x);
    const zs = triangle.map(([[, z]]) => z);
    for (const key of cellsUnder(xs, zs))
      for (const n of cells.get(key) ?? [])
        heights[n] = Math.max(
          heights[n] ?? -Infinity,
          heightOn(triangle, points[n] ?? [0, 0]),
        );
  }
  return heights;
}
