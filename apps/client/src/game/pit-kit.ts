import { box, Builder, place, type Station } from "./training-layout.ts";

export interface Paint {
  colour: number[];
  glow: number;
}

export function painted(paint: Paint): number[][] {
  const [r = 0, g = 0, b = 0] = paint.colour;
  return [
    [0, 0],
    [r, g],
    [b, paint.glow],
  ];
}

export function axesOf(station: Station): number[][] {
  return [
    [-station.lz, 0, station.lx],
    [0, 1, 0],
    [station.lx, 0, station.lz],
  ];
}

export function block(
  builder: Builder,
  station: Station,
  lateral: number,
  low: number,
  size: [number, number, number],
  paint: Paint,
): void {
  const [along, height, across] = size;
  box(
    builder,
    place(station, lateral, low + height / 2),
    [along / 2, height / 2, across / 2],
    axesOf(station),
    painted(paint),
  );
}

function crossed([ux = 0, uy = 0, uz = 0]: number[], v: number[]): number[] {
  const [vx = 0, vy = 0, vz = 0] = v;
  return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
}

function between(from: number[] = [], to: number[] = []): number[] {
  return from.map((v, i) => (to[i] ?? 0) - v);
}

export function facet(
  builder: Builder,
  corners: number[][],
  outward: number[],
  paint: Paint,
): void {
  const [a, b, , d] = corners;
  const cross = crossed(between(a, b), between(a, d));
  const size = Math.hypot(...cross) || 1;
  const along = cross.reduce((sum, v, i) => sum + v * (outward[i] ?? 0), 0);
  const turn = along < 0 ? -1 : 1;
  const normal = cross.map((v) => (v * turn) / size);
  const first = builder.count;
  const uvs = painted(paint);
  for (const corner of corners) builder.vertex(corner, normal, uvs);
  if (turn > 0) builder.quad(first, first + 1, first + 2, first + 3);
  else builder.quad(first, first + 3, first + 2, first + 1);
}
