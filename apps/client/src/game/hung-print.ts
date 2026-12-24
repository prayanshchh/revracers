import type * as THREE from "three/webgpu";
import type { Part, Station } from "./training-layout.ts";
import { type Hit, smearOver, wallHits } from "./wall-hits.ts";

type Vec = [number, number, number];

export interface Hanging {
  list?: Station[];
  sheet: number;
  cloth?: boolean;
  until?: number;
}

interface Corner {
  at: Vec;
  normal: Vec;
  u: number;
  v: number;
}

interface Face {
  low: [Corner, Corner];
  high: [Corner, Corner];
}

interface Column {
  u: number;
  sheet: number;
  joints: [number, number];
}

export const printLong = 8.8;
export const tieGap = 1.1;
export const jointShift = 0.24;
export const sheetWaves = {
  shift: [2.399, 0.7],
  depth: [1.837, 2.1],
  tilt: [3.311, 4.4],
  loose: [4.177, 1.3],
  lift: [2.713, 5.2],
  tie: [1.913, 0.4],
  sag: [2.971, 3.7],
} as const;

const rises = [0, 0.5, 1];
const wallColumn = 0.55;
const clothColumn = 0.275;
const standoff = 0.004;
const nearRoad = 10;
const farRoad = 24;
const searchAhead = 6;
const backingTall = 0.09;
const slopeStep = 0.02;
const seam = 0.01;
const seamReach = 0.6;

function wave(n: number, kind: keyof typeof sheetWaves): number {
  const [rate, start] = sheetWaves[kind];
  return 0.5 + 0.5 * Math.sin(n * rate + start);
}

const jointAt = (n: number, jitter: number) =>
  n + (wave(n, "shift") - 0.5) * jitter;

const tieAt = (n: number) => n + 0.35 + 0.3 * wave(n, "tie");

function sagAt(along: number): number {
  const reach = along / tieGap;
  let tie = Math.floor(reach);
  if (reach < tieAt(tie)) tie--;
  const from = tieAt(tie);
  const t = (reach - from) / (tieAt(tie + 1) - from);
  return (0.35 + 0.65 * wave(tie, "sag")) * 4 * t * (1 - t);
}

function awayFromJoints({ u, joints: [from, to] }: Column): number {
  const near = Math.min(u - from, to - u) * printLong;
  const t = Math.min(1, Math.max(0, near / seamReach));
  return t * t * (3 - 2 * t);
}

function hang(
  column: Column,
  rise: number,
  cloth: boolean,
): { out: number; lift: number } {
  const { u, sheet } = column;
  const x = u * printLong;
  const loose = wave(sheet, "loose");
  const swell = 0.5 + 0.5 * Math.sin(x * 2.1 + sheet * 1.7);
  const flare = 0.5 + 0.5 * Math.sin(x * 3.7 + sheet * 2.9);
  const wander =
    0.5 + 0.3 * Math.sin(x * 1.9 + sheet) + 0.2 * Math.sin(x * 5.3 + sheet * 3);
  const sag = sagAt(x);
  const belly = 4 * rise * (1 - rise) * swell;
  const slack = cloth ? 0.02 + 0.02 * loose : 0.003 + 0.01 * loose;
  const free =
    0.017 * wave(sheet, "depth") +
    0.012 * (wave(sheet, "tilt") - 0.5) * (rise - 0.5) +
    slack * belly +
    0.012 * loose * flare * (1 - rise) ** 2;
  const out = standoff + seam + (free - seam) * awayFromJoints(column);
  const top =
    0.01 * (wave(sheet, "lift") - 0.5) - (cloth ? 0.045 : 0.005) * sag;
  const hem = cloth
    ? 0.012 * wander - 0.03 * sag
    : 0.004 + (0.012 + 0.014 * loose) * wander;
  return { out: Math.max(standoff, out), lift: rise * top + (1 - rise) * hem };
}

const minus = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mixed = (a: Vec, b: Vec, t: number): Vec => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

function cornerOf(part: Part, k: number): Corner {
  const { position, normal, uvs } = part;
  const triple = (data: ArrayLike<number>): Vec => [
    data[k * 3] ?? 0,
    data[k * 3 + 1] ?? 0,
    data[k * 3 + 2] ?? 0,
  ];
  return {
    at: triple(position),
    normal: triple(normal),
    u: uvs[0]?.[k * 2] ?? 0,
    v: uvs[0]?.[k * 2 + 1] ?? 0,
  };
}

function isPrint({ low: [a, b], high: [c, d] }: Face): boolean {
  const tall = c.at[1] - a.at[1];
  const upright = Math.hypot(c.at[0] - a.at[0], c.at[2] - a.at[2]) < 0.1;
  const matched = Math.abs(a.u - c.u) + Math.abs(b.u - d.u) < 1e-3;
  const printed = b.u - a.u > 1e-4 && Math.abs(c.v - a.v) > 1e-4;
  const sized = tall > 0.4 && tall < 1.7 && Math.abs(a.normal[1]) < 0.3;
  return upright && matched && printed && sized;
}

function faceOf(corners: Corner[]): Face | null {
  const byHeight = [...corners].sort((a, b) => a.at[1] - b.at[1]);
  const pair = (from: number) =>
    byHeight.slice(from, from + 2).sort((a, b) => a.u - b.u);
  const [a, b] = pair(0);
  const [c, d] = pair(2);
  if (!a || !b || !c || !d) return null;
  const face: Face = { low: [a, b], high: [c, d] };
  return isPrint(face) ? face : null;
}

function columnsOf(face: Face, { sheet, cloth }: Hanging): Column[] {
  const [from, to] = [face.low[0].u, face.low[1].u];
  const jitter = sheet === 0.5 ? jointShift : 0;
  const step = (cloth ? clothColumn : wallColumn) / printLong;
  const joints: number[] = [];
  for (let n = Math.floor(from / sheet) - 1; n * sheet < to + sheet; n++) {
    const u = jointAt(n, jitter) * sheet;
    if (u > from && u < to) joints.push(u);
  }
  const sheetAt = (u: number) => {
    let n = Math.floor(u / sheet) + 1;
    while (jointAt(n, jitter) * sheet > u) n--;
    return n;
  };
  const gap = 0.05 / printLong;
  const cuts: number[] = [];
  for (let k = Math.ceil(from / step); k * step < to; k++) {
    const u = k * step;
    if ([from, to, ...joints].every((j) => Math.abs(j - u) > gap)) cuts.push(u);
  }
  const nudge = 1e-6;
  const at = (u: number, side = u): Column => {
    const n = sheetAt(side);
    return {
      u,
      sheet: n,
      joints: [jointAt(n, jitter) * sheet, jointAt(n + 1, jitter) * sheet],
    };
  };
  return [
    at(from, from + nudge),
    ...cuts.map((u) => at(u)),
    ...joints.flatMap((u) => [at(u, u - nudge), at(u, u + nudge)]),
    at(to, to - nudge),
  ].sort((a, b) => a.u - b.u || a.sheet - b.sheet);
}

function roadShare(list: Station[] = []): (at: Vec) => number {
  const count = list.length;
  if (!count) return () => 0;
  const station = (k: number) => list[(k + count) % count] as Station;
  const stride = Math.max(
    ...list.map(({ x, z }, k) =>
      Math.hypot(x - station(k + 1).x, z - station(k + 1).z),
    ),
  );
  let hint = 0;
  const search = (from: number, to: number, at: Vec, known = 1e6) => {
    let best = known;
    for (let k = from; k <= to;) {
      const { x, z } = station(k);
      const d = Math.hypot(x - at[0], z - at[2]);
      if (d < best) [best, hint] = [d, (k + count) % count];
      k += Math.max(1, Math.floor((d - best) / stride));
    }
    return best;
  };
  return (at) => {
    const beside = search(hint - searchAhead, hint + searchAhead, at);
    const best = beside > farRoad ? search(0, count - 1, at, beside) : beside;
    return Math.min(1, Math.max(0, (farRoad - best) / (farRoad - nearRoad)));
  };
}

class Sheets {
  readonly position: number[] = [];
  readonly normal: number[] = [];
  readonly uv: number[] = [];
  readonly near: number[] = [];
  readonly index: number[] = [];

  get count(): number {
    return this.position.length / 3;
  }

  vertex(
    at: Vec,
    normal: Vec,
    uv: [number, number],
    near: number,
    smear = 0,
  ): void {
    this.position.push(...at);
    this.normal.push(...normal);
    this.uv.push(...uv);
    this.near.push(near, smear);
  }

  quad(a: number, b: number, c: number, d: number): void {
    this.index.push(a, b, c, a, c, d);
  }
}

function directionOf([a, b]: [Corner, Corner]): { along: Vec; long: number } {
  const run = minus(b.at, a.at);
  const long = Math.hypot(...run) || 1;
  return { along: [run[0] / long, run[1] / long, run[2] / long], long };
}

const leftward = (along: Vec, normal: Vec) =>
  along[2] * normal[0] - along[0] * normal[2] > 0;

function hungFace(
  made: Sheets,
  { low, high }: Face,
  how: Hanging,
  near: number,
  hits: Hit[],
): void {
  const [a, b] = low;
  const cloth = how.cloth === true;
  const span = b.u - a.u;
  const { along, long } = directionOf(low);
  const tall = high[0].at[1] - a.at[1];
  const columns = columnsOf({ low, high }, how);
  const first = made.count;
  const smear = smearOver(hits, [a.at, b.at]);
  for (const column of columns) {
    const t = (column.u - a.u) / span;
    const foot = mixed(a.at, b.at, t);
    const head = mixed(high[0].at, high[1].at, t);
    const face = mixed(a.normal, b.normal, t);
    const beside = {
      ...column,
      u: column.u + (slopeStep / long) * span,
    };
    for (const rise of rises) {
      const { out, lift } = hang(column, rise, cloth);
      const slope = (hang(beside, rise, cloth).out - out) / slopeStep;
      const lean =
        (hang(column, rise + slopeStep, cloth).out - out) / (slopeStep * tall);
      const at = mixed(foot, head, rise);
      made.vertex(
        [at[0] + face[0] * out, at[1] + lift, at[2] + face[2] * out],
        [
          face[0] - along[0] * slope,
          face[1] - lean,
          face[2] - along[2] * slope,
        ],
        [
          column.u,
          a.v +
            (high[0].v - a.v) * Math.min(1, Math.max(0, rise + lift / tall)),
        ],
        near,
        smear(foot),
      );
    }
  }
  const wide = rises.length;
  const turned = leftward(along, a.normal);
  for (let c = 0; c + 1 < columns.length; c++)
    for (let r = 0; r + 1 < wide; r++) {
      const p = first + c * wide + r;
      const q = p + wide;
      if (turned) made.quad(p, p + 1, q + 1, q);
      else made.quad(p, q, q + 1, p + 1);
    }
}

function facesOf(part: Part, until = Infinity): (Face | null)[] {
  const faces: (Face | null)[] = [];
  for (let k = 0; k + 5 < part.index.length; k += 6) {
    const corners = [0, 1, 2, 5].map((n) =>
      cornerOf(part, part.index[k + n] ?? 0),
    );
    faces.push(k < until ? faceOf(corners) : null);
  }
  return faces;
}

export function hungPart(part: Part, how: Hanging): Part {
  const made = new Sheets();
  const near = roadShare(how.list);
  const hits = how.list ? wallHits(how.list) : [];
  facesOf(part, how.until).forEach((face, k) => {
    if (face) {
      hungFace(made, face, how, near(face.low[0].at), hits);
      return;
    }
    for (let n = 0; n < 6; n++) {
      const { at, normal, u, v } = cornerOf(part, part.index[k * 6 + n] ?? 0);
      made.index.push(made.count);
      made.vertex(at, normal, [u, v], 0);
    }
  });
  return {
    ...part,
    position: new Float32Array(made.position),
    normal: new Float32Array(made.normal),
    uvs: [new Float32Array(made.uv), new Float32Array(made.near)],
    index: new Uint32Array(made.index),
  };
}

export function loosePart(part: Part): Part {
  const [print = new Float32Array()] = part.uvs;
  return { ...part, uvs: [print, new Float32Array(print.length)] };
}

function backingPart(part: Part, edge: "foot" | "top", material: string): Part {
  const made = new Sheets();
  const way = edge === "foot" ? 1 : -1;
  for (const face of facesOf(part)) {
    if (!face) continue;
    const pair = edge === "foot" ? face.low : face.high;
    const first = made.count;
    for (const { at, normal, u } of pair)
      for (const height of [0, backingTall])
        made.vertex(
          [at[0], at[1] + height * way, at[2]],
          normal,
          [u * printLong, height],
          u * printLong,
        );
    const turned = leftward(directionOf(pair).along, pair[0].normal);
    if (turned === way > 0) made.quad(first, first + 1, first + 3, first + 2);
    else made.quad(first, first + 2, first + 3, first + 1);
  }
  const metres = new Float32Array(made.uv);
  return {
    name: "print backing",
    material,
    position: new Float32Array(made.position),
    normal: new Float32Array(made.normal),
    uvs: [metres, metres.slice(), new Float32Array(metres.length)],
    index: new Uint32Array(made.index),
  };
}

export function hungWall(part: Part, list: Station[]): Part[] {
  return [
    hungPart(part, { list, sheet: 0.5 }),
    backingPart(part, "foot", "track wall concrete"),
  ];
}

export function hungBanner(
  part: Part,
  backing = "track stand concrete",
): Part[] {
  return [
    hungPart(part, { sheet: 0.5, cloth: true }),
    backingPart(part, "top", backing),
  ];
}

export function printedPart(geometry: THREE.BufferGeometry): Part {
  const copy = (name: string, size: number) => {
    const from = geometry.getAttribute(name);
    const data = new Float32Array(from.count * size);
    for (let k = 0; k < from.count; k++)
      for (let n = 0; n < size; n++)
        data[k * size + n] = from.getComponent(k, n);
    return data;
  };
  return {
    name: "",
    material: "",
    position: copy("position", 3),
    normal: copy("normal", 3),
    uvs: [copy("uv", 2)],
    index: Uint32Array.from(geometry.getIndex()?.array ?? []),
  };
}
