import { type BufferGeometry, Vector2 } from "three";
import {
  arc,
  at,
  circle,
  dark,
  type Finish,
  Kit,
  type Lookout,
  pairsOf,
  plain,
  polar,
  type Rgb,
  type Spot,
  steel,
  washed,
} from "./desert-lookout-kit.ts";
import { chance, levels } from "./desert-lookout-plan.ts";
import { type Branch, webOf } from "./desert-lookout-web.ts";

export const canopyRadius = 30;

const gilt: Rgb = [0.6, 0.5, 0.36];
const ember: Rgb = [1, 0.47, 0.08];
const daylight: Rgb = [0.93, 0.96, 1];
const flareHalf = 5.2;
export const upright = { base: 0, top: 1 };
const screens = [
  { from: -2.3, to: -4.05, radius: 28.6, top: levels.screen },
  { from: -1.95, to: -2.3, radius: 27, top: levels.screen - 0.45 },
];
const strips: Spot[] = [
  [-1.45, -2.36],
  [-2.72, -3.45],
];
const floods = [-1.41, -2.0, -2.13, -2.83, -4.03];

export interface Tree {
  foot: Spot;
  base: number;
  fork: number;
  tips: Spot[];
}

const trees: Tree[] = [
  {
    foot: [-176.6, -441.2],
    base: levels.roof,
    fork: 17.3,
    tips: [
      [-172.6, -446.4],
      [-181.4, -437.3],
      [-169.5, -434.5],
    ],
  },
  {
    foot: [-184.6, -426.2],
    base: levels.roof,
    fork: 17.3,
    tips: [
      [-186.8, -433.6],
      [-189, -420.6],
      [-176.5, -421.5],
    ],
  },
  {
    foot: [-180.8, -408.6],
    base: levels.roof,
    fork: 17.1,
    tips: [
      [-187.4, -412.6],
      [-181.2, -400.5],
      [-172.3, -410.4],
    ],
  },
  {
    foot: [-157.6, -445.2],
    base: levels.roof,
    fork: 17.4,
    tips: [
      [-165.6, -448.6],
      [-150.4, -447.8],
      [-157.2, -436.2],
    ],
  },
  {
    foot: [-139.5, -430.5],
    base: levels.roof,
    fork: 17.3,
    tips: [
      [-139.6, -438.4],
      [-133.8, -424.6],
      [-147.3, -426.8],
    ],
  },
  {
    foot: [-146.9, -406.7],
    base: levels.deck,
    fork: 14.6,
    tips: [
      [-139.3, -404.2],
      [-149.2, -396.4],
      [-153.8, -412.6],
    ],
  },
  {
    foot: [-167.6, -399.2],
    base: levels.roof,
    fork: 17.2,
    tips: [
      [-175.2, -396.8],
      [-161.6, -393.6],
      [-165.8, -408.4],
    ],
  },
];

interface Rim {
  centre: Vector2;
  radius: number;
  low: number;
  high: number;
  lip: number;
  sides?: number;
  skin?: Finish;
  gleam?: Rgb | undefined;
}

export function rim(
  kit: Kit,
  {
    centre,
    radius,
    low,
    high,
    lip,
    sides,
    skin = plain(gilt, 0.07),
    gleam = ember,
  }: Rim,
) {
  const line = plain(gleam, 1.25);
  const outer = circle(centre, radius, sides);
  const inner = circle(centre, radius - lip, sides);
  kit.wall(outer, [low, high], skin, upright);
  kit.wall(inner, [low, high], skin, upright);
  kit.lip(outer, inner, low, skin);
  kit.lip(outer, inner, high, skin);
  const lit = circle(centre, radius + 0.03, sides);
  kit.wall(lit, [low + 0.02, low + 0.1], line);
  kit.wall(lit, [high - 0.09, high - 0.02], line);
}

function fins(kit: Kit, centre: Vector2) {
  for (const { from, to, radius, top } of screens)
    kit.wall(
      arc(centre, radius, from, to),
      [levels.rim, top],
      plain(gilt, 0.045),
      { loop: false },
    );
}

interface Web {
  centre: Vector2;
  low: number;
  high: number;
  half: number;
  plate?: Finish;
  lights?: number;
  crown?: number;
  gleam?: Rgb | undefined;
}

export function web(
  kit: Kit,
  branches: Branch[],
  {
    centre,
    low,
    high,
    half,
    plate = plain(gilt, 0.16),
    lights = 1.3,
    crown = 0.32,
    gleam = ember,
  }: Web,
) {
  const line = plain(gleam, lights);
  const top = plain(gleam, crown);
  for (const { from, to } of branches) {
    const a = from.clone().add(centre);
    const b = to.clone().add(centre);
    const way = b.clone().sub(a).normalize();
    const side = new Vector2(-way.y, way.x).multiplyScalar(half);
    const left = [a, b].map((p) => p.clone().add(side));
    const right = [b, a].map((p) => p.clone().sub(side));
    kit.wall(left, [low, high], plate, { ...upright, loop: false });
    kit.wall(right, [low, high], plate, { ...upright, loop: false });
    kit.flat([...left, ...right], low, -1, line);
    kit.flat([...left, ...right], high, 1, top);
  }
}

export function props(kit: Kit, list: Tree[], top: number, [stem, arm]: Spot) {
  const tube = plain(steel, 0.035);
  for (const { foot, base, fork, tips } of list) {
    const root = new Vector2(...foot);
    kit.beam(at(root, base), at(root, fork), [stem, stem], tube);
    for (const tip of tips)
      kit.beam(at(root, fork), at(new Vector2(...tip), top), [arm, arm], tube);
  }
}

function strip(kit: Kit, centre: Vector2, [from, to]: Spot) {
  const line = arc(centre, canopyRadius - 0.25, from, to);
  for (const [a, b, k] of pairsOf(line, false)) {
    if (chance(k * 5.1 + from) < 0.2) continue;
    kit.beam(
      at(a, levels.canopy - 0.1),
      at(a.clone().lerp(b, 0.8), levels.canopy - 0.1),
      [0.16, 0.12],
      plain(daylight, 1.8 + chance(k * 2.3 + to) * 2.4),
    );
  }
}

function flood(kit: Kit, centre: Vector2, angle: number, k: number) {
  const spot = polar(centre, canopyRadius - 0.1, angle);
  const turn = angle + (chance(k * 7.7) - 0.5) * 0.3;
  kit.block(
    at(spot, levels.canopy - 0.62),
    [0.2, 0.75],
    turn,
    0.5,
    plain(dark),
  );
  const face = polar(spot, 0.22, turn);
  const wide = polar(new Vector2(), 0.66, turn + Math.PI / 2);
  kit.wall(
    [face.clone().add(wide), face.clone().sub(wide)],
    [levels.canopy - 0.58, levels.canopy - 0.16],
    plain(daylight, 48),
    { loop: false },
  );
}

export function flares({ centre }: Lookout): BufferGeometry {
  const kit = new Kit();
  for (const angle of floods) {
    const spot = polar(centre, canopyRadius + 0.5, angle);
    const side = polar(new Vector2(), flareHalf, angle + Math.PI / 2);
    const a = spot.clone().add(side);
    const b = spot.clone().sub(side);
    const low = levels.canopy - 0.37 - flareHalf;
    const high = low + flareHalf * 2;
    kit.quad(
      [at(a, low), at(b, low), at(b, high), at(a, high)],
      [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ],
      plain(daylight),
    );
  }
  return kit.geometry();
}

export function canopy(kit: Kit, { centre }: Lookout) {
  const { canopy: low, rim: high } = levels;
  rim(kit, { centre, radius: canopyRadius, low, high, lip: 0.55 });
  fins(kit, centre);
  web(kit, webOf(canopyRadius - 0.5), {
    centre,
    low: low + 0.12,
    high: high - 0.06,
    half: 0.07,
    plate: washed(gilt, 0.24),
  });
  props(kit, trees, low + 0.2, [0.62, 0.42]);
  for (const span of strips) strip(kit, centre, span);
  floods.forEach((angle, k) => {
    flood(kit, centre, angle, k);
  });
}
