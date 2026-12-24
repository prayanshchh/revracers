import {
  type Age,
  dot,
  placeSeed,
  plus,
  prism,
  roll,
  type Spot,
  spread,
  straight,
  type Vec,
  walker,
  type WallSpot,
} from "./barrier-kit.ts";
import type { Builder } from "./training-layout.ts";
import { type Hit, smearOver } from "./wall-hits.ts";

const beamLength = 4;
const lap = 0.17;
const lapStep = 0.009;
const profile: [number, number][] = [
  [-0.155, 0.062],
  [-0.112, 0.016],
  [-0.072, 0],
  [-0.036, 0.026],
  [0, 0.044],
  [0.036, 0.026],
  [0.072, 0],
  [0.112, 0.016],
  [0.155, 0.062],
];
const columns = [-lap, 0.03, 1.3, 2.05, 2.8, beamLength];
const dentShare = 0.13;
const newShare = 0.04;
const newBeam = -1;
const leaning = 0.025;
const leanest = [0.035, 0.052] as [number, number];

export interface RailShape {
  centres: number[];
  rust: number;
  hits: Hit[];
}

export interface RailParts {
  rails: Builder;
  posts: Builder;
}

function slopes(): [number, number][] {
  return profile.map((p, k) => {
    const [h0, d0] = profile[k - 1] ?? p;
    const [h1, d1] = profile[k + 1] ?? p;
    const size = Math.hypot(h1 - h0, d1 - d0);
    return [(h1 - h0) / size, (d1 - d0) / size];
  });
}

const tilts = slopes();

function beamPanel(
  rails: Builder,
  at: (d: number) => Spot,
  from: number,
  size: number,
  centre: number,
  { rust, hits }: RailShape,
): void {
  const spots = columns.map((d) => at(Math.max(0, from + (d / 4) * size)));
  const seed = placeSeed(spots[1]?.foot ?? []) + Math.round(centre * 100);
  const wave = (k: number, salt: number) => (roll(seed + k, salt) - 0.5) * 0.02;
  const fresh = roll(seed, 6) < newShare;
  const bumped = !fresh && roll(seed, 5) < dentShare;
  const age: [number, number] = fresh
    ? [1.22, newBeam]
    : [0.82 + 0.22 * roll(seed, 7), rust * roll(seed, 8)];
  const smear = smearOver(hits, [at(from).foot, at(from + size).foot]);
  const first = rails.count;
  let flip = false;
  spots.forEach((spot, column) => {
    const middle = column === 3 ? 1 : column === 2 || column === 4 ? 0.3 : 0;
    const dent = bumped ? middle * (0.02 + 0.045 * roll(seed, 9)) : 0;
    const sway = column === 0 ? wave(1, 3) : wave(column, 3);
    const rise =
      centre + (roll(seed, 4) - 0.5) * 0.014 + (middle * wave(9, 3)) / 2;
    const over = column < 2 ? -lapStep : 0;
    flip = dot(spot.along, [spot.out[2], 0, -spot.out[0]]) > 0;
    profile.forEach(([h, depth], k) => {
      const [up, away] = tilts[k] ?? [1, 0];
      const flat = dent * (1 - Math.abs(h) * 3);
      const p = plus(
        plus(spot.foot, spot.out, depth + over + flat + sway * 0.5),
        straight,
        rise + h,
      );
      const normal: Vec = [-spot.out[0] * up, away, -spot.out[2] * up];
      rails.vertex(p, normal, [
        [columns[column] ?? 0, h],
        age,
        [smear(spot.foot), centre],
      ]);
    });
  });
  rails.grid(columns.length, profile.length, first, flip);
}

export function railPost(
  posts: Builder,
  spot: Spot,
  drop: number,
  top: number,
  rust: number,
): void {
  const seed = placeSeed(spot.foot);
  const lean = (salt: number) => (roll(seed, salt) - 0.5) * 0.026;
  const foot = plus(spot.foot, straight, -drop);
  const tired = roll(seed, 6) < leaning ? spread(leanest, roll(seed, 7)) : 0;
  const back = tired * top * (0.3 + 0.4 * roll(seed, 8));
  const over = tired * top * (roll(seed, 9) < 0.5 ? -0.85 : 0.85);
  const head = plus(
    plus(plus(spot.foot, spot.out, lean(1) + back), spot.along, lean(2) + over),
    straight,
    top + lean(3),
  );
  const age: Age = {
    tone: 0.76 + 0.28 * roll(seed, 4),
    rust: rust * roll(seed, 5),
  };
  const size = top + drop;
  const span = { rise: [-drop, top] as [number, number], top: size };
  const axes: [Vec, Vec] = [spot.out, spot.along];
  prism(posts, [foot, head], axes, { ...span, half: [0.055, 0.007] }, age);
  for (const way of [-1, 1])
    prism(
      posts,
      [plus(foot, spot.out, way * 0.055), plus(head, spot.out, way * 0.055)],
      axes,
      { ...span, half: [0.006, 0.05] },
      age,
    );
}

export function railBeams(
  parts: RailParts,
  path: WallSpot[],
  shape: RailShape,
): void {
  if (path.length < 2) return;
  const { length, at } = walker(path);
  const count = Math.max(1, Math.round(length / beamLength));
  const size = length / count;
  for (let k = 0; k < count; k++)
    for (const centre of shape.centres)
      beamPanel(parts.rails, at, k * size, size, centre, shape);
}
