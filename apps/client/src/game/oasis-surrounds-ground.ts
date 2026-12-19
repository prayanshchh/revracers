import { Builder, type Part, type Station, up } from "./training-layout.ts";

type Ground = (x: number, z: number) => number;

const reach = 1400;
const border = 220;
const cell = 16;
const bucket = 60;
const search = 2;
const sink = 0.035;
const fadeFrom = 3;
const fadeTo = 24;

function nearestBeyond(
  buckets: Map<string, Station[]>,
  x: number,
  z: number,
): number {
  const bx = Math.floor(x / bucket);
  const bz = Math.floor(z / bucket);
  let best = Infinity;
  let beyond = Infinity;
  for (let i = -search; i <= search; i++)
    for (let j = -search; j <= search; j++)
      for (const station of buckets.get(
        `${String(bx + i)},${String(bz + j)}`,
      ) ?? []) {
        const dx = x - station.x;
        const dz = z - station.z;
        const distance = dx * dx + dz * dz;
        if (distance >= best) continue;
        best = distance;
        const lateral = dx * station.lx + dz * station.lz;
        beyond =
          Math.abs(lateral) -
          (lateral > 0 ? station.wallLeft : station.wallRight);
      }
  return beyond;
}

function weight(beyond: number): number {
  const t = Math.min(1, Math.max(0, (beyond - fadeFrom) / (fadeTo - fadeFrom)));
  return t * t * (3 - 2 * t);
}

interface Grid {
  x0: number;
  z0: number;
  columns: number;
  rows: number;
  weights: Float32Array;
}

function bucketsOf(list: Station[]): Map<string, Station[]> {
  const buckets = new Map<string, Station[]>();
  for (const station of list) {
    const key = `${String(Math.floor(station.x / bucket))},${String(Math.floor(station.z / bucket))}`;
    const held = buckets.get(key) ?? [];
    held.push(station);
    buckets.set(key, held);
  }
  return buckets;
}

function gridOf(list: Station[]): Grid {
  const buckets = bucketsOf(list);
  const xs = list.map((p) => p.x);
  const zs = list.map((p) => p.z);
  const x0 = Math.floor((Math.min(...xs) - reach) / cell) * cell;
  const z0 = Math.floor((Math.min(...zs) - reach) / cell) * cell;
  const columns = Math.ceil((Math.max(...xs) + reach - x0) / cell) + 1;
  const rows = Math.ceil((Math.max(...zs) + reach - z0) / cell) + 1;
  const weights = new Float32Array(columns * rows);
  const rim = (k: number, count: number) =>
    Math.min(1, (Math.min(k, count - 1 - k) * cell) / border);
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < columns; c++)
      weights[r * columns + c] =
        weight(nearestBeyond(buckets, x0 + c * cell, z0 + r * cell)) *
        rim(r, rows) *
        rim(c, columns);
  return { x0, z0, columns, rows, weights };
}

export function oasisGroundDetail(list: Station[], ground: Ground): Part {
  const { x0, z0, columns, rows, weights } = gridOf(list);
  const mesh = new Builder(2);
  const index = new Int32Array(columns * rows).fill(-1);
  const at = (r: number, c: number) => weights[r * columns + c] ?? 0;
  const vertexAt = (r: number, c: number) => {
    const k = r * columns + c;
    const known = index[k] ?? -1;
    if (known >= 0) return known;
    const x = x0 + c * cell;
    const z = z0 + r * cell;
    const made = mesh.count;
    mesh.vertex([x, ground(x, z) - sink, z], up, [
      [x, z],
      [at(r, c), 0],
    ]);
    index[k] = made;
    return made;
  };
  for (let r = 0; r + 1 < rows; r++)
    for (let c = 0; c + 1 < columns; c++) {
      if (at(r, c) + at(r, c + 1) + at(r + 1, c) + at(r + 1, c + 1) <= 0)
        continue;
      const a = vertexAt(r, c);
      const b = vertexAt(r, c + 1);
      const d = vertexAt(r + 1, c);
      const e = vertexAt(r + 1, c + 1);
      mesh.index.push(a, d, b, b, d, e);
    }
  return mesh.part("desert ground detail", "track oasis ground detail");
}
