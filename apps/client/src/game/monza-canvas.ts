import type { Frame, Point } from "./desert-frame.ts";
import type { Builder } from "./training-layout.ts";

export interface Canvas {
  mesh: Builder;
  frame: Frame;
  seed: number;
  glow: number;
}

interface Drape {
  columns: number;
  rows: number;
  gores: number;
  facing: (u: number) => Point;
  drop: (u: number, v: number) => number;
  at: (u: number, v: number) => Point;
}

export interface Peak {
  x: [number, number];
  z: [number, number];
  eave: number;
  rise: number;
}

const nudge = 1e-3;
const crown = 0.16;
const sides = 4;

function minus(a: Point, b: Point): Point {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function outward(across: Point, climb: Point, facing: Point): Point {
  const x = across[1] * climb[2] - across[2] * climb[1];
  const y = across[2] * climb[0] - across[0] * climb[2];
  const z = across[0] * climb[1] - across[1] * climb[0];
  const unit = 1 / (Math.sqrt(x * x + y * y + z * z) || 1);
  const [nx, ny, nz] = [x * unit, y * unit, z * unit];
  const turned = nx * facing[0] + ny * facing[1] + nz * facing[2] < 0;
  return turned ? [-nx, -ny, -nz] : [nx, ny, nz];
}

export function drape(canvas: Canvas, spec: Drape) {
  const { mesh, frame, seed, glow } = canvas;
  const { columns, rows, gores, drop } = spec;
  const first = mesh.count;
  const placed = ([x, h, z]: Point) => frame.at(x, h, z);
  const at = (u: number, v: number) => placed(spec.at(u, v));
  const origin = frame.at(0, 0, 0);
  const facings = Array.from({ length: columns + 1 }, (_, c) =>
    minus(placed(spec.facing(c / columns)), origin),
  );
  for (let r = 0; r <= rows; r++)
    facings.forEach((facing, c) => {
      const u = c / columns;
      const v = r / rows;
      const spot = spec.at(u, v);
      const across = minus(at(u + nudge, v), at(u - nudge, v));
      const climb = minus(
        at(u, Math.min(1, v + nudge)),
        at(u, Math.max(0, v - nudge)),
      );
      mesh.vertex(placed(spot), outward(across, climb, facing), [
        [u * gores, v],
        [drop(u, v), spot[1]],
        [seed, glow],
      ]);
    });
  mesh.grid(rows + 1, columns + 1, first);
}

function around({ x, z }: Peak, turn: number): [number, number] {
  const along = (((turn % 1) + 1) % 1) * sides;
  const side = Math.floor(along);
  const t = along - side;
  const [x0, x1] = x;
  const [z0, z1] = z;
  const wide = x1 - x0;
  const deep = z1 - z0;
  if (side === 0) return [x0 + wide * t, z0];
  if (side === 1) return [x1, z0 + deep * t];
  if (side === 2) return [x1 - wide * t, z1];
  return [x0, z1 - deep * t];
}

export function peak(canvas: Canvas, spec: Peak) {
  const { x, z, eave, rise } = spec;
  const cx = (x[0] + x[1]) / 2;
  const cz = (z[0] + z[1]) / 2;
  const reach = Math.min(x[1] - x[0], z[1] - z[0]) / 2;
  const slack = 0.1 + 0.07 * canvas.seed;
  drape(canvas, {
    columns: 32,
    rows: 7,
    gores: 24,
    facing: () => [0, 1, 0],
    drop: (_, v) => v * reach,
    at: (u, v) => {
      const [ex, ez] = around(spec, u);
      const size = Math.hypot(ex - cx, ez - cz);
      const keep = 1 - v * (1 - crown / size);
      const dip = Math.sin(Math.PI * ((u * sides) % 1)) ** 2 * v * (1 - v);
      const lift = 0.45 * v + 0.55 * v ** 3 - dip * slack * 2;
      return [cx + (ex - cx) * keep, eave + rise * lift, cz + (ez - cz) * keep];
    },
  });
}

export function valance(canvas: Canvas, spec: Peak, deep: number) {
  drape(canvas, {
    columns: 48,
    rows: 1,
    gores: 24,
    facing: (u) => {
      const [x, z] = around(spec, u);
      return [
        x - (spec.x[0] + spec.x[1]) / 2,
        0,
        z - (spec.z[0] + spec.z[1]) / 2,
      ];
    },
    drop: (_, v) => 0.6 * v,
    at: (u, v) => {
      const [x, z] = around(spec, u);
      const wave = 0.05 * Math.abs(Math.sin(u * 24 * Math.PI));
      return [x, spec.eave - (deep - wave) * (1 - v), z];
    },
  });
}

export function roofBay(
  canvas: Canvas,
  x: [number, number],
  deep: number,
  eave: number,
  rise: number,
) {
  const slack = 0.05 + 0.09 * canvas.seed;
  const climb = Math.hypot(deep / 2, rise);
  for (const side of [0, 1])
    drape(canvas, {
      columns: 4,
      rows: 4,
      gores: 1,
      facing: () => [0, 1, 0],
      drop: (_, v) => v * climb,
      at: (u, v) => {
        const belly = Math.sin(Math.PI * u) * Math.sin(Math.PI * v) * slack;
        const z = (deep / 2) * v;
        return [
          x[0] + (x[1] - x[0]) * u,
          eave + rise * v - belly,
          side ? deep - z : z,
        ];
      },
    });
}

export function gableEnd(
  canvas: Canvas,
  x: number,
  deep: number,
  eave: number,
  rise: number,
  out: number,
) {
  const top = (u: number) => eave + rise * (1 - Math.abs(2 * u - 1));
  drape(canvas, {
    columns: 12,
    rows: 3,
    gores: Math.round(deep / 2.5),
    facing: () => [out, 0, 0],
    drop: (u, v) => (1 - v) * top(u),
    at: (u, v) => [
      x + 0.03 * out * Math.sin(u * 23) * Math.sin(Math.PI * v),
      top(u) * v,
      deep * u,
    ],
  });
}

export function curtain(
  canvas: Canvas,
  x: [number, number],
  z: number,
  high: number,
  out: number,
) {
  drape(canvas, {
    columns: 8,
    rows: 2,
    gores: Math.max(1, Math.round((x[1] - x[0]) / 2.5)),
    facing: () => [0, 0, out],
    drop: (_, v) => (1 - v) * high,
    at: (u, v) => [
      x[0] + (x[1] - x[0]) * u,
      high * v,
      z + out * 0.035 * Math.sin(u * 19 + canvas.seed * 6) * (1 - 0.6 * v),
    ],
  });
}

export function tiedBack(
  canvas: Canvas,
  x: [number, number],
  z: number,
  high: number,
  out: number,
) {
  const half = (x[1] - x[0]) / 2;
  for (const side of [0, 1])
    drape(canvas, {
      columns: 5,
      rows: 7,
      gores: 1,
      facing: () => [0, 0, out],
      drop: (_, v) => (1 - v) * high,
      at: (u, v) => {
        const tie = Math.abs(v - 0.42);
        const wide = half * Math.min(1, 0.13 + 1.55 * tie ** 1.6);
        const away = side ? x[1] - wide * u : x[0] + wide * u;
        return [away, high * v, z + out * 0.05 * Math.sin(u * 15)];
      },
    });
}
