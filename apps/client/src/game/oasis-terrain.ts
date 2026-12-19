import type { Part } from "./training-layout.ts";

export interface TerrainData {
  unit: number;
  x: number;
  z: number;
  cell: number;
  columns: number;
  rows: number;
  edge: number[];
  heights: string;
  shelf: string;
  under: string;
  paved: string;
  lap: {
    verge: number;
    levelUnit: number;
    x: string;
    z: string;
    level: string;
    left: string;
    right: string;
  };
}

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

const cellKey = (i: number, j: number) => i * 4096 + j;
const cellOf = (v: number) => Math.floor(v / hashCell) + 2048;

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

interface Lap {
  x: Float32Array;
  z: Float32Array;
  level: Float32Array;
  left: Float32Array;
  right: Float32Array;
  rows: number;
}

class Field {
  readonly rim: number;
  readonly xs: Float64Array;
  readonly zs: Float64Array;
  readonly columns: number;
  readonly rows: number;
  readonly ground: Float32Array;
  readonly shelf: Uint8Array;
  readonly under: Uint8Array;
  readonly paved: Uint8Array;
  readonly lap: Lap;
  readonly reaches: [Float32Array, Float32Array];
  readonly cells: Map<number, number[]>;

  constructor(readonly data: TerrainData) {
    this.rim = data.edge.length;
    this.xs = this.axis(data.x, data.columns);
    this.zs = this.axis(data.z, data.rows);
    this.columns = this.xs.length;
    this.rows = this.zs.length;
    this.ground = unpacked(data.heights, data.unit);
    this.shelf = flags(data.shelf);
    this.under = flags(data.under);
    this.paved = flags(data.paved);
    const x = unpacked(data.lap.x, data.unit);
    this.lap = {
      x,
      z: unpacked(data.lap.z, data.unit),
      level: unpacked(data.lap.level, data.lap.levelUnit),
      left: unpacked(data.lap.left, data.unit),
      right: unpacked(data.lap.right, data.unit),
      rows: x.length,
    };
    this.reaches = this.rims();
    this.cells = this.hashed();
  }

  private axis(low: number, count: number): Float64Array {
    const { cell, edge } = this.data;
    const high = low + (count - 1) * cell;
    const out = new Float64Array(count + this.rim * 2);
    edge.forEach((reach, k) => {
      out[this.rim - 1 - k] = low - reach;
      out[this.rim + count + k] = high + reach;
    });
    for (let k = 0; k < count; k++) out[this.rim + k] = low + k * cell;
    return out;
  }

  private slot(lines: Float64Array, low: number, count: number, v: number) {
    const u = (v - low) / this.data.cell;
    if (u >= 0 && u <= count - 1) return this.rim + u;
    return u < 0
      ? searched(lines, 0, this.rim, v)
      : searched(lines, this.rim + count - 1, lines.length - 1, v);
  }

  land(x: number, z: number): number {
    const { columns, rows, ground } = this;
    const u = this.slot(this.xs, this.data.x, this.data.columns, x);
    const v = this.slot(this.zs, this.data.z, this.data.rows, z);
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

  private nodeAt(x: number, z: number): number {
    const i = Math.round(this.slot(this.xs, this.data.x, this.data.columns, x));
    const j = Math.round(this.slot(this.zs, this.data.z, this.data.rows, z));
    return j * this.columns + i;
  }

  private rims(): [Float32Array, Float32Array] {
    const { lap } = this;
    const left = new Float32Array(lap.rows * 2);
    const right = new Float32Array(lap.rows * 2);
    for (let row = 0; row < lap.rows; row++) {
      const next = (row + 1) % lap.rows;
      const last = (row + lap.rows - 1) % lap.rows;
      const dx = at(lap.x, next) - at(lap.x, last);
      const dz = at(lap.z, next) - at(lap.z, last);
      const size = Math.hypot(dx, dz);
      const edge = (far: number) => [
        at(lap.x, row) + (dz / size) * far,
        at(lap.z, row) - (dx / size) * far,
      ];
      left.set(edge(at(lap.left, row) + this.data.lap.verge), row * 2);
      right.set(edge(-at(lap.right, row) - this.data.lap.verge), row * 2);
    }
    return [left, right];
  }

  private hashed(): Map<number, number[]> {
    const { lap } = this;
    const cells = new Map<number, number[]>();
    for (let row = 0; row < lap.rows; row++) {
      const next = (row + 1) % lap.rows;
      this.reaches.forEach((reach, side) => {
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

  private stretchAt(id: number, x: number, z: number): Stretch | null {
    const { lap } = this;
    const a = id >> 1;
    const b = (a + 1) % lap.rows;
    const reach = id & 1 ? this.reaches[1] : this.reaches[0];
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
      beyond: out * (wall + this.data.lap.verge) - wall,
      level: at(lap.level, a) * (1 - ahead) + at(lap.level, b) * ahead,
    };
  }

  private roadside(x: number, z: number): number | null {
    if (!flagged(this.shelf, this.nodeAt(x, z))) return null;
    const verge = this.data.lap.verge;
    let deepest = Infinity;
    let inside = 0;
    let total = 0;
    let weight = 0;
    for (const id of this.cells.get(cellKey(cellOf(x), cellOf(z))) ?? []) {
      const found = this.stretchAt(id, x, z);
      if (!found) continue;
      if (found.beyond > 0) {
        const pull = 1 / Math.max(found.beyond, 1e-6) - 1 / verge;
        total += pull * found.level;
        weight += pull;
      } else if (found.beyond < deepest) {
        deepest = found.beyond;
        inside = found.level;
      }
    }
    if (deepest < Infinity) return inside;
    if (weight <= 0) return null;
    const rest = 1 / verge;
    return (total + rest * this.land(x, z)) / (weight + rest);
  }

  height(x: number, z: number): number {
    return this.roadside(x, z) ?? this.land(x, z);
  }

  private lowest(i: number, j: number): number {
    let low = Infinity;
    for (let dj = -underSpread; dj <= underSpread; dj++)
      for (let di = -underSpread; di <= underSpread; di++) {
        const u = Math.min(Math.max(i + di, 0), this.columns - 1);
        const v = Math.min(Math.max(j + dj, 0), this.rows - 1);
        low = Math.min(low, at(this.ground, v * this.columns + u));
      }
    return low;
  }

  private shown(i: number, j: number): number {
    const k = j * this.columns + i;
    if (flagged(this.under, k)) return this.lowest(i, j) - underDrop;
    return at(this.ground, k) - (flagged(this.paved, k) ? pavedDrop : meshDrop);
  }

  private slopes(position: Float32Array): Float32Array {
    const { columns, rows, xs, zs } = this;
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

  private faces(): Uint32Array {
    const { columns, rows } = this;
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

  relief(flat: Part): Part {
    const { columns, rows, xs, zs } = this;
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
        position.set([x, this.shown(i, j), z], k * 3);
        sand.set([x / tile, z / tile], k * 2);
        strip.set(apron, k * 2);
      }
    return {
      ...flat,
      position,
      normal: this.slopes(position),
      uvs: [sand, strip],
      index: this.faces(),
    };
  }

  raised(part: Part): Part {
    const position = new Float32Array(part.position);
    const datum = this.lap.level[0] ?? 0;
    for (let k = 0; k < position.length; k += 3)
      position[k + 1] =
        (position[k + 1] ?? 0) +
        this.height(position[k] ?? 0, position[k + 2] ?? 0) -
        datum;
    return { ...part, position };
  }
}

let field: Field | null = null;

export function useTerrain(data: TerrainData): void {
  if (field?.data !== data) field = new Field(data);
}

function loaded(): Field {
  if (!field) throw new Error("Pearl Oasis terrain is not loaded");
  return field;
}

export function height(x: number, z: number): number {
  return loaded().height(x, z);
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

export function drape(parts: Part[]): Part[] {
  const terrain = loaded();
  return parts.map((part) => {
    if (part.name === "terrain") return terrain.relief(part);
    if (surfaces.has(part.name)) return terrain.raised(refined(part));
    if (props.has(part.name)) return terrain.raised(part);
    return part;
  });
}
