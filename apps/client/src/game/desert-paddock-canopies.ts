import * as THREE from "three/webgpu";
import { Vector2 } from "three";
import { props } from "./desert-lookout-canopy.ts";
import { leaf } from "./desert-lookout-climbers.ts";
import { bollard, light, post } from "./desert-lookout-garden.ts";
import {
  at,
  cream,
  type Finish,
  kinds,
  Kit,
  pairsOf,
  plain,
  polar,
  type Rgb,
  type Spot,
} from "./desert-lookout-kit.ts";
import { disc, parasol } from "./desert-lookout-parasol.ts";
import { chance, pointsOf, shrunk } from "./desert-lookout-plan.ts";
import { climberFinish, paddockFinish } from "./desert-paddock-finish.ts";
import { terraceHall } from "./desert-terrace-hall.ts";

type Slab = [x: number, z: number, along: number, across: number];

export interface PaddockCanopies {
  heading: number;
  small: [x: number, z: number, under: number, turn: number][];
  large: {
    spot: [x: number, z: number, radius: number];
    under: number;
    ring: number[];
    roof: number;
  };
  paving: Slab[];
  beds: Slab[];
  posts: Spot[];
  bollards: Spot[];
  benches: Spot[];
  plants: [x: number, z: number, size: number][];
  hall: number[];
}

const gold: Rgb = [1, 0.55, 0.12];
const flags: Finish = { kind: kinds.paving, tint: [0.5, 0.435, 0.335] };
const sandstone: Rgb = [0.86, 0.8, 0.71];
const loam: Rgb = [0.062, 0.05, 0.032];
const pane: Rgb = [0.02, 0.026, 0.03];
const bronze: Rgb = [0.13, 0.095, 0.06];
const pavingLift = 0.03;
const kerbTall = 0.2;
const kerbWide = 0.16;
const drop = 2.65;
const parapet = 0.95;
const door = { wide: 3.4, tall: 2.7, from: 8 };
const canopyFeet: Spot[] = [
  [0, 0],
  [-8.6, 0.4],
  [9.2, 0.6],
  [-4.2, -8.4],
  [-3.4, 10.2],
];

function local(heading: number, [x, z]: Spot, along: number, across: number) {
  return polar(
    polar(new Vector2(x, z), along, heading),
    across,
    heading + Math.PI / 2,
  );
}

function corners(heading: number, [x, z, long, wide]: Slab, inset = 0) {
  const spots: Spot[] = [
    [-1, -1],
    [-1, 1],
    [1, 1],
    [1, -1],
  ].map(([s = 0, t = 0]) => [s * (long - inset), t * (wide - inset)]);
  return {
    spots,
    ring: spots.map(([s, t]) => local(heading, [x, z], s, t)),
  };
}

function sheet(
  kit: Kit,
  heading: number,
  slab: Slab,
  [lift, inset]: Spot,
  finish: Finish,
) {
  const { spots, ring } = corners(heading, slab, inset);
  const up = new THREE.Vector3(0, 1, 0);
  kit.quad(
    ring.map((p) => at(p, lift)),
    spots,
    finish,
    ring.map(() => up),
  );
}

function bed(kit: Kit, green: Kit, heading: number, slab: Slab) {
  const outer = corners(heading, slab).ring;
  const inner = corners(heading, slab, kerbWide).ring;
  kit.wall(outer, [0, kerbTall], plain(cream));
  kit.wall(inner, [0, kerbTall], plain(cream));
  kit.lip(outer, inner, kerbTall, plain(cream));
  sheet(kit, heading, slab, [kerbTall - 0.07, kerbWide], {
    kind: kinds.road,
    tint: loam,
  });
  const [x, z, long, wide] = slab;
  for (let k = 0; k < long * wide * 15; k++) {
    const spread = (salt: number, half: number) =>
      (chance(k * 3.3 + x + salt) - 0.5) * 2 * (half - 0.3);
    const root = local(heading, [x, z], spread(0.1, long), spread(0.5, wide));
    const lean = polar(new Vector2(), 0.7, chance(k * 1.7 + z) * 7);
    leaf(
      green,
      at(root, kerbTall - 0.08),
      at(lean, 0.55 + chance(k * 2.9)).normalize(),
      0.26 + chance(k * 5.1 + z) * 0.28,
      k + x,
    );
  }
}

function bench(kit: Kit, heading: number, [x, z]: Spot) {
  const middle = new Vector2(x, z);
  for (const side of [-1.35, 1.35])
    kit.block(
      at(polar(middle, side, heading), 0),
      [0.12, 0.2],
      heading,
      0.42,
      plain(cream),
    );
  kit.block(
    at(middle, 0.4),
    [1.8, 0.25],
    heading,
    0.09,
    plain([0.6, 0.57, 0.5]),
  );
}

function doorway(kit: Kit, a: Vector2, b: Vector2) {
  const way = b.clone().sub(a).normalize();
  const middle = a.clone().lerp(b, 0.5);
  const spot = (share: number, y: number) =>
    at(middle.clone().addScaledVector(way, share * door.wide), y);
  const out = new Vector2(-way.y, way.x);
  kit.block(
    at(middle.clone().addScaledVector(out, 0.02), 0),
    [door.wide / 2, 0.05],
    Math.atan2(way.y, way.x),
    door.tall,
    plain(pane),
  );
  const shift = at(out, 0).multiplyScalar(0.08);
  const bar = (from: THREE.Vector3, to: THREE.Vector3) => {
    kit.beam(from.add(shift), to.add(shift), [0.09, 0.09], plain(bronze));
  };
  for (const share of [-0.5, -0.17, 0.17, 0.5])
    bar(spot(share, 0), spot(share, door.tall));
  bar(spot(-0.5, door.tall), spot(0.5, door.tall));
}

function pavilion(kit: Kit, { ring, roof }: PaddockCanopies["large"]) {
  const line = pointsOf(ring);
  const skin = shrunk(line, -0.06);
  const edge = shrunk(line, -0.12);
  const inner = shrunk(line, 0.34);
  const top = roof + parapet;
  const cap = plain(cream);
  kit.wall(skin, [-0.2, top], { kind: kinds.slab, tint: sandstone });
  kit.wall(edge, [top - 0.06, top + 0.09], cap);
  kit.lip(edge, inner, top + 0.09, cap);
  kit.wall(inner, [roof, top + 0.09], cap);
  for (const [a, b] of pairsOf(skin, true))
    if (a.distanceTo(b) > door.from) doorway(kit, a, b);
}

function pavilionCanopy(
  kit: Kit,
  heading: number,
  { spot: [x, z, radius], under, roof }: PaddockCanopies["large"],
) {
  disc(kit, {
    centre: new Vector2(x, z),
    under,
    seed: 83,
    radius,
    deep: 0.8,
    cell: 2.3,
    twig: 0.6,
    gleam: gold,
  });
  const feet = canopyFeet.map(([s, t]) => local(heading, [x, z], s, t));
  props(
    kit,
    feet.map((foot, k) => ({
      foot: [foot.x, foot.y],
      base: roof,
      fork: roof + 1.15,
      tips: [0, 1, 2].map((side): Spot => {
        const tip = polar(foot, 2.7, k * 0.8 + (side * Math.PI * 2) / 3);
        return [tip.x, tip.y];
      }),
    })),
    under + 0.2,
    [0.36, 0.26],
  );
  for (const foot of feet)
    kit.block(at(foot, roof), [0.34, 0.34], heading, 0.05, plain(cream));
}

export function paddockCanopies(plan: PaddockCanopies): THREE.Object3D {
  const kit = new Kit();
  const green = new Kit();
  const { heading, large } = plan;
  for (const slab of plan.paving)
    sheet(kit, heading, slab, [pavingLift, 0], flags);
  for (const slab of plan.beds) bed(kit, green, heading, slab);
  for (const spot of plan.benches) bench(kit, heading, spot);
  for (const spot of plan.posts) light(kit, spot, post);
  for (const spot of plan.bollards) light(kit, spot, bollard);
  plan.small.forEach(([x, z, under, turn], k) => {
    parasol(kit, {
      centre: new Vector2(x, z),
      under,
      ground: pavingLift,
      seed: 41 + k * 11,
      turn: (turn * Math.PI) / 180,
      drop,
      gleam: gold,
      overgrown: green,
    });
  });
  pavilion(kit, large);
  pavilionCanopy(kit, heading, large);
  terraceHall(kit, plan.hall);
  const built = new THREE.Mesh(kit.geometry(), paddockFinish());
  built.name = "paddock canopies";
  built.castShadow = true;
  const leaves = new THREE.Mesh(green.geometry(), climberFinish());
  leaves.name = "paddock climbers";
  for (const mesh of [built, leaves]) mesh.receiveShadow = true;
  return new THREE.Group().add(built, leaves);
}
