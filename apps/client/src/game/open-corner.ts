import { type Station, wrap } from "./training-layout.ts";

type Point = [number, number];

export interface CornerRows {
  side: string;
  rows: number[][];
}

export interface OpenCorner extends CornerRows {
  from: number;
  to: number;
  wall: Point[];
}

export interface BarrierLine {
  at: (station: Station) => Station;
}

interface CornerTrack {
  length: number;
  openCorners?: OpenCorner[];
}

const standoff = 1;
const behind = 2;
const turnIn = 0.5;
const overlap = 0.05;
const sameRow = 0.1;
const farthest = 1000;

const signOf = ({ side }: CornerRows) => (side === "left" ? 1 : -1);

const at = (list: ArrayLike<number> | undefined, k: number) => list?.[k] ?? 0;

const mix = (a: number, b: number, t: number) => a + (b - a) * t;

function spanOf(rows: number[][], s: number): [number, number] | null {
  if (s < at(rows[0], 0) || s > at(rows[rows.length - 1], 0)) return null;
  const k = Math.max(
    1,
    rows.findIndex((row) => at(row, 0) >= s),
  );
  const [from, to] = [at(rows[k - 1], 0), at(rows[k], 0)];
  return [k - 1, (s - from) / (to - from)];
}

export function cornerRise(
  corners: CornerRows[] = [],
): (s: number, lateral: number) => number {
  return (s, lateral) => {
    for (const corner of corners) {
      if (lateral * signOf(corner) <= 0) continue;
      const span = spanOf(corner.rows, s);
      if (!span) continue;
      const [k, t] = span;
      const value = (column: number) =>
        mix(at(corner.rows[k], column), at(corner.rows[k + 1], column), t);
      const near = value(1);
      const over = Math.max(0, Math.abs(lateral) - near);
      return (value(4) * over) / (value(2) - near);
    }
    return 0;
  };
}

function openSpan({ rows }: CornerRows): [number, number] {
  const open = rows.filter((row) => row[5] === 1);
  return [at(open[0], 0), at(open[open.length - 1], 0)];
}

export function struck(
  station: Pick<Station, "x" | "z" | "lx" | "lz">,
  sign: number,
  wall: Point[],
): number {
  const ray: Point = [station.lx * sign, station.lz * sign];
  let nearest = Infinity;
  wall.slice(1).forEach((b, i) => {
    const a = wall[i] ?? b;
    const along: Point = [b[0] - a[0], b[1] - a[1]];
    const turn = ray[0] * along[1] - ray[1] * along[0];
    if (Math.abs(turn) < 1e-9) return;
    const gap: Point = [a[0] - station.x, a[1] - station.z];
    const reach = (gap[0] * along[1] - gap[1] * along[0]) / turn;
    const share = (gap[0] * ray[1] - gap[1] * ray[0]) / turn;
    if (reach > 0 && share > -1e-6 && share < 1 + 1e-6)
      nearest = Math.min(nearest, reach);
  });
  return nearest;
}

type Footing = Pick<
  Station,
  "s" | "x" | "z" | "lx" | "lz" | "wallLeft" | "wallRight"
>;

type WallDistance = (station: Footing, sign: number) => number;

function openedWall(track: CornerTrack) {
  const corners = (track.openCorners ?? []).map((corner) => ({
    sign: signOf(corner),
    span: openSpan(corner),
    wall: corner.wall,
  }));
  return (station: Footing, sign: number) => {
    for (const { sign: side, span, wall } of corners) {
      const inward = Math.min(station.s - span[0], span[1] - station.s);
      if (side === sign && inward > -sameRow)
        return { inward, real: struck(station, sign, wall) };
    }
    return null;
  };
}

const wallOf: WallDistance = (station, sign) =>
  sign > 0 ? station.wallLeft : station.wallRight;

export function barrierDistance(track: CornerTrack): WallDistance {
  const opened = openedWall(track);
  return (station, sign) =>
    Math.min(farthest, opened(station, sign)?.real ?? wallOf(station, sign));
}

export function clearOf([x, z]: Point, wall: Point[]): number {
  let gap = Infinity;
  wall.slice(1).forEach((b, i) => {
    const a = wall[i] ?? b;
    const [dx, dz] = [b[0] - a[0], b[1] - a[1]];
    const along = ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz);
    const t = Math.min(1, Math.max(0, along));
    gap = Math.min(gap, Math.hypot(a[0] + dx * t - x, a[1] + dz * t - z));
  });
  return gap;
}

export function rowsToBarriers<
  Row extends Pick<Footing, "x" | "z" | "wallLeft" | "wallRight">,
>(
  track: CornerTrack & {
    centerline: Row[];
    pitLane: { entry: number } | null;
  },
): Row[] {
  const openCorners = (track.openCorners ?? []).filter(
    ({ from }) => from !== track.pitLane?.entry,
  );
  const opened = openedWall({ length: track.length, openCorners });
  const walls = openCorners.map(({ wall }) => wall);
  const reach = (foot: Footing, sign: number) => {
    const real = opened(foot, sign)?.real;
    if (real === undefined) return wallOf(foot, sign);
    const far = (real + 2 * behind) * sign;
    const back: Point = [foot.x + foot.lx * far, foot.z + foot.lz * far];
    return walls.some((wall) => clearOf(back, wall) < behind) ? Infinity : real;
  };
  const { centerline: rows, length } = track;
  return rows.map((row, i) => {
    const a = rows[wrap(i - 1, rows.length)] ?? row;
    const b = rows[wrap(i + 1, rows.length)] ?? row;
    const size = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    const foot = {
      ...row,
      s: (i * length) / rows.length,
      lx: (b.z - a.z) / size,
      lz: (a.x - b.x) / size,
    };
    return { ...row, wallLeft: reach(foot, 1), wallRight: reach(foot, -1) };
  });
}

export function groundEdge(track: CornerTrack, beyond: number): WallDistance {
  const opened = openedWall(track);
  return (station, sign) => {
    const open = opened(station, sign);
    if (!open) return wallOf(station, sign) + beyond;
    return open.inward > sameRow || open.real === Infinity
      ? wallOf(station, sign) + overlap
      : open.real + beyond;
  };
}

function reached(line: Point[]): number[] {
  let sum = 0;
  return line.map((p, i) => {
    const last = line[i - 1] ?? p;
    sum += Math.hypot(p[0] - last[0], p[1] - last[1]);
    return sum;
  });
}

function lined(list: Station[], corner: OpenCorner): BarrierLine {
  const { wall, from, to } = corner;
  const sign = signOf(corner);
  const marks = reached(wall);
  const total = marks[marks.length - 1] ?? 0;
  const scale = total / (to - from);
  const segments = wall.slice(1).map((b, i): Point => {
    const a = wall[i] ?? b;
    const size = at(marks, i + 1) - at(marks, i);
    return [(b[1] - a[1]) / size, (a[0] - b[0]) / size];
  });
  const foot = (distance: number) => {
    const k = Math.min(
      segments.length - 1,
      Math.max(0, marks.findIndex((mark) => mark > distance) - 1),
    );
    const [start, end] = [at(marks, k), at(marks, k + 1)];
    const t = (distance - start) / (end - start);
    return {
      k,
      ahead: end - distance,
      behind: distance - start,
      x: mix(at(wall[k], 0), at(wall[k + 1], 0), t),
      z: mix(at(wall[k], 1), at(wall[k + 1], 1), t),
    };
  };
  const facing = ({ k, ahead, behind }: ReturnType<typeof foot>): Point => {
    const own = segments[k] ?? [1, 0];
    const next = ahead < behind ? segments[k + 1] : segments[k - 1];
    const share = 0.5 * Math.max(0, 1 - Math.min(ahead, behind) / turnIn);
    const x = mix(own[0], next?.[0] ?? own[0], share);
    const z = mix(own[1], next?.[1] ?? own[1], share);
    const size = Math.hypot(x, z);
    return [x / size, z / size];
  };
  const [opens, shuts] = openSpan(corner);
  const rise = cornerRise([corner]);
  const levels = list
    .filter(({ s }) => s >= from && s <= to && (s < opens || s > shuts))
    .map((station): Point => {
      const reach = sign > 0 ? station.wallLeft : station.wallRight;
      const x = station.x + station.lx * sign * reach;
      const z = station.z + station.lz * sign * reach;
      let nearest = Infinity;
      let mark = 0;
      segments.forEach(([nx, nz], k) => {
        const [ax, az] = [x - at(wall[k], 0), z - at(wall[k], 1)];
        const size = at(marks, k + 1) - at(marks, k);
        const run = Math.min(size, Math.max(0, -ax * nz + az * nx));
        const gap = Math.hypot(ax + nz * run, az - nx * run);
        if (gap >= nearest) return;
        nearest = gap;
        mark = at(marks, k) + run;
      });
      return [mark, station.y + rise(station.s, sign * reach)];
    })
    .sort((a, b) => a[0] - b[0]);
  const level = (distance: number) => {
    const k = levels.findIndex(([mark]) => mark >= distance);
    const b = levels[k] ?? levels[levels.length - 1];
    const a = levels[k - 1] ?? b;
    const gap = at(b, 0) - at(a, 0);
    return mix(at(a, 1), at(b, 1), gap ? (distance - at(a, 0)) / gap : 0);
  };
  return {
    at: (station) => {
      if (station.s <= from || station.s >= to) return station;
      const distance = (station.s - from) * scale;
      const spot = foot(distance);
      const [lx, lz] = facing(spot);
      return {
        ...station,
        x: spot.x - lx * sign * standoff,
        y: level(distance),
        z: spot.z - lz * sign * standoff,
        lx,
        lz,
        wallLeft: standoff,
        wallRight: standoff,
      };
    },
  };
}

export function barrierLines<Run extends { sign: number; backed: boolean }>(
  runs: Run[],
  list: Station[],
  track: CornerTrack,
): (Run & { line?: BarrierLine })[] {
  return runs.map((run) => {
    const lines = (track.openCorners ?? [])
      .filter((each) => !run.backed && signOf(each) === run.sign)
      .map((corner) => lined(list, corner));
    if (!lines.length) return run;
    return {
      ...run,
      line: {
        at: (station) => {
          const lap = { ...station, s: wrap(station.s, track.length) };
          const moved = lines.reduce((spot, line) => line.at(spot), lap);
          return { ...moved, s: station.s };
        },
      },
    };
  });
}
