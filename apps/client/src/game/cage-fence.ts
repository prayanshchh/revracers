import {
  type Age,
  between,
  cross,
  dot,
  placeSeed,
  plus,
  prism,
  roll,
  type Section,
  type Spot,
  spread,
  straight,
  unit,
  type Vec,
  walker,
  type WallSpot,
} from "./barrier-kit.ts";
import { Builder } from "./training-layout.ts";

export interface CageShape {
  profile: [number, number][];
  cables: number[];
  every: number;
  drop: number;
  rust: number;
  closed?: boolean;
}

export interface CageParts {
  mesh: Builder;
  steel: Builder;
}

interface Post {
  spot: Spot;
  seed: number;
  tilt: [number, number];
  tone: number;
  rust: number;
}

const cellWide = 0.1;
const cellTall = 0.165;
const gather = 0.09;
const gatherCells = 2.6;
const tiltMost = 0.009;
const belly: [number, number] = [-0.02, 0.085];
const topDip: [number, number] = [0.02, 0.075];
const cableDip: [number, number] = [0.004, 0.034];
const cableHalf = 0.0145;
const warp = 0.028;
const replacedShare = 0.045;
const tensionerShare = 0.07;
const bayColumns = [0, 0.25, 0.5, 0.75, 1];
const flange: [number, number] = [0.012, 0.066];
const web: [number, number] = [0.07, 0.009];
const arm: [number, number] = [0.045, 0.05];
const plate = [0.135, 0.018, 0.12];

export const cageCell = [cellWide, cellTall];

export function newCage(): CageParts {
  return { mesh: new Builder(3), steel: new Builder(2) };
}

function leanAt(profile: [number, number][], rise: number): number {
  let lean = 0;
  profile.forEach(([a1, h1], k) => {
    const [a0, h0] = profile[k - 1] ?? [a1, h1];
    if (rise > h0 && h1 > h0)
      lean = a0 + (a1 - a0) * Math.min(1, (rise - h0) / (h1 - h0));
  });
  return lean;
}

function onPost(post: Post, lean: number, rise: number): Vec {
  const { spot, tilt } = post;
  const leaned = plus(spot.foot, spot.out, lean + tilt[0] * rise);
  return plus(plus(leaned, spot.along, tilt[1] * rise), straight, rise);
}

function rusted(chance: number): number {
  return chance > 0.8 ? 0.45 + (chance - 0.8) * 4 : chance * 0.14;
}

function footing(steel: Builder, post: Post, drop: number): void {
  const { spot } = post;
  const [wide = 0, thick = 0, deep = 0] = plate;
  const base = onPost(post, 0, -drop);
  const turn = (roll(post.seed, 5) - 0.5) * 0.09;
  const along = unit(plus(spot.along, spot.out, turn));
  const out = unit(plus(spot.out, spot.along, -turn));
  const flat = { rise: [0, 0] as [number, number], top: 9 };
  prism(
    steel,
    [base, plus(base, straight, thick * 2)],
    [out, along],
    { ...flat, half: [wide, deep] },
    { tone: post.tone * 0.9, rust: post.rust },
  );
  for (const [x, z] of [
    [-1, -1],
    [-1, 1],
    [1, 1],
    [1, -1],
  ] as const) {
    const bolt = plus(plus(base, out, x * wide * 0.76), along, z * deep * 0.74);
    prism(
      steel,
      [bolt, plus(bolt, straight, 0.065 + 0.012 * roll(post.seed, x + z * 3))],
      [out, along],
      { ...flat, half: [0.012, 0.012] },
      { tone: post.tone * 0.8, rust: post.rust * 1.5 },
    );
  }
}

function upright(steel: Builder, post: Post, shape: CageShape): void {
  const { spot } = post;
  const drop = shape.drop + spot.drop;
  const [, knee = [0, 1]] = shape.profile;
  const tip = shape.profile[shape.profile.length - 1] ?? knee;
  const back = 0.075;
  const foot = onPost(post, back, -drop);
  const head = onPost(post, back + knee[0], knee[1]);
  const span: Pick<Section, "rise" | "top"> = {
    rise: [0, knee[1] + drop],
    top: knee[1] + drop,
  };
  const axes: [Vec, Vec] = [spot.out, spot.along];
  prism(steel, [foot, head], axes, { ...span, half: web }, post);
  for (const way of [-1, 1])
    prism(
      steel,
      [plus(foot, spot.out, way * web[0]), plus(head, spot.out, way * web[0])],
      axes,
      { ...span, half: flange },
      post,
    );
  footing(steel, { ...post, tilt: [0, 0] }, drop);
  let previous = head;
  let rise = knee[1] + drop;
  const end = tip[1] + drop;
  for (const [lean, height] of shape.profile.slice(2)) {
    const next = onPost(post, back + lean, height);
    const way = unit(plus(next, previous, -1));
    prism(
      steel,
      [plus(previous, way, -0.05), next],
      [unit(cross(spot.along, way)), spot.along],
      { half: arm, rise: [rise, height + drop], top: end },
      post,
    );
    previous = next;
    rise = height + drop;
  }
  for (const height of shape.cables) {
    const at = onPost(post, leanAt(shape.profile, height) - 0.014, height);
    prism(
      steel,
      [plus(at, straight, -0.034), plus(at, straight, 0.034)],
      [spot.out, spot.along],
      { half: [0.02, 0.048], rise: [1, 1], top: 9 },
      { tone: post.tone * 0.82, rust: post.rust * 0.8 },
    );
  }
}

function cable(
  steel: Builder,
  points: Vec[],
  posts: [Post, Post],
  age: Age,
): void {
  const { out } = posts[0].spot;
  const first = steel.count;
  points.forEach((p) => {
    for (const side of [-1, 1])
      steel.vertex(
        plus(p, straight, side * cableHalf),
        unit([-out[0], side * 0.8, -out[2]]),
        [
          [3, 9],
          [age.tone, age.rust],
        ],
      );
  });
  const [a = [0, 0, 0], b = [0, 0, 0]] = points;
  const lie = unit(plus(b, a, -1));
  steel.grid(points.length, 2, first, dot(cross(lie, straight), out) > 0);
}

function bayCables(steel: Builder, posts: [Post, Post], shape: CageShape) {
  const [a, b] = posts;
  const tip = shape.profile[shape.profile.length - 1] ?? [0, 0];
  const runs = [...shape.cables, tip[1]];
  runs.forEach((height, k) => {
    const isTop = k === runs.length - 1;
    const chance = roll(a.seed, 40 + k);
    const dip = isTop
      ? spread(topDip, roll(a.seed, 12))
      : spread(cableDip, chance * chance);
    const lean = leanAt(shape.profile, height) - 0.032;
    const from = onPost(a, lean, height);
    const to = onPost(b, lean, height);
    const at = (t: number) =>
      plus(between(from, to, t), straight, -dip * 4 * t * (1 - t));
    const age = {
      tone: 0.78 + 0.3 * roll(a.seed, 60 + k),
      rust: shape.rust * roll(a.seed, 70 + k) * 0.7,
    };
    cable(steel, bayColumns.map(at), posts, age);
    if (roll(a.seed, 90 + k) > tensionerShare) return;
    prism(
      steel,
      [at(0.12), at(0.2)],
      [a.spot.out, straight],
      { half: [0.022, 0.022], rise: [1, 1], top: 9 },
      { tone: age.tone * 1.15, rust: age.rust * 2 },
    );
  });
}

function sheetRows(profile: [number, number][]): [number, number][] {
  const [foot = [0, 0], knee = [0, 1], ...rest] = profile;
  const share = (t: number): [number, number] => [
    foot[0] + (knee[0] - foot[0]) * t,
    foot[1] + (knee[1] - foot[1]) * t,
  ];
  return [
    foot,
    share(gather / (knee[1] - foot[1])),
    share(0.36),
    share(0.7),
    knee,
    ...rest,
  ];
}

function bayMesh(
  mesh: Builder,
  posts: [Post, Post],
  shape: CageShape,
  size: number,
): void {
  const [a, b] = posts;
  const { seed } = a;
  const rows = sheetRows(shape.profile);
  const top = rows[rows.length - 1]?.[1] ?? 1;
  const slack = spread(belly, roll(seed, 11));
  const dip = spread(topDip, roll(seed, 12));
  const lift = roll(seed, 13) * 0.03;
  const stretch = 0.965 + 0.07 * roll(seed, 14);
  const shear = (roll(seed, 15) - 0.5) * 0.05;
  const replaced = roll(seed, 16) < replacedShare;
  const tone = replaced ? 1.34 : 0.8 + 0.3 * roll(seed, 17);
  const start: [number, number] = [roll(seed, 18), roll(seed, 19)];
  const { out, along } = a.spot;
  const normal: Vec = [-out[0], 0, -out[2]];
  const first = mesh.count;
  bayColumns.forEach((t, column) => {
    const curve = 4 * t * (1 - t);
    let climbed = 0;
    let wound = 0;
    rows.forEach(([lean, rise], row) => {
      const [lastLean, lastRise] = rows[row - 1] ?? [lean, rise];
      const step = Math.hypot(lean - lastLean, rise - lastRise);
      climbed += step;
      wound += step * (row === 1 ? gatherCells : 1);
      const level = rise / top;
      const swell = slack * curve * Math.sin(Math.PI * Math.min(1, level));
      const loose = (salt: number) =>
        row > 0 && column > 0 && column < 4
          ? (roll(seed, 100 + row * 9 + column * 3 + salt) - 0.5) * warp
          : 0;
      const drop = curve * (row === 0 ? -lift : dip * level * level);
      const p = plus(
        between(onPost(a, lean, rise), onPost(b, lean, rise), t),
        out,
        swell,
      );
      mesh.vertex(plus(p, straight, -drop), normal, [
        [
          start[0] + (t * size + climbed * shear + loose(0)) / cellWide,
          start[1] + (wound * stretch + loose(1)) / cellTall,
        ],
        [size * Math.min(t, 1 - t), climbed],
        [tone, shape.rust * roll(seed, 20)],
      ]);
    });
  });
  const flip = dot(cross(along, straight), out) > 0;
  mesh.grid(bayColumns.length, rows.length, first, flip);
}

export function cageFence(
  path: WallSpot[],
  shape: CageShape,
  parts: CageParts,
): void {
  if (path.length < 2) return;
  const { length, at } = walker(path);
  const count = Math.max(1, Math.round(length / shape.every));
  const posts = Array.from({ length: count + 1 }, (_, k): Post => {
    const spot = at(shape.closed && k === count ? 0 : (k * length) / count);
    const seed = placeSeed(spot.foot);
    const worn = roll(seed, 1);
    return {
      spot,
      seed,
      tilt: [
        (roll(seed, 2) - 0.5) * 2 * tiltMost,
        (roll(seed, 3) - 0.5) * 2 * tiltMost,
      ],
      tone: roll(seed, 4) < replacedShare ? 1.22 : 0.84 + 0.22 * worn,
      rust: shape.rust * rusted(roll(seed, 6)),
    };
  });
  posts.forEach((post, k) => {
    if (!shape.closed || k < count) upright(parts.steel, post, shape);
    const next = posts[k + 1];
    if (!next) return;
    bayCables(parts.steel, [post, next], shape);
    bayMesh(parts.mesh, [post, next], shape, length / count);
  });
}
