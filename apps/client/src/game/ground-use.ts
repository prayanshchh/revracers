import * as THREE from "three/webgpu";
import { positionLocal, texture, vec2 } from "three/tsl";
import { wallAt } from "./street-layout.ts";
import type { LinePath, Station } from "./training-layout.ts";

type Share = THREE.Node<"float">;

export interface FlatPart {
  name: string;
  position: ArrayLike<number>;
  index: ArrayLike<number>;
}

interface Polyline {
  points: [number, number][];
  inset?: number;
  closed?: boolean;
}

export interface GroundTraffic {
  covers: FlatPart[];
  walls: Polyline[];
  roads: Polyline[];
  line: Polyline | null;
}

export interface UseField {
  data: Uint8Array;
  left: number;
  near: number;
  columns: number;
  rows: number;
}

export const useStep = 2;
export const useReach = 12;
const margin = 40;
const channels = 4;
const underStand = 0;
const behindWall = 1;
const besideRoad = 2;
const fromLine = 3;
const coverName = /^(stand (concrete|deck|roof|canopy|skirt)|grandstands)$/;
const diagonal = Math.SQRT2;

function bounds(traffic: GroundTraffic) {
  const box = {
    left: Infinity,
    near: Infinity,
    right: -Infinity,
    far: -Infinity,
  };
  const include = (x: number, z: number) => {
    box.left = Math.min(box.left, x);
    box.near = Math.min(box.near, z);
    box.right = Math.max(box.right, x);
    box.far = Math.max(box.far, z);
  };
  for (const { position } of traffic.covers)
    for (let k = 0; k < position.length; k += 3)
      include(position[k] ?? 0, position[k + 2] ?? 0);
  for (const { points } of traffic.walls)
    for (const [x, z] of points) include(x, z);
  for (const [x, z] of traffic.line?.points ?? []) include(x, z);
  return box;
}

function edgeSide(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  x: number,
  z: number,
) {
  return (bx - ax) * (z - az) - (bz - az) * (x - ax);
}

function coverTriangle(
  covered: Uint8Array,
  columns: number,
  rows: number,
  [ax, az, bx, bz, cx, cz]: [number, number, number, number, number, number],
) {
  const fromX = Math.max(0, Math.floor(Math.min(ax, bx, cx)));
  const toX = Math.min(columns - 1, Math.ceil(Math.max(ax, bx, cx)));
  const fromZ = Math.max(0, Math.floor(Math.min(az, bz, cz)));
  const toZ = Math.min(rows - 1, Math.ceil(Math.max(az, bz, cz)));
  for (let z = fromZ; z <= toZ; z++)
    for (let x = fromX; x <= toX; x++) {
      const a = edgeSide(ax, az, bx, bz, x, z);
      const b = edgeSide(bx, bz, cx, cz, x, z);
      const c = edgeSide(cx, cz, ax, az, x, z);
      if ((a >= 0 && b >= 0 && c >= 0) || (a <= 0 && b <= 0 && c <= 0))
        covered[z * columns + x] = 1;
    }
}

function sweep(distance: Float32Array, columns: number, rows: number) {
  const relax = (at: number, x: number, z: number, side: number) => {
    let best = distance[at] ?? 0;
    const look = (dx: number, dz: number, cost: number) => {
      const nx = x + dx;
      const nz = z + dz;
      if (nx < 0 || nz < 0 || nx >= columns || nz >= rows) return;
      best = Math.min(
        best,
        (distance[nz * columns + nx] ?? Infinity) + cost * useStep,
      );
    };
    look(side, 0, 1);
    look(0, side, 1);
    look(1, side, diagonal);
    look(-1, side, diagonal);
    distance[at] = best;
  };
  const total = columns * rows;
  for (let at = 0; at < total; at++)
    relax(at, at % columns, Math.floor(at / columns), -1);
  for (let at = total - 1; at >= 0; at--)
    relax(at, at % columns, Math.floor(at / columns), 1);
}

function signedCover(covered: Uint8Array, columns: number, rows: number) {
  const outside = Float32Array.from(covered, (c) => (c ? 0 : 1e6));
  const inside = Float32Array.from(covered, (c) => (c ? 1e6 : 0));
  sweep(outside, columns, rows);
  sweep(inside, columns, rows);
  return outside.map((d, i) => d - (inside[i] ?? 0) + (d > 0 ? -1 : 1));
}

function segments({ points, closed }: Polyline) {
  const ends = closed
    ? [...points.slice(1), ...points.slice(0, 1)]
    : points.slice(1);
  return ends.flatMap((end, i) => {
    const start = points[i];
    return start ? [[...start, ...end] as const] : [];
  });
}

function stampLine(
  field: Float32Array,
  columns: number,
  rows: number,
  line: Polyline,
) {
  const { inset = 0 } = line;
  const span = Math.ceil(useReach / useStep) + 1;
  for (const [ax, az, bx, bz] of segments(line)) {
    const dx = bx - ax;
    const dz = bz - az;
    const square = Math.max(1e-9, dx * dx + dz * dz);
    const fromX = Math.max(0, Math.floor(Math.min(ax, bx)) - span);
    const toX = Math.min(columns - 1, Math.ceil(Math.max(ax, bx)) + span);
    const fromZ = Math.max(0, Math.floor(Math.min(az, bz)) - span);
    const toZ = Math.min(rows - 1, Math.ceil(Math.max(az, bz)) + span);
    for (let z = fromZ; z <= toZ; z++)
      for (let x = fromX; x <= toX; x++) {
        const run = ((x - ax) * dx + (z - az) * dz) / square;
        const t = Math.min(1, Math.max(0, run));
        const d =
          Math.hypot(x - ax - t * dx, z - az - t * dz) * useStep - inset;
        const at = z * columns + x;
        if (d < (field[at] ?? 0)) field[at] = d;
      }
  }
}

function packed(distance: number, signed: boolean) {
  const share = signed ? distance / (2 * useReach) + 0.5 : distance / useReach;
  return Math.round(255 * Math.min(1, Math.max(0, share)));
}

export function useField(traffic: GroundTraffic): UseField {
  const box = bounds(traffic);
  const left = box.left - margin;
  const near = box.near - margin;
  const columns = Math.ceil((box.right + margin - left) / useStep) + 1;
  const rows = Math.ceil((box.far + margin - near) / useStep) + 1;
  const total = columns * rows;
  const data = new Uint8Array(total * channels);
  const cellX = (x: number) => (x - left) / useStep;
  const cellZ = (z: number) => (z - near) / useStep;
  const covered = new Uint8Array(total);
  for (const { position, index } of traffic.covers) {
    const at = (k: number): [number, number] => {
      const v = (index[k] ?? 0) * 3;
      return [cellX(position[v] ?? 0), cellZ(position[v + 2] ?? 0)];
    };
    for (let k = 0; k < index.length; k += 3)
      coverTriangle(covered, columns, rows, [
        ...at(k),
        ...at(k + 1),
        ...at(k + 2),
      ]);
  }
  const write = (channel: number, field: Float32Array, signed: boolean) => {
    for (let i = 0; i < total; i++)
      data[i * channels + channel] = packed(field[i] ?? useReach, signed);
  };
  const stamped = (lines: Polyline[]) => {
    const field = new Float32Array(total).fill(useReach);
    for (const line of lines)
      stampLine(field, columns, rows, {
        ...line,
        points: line.points.map(([x, z]) => [cellX(x), cellZ(z)]),
      });
    return field;
  };
  write(underStand, signedCover(covered, columns, rows), true);
  write(behindWall, stamped(traffic.walls), false);
  write(besideRoad, stamped(traffic.roads), true);
  write(fromLine, stamped(traffic.line ? [traffic.line] : []), false);
  return { data, left, near, columns, rows };
}

export interface GroundUse {
  map: THREE.DataTexture;
  field: UseField;
}

export function groundUse(traffic: GroundTraffic): GroundUse {
  const field = useField(traffic);
  const map = new THREE.DataTexture(
    field.data,
    field.columns,
    field.rows,
    THREE.RGBAFormat,
  );
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  return { map, field };
}

export interface UseDistances {
  stand: Share;
  wall: Share;
  road: Share;
  line: Share;
}

export function useDistances({ map, field }: GroundUse): UseDistances {
  const at = positionLocal.xz
    .sub(vec2(field.left, field.near))
    .div(useStep)
    .add(0.5)
    .div(vec2(field.columns, field.rows));
  const read = texture(map, at);
  const signed = (share: Share) => share.sub(0.5).mul(2 * useReach);
  return {
    stand: signed(read.r),
    wall: read.g.mul(useReach),
    road: signed(read.b),
    line: read.a.mul(useReach),
  };
}

export interface Lane {
  width: number;
  line: number[];
}

export function trafficOf(
  parts: FlatPart[],
  list: Station[],
  roads: Lane[],
  line: LinePath | null,
): GroundTraffic {
  const beside = (side: number): Polyline => ({
    closed: true,
    points: list.map((station) => {
      const lateral = side * wallAt(station, side);
      return [
        station.x + station.lx * lateral,
        station.z + station.lz * lateral,
      ];
    }),
  });
  return {
    covers: parts.filter(({ name }) => coverName.test(name)),
    walls: [beside(1), beside(-1)],
    roads: roads.map(({ width, line: run }) => ({
      inset: width / 2,
      points: Array.from({ length: run.length / 2 }, (_, i) => [
        run[i * 2] ?? 0,
        run[i * 2 + 1] ?? 0,
      ]),
    })),
    line: line && {
      closed: true,
      points: line.x.map((x, i) => [x, line.z[i] ?? 0]),
    },
  };
}
