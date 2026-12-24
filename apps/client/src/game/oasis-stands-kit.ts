import { emptyStructure, planted, type Structure } from "./stand-footing.ts";
import { box, type Builder } from "./training-layout.ts";
import { drawnGround } from "./oasis-terrain.ts";

export type Vec = [number, number, number];

export interface Coat {
  colour: [number, number, number];
  glow: number;
  gloss?: number;
  light?: number;
}

const finish = (coat: Coat): number[][] => [
  [coat.gloss ?? 0, coat.light ?? 0],
  [coat.colour[0], coat.colour[1]],
  [coat.colour[2], coat.glow],
];

const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Vec, b: Vec): Vec => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const unit = (a: Vec): Vec => {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const lerp = (a: Vec, b: Vec, t: number): Vec => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

export function lightHaze(
  points: Builder,
  at: Vec,
  size: number,
  power: number,
  temperature: number,
) {
  const first = points.count;
  for (const [u, v] of [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ] as const)
    points.vertex(
      at,
      [0, 1, 0],
      [
        [u, v],
        [size, power],
        [temperature, 0],
      ],
    );
  points.quad(first, first + 1, first + 2, first + 3);
}

export class Kit {
  constructor(
    readonly mesh: Builder,
    readonly haze?: Builder,
    readonly structure: Structure = emptyStructure("sand"),
  ) {}

  glow(point: Vec, radius: number, strength: number, temperature: number) {
    if (this.haze) lightHaze(this.haze, point, radius, strength, temperature);
  }

  block(centre: Vec, half: Vec, axes: Vec[], coat: Coat) {
    box(this.mesh, centre, half, axes, finish(coat));
  }

  beam(a: Vec, b: Vec, size: number, coat: Coat, thick = size) {
    const axis = unit(sub(b, a));
    const side = unit(
      Math.abs(axis[1]) > 0.95
        ? cross(axis, [1, 0, 0])
        : cross(axis, [0, 1, 0]),
    );
    const rise = cross(side, axis);
    const length = Math.hypot(...sub(b, a));
    this.block(
      lerp(a, b, 0.5),
      [length / 2, thick / 2, size / 2],
      [axis, rise, side],
      coat,
    );
  }

  path(points: Vec[], size: number, coat: Coat) {
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1];
      const b = points[i];
      if (a && b) this.beam(a, b, size, coat);
    }
  }

  face(corners: Vec[], coat: Coat) {
    const [a, b, c] = corners;
    if (!a || !b || !c) return;
    const normal = unit(cross(sub(b, a), sub(c, a)));
    const first = this.mesh.count;
    const paint = finish(coat);
    for (const p of corners) this.mesh.vertex(p, normal, paint);
    this.mesh.quad(first, first + 1, first + 2, first + 3);
  }

  facing(corners: Vec[], coat: Coat, up: boolean) {
    const [a, b, c] = corners;
    if (!a || !b || !c) return;
    const lift = cross(sub(b, a), sub(c, a))[1];
    this.face(lift > 0 === up ? corners : [...corners].reverse(), coat);
  }

  surface(
    point: (u: number, v: number) => Vec,
    columns: number,
    rows: number,
    outer: Coat,
    inner: Coat,
    keep?: (u: number, v: number) => boolean,
  ) {
    const grid: Vec[] = [];
    for (let r = 0; r <= rows; r++)
      for (let c = 0; c <= columns; c++)
        grid.push(point(c / columns, r / rows));
    const pick = (c: number, r: number): Vec =>
      grid[
        Math.min(rows, Math.max(0, r)) * (columns + 1) +
          Math.min(columns, Math.max(0, c))
      ] ?? [0, 0, 0];
    for (const [coat, sign] of [
      [outer, 1],
      [inner, -1],
    ] as const) {
      const first = this.mesh.count;
      const paint = finish(coat);
      for (let r = 0; r <= rows; r++)
        for (let c = 0; c <= columns; c++) {
          const n = unit(
            cross(
              sub(pick(c, r + 1), pick(c, r - 1)),
              sub(pick(c + 1, r), pick(c - 1, r)),
            ),
          );
          this.mesh.vertex(
            pick(c, r),
            [n[0] * sign, n[1] * sign, n[2] * sign],
            paint,
          );
        }
      if (keep) this.cells(first, columns, rows, sign < 0, keep);
      else this.mesh.grid(rows + 1, columns + 1, first, sign < 0);
    }
  }

  private cells(
    first: number,
    columns: number,
    rows: number,
    flip: boolean,
    keep: (u: number, v: number) => boolean,
  ) {
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < columns; c++) {
        if (!keep((c + 0.5) / columns, (r + 0.5) / rows)) continue;
        const a = first + r * (columns + 1) + c;
        const b = a + columns + 1;
        if (flip) this.mesh.quad(a, a + 1, b + 1, b);
        else this.mesh.quad(a, b, b + 1, a + 1);
      }
  }

  truss(top: Vec[], bottom: Vec[], chord: number, web: number, coat: Coat) {
    this.path(top, chord, coat);
    this.path(bottom, chord, coat);
    for (let i = 0; i < top.length; i++) {
      const t = top[i];
      const b = bottom[i];
      if (!t || !b) continue;
      this.beam(t, b, web, coat);
      const next = i % 2 === 0 ? top[i + 1] : bottom[i + 1];
      const from = i % 2 === 0 ? b : t;
      if (next) this.beam(from, next, web, coat);
    }
  }
}

export interface Site2 {
  ground?: (x: number, z: number) => number;
  origin: Vec;
  along: [number, number];
  back: [number, number];
}

export function local(frame: Site2, a: number, d: number, h: number): Vec {
  return [
    frame.origin[0] + frame.along[0] * a + frame.back[0] * d,
    frame.origin[1] + h,
    frame.origin[2] + frame.along[1] * a + frame.back[1] * d,
  ];
}

export function pier(
  kit: Kit,
  frame: Site2,
  a: number,
  d: number,
  top: number,
  size: number,
  finish: "cast" | "painted" | "zinc",
) {
  const cast = finish === "cast";
  const at = (along: number, out: number, h: number) =>
    local(frame, a + along, d + out, h);
  const grade = (along: number, out: number) => {
    const [x, y, z] = at(along, out, 0);
    return (frame.ground ? drawnGround(x, z) : y) - y;
  };
  if (top < grade(0, 0) + 0.6) return;
  planted(
    kit.structure,
    {
      along: [frame.along[0], 0, frame.along[1]],
      out: [frame.back[0], 0, frame.back[1]],
      at,
      grade,
    },
    {
      size: [size, size],
      top,
      cast,
      main: size > 0.3,
      painted: finish === "painted",
    },
  );
}

export function hash(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}
