import { type Builder, up } from "./training-layout.ts";

export type Site = "sand" | "street" | "dust" | "damp";

const levels: Site[] = ["sand", "street", "dust", "damp"];

export const finishKind = {
  section: 0,
  plate: 1,
  fitting: 2,
  painted: 3,
  rubber: 4,
  concrete: 0,
  grout: 1,
  timber: 2,
};

export interface Tag {
  site: Site;
  seed: number;
  kind: number;
}

export interface Axes {
  along: number[];
  out: number[];
}

export type Outline = [number, number, number, number, number][];

export function chance(value: number) {
  const x = Math.sin(value * 78.233 + 12.9898) * 43758.5453;
  return x - Math.floor(x);
}

export function seedAt([x = 0, y = 0, z = 0]: number[]) {
  return 0.05 + 0.9 * chance(x * 1.713 + z * 3.137 + y * 0.77);
}

export function marked(tag: Tag) {
  return levels.indexOf(tag.site) + tag.seed;
}

export function offset(base: number[], steps: [number[], number][]) {
  return base.map((v, i) =>
    steps.reduce((sum, [axis, by]) => sum + (axis[i] ?? 0) * by, v),
  );
}

type Blend = [Triple, number, Triple, number];

function blended(base: Triple, [a, by, b, to]: Blend): Triple {
  return [
    base[0] + a[0] * by + b[0] * to,
    base[1] + a[1] * by + b[1] * to,
    base[2] + a[2] * by + b[2] * to,
  ];
}

type Corner = [number, number];

function outlineOf(corners: Corner[]): Outline {
  const outline: Outline = [];
  let run = 0;
  corners.forEach(([ax, ay], i) => {
    const [bx, by] = corners[(i + 1) % corners.length] ?? [ax, ay];
    const size = Math.hypot(bx - ax, by - ay);
    const nx = (by - ay) / size;
    const ny = (ax - bx) / size;
    outline.push([ax, ay, nx, ny, run], [bx, by, nx, ny, run + size]);
    run += size;
  });
  return outline;
}

type Triple = [number, number, number];

export function triple(list: number[], first = 0): Triple {
  const at = (k: number) => list[first + k] ?? 0;
  return [at(0), at(1), at(2)];
}

export function crossed(a: Triple, b: Triple): Triple {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

export function apart(from: Triple, to: Triple): Triple {
  return [to[0] - from[0], to[1] - from[1], to[2] - from[2]];
}

function crossSection(axis: Triple, lateral?: number[]) {
  const upright = Math.abs(axis[1]) > 0.9;
  const helper = triple(lateral ?? (upright ? [1, 0, 0] : up));
  const cross = crossed(axis, helper);
  const norm = Math.hypot(...cross);
  const side = triple(cross.map((v) => v / norm));
  return { side, other: crossed(side, axis) };
}

export function rolled(width: number, depth: number): Outline {
  const w = width / 2;
  const d = depth / 2;
  const flange = Math.max(0.012, depth * 0.055);
  const web = Math.max(0.006, depth * 0.022);
  return outlineOf([
    [-w, -d],
    [w, -d],
    [w, flange - d],
    [web, flange - d],
    [web, d - flange],
    [w, d - flange],
    [w, d],
    [-w, d],
    [-w, d - flange],
    [-web, d - flange],
    [-web, flange - d],
    [-w, flange - d],
  ]);
}

export function round(radius: number, sides = 8): Outline {
  const outline: Outline = [];
  for (let k = 0; k < sides; k++)
    for (const j of [k, k + 1]) {
      const angle = (j / sides) * Math.PI * 2;
      const x = Math.cos(angle);
      const y = Math.sin(angle);
      outline.push([x * radius, y * radius, x, y, angle * radius]);
    }
  return outline;
}

export function tube(width: number, depth = width): Outline {
  const w = width / 2;
  const d = depth / 2;
  const c = Math.min(w, d) * 0.16;
  const outline = outlineOf([
    [c - w, -d],
    [w - c, -d],
    [w, c - d],
    [w, d - c],
    [w - c, d],
    [c - w, d],
    [-w, d - c],
    [-w, c - d],
  ]);
  return outline.map(([x, y, nx, ny, run], i): Outline[number] => {
    if (Math.abs(nx) < 0.99 && Math.abs(ny) < 0.99) {
      const near = i % 2 === 0 ? outline[(i + 15) % 16] : outline[(i + 1) % 16];
      return [x, y, near?.[2] ?? nx, near?.[3] ?? ny, run];
    }
    return [x, y, nx, ny, run];
  });
}

export function member(
  builder: Builder,
  from: number[],
  to: number[],
  outline: Outline,
  tag: Tag,
  lateral?: number[],
  tip = 1,
) {
  const span = apart(triple(from), triple(to));
  const length = Math.hypot(...span);
  if (length < 1e-4) return;
  const axis = triple(span.map((v) => v / length));
  const { side, other } = crossSection(axis, lateral);
  const first = builder.count;
  const mark = marked(tag);
  const across = outline.map(([, , nx, ny]) =>
    blended([0, 0, 0], [side, nx, other, ny]),
  );
  for (const [base, near, wide] of [
    [triple(from), 0, 1],
    [triple(to), length, tip],
  ] as const)
    outline.forEach(([x, y, , , run], i) => {
      builder.vertex(
        blended(base, [side, x * wide, other, y * wide]),
        across[i] ?? up,
        [
          [run, near],
          [length - near, mark],
          [length, tag.kind],
        ],
      );
    });
  const n = outline.length;
  for (let i = 0; i < n; i += 2)
    builder.quad(first + i, first + n + i, first + n + i + 1, first + i + 1);
}

export function plate(
  builder: Builder,
  centre: number[],
  half: Triple,
  { along: ax, out: az }: Axes,
  tag: Tag,
) {
  const ay = up;
  const [hx, hy, hz] = half;
  const low = offset(centre, [[ay, -hy]]);
  const high = offset(centre, [[ay, hy]]);
  const outline = outlineOf([
    [-hx, -hz],
    [hx, -hz],
    [hx, hz],
    [-hx, hz],
  ]);
  const mark = marked(tag);
  const push = (base: number[], x: number, z: number, n: number[]) => {
    builder.vertex(
      offset(base, [
        [ax, x],
        [az, z],
      ]),
      n,
      [
        [x, z],
        [Math.min(hx - Math.abs(x), hz - Math.abs(z)), mark],
        [hx * 2, tag.kind],
      ],
    );
  };
  const first = builder.count;
  for (const base of [low, high])
    for (const [x, z, nx, nz] of outline)
      push(
        base,
        x,
        z,
        offset(
          [0, 0, 0],
          [
            [ax, nx],
            [az, nz],
          ],
        ),
      );
  for (let i = 0; i < 8; i += 2)
    builder.quad(first + i, first + 8 + i, first + 9 + i, first + 1 + i);
  const lid = builder.count;
  for (const [x, z] of [
    [-hx, -hz],
    [hx, -hz],
    [hx, hz],
    [-hx, hz],
  ] as const)
    push(high, x, z, ay);
  builder.quad(lid, lid + 3, lid + 2, lid + 1);
}
