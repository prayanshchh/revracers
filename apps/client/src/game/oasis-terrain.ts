import data from "../../../../content/tracks/pearl-oasis/terrain.json";
import type { Part } from "./training-layout.ts";

const hashCell = 32;
const meshDrop = 0.06;
const pavedDrop = 0.18;
const underDrop = 0.15;
const underSpread = 1;
const longestEdge = 8;
const keySpan = 67108864;
const surfaces = new Set([
  "lot surface",
  "service roads",
  "lawns",
  "lamp pools",
]);
const props = new Set([
  "lot cars white",
  "lot cars silver",
  "lot cars dark",
  "lot glass",
  "lot poles",
  "lot lamps",
  "road lamp posts",
  "road lamps",
  "lamp bulbs",
  "distant towns",
  "distant stacks",
  "distant flares",
]);

function unpacked(text: string, unit: number): Float32Array {
  const bytes = Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
  const steps = new Int16Array(bytes.buffer);
  const out = new Float32Array(steps.length);
  let sum = 0;
  steps.forEach((step, i) => {
    sum += step;
    out[i] = sum * unit;
  });
  return out;
}

const flags = (text: string) =>
  Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
const flagged = (mask: Uint8Array, k: number) =>
  (((mask[k >> 3] ?? 0) >> (7 - (k & 7))) & 1) === 1;

const rim = data.edge.length;

function axis(low: number, count: number): Float64Array {
  const high = low + (count - 1) * data.cell;
  const out = new Float64Array(count + rim * 2);
  data.edge.forEach((reach, k) => {
    out[rim - 1 - k] = low - reach;
    out[rim + count + k] = high + reach;
  });
  for (let k = 0; k < count; k++) out[rim + k] = low + k * data.cell;
  return out;
}

const xs = axis(data.x, data.columns);
const zs = axis(data.z, data.rows);
const columns = xs.length;
const rows = zs.length;
const ground = unpacked(data.heights, data.unit);
const shelf = flags(data.shelf);
const under = flags(data.under);
const paved = flags(data.paved);
const lap = {
  x: unpacked(data.lap.x, data.unit),
  z: unpacked(data.lap.z, data.unit),
  level: unpacked(data.lap.level, data.lap.levelUnit),
  left: unpacked(data.lap.left, data.unit),
  right: unpacked(data.lap.right, data.unit),
};
const lapRows = lap.x.length;

const at = (list: ArrayLike<number>, k: number): number => list[k] ?? 0;

function searched(lines: Float64Array, from: number, to: number, v: number) {
  let a = from;
  let b = to;
  if (v <= at(lines, a)) return a;
  if (v >= at(lines, b)) return b;
  while (b - a > 1) {
    const middle = (a + b) >> 1;
    if (at(lines, middle) <= v) a = middle;
    else b = middle;
  }
  return a + (v - at(lines, a)) / (at(lines, b) - at(lines, a));
}

function slot(lines: Float64Array, low: number, count: number, v: number) {
  const u = (v - low) / data.cell;
  if (u >= 0 && u <= count - 1) return rim + u;
  return u < 0
    ? searched(lines, 0, rim, v)
    : searched(lines, rim + count - 1, lines.length - 1, v);
}

function land(x: number, z: number): number {
  const u = slot(xs, data.x, data.columns, x);
  const v = slot(zs, data.z, data.rows, z);
  const i = Math.min(Math.floor(u), columns - 2);
  const j = Math.min(Math.floor(v), rows - 2);
  const a = u - i;
  const b = v - j;
  const k = j * columns + i;
  const east = at(ground, k + 1);
  const south = at(ground, k + columns);
  if (a + b <= 1) {
    const here = at(ground, k);
    return here + (east - here) * a + (south - here) * b;
  }
  const across = at(ground, k + columns + 1);
  return across + (south - across) * (1 - a) + (east - across) * (1 - b);
}

function nodeAt(x: number, z: number): number {
  const i = Math.round(slot(xs, data.x, data.columns, x));
  const j = Math.round(slot(zs, data.z, data.rows, z));
  return j * columns + i;
}

const cellKey = (i: number, j: number) => i * 4096 + j;
const cellOf = (v: number) => Math.floor(v / hashCell) + 2048;

function rims(): [Float32Array, Float32Array] {
  const left = new Float32Array(lapRows * 2);
  const right = new Float32Array(lapRows * 2);
  for (let row = 0; row < lapRows; row++) {
    const next = (row + 1) % lapRows;
    const last = (row + lapRows - 1) % lapRows;
    const dx = at(lap.x, next) - at(lap.x, last);
    const dz = at(lap.z, next) - at(lap.z, last);
    const size = Math.hypot(dx, dz);
    const edge = (far: number) => [
      at(lap.x, row) + (dz / size) * far,
      at(lap.z, row) - (dx / size) * far,
    ];
    left.set(edge(at(lap.left, row) + data.lap.verge), row * 2);
    right.set(edge(-at(lap.right, row) - data.lap.verge), row * 2);
  }
  return [left, right];
}

const reaches = rims();

function hashed(): Map<number, number[]> {
  const cells = new Map<number, number[]>();
  for (let row = 0; row < lapRows; row++) {
    const next = (row + 1) % lapRows;
    reaches.forEach((reach, side) => {
      const px = [
        at(lap.x, row),
        at(lap.x, next),
        at(reach, row * 2),
        at(reach, next * 2),
      ];
      const pz = [
        at(lap.z, row),
        at(lap.z, next),
        at(reach, row * 2 + 1),
        at(reach, next * 2 + 1),
      ];
      for (let i = cellOf(Math.min(...px)); i <= cellOf(Math.max(...px)); i++)
        for (
          let j = cellOf(Math.min(...pz));
          j <= cellOf(Math.max(...pz));
          j++
        ) {
          const key = cellKey(i, j);
          const list = cells.get(key);
          if (list) list.push(row * 2 + side);
          else cells.set(key, [row * 2 + side]);
        }
    });
  }
  return cells;
}

const cells = hashed();

function weights(
  x: number,
  z: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
  cx: number,
  cz: number,
): [number, number, number] | null {
  const whole = (bx - ax) * (cz - az) - (bz - az) * (cx - ax);
  if (Math.abs(whole) < 1e-9) return null;
  const b = ((x - ax) * (cz - az) - (z - az) * (cx - ax)) / whole;
  const c = ((bx - ax) * (z - az) - (bz - az) * (x - ax)) / whole;
  const a = 1 - b - c;
  return a < -1e-6 || b < -1e-6 || c < -1e-6 ? null : [a, b, c];
}

interface Stretch {
  beyond: number;
  level: number;
}

function stretchAt(id: number, x: number, z: number): Stretch | null {
  const a = id >> 1;
  const b = (a + 1) % lapRows;
  const reach = id & 1 ? reaches[1] : reaches[0];
  const walls = id & 1 ? lap.right : lap.left;
  const ax = at(lap.x, a);
  const az = at(lap.z, a);
  const ex = at(reach, b * 2);
  const ez = at(reach, b * 2 + 1);
  const inner = weights(x, z, ax, az, at(lap.x, b), at(lap.z, b), ex, ez);
  const outer = inner
    ? null
    : weights(x, z, ax, az, ex, ez, at(reach, a * 2), at(reach, a * 2 + 1));
  const found = inner ?? outer;
  if (!found) return null;
  const ahead = inner ? found[1] + found[2] : found[1];
  const out = inner ? found[2] : found[1] + found[2];
  const wall = at(walls, a) * (1 - ahead) + at(walls, b) * ahead;
  return {
    beyond: out * (wall + data.lap.verge) - wall,
    level: at(lap.level, a) * (1 - ahead) + at(lap.level, b) * ahead,
  };
}

function roadside(x: number, z: number): number | null {
  if (!flagged(shelf, nodeAt(x, z))) return null;
  let deepest = Infinity;
  let inside = 0;
  let total = 0;
  let weight = 0;
  for (const id of cells.get(cellKey(cellOf(x), cellOf(z))) ?? []) {
    const found = stretchAt(id, x, z);
    if (!found) continue;
    if (found.beyond > 0) {
      const pull = 1 / Math.max(found.beyond, 1e-6) - 1 / data.lap.verge;
      total += pull * found.level;
      weight += pull;
    } else if (found.beyond < deepest) {
      deepest = found.beyond;
      inside = found.level;
    }
  }
  if (deepest < Infinity) return inside;
  if (weight <= 0) return null;
  const rest = 1 / data.lap.verge;
  return (total + rest * land(x, z)) / (weight + rest);
}

export function height(x: number, z: number): number {
  return roadside(x, z) ?? land(x, z);
}

function lowest(i: number, j: number): number {
  let low = Infinity;
  for (let dj = -underSpread; dj <= underSpread; dj++)
    for (let di = -underSpread; di <= underSpread; di++) {
      const u = Math.min(Math.max(i + di, 0), columns - 1);
      const v = Math.min(Math.max(j + dj, 0), rows - 1);
      low = Math.min(low, at(ground, v * columns + u));
    }
  return low;
}

function shown(i: number, j: number): number {
  const k = j * columns + i;
  if (flagged(under, k)) return lowest(i, j) - underDrop;
  return at(ground, k) - (flagged(paved, k) ? pavedDrop : meshDrop);
}

function slopes(position: Float32Array): Float32Array {
  const normal = new Float32Array(position.length);
  const y = (i: number, j: number) =>
    at(
      position,
      (Math.min(Math.max(j, 0), rows - 1) * columns +
        Math.min(Math.max(i, 0), columns - 1)) *
        3 +
        1,
    );
  const span = (list: Float64Array, k: number) =>
    at(list, Math.min(k + 1, list.length - 1)) - at(list, Math.max(k - 1, 0));
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < columns; i++) {
      const sx = (y(i + 1, j) - y(i - 1, j)) / span(xs, i);
      const sz = (y(i, j + 1) - y(i, j - 1)) / span(zs, j);
      const size = Math.hypot(sx, 1, sz);
      normal.set([-sx / size, 1 / size, -sz / size], (j * columns + i) * 3);
    }
  return normal;
}

function faces(): Uint32Array {
  const index = new Uint32Array((columns - 1) * (rows - 1) * 6);
  let n = 0;
  for (let j = 0; j + 1 < rows; j++)
    for (let i = 0; i + 1 < columns; i++) {
      const a = j * columns + i;
      const b = a + columns;
      index.set([a, b, a + 1, a + 1, b, b + 1], n);
      n += 6;
    }
  return index;
}

function relief(flat: Part): Part {
  const count = columns * rows;
  const position = new Float32Array(count * 3);
  const sand = new Float32Array(count * 2);
  const strip = new Float32Array(count * 2);
  const tile = at(flat.position, 0) / at(flat.uvs[0] ?? [], 0);
  const apron = [at(flat.uvs[1] ?? [], 0), at(flat.uvs[1] ?? [], 1)];
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < columns; i++) {
      const k = j * columns + i;
      const x = at(xs, i);
      const z = at(zs, j);
      position.set([x, shown(i, j), z], k * 3);
      sand.set([x / tile, z / tile], k * 2);
      strip.set(apron, k * 2);
    }
  return {
    ...flat,
    position,
    normal: slopes(position),
    uvs: [sand, strip],
    index: faces(),
  };
}

function refined(part: Part): Part {
  const position = Array.from(part.position);
  const normal = Array.from(part.normal);
  const uvs = part.uvs.map((uv) => Array.from(uv));
  const index: number[] = [];
  const middles = new Map<number, number>();
  const between = (list: number[], size: number, a: number, b: number) => {
    for (let k = 0; k < size; k++)
      list.push(((list[a * size + k] ?? 0) + (list[b * size + k] ?? 0)) / 2);
  };
  const middle = (a: number, b: number): number => {
    const key = Math.min(a, b) * keySpan + Math.max(a, b);
    const known = middles.get(key);
    if (known !== undefined) return known;
    const made = position.length / 3;
    between(position, 3, a, b);
    between(normal, 3, a, b);
    for (const uv of uvs) between(uv, 2, a, b);
    middles.set(key, made);
    return made;
  };
  const reach = (a: number, b: number) =>
    Math.hypot(
      (position[a * 3] ?? 0) - (position[b * 3] ?? 0),
      (position[a * 3 + 2] ?? 0) - (position[b * 3 + 2] ?? 0),
    );
  const waiting = Array.from(part.index);
  while (waiting.length >= 3) {
    const c = waiting.pop() ?? 0;
    const b = waiting.pop() ?? 0;
    const a = waiting.pop() ?? 0;
    const ab = reach(a, b);
    const bc = reach(b, c);
    const ca = reach(c, a);
    const longest = Math.max(ab, bc, ca);
    if (longest <= longestEdge) index.push(a, b, c);
    else if (ab === longest) {
      const m = middle(a, b);
      waiting.push(a, m, c, m, b, c);
    } else if (bc === longest) {
      const m = middle(b, c);
      waiting.push(a, b, m, a, m, c);
    } else {
      const m = middle(c, a);
      waiting.push(a, b, m, m, b, c);
    }
  }
  return {
    ...part,
    position: new Float32Array(position),
    normal: new Float32Array(normal),
    uvs: uvs.map((uv) => new Float32Array(uv)),
    index: new Uint32Array(index),
  };
}

function raised(part: Part): Part {
  const position = new Float32Array(part.position);
  const datum = lap.level[0] ?? 0;
  for (let k = 0; k < position.length; k += 3)
    position[k + 1] =
      (position[k + 1] ?? 0) +
      height(position[k] ?? 0, position[k + 2] ?? 0) -
      datum;
  return { ...part, position };
}

export function drape(parts: Part[]): Part[] {
  return parts.map((part) => {
    if (part.name === "terrain") return relief(part);
    if (surfaces.has(part.name)) return raised(refined(part));
    if (props.has(part.name)) return raised(part);
    return part;
  });
}
