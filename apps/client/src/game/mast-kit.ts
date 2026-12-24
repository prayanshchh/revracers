import * as THREE from "three/webgpu";
import type { Pole } from "./floodlights.ts";
import {
  apronShape,
  apronSoil,
  type BeamLook,
  beaconGlow,
  beamGlow,
  beamShape,
  type GlowLook,
  haloGlow,
  haloShape,
  type MastClimate,
  mastCoat,
  mastLens,
} from "./mast-finish.ts";
import { type HeadSpec, headOf } from "./mast-heads.ts";
import {
  foot,
  footRise,
  type FootSpec,
  shaft,
  type ShaftSpec,
} from "./mast-parts.ts";
import { chance } from "./stand-members.ts";
import { welded } from "./weld.ts";

export interface Fitting {
  name: string;
  geometry: () => THREE.BufferGeometry;
  material: THREE.Material;
  mount?: "ground" | "roof";
  place: (pole: Pole, stance: Stance) => THREE.Matrix4 | null;
}

export interface Stance {
  seed: number;
  tall: number;
  look: THREE.Matrix4;
  shaft: THREE.Matrix4;
  foot: THREE.Matrix4;
  throwOut: number;
}

export interface MastFamily {
  climate: MastClimate;
  tint: [number, number, number];
  warm: [number, number, number];
  peak: number;
  shafts: ShaftSpec[];
  feet: Omit<FootSpec, "seed">[];
  heads: { from: number; spec: HeadSpec }[];
  hung?: HeadSpec;
  lower?: { spec: HeadSpec; share: number; from: number; at: number };
  halo: GlowLook;
  beam: BeamLook;
  beacon?: { share: number; peak: number };
  yaw: number;
  lean: number;
}

const up = new THREE.Vector3(0, 1, 0);
const roofBeams = 0.4;

function spun(axis: THREE.Vector3, turn: number): THREE.Quaternion {
  return new THREE.Quaternion()
    .setFromUnitVectors(up, axis)
    .multiply(new THREE.Quaternion().setFromAxisAngle(up, turn));
}

export function stanceOf(pole: Pole, family: MastFamily): Stance {
  const { base, head, aim } = pole;
  const roll = (salt: number) =>
    chance(base.x * 0.731 + base.z * 1.297 + salt * 5.37);
  const bearing = roll(1) * Math.PI * 2;
  const lean = family.lean * roll(2) ** 2;
  const low = base.clone().setY(base.y + footRise);
  const rise = head.y - low.y;
  const top = new THREE.Vector3(
    low.x + Math.cos(bearing) * lean * rise,
    head.y,
    low.z + Math.sin(bearing) * lean * rise,
  );
  const axis = top.clone().sub(low);
  const tall = axis.length();
  const turn = Math.atan2(aim.x - base.x, aim.z - base.z);
  const yaw = turn + (roll(3) - 0.5) * 2 * family.yaw;
  axis.divideScalar(tall);
  const one = new THREE.Vector3(1, 1, 1);
  const quarter = Math.PI / 2;
  if (pole.hung) {
    const fixed = new THREE.Matrix4().compose(head, spun(up, turn), one);
    const seed = roll(4);
    return {
      seed,
      tall: 40,
      look: fixed,
      shaft: fixed,
      foot: fixed,
      throwOut: 0,
    };
  }
  return {
    seed: roll(4),
    tall,
    look: new THREE.Matrix4().compose(top, spun(axis, yaw), one),
    shaft: new THREE.Matrix4().compose(
      low,
      spun(axis, yaw + quarter * Math.floor(roll(5) * 4)),
      new THREE.Vector3(1, tall, 1),
    ),
    foot: new THREE.Matrix4().compose(
      base,
      spun(up, yaw + quarter * Math.floor(roll(6) * 4) + (roll(7) - 0.5) * 0.1),
      one,
    ),
    throwOut: Math.hypot(aim.x - base.x, aim.z - base.z),
  };
}

function chosen(count: number, stance: Stance, salt: number): number {
  return Math.min(
    count - 1,
    Math.floor(chance(stance.seed * 7.7 + salt) * count),
  );
}

function headIndex(family: MastFamily, { throwOut }: Stance): number {
  let best = 0;
  family.heads.forEach(({ from }, i) => {
    if (throwOut >= from) best = i;
  });
  return best;
}

export function mastFittings(
  family: MastFamily,
  glow: THREE.Node<"float">,
): Fitting[] {
  const coat = mastCoat(family.climate, glow, family.tint);
  const lens = mastLens(glow, family.tint, family.warm, family.peak);
  const { shafts, feet, heads, lower, hung, beacon } = family;
  const lifted = (stance: Stance, lift: number, out = 0) =>
    stance.look
      .clone()
      .multiply(new THREE.Matrix4().makeTranslation(0, lift, out));
  const cluster = (
    spec: HeadSpec,
    mount: "ground" | "roof",
    place: (stance: Stance) => THREE.Matrix4 | null,
  ): Fitting[] => {
    const { frame, lens: faces } = headOf(spec);
    const shared = {
      mount,
      place: (_: Pole, stance: Stance) => place(stance),
    };
    return [
      { name: "mast heads", geometry: () => frame, material: coat, ...shared },
      { name: "mast lamps", geometry: () => faces, material: lens, ...shared },
    ];
  };
  const fittings: Fitting[] = [
    ...shafts.map((spec, i): Fitting => ({
      name: "mast shafts",
      geometry: () => shaft(spec),
      material: coat,
      mount: "ground",
      place: (_, stance) =>
        chosen(shafts.length, stance, 1) === i ? stance.shaft : null,
    })),
    ...feet.map((spec, i): Fitting => ({
      name: "mast feet",
      geometry: () => foot({ ...spec, seed: i * 0.37 + 0.2 }),
      material: coat,
      mount: "ground",
      place: (_, stance) =>
        chosen(feet.length, stance, 2) === i ? stance.foot : null,
    })),
    ...heads.flatMap(({ spec }, i) =>
      cluster(spec, "ground", (stance) =>
        headIndex(family, stance) === i ? stance.look : null,
      ),
    ),
    {
      name: "mast aprons",
      geometry: apronShape,
      material: apronSoil(family.climate),
      mount: "ground",
      place: (_, stance) =>
        stance.foot
          .clone()
          .multiply(new THREE.Matrix4().makeTranslation(0, 0.012, 0)),
    },
    {
      name: "mast beams",
      geometry: () => beamShape(family.beam),
      material: beamGlow(glow, family.beam),
      place: ({ hung: roofed }, stance) =>
        roofed && chance(stance.seed * 6.1) > roofBeams
          ? null
          : lifted(stance, -0.7, 0.6),
    },
    {
      name: "mast halos",
      geometry: () => haloShape(family.halo.radius, family.halo.tilt),
      material: haloGlow(glow, family.halo),
      place: (_, stance) => lifted(stance, -0.9, 0.5),
    },
  ];
  if (hung) fittings.push(...cluster(hung, "roof", ({ look }) => look));
  if (lower)
    fittings.push(
      ...cluster(lower.spec, "ground", (stance) =>
        stance.tall < lower.from || chance(stance.seed * 3.3) > lower.share
          ? null
          : lifted(stance, stance.tall * (lower.at - 1)),
      ),
    );
  if (beacon)
    fittings.push({
      name: "mast beacons",
      geometry: () => new THREE.CylinderGeometry(0.06, 0.075, 0.2, 8),
      material: beaconGlow(glow, beacon.peak),
      mount: "ground",
      place: (_, stance) =>
        chance(stance.seed * 9.1) < beacon.share ? lifted(stance, 0.55) : null,
    });
  return fittings;
}

export function mastMesh(
  { name, geometry, material, mount, place }: Fitting,
  poles: Pole[],
  stances: Stance[],
): THREE.InstancedMesh | null {
  const spots = poles.flatMap((pole, i) => {
    const stance = stances[i];
    const fits = !mount || (mount === "roof") === Boolean(pole.hung);
    const at = stance && fits ? place(pole, stance) : null;
    return stance && at ? [{ at, seed: stance.seed, tall: stance.tall }] : [];
  });
  return markedMesh(name, geometry(), material, spots);
}

export interface MarkedSpot {
  at: THREE.Matrix4;
  seed: number;
  tall: number;
}

export function markedMesh(
  name: string,
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  spots: MarkedSpot[],
): THREE.InstancedMesh | null {
  if (spots.length === 0) return null;
  const shape = welded(geometry);
  const marks = new Float32Array(spots.length * 2);
  const mesh = new THREE.InstancedMesh(shape, material, spots.length);
  spots.forEach(({ at, seed, tall }, i) => {
    mesh.setMatrixAt(i, at);
    marks.set([seed, tall], i * 2);
  });
  shape.setAttribute("mastMark", new THREE.InstancedBufferAttribute(marks, 2));
  mesh.name = name;
  mesh.computeBoundingSphere();
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  return mesh;
}
