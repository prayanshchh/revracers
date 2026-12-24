import type { Vector2 } from "three";
import { rim, upright, web } from "./desert-lookout-canopy.ts";
import { climber } from "./desert-lookout-climbers.ts";
import {
  at,
  circle,
  dark,
  type Kit,
  plain,
  polar,
  type Rgb,
  washed,
} from "./desert-lookout-kit.ts";
import { chance } from "./desert-lookout-plan.ts";
import { twigsOf, webOf } from "./desert-lookout-web.ts";

interface Disc {
  centre: Vector2;
  under: number;
  seed: number;
  radius?: number;
  deep?: number;
  cell?: number;
  twig?: number;
  gleam?: Rgb | undefined;
}

export interface Parasol extends Disc {
  ground: number;
  turn?: number;
  drop?: number;
  overgrown?: Kit;
}

const reach = 7.6;
const deepest = 0.55;
const lip = 0.24;
const cells = 1.55;
const legs = [-2.077, 0, 2.112];
const legReach = 3.35;
const legFoot = 0.42;
const legWide = 0.3;
const forkDrop = 3.45;
const capWide = 0.34;
const vineStem = 0.33;
const vineArm = 0.25;
const champagne: Rgb = [0.66, 0.6, 0.5];
const concrete: Rgb = [0.5, 0.47, 0.41];
const zinc: Rgb = [0.3, 0.29, 0.27];
const warm: Rgb = [1, 0.72, 0.4];

function stubs(
  kit: Kit,
  {
    centre,
    under,
    seed,
    radius = reach,
    deep = deepest,
    cell = cells,
    twig = 0.42,
  }: Disc,
) {
  const skin = washed(champagne, 0.34);
  webOf(radius - lip, cell, seed).forEach((branch, i) => {
    for (const { root, tip } of twigsOf(branch, i + seed, twig / 0.84, twig)) {
      if (tip.length() > radius - lip) continue;
      kit.wall(
        [root.add(centre), tip.add(centre)],
        [under + 0.16, under + deep - 0.1],
        skin,
        { ...upright, loop: false },
      );
    }
  });
}

export function disc(kit: Kit, spot: Disc) {
  const { centre, under, seed, gleam } = spot;
  const { radius = reach, deep = deepest, cell = cells } = spot;
  const high = under + deep;
  rim(kit, {
    centre,
    radius,
    low: under,
    high,
    lip,
    sides: Math.round(radius * 7.9),
    skin: washed(champagne, 0.1),
    gleam,
  });
  web(kit, webOf(radius - lip + 0.05, cell, seed), {
    centre,
    low: under + 0.08,
    high: high - 0.04,
    half: 0.04,
    plate: washed(champagne, 0.34),
    lights: 1,
    crown: 0.5,
    gleam,
  });
  stubs(kit, spot);
}

function leg(kit: Kit, spot: Parasol, k: number) {
  const { centre, under, ground, seed, turn = 0, drop = forkDrop } = spot;
  const skin = plain(champagne, 0.03);
  const angle = (legs[k] ?? 0) + turn + (chance(seed + k * 3.7) - 0.5) * 0.05;
  const foot = polar(centre, legFoot, angle);
  const fork = under - drop + (chance(seed + k * 5.3) - 0.5) * 0.24;
  const head = polar(centre, legReach, angle);
  const size: [number, number] = [legWide, legWide];
  const base = at(foot, ground - 0.2);
  const tip = at(head, under + 0.02);
  kit.beam(base, at(foot, fork + 0.06), size, skin);
  kit.beam(at(foot, fork - 0.05), tip, size, skin);
  const cap = circle(head, spot.overgrown ? 0.45 : capWide, 12);
  kit.wall(cap, [under - 0.03, under + 0.08], skin);
  kit.flat(cap, under - 0.03, -1, skin);
  const lamp = polar(centre, 1.3, angle + 0.9);
  kit.block(at(lamp, ground), [0.13, 0.13], angle, 0.16, plain(dark));
  kit.flat(circle(lamp, 0.09, 8), ground + 0.165, 1, plain(warm, 5));
  if (!spot.overgrown) return;
  const bend = at(foot, fork);
  const [low, high] = [at(foot, ground + 0.02), bend.clone().lerp(tip, 0.93)];
  climber(spot.overgrown, low, bend, vineStem, seed + k * 29);
  climber(spot.overgrown, bend, high, vineArm, seed + k * 31);
  kit.block(at(foot, ground), [0.36, 0.36], angle, 0.03, plain(zinc));
}

export function parasol(kit: Kit, spot: Parasol) {
  const { centre, under, ground, drop = forkDrop } = spot;
  disc(kit, spot);
  legs.forEach((_, k) => {
    leg(kit, spot, k);
  });
  if (spot.overgrown) return;
  for (const share of [0.34, 0.72])
    kit.block(
      at(centre, ground + (under - drop - ground) * share),
      [0.26, 0.26],
      0.4,
      0.1,
      plain(champagne, 0.03),
    );
  const pad = circle(centre, 0.95, 20);
  kit.wall(pad, [ground - 0.3, ground + 0.09], plain(concrete));
  kit.flat(pad, ground + 0.09, 1, plain(concrete));
}
