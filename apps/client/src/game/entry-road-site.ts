import { cornerRise, type OpenCorner, struck } from "./open-corner.ts";
import { type Station, stationAt } from "./training-layout.ts";

export type Point = [number, number];

type LineName =
  | "leadLine"
  | "leftLine"
  | "rightLine"
  | "goreLine"
  | "dashes"
  | "nose"
  | "pitWall"
  | "trackWall";

export interface EntryRoad {
  rows: number[][];
  lapWall: Point[];
  nose: number[];
  lineGap: Point;
  lines: Record<LineName, Point[]>;
}

export interface EntryTrack {
  length: number;
  openCorners?: OpenCorner[];
  pitLane: {
    wallStart: number;
    garageStart: number;
    pitWall: number;
    limitStart?: number;
    entryRoad?: EntryRoad;
  };
}

export interface Row {
  x: number;
  y: number;
  z: number;
  lx: number;
  lz: number;
  camber: number;
  left: number;
  right: number;
  s: number;
  lateral: number;
  walled: boolean;
  run: number;
}

const reachBack = 120;
const reachOn = 30;
const reachAside = 30;
const past = 0.05;
const atWall = 0.45;
const atSeam = 0.02;

const mix = (a: number, b: number, t: number) => a + (b - a) * t;

const order = [
  "x",
  "z",
  "y",
  "camber",
  "left",
  "right",
  "s",
  "lateral",
] as const;

function rowsOf(road: EntryRoad): Row[] {
  let run = 0;
  return road.rows.map((values, i, all) => {
    const [x, z, y, camber, left, right, s, lateral] = order.map(
      (_, k) => values[k] ?? 0,
    ) as [number, number, number, number, number, number, number, number];
    const [px = x, pz = z] = all[i - 1] ?? values;
    const [nx = x, nz = z] = all[i + 1] ?? values;
    run += Math.hypot(x - px, z - pz);
    const size = Math.hypot(nx - px, nz - pz);
    const lx = (nz - pz) / size;
    const lz = (px - nx) / size;
    const walled = values[8] === 1;
    return { x, y, z, lx, lz, camber, left, right, s, lateral, walled, run };
  });
}

function between(a: Row, b: Row, t: number): Row {
  const pick = (key: Exclude<keyof Row, "walled">) => mix(a[key], b[key], t);
  const size = Math.hypot(pick("lx"), pick("lz"));
  return {
    x: pick("x"),
    y: pick("y"),
    z: pick("z"),
    lx: pick("lx") / size,
    lz: pick("lz") / size,
    camber: pick("camber"),
    left: pick("left"),
    right: pick("right"),
    s: pick("s"),
    lateral: pick("lateral"),
    walled: b.walled,
    run: pick("run"),
  };
}

export class EntrySite {
  readonly rows: Row[];
  readonly corner: OpenCorner;
  private readonly near: Station[];
  private readonly box: [number, number, number, number];
  private readonly rise: (s: number, lateral: number) => number;

  constructor(
    readonly road: EntryRoad,
    readonly track: EntryTrack,
    readonly list: Station[],
  ) {
    const corner = track.openCorners?.[0];
    if (!corner) throw new Error("the entry road has no open corner");
    this.corner = corner;
    this.rows = rowsOf(road);
    this.rise = cornerRise(track.openCorners);
    this.near = list.filter(
      ({ s }) => s > corner.from - reachBack && s < this.end + reachOn,
    );
    const xs = this.near.map(({ x }) => x);
    const zs = this.near.map(({ z }) => z);
    this.box = [
      Math.min(...xs) - reachAside,
      Math.max(...xs) + reachAside,
      Math.min(...zs) - reachAside,
      Math.max(...zs) + reachAside,
    ];
  }

  reaches(x: number, z: number): boolean {
    const [minX, maxX, minZ, maxZ] = this.box;
    return x > minX && x < maxX && z > minZ && z < maxZ;
  }

  get end(): number {
    return this.rows[this.rows.length - 1]?.s ?? 0;
  }

  station(s: number): Station {
    return stationAt(this.list, this.track.length, s);
  }

  rowAt(value: number, key: "s" | "run" = "s"): Row {
    const next = Math.max(
      1,
      this.rows.findIndex((row) => row[key] >= value),
    );
    const [a, b] = [this.rows[next - 1], this.rows[next]];
    if (!a || !b) throw new Error("the entry road is empty");
    return between(a, b, (value - a[key]) / (b[key] - a[key]));
  }

  wallAt(s: number): number {
    const wall = this.road.lapWall;
    const next = wall.findIndex(([at]) => at >= s);
    const [a, b] = [wall[next - 1], wall[next]];
    if (!a || !b) return this.track.pitLane.pitWall;
    return mix(a[1], b[1], (s - a[0]) / (b[0] - a[0]));
  }

  seamAt(s: number): number {
    const { rows } = this.corner;
    const next = rows.findIndex(([at = 0]) => at >= s);
    const [a, b] = [rows[next - 1], rows[next]];
    if (!a || !b) return this.wallAt(s);
    const t = (s - (a[0] ?? 0)) / ((b[0] ?? 0) - (a[0] ?? 0));
    return mix(a[2] ?? 0, b[2] ?? 0, t);
  }

  beside(x: number, z: number): { row: Row; offset: number } | null {
    let best: { row: Row; offset: number; beyond: boolean } | null = null;
    let nearest = Infinity;
    const last = this.rows.length - 1;
    for (let i = 1; i <= last; i++) {
      const [a, b] = [this.rows[i - 1], this.rows[i]];
      if (!a || !b) continue;
      const [dx, dz] = [b.x - a.x, b.z - a.z];
      const t = ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz);
      const row = between(a, b, Math.min(1, Math.max(0, t)));
      const gap = Math.hypot(x - row.x, z - row.z);
      if (gap >= nearest) continue;
      nearest = gap;
      best = {
        row,
        offset: (x - row.x) * row.lx + (z - row.z) * row.lz,
        beyond: (i === 1 && t < -past) || (i === last && t > 1 + past),
      };
    }
    return best?.beyond ? null : best;
  }

  lap(x: number, z: number): { s: number; lateral: number; plane: number } {
    let first = 0;
    let nearest = Infinity;
    this.near.forEach((station, i) => {
      const gap = (station.x - x) ** 2 + (station.z - z) ** 2;
      if (gap < nearest) [nearest, first] = [gap, i];
    });
    const read = (i: number) => {
      const at = this.near[i];
      if (!at) return null;
      const [dx, dz] = [x - at.x, z - at.z];
      const lateral = dx * at.lx + dz * at.lz;
      return {
        s: at.s,
        ahead: dz * at.lx - dx * at.lz,
        lateral,
        plane: at.y + (at.camber ?? 0) * lateral,
      };
    };
    const here = read(first);
    if (!here) return { s: 0, lateral: Infinity, plane: 0 };
    const other = read(first + (here.ahead < 0 ? -1 : 1)) ?? here;
    const span = here.ahead - other.ahead;
    const t =
      Math.abs(span) < 1e-6 ? 0 : Math.min(1, Math.max(0, here.ahead / span));
    return {
      s: mix(here.s, other.s, t),
      lateral: mix(here.lateral, other.lateral, t),
      plane: mix(here.plane, other.plane, t),
    };
  }

  height(x: number, z: number): number {
    const on = this.beside(x, z);
    if (
      on &&
      on.offset > on.row.right - atSeam &&
      on.offset < on.row.left + atWall
    )
      return on.row.y + on.row.camber * on.offset;
    const { s, lateral, plane } = this.lap(x, z);
    return plane + this.rise(s, lateral);
  }

  strike(
    from: Pick<Station, "x" | "z" | "lx" | "lz">,
    line: Point[],
    sign = 1,
  ): number {
    return struck(from, sign, line);
  }
}

export function besides(
  at: Pick<Station, "x" | "z" | "lx" | "lz">,
  lateral: number,
): Point {
  return [at.x + at.lx * lateral, at.z + at.lz * lateral];
}

export function eased(points: Point[], step: number): Point[] {
  const at = (i: number): Point =>
    points[Math.min(points.length - 1, Math.max(0, i))] ?? [0, 0];
  const line: Point[] = [];
  for (let i = 0; i + 1 < points.length; i++) {
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    const long = Math.hypot(c[0] - b[0], c[1] - b[1]);
    const pieces = Math.max(1, Math.round(long / step));
    const slope = (from: Point, to: Point, axis: 0 | 1) => {
      const reach = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1;
      return ((to[axis] - from[axis]) / reach) * long;
    };
    for (let k = 0; k < pieces; k++) {
      const t = k / pieces;
      const value = (axis: 0 | 1) =>
        (2 * t ** 3 - 3 * t ** 2 + 1) * b[axis] +
        (t ** 3 - 2 * t ** 2 + t) * slope(a, c, axis) +
        (3 * t ** 2 - 2 * t ** 3) * c[axis] +
        (t ** 3 - t ** 2) * slope(b, d, axis);
      line.push([value(0), value(1)]);
    }
  }
  line.push(at(points.length - 1));
  return line;
}
