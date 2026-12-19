import * as THREE from "three/webgpu";

import {
  fieldKerbs,
  type KerbRow as ShapeRow,
  type KerbStyle,
  kerbGeometry,
  kerbKindOf,
  kerbStrip,
} from "./kerb-shape.ts";

const builtLift = 0.008;
const builtColumns = [0, 0.0833, 0.3333, 0.875, 1];
const builtRise = [0, 0.007, 0.016, 0.02, 0.02];
const columnSteps = 24;
const rowStep = 100;
const rowReach = 2.5;
const sameVertex = 1e-3;
const alongMetres = 5;

export type KerbRow = ShapeRow;

export interface BuiltRow {
  points: (THREE.Vector3 | null)[];
  along: number;
}

const up = new THREE.Vector3(0, 1, 0);

function columnOf(u: number): number {
  const step = Math.round(u * columnSteps);
  return builtColumns.findIndex((c) => Math.round(c * columnSteps) === step);
}

function builtHeight(column: number, taper: number): number {
  return builtLift + (builtRise[column] ?? 0) * taper;
}

function solveRow(points: THREE.Vector3[], along: number): KerbRow {
  const p0 = points[0] ?? new THREE.Vector3();
  const p2 = points[2] ?? p0;
  const p4 = points[4] ?? p0;
  const u2 = builtColumns[2] ?? 0;
  const rise2 = builtRise[2] ?? 0;
  const rise4 = builtRise[4] ?? 0;
  const y0 = p0.y - builtLift;
  const a = p4.y - builtLift;
  const b = p2.y - builtLift - y0 * (1 - u2);
  const taper = THREE.MathUtils.clamp(
    (b - u2 * a) / (rise2 - u2 * rise4),
    0,
    1,
  );
  const inner = p0.clone().addScaledVector(up, -builtLift);
  const outer = p4.clone().addScaledVector(up, -builtHeight(4, taper));
  return { inner, outer, taper, along };
}

export function builtPoint(row: KerbRow, column: number): THREE.Vector3 {
  return row.inner
    .clone()
    .lerp(row.outer, builtColumns[column] ?? 0)
    .addScaledVector(up, builtHeight(column, row.taper));
}

function groupByAlong(uv: THREE.BufferAttribute): Map<number, number[]> {
  const groups = new Map<number, number[]>();
  for (let i = 0; i < uv.count; i++) {
    const key = Math.round(uv.getY(i) * rowStep);
    const list = groups.get(key) ?? [];
    list.push(i);
    groups.set(key, list);
  }
  return groups;
}

function rowStarts(
  members: number[],
  key: number,
  at: (i: number) => THREE.Vector3,
  uv: THREE.BufferAttribute,
): BuiltRow[] {
  const starts: BuiltRow[] = [];
  for (const i of members) {
    if (columnOf(uv.getX(i)) !== 0) continue;
    const p = at(i);
    const known = starts.some(
      (r) => (r.points[0]?.distanceTo(p) ?? Infinity) < sameVertex,
    );
    if (known) continue;
    const points: (THREE.Vector3 | null)[] = builtColumns.map(() => null);
    points[0] = p;
    starts.push({ points, along: key / rowStep });
  }
  return starts;
}

function nearestRow(rows: BuiltRow[], p: THREE.Vector3): number {
  let best = -1;
  let bestDistance = rowReach;
  rows.forEach((row, i) => {
    const distance = row.points[0]?.distanceTo(p) ?? Infinity;
    if (distance < bestDistance) {
      best = i;
      bestDistance = distance;
    }
  });
  return best;
}

function claim(row: BuiltRow, column: number, p: THREE.Vector3): boolean {
  const known = row.points[column];
  if (!known) {
    row.points[column] = p;
    return true;
  }
  return known.distanceTo(p) <= sameVertex;
}

export function readRows(geometry: THREE.BufferGeometry): {
  rows: BuiltRow[];
  rowOf: Int32Array;
} {
  const position = geometry.getAttribute("position") as THREE.BufferAttribute;
  const uv = geometry.getAttribute("uv") as THREE.BufferAttribute;
  const at = (i: number) =>
    new THREE.Vector3().fromBufferAttribute(position, i);
  const rows: BuiltRow[] = [];
  const rowOf = new Int32Array(position.count).fill(-1);
  for (const [key, members] of groupByAlong(uv)) {
    const starts = rowStarts(members, key, at, uv);
    for (const i of members) {
      const column = columnOf(uv.getX(i));
      const p = at(i);
      const near = column < 0 ? -1 : nearestRow(starts, p);
      const row = starts[near];
      if (row && claim(row, column, p)) rowOf[i] = rows.length + near;
    }
    rows.push(...starts);
  }
  return { rows, rowOf };
}

function rowPairs(
  geometry: THREE.BufferGeometry,
  rowOf: Int32Array,
): [number, number][] {
  const index = geometry.getIndex();
  const count = index?.count ?? geometry.getAttribute("position").count;
  const vertex = (k: number) => (index ? index.getX(k) : k);
  const pairs = new Map<string, [number, number]>();
  for (let k = 0; k < count; k += 3) {
    const found = new Set(
      [0, 1, 2].map((j) => rowOf[vertex(k + j)] ?? -1).filter((r) => r >= 0),
    );
    if (found.size !== 2) continue;
    const [a = 0, b = 0] = [...found].sort((x, y) => x - y);
    pairs.set(`${String(a)}:${String(b)}`, [a, b]);
  }
  return [...pairs.values()];
}

export function kerbRows(geometry: THREE.BufferGeometry): {
  rows: KerbRow[];
  pairs: [number, number][];
  built: BuiltRow[];
} {
  const { rows: built, rowOf } = readRows(geometry);
  const complete = built.map((row) => row.points.every((p) => p !== null));
  const rows = built.map((row) =>
    solveRow(
      row.points.map((p) => p ?? new THREE.Vector3()),
      row.along,
    ),
  );
  const pairs = rowPairs(geometry, rowOf).filter(
    ([a, b]) => complete[a] === true && complete[b] === true,
  );
  return { rows, pairs, built };
}

function chains(count: number, pairs: [number, number][]): number[][] {
  const links = Array.from({ length: count }, () => [] as number[]);
  for (const [a, b] of pairs) {
    links[a]?.push(b);
    links[b]?.push(a);
  }
  const seen = new Uint8Array(count);
  const walk = (from: number) => {
    const chain: number[] = [];
    let at: number | undefined = from;
    while (at !== undefined && !seen[at]) {
      seen[at] = 1;
      chain.push(at);
      at = links[at]?.find((next) => !seen[next]);
    }
    return chain;
  };
  const out: number[][] = [];
  const ends = links
    .map((list, i) => (list.length === 1 ? i : -1))
    .filter((i) => i >= 0);
  for (const i of ends) if (!seen[i]) out.push(walk(i));
  links.forEach((list, i) => {
    if (list.length > 0 && !seen[i]) out.push(walk(i));
  });
  return out.filter((chain) => chain.length > 1);
}

function kerbChains(geometry: THREE.BufferGeometry): ShapeRow[][] {
  const { rows, pairs } = kerbRows(geometry);
  return chains(rows.length, pairs).map((chain) => {
    const list = chain.flatMap((i) => {
      const row = rows[i];
      return row ? [{ ...row, along: row.along * alongMetres }] : [];
    });
    const first = list[0];
    const last = list.at(-1);
    return first && last && first.along > last.along ? list.reverse() : list;
  });
}

export function reliefKerbs(
  geometry: THREE.BufferGeometry,
  style: KerbStyle = fieldKerbs,
): THREE.BufferGeometry[] {
  return kerbChains(geometry).map((rows) =>
    kerbGeometry(kerbStrip(rows, kerbKindOf(rows, style), style.skirt)),
  );
}
