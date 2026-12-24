import type { Builder } from "./training-layout.ts";

export type Vec = [number, number, number];

export interface WallSpot {
  foot: number[];
  out: number[];
  drop?: number;
}

export interface Spot {
  foot: Vec;
  out: Vec;
  along: Vec;
  drop: number;
}

export interface Age {
  tone: number;
  rust: number;
}

export interface Section {
  half: [number, number];
  rise: [number, number];
  top: number;
}

const centre: [number, number] = [0, 0];
export const straight: Vec = [0, 1, 0];

export function vec(p: number[]): Vec {
  return [p[0] ?? 0, p[1] ?? 0, p[2] ?? 0];
}

export function plus(p: Vec, d: Vec, by: number): Vec {
  return [p[0] + d[0] * by, p[1] + d[1] * by, p[2] + d[2] * by];
}

export function between(a: Vec, b: Vec, t: number): Vec {
  return [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ];
}

export function cross(a: Vec, b: Vec): Vec {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

export const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

export function unit(v: Vec): Vec {
  const size = Math.hypot(...v) || 1;
  return [v[0] / size, v[1] / size, v[2] / size];
}

export function placeSeed(p: number[]): number {
  return Math.round((p[0] ?? 0) * 7) * 31 + Math.round((p[2] ?? 0) * 7) * 17;
}

export function roll(seed: number, salt: number): number {
  const v = Math.sin(seed * 0.1271 + salt * 311.7) * 43758.5453;
  return v - Math.floor(v);
}

export const spread = (range: [number, number], t: number) =>
  range[0] + (range[1] - range[0]) * t;

const flatGap = (a: number[], b: number[]) =>
  Math.hypot((b[0] ?? 0) - (a[0] ?? 0), (b[2] ?? 0) - (a[2] ?? 0));

export function marksOf(spots: number[][]): number[] {
  let mark = 0;
  return spots.map((spot, k) => (mark += flatGap(spots[k - 1] ?? spot, spot)));
}

const bendApart = 0.05;

export function walker(path: WallSpot[]) {
  const reach = [0];
  path.forEach((spot, i) => {
    const last = path[i - 1];
    if (last)
      reach.push(
        (reach[i - 1] ?? 0) +
          Math.hypot(...plus(vec(spot.foot), vec(last.foot), -1)),
      );
  });
  const reached = (i: number) => reach[i] ?? 0;
  let hint = 0;
  const at = (d: number): Spot => {
    if (reached(hint) > d) hint = 0;
    while (hint < path.length - 2 && reached(hint + 1) < d) hint++;
    const a = path[hint] as WallSpot;
    const b = path[hint + 1] ?? a;
    const size = reached(hint + 1) - reached(hint) || 1;
    const t = Math.min(1, (d - reached(hint)) / size);
    const from = vec(a.foot);
    const to = vec(b.foot);
    return {
      foot: between(from, to, t),
      out: unit(between(vec(a.out), vec(b.out), t)),
      along: unit(plus(to, from, -1)),
      drop: Math.max(a.drop ?? 0, b.drop ?? 0),
    };
  };
  const bends = (from: number, to: number) =>
    reach.filter((d) => d > from + bendApart && d < to - bendApart);
  return { length: reached(path.length - 1), at, bends };
}

export function prism(
  steel: Builder,
  ends: [Vec, Vec],
  axes: [Vec, Vec],
  section: Section,
  age: Age,
): void {
  const [a, b] = ends;
  const [side, depth] = axes;
  const [s, d] = section.half;
  const turned = dot(cross(side, depth), plus(b, a, -1)) < 0;
  const corner = (end: Vec, x: number, y: number) =>
    plus(plus(end, side, x * s), depth, y * d);
  const seal = (corners: [Vec, number][], normal: Vec) => {
    const first = steel.count;
    for (const [p, rise] of corners)
      steel.vertex(p, normal, [
        [rise, section.top - rise],
        [age.tone, age.rust],
      ]);
    if (turned) steel.quad(first, first + 3, first + 2, first + 1);
    else steel.quad(first, first + 1, first + 2, first + 3);
  };
  const [low, high] = section.rise;
  const faces: [Vec, number, [number, number][]][] = [
    [
      side,
      1,
      [
        [1, -1],
        [1, 1],
      ],
    ],
    [
      side,
      -1,
      [
        [-1, 1],
        [-1, -1],
      ],
    ],
    [
      depth,
      1,
      [
        [1, 1],
        [-1, 1],
      ],
    ],
    [
      depth,
      -1,
      [
        [-1, -1],
        [1, -1],
      ],
    ],
  ];
  for (const [axis, way, [p = centre, q = centre]] of faces)
    seal(
      [
        [corner(a, ...p), low],
        [corner(a, ...q), low],
        [corner(b, ...q), high],
        [corner(b, ...p), high],
      ],
      [axis[0] * way, axis[1] * way, axis[2] * way],
    );
  seal(
    [
      [corner(b, -1, -1), high],
      [corner(b, 1, -1), high],
      [corner(b, 1, 1), high],
      [corner(b, -1, 1), high],
    ],
    unit(plus(b, a, -1)),
  );
}
