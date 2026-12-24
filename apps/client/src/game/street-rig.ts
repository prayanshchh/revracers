import * as THREE from "three/webgpu";
import { type MastClimate, mastCoat, mastLens } from "./mast-finish.ts";
import { panelLamp } from "./mast-heads.ts";
import { type MarkedSpot, markedMesh } from "./mast-kit.ts";
import { type Coated, MastBuilder, type Triple } from "./mast-parts.ts";
import { chance } from "./stand-members.ts";
import { type RigBay, rigCentre } from "./street-rig-plan.ts";

const half = 0.26;
const moduleLong = 2.75;
const modules = 4;
const lampsPerBay = 3;
const lampRise = 0.5;
const chordRadius = 0.025;
const laceRadius = 0.0125;
const cells = 4;
const towerCells = 12;
const underside = rigCentre - half;
const slides = [0, 1.4, -1.4, 2.8, -2.8, 4.2, -4.2, 5.4, -5.4];
const street: MastClimate = {
  dirt: [0.11, 0.105, 0.098],
  dust: 0.14,
  rust: 0,
  moss: 0,
  zinc: [0.6, 0.612, 0.625],
};
const tint: Triple = [0.93, 0.96, 1];
const warm: Triple = [1, 0.95, 0.86];
const lampPeak = 30;
const alloy: Coated = { finish: "zinc", lit: 0.16 };
const corners: [number, number][] = [
  [-half, -half],
  [half, -half],
  [half, half],
  [-half, half],
];

function box(from: number, to: number, count: number, joints: number) {
  const mesh = new MastBuilder();
  const step = (to - from) / count;
  corners.forEach(([x, y], side) => {
    mesh.rod([x, y, from], [x, y, to], chordRadius, alloy, 5);
    for (let k = 0; k <= joints; k++) {
      const z = from + ((to - from) * k) / joints;
      const near = Math.max(from, z - 0.07);
      const far = Math.min(to, z + 0.07);
      const sleeve = { ...alloy, batch: 2 };
      mesh.rod([x, y, near], [x, y, far], chordRadius * 1.45, sleeve, 5);
    }
    const [nx, ny] = corners[(side + 1) % 4] ?? [x, y];
    for (let k = 0; k < count; k++) {
      const [a, b] = [from + step * k, from + step * (k + 1)];
      const swap = (k + side) % 2 === 0;
      const start: Triple = swap ? [x, y, a] : [nx, ny, a];
      const end: Triple = swap ? [nx, ny, b] : [x, y, b];
      mesh.rod(start, end, laceRadius, { ...alloy, batch: 1 }, 3);
    }
    for (const z of [from + 0.03, to - 0.03])
      mesh.rod([x, y, z], [nx, ny, z], laceRadius * 1.3, alloy, 3);
  });
  return mesh;
}

function trussModule(): THREE.BufferGeometry {
  const reach = moduleLong / 2;
  const mesh = box(-reach, reach, cells, 1);
  const cable: Coated = { finish: "cable" };
  const low = half - 0.05;
  mesh.rod([0.1, -low, -reach], [0.12, -low - 0.05, 0], 0.024, cable, 4);
  mesh.rod([0.12, -low - 0.05, 0], [0.1, -low, reach], 0.024, cable, 4);
  mesh.rod([0.06, -low, -reach], [0.04, -low - 0.02, reach], 0.016, cable, 3);
  return mesh.aloft();
}

function towerFrame(served: boolean): THREE.BufferGeometry {
  const mesh = box(0.16, underside, towerCells, 4).upright();
  const plate: Coated = { finish: "zinc", batch: 3 };
  const block: Coated = { finish: "concrete" };
  mesh.box([0.86, 0.02, 0.86], [0, 0.13, 0], plate);
  for (const [x, z] of corners) {
    mesh.rod([x, -0.3, z], [x, 0.2, z], 0.019, plate, 5);
    mesh.box([0.15, 0.015, 0.15], [x, 0.02, z], plate);
    mesh.rod([x, underside, z], [x, rigCentre + half, z], 0.032, alloy, 5);
  }
  for (const side of [-1, 1]) {
    mesh.box([0.1, 0.1, 1.9], [side * 0.36, 0.08, 0], { ...plate, batch: 1 });
    mesh.box([0.62, 0.52, 0.5], [0, 0.4, side * 0.72], {
      ...block,
      batch: side + 1,
    });
    for (const x of [-half, half]) {
      const low: Triple = [x, underside - 1.75, side * half];
      const top: Triple = [x, underside, side * 2.05];
      mesh.rod(low, top, 0.021, alloy, 5);
    }
    mesh.rod(
      [-half, underside - 0.85, side * 1.16],
      [half, underside - 0.85, side * 1.16],
      0.014,
      alloy,
      3,
    );
  }
  const cable: Coated = { finish: "cable" };
  mesh.rod([-0.1, 0.5, 0.31], [-0.13, underside, 0.3], 0.022, cable, 4);
  mesh.rod([-0.17, 0.5, 0.31], [-0.17, 6.1, 0.31], 0.014, cable, 3);
  if (served) {
    const cabinet: Coated = { finish: "alloy", batch: 2 };
    mesh.box([0.42, 0.74, 0.56], [-0.02, 1.06, 0.74], cabinet);
    mesh.box([0.46, 0.03, 0.6], [-0.02, 1.445, 0.74], cabinet);
  }
  return mesh.done();
}

const upright = new THREE.Vector3(0, 1, 0);

function framed(at: THREE.Vector3, along: THREE.Vector3, long = 1) {
  const z = along.clone().normalize();
  const x = upright.clone().cross(z).normalize();
  const y = z.clone().cross(x);
  return new THREE.Matrix4()
    .makeBasis(x, y, z.multiplyScalar(long))
    .setPosition(at);
}

const pointOf = (p: number[]) => new THREE.Vector3().fromArray(p);

function seedOf({ x, z }: THREE.Vector3): number {
  return chance(x * 0.731 + z * 1.297);
}

interface RigSpots {
  trusses: MarkedSpot[];
  towers: MarkedSpot[];
  served: MarkedSpot[];
  lamps: MarkedSpot[];
}

function lampSpot(at: THREE.Vector3, toTrack: THREE.Vector3): MarkedSpot {
  const seed = seedOf(at);
  const turn = new THREE.Matrix4().makeRotationFromEuler(
    new THREE.Euler(
      (chance(seed * 5.1) - 0.5) * 0.12,
      (chance(seed * 8.3) - 0.5) * 0.14,
      (chance(seed * 3.7) - 0.5) * 0.03,
    ),
  );
  return { at: framed(at, toTrack).multiply(turn), seed, tall: 1 };
}

function crowded(
  people: number[],
  { x, z }: THREE.Vector3,
  along: THREE.Vector3,
): boolean {
  for (let i = 0; i + 2 < people.length; i += 3) {
    const [dx, dz] = [(people[i] ?? 0) - x, (people[i + 2] ?? 0) - z];
    const by = Math.abs(dx * along.x + dz * along.z);
    const off = Math.abs(dx * along.z - dz * along.x);
    if (by < 1.3 && off < 0.62) return true;
  }
  return false;
}

function towerSpot(
  bay: RigBay,
  before: RigBay | undefined,
  people: number[],
): THREE.Matrix4 {
  const from = pointOf(bay.centre);
  const joined = before?.next === bay.centre ? pointOf(before.centre) : null;
  const ahead = bay.next ? pointOf(bay.next) : null;
  const nudge = (chance(seedOf(from) * 4.9) - 0.5) * 1.1;
  const sites = slides.flatMap((slide) => {
    const by = slide + nudge;
    const to = by < 0 ? (joined ?? ahead) : (ahead ?? joined);
    if (!to) return [];
    const along = to.clone().sub(from).normalize();
    const at = from.clone().addScaledVector(along, Math.abs(by));
    return [{ at, along: along.setY(0).normalize() }];
  });
  const site =
    sites.find(({ at, along }) => !crowded(people, at, along)) ?? sites[0];
  if (!site) throw new Error("light rig tower has no truss");
  const { at, along } = site;
  return framed(at.setY(at.y - rigCentre), along);
}

function spotsOf(bays: RigBay[], people: number[]): RigSpots {
  const spots: RigSpots = { trusses: [], towers: [], served: [], lamps: [] };
  for (const [index, bay] of bays.entries()) {
    const { centre, next, track, tower } = bay;
    const from = pointOf(centre);
    const toTrack = pointOf(track).sub(from).setY(0).normalize();
    const to = next ? pointOf(next) : null;
    if (tower) {
      const seed = seedOf(from);
      const at = towerSpot(bay, bays[index - 1], people);
      const kind = chance(seed * 6.7) < 0.3 ? spots.served : spots.towers;
      kind.push({ at, seed, tall: 1 });
    }
    if (!to) continue;
    const along = to.clone().sub(from);
    const long = along.length() / modules;
    for (let k = 0; k < modules; k++) {
      const middle = from.clone().lerp(to, (k + 0.5) / modules);
      const at = framed(middle, along, long / moduleLong);
      spots.trusses.push({ at, seed: seedOf(middle), tall: 1 });
    }
    for (let k = 0; k < lampsPerBay; k++) {
      const at = from.clone().lerp(to, (k + 0.5) / lampsPerBay);
      at.addScaledVector(toTrack, 0.16).setY(at.y + half + lampRise);
      spots.lamps.push(lampSpot(at, toTrack));
    }
  }
  return spots;
}

export function rigMeshes(
  bays: RigBay[],
  glow: THREE.Node<"float">,
  people: number[],
): THREE.InstancedMesh[] {
  const coat = mastCoat(street, glow, tint);
  const lens = mastLens(glow, tint, warm, lampPeak);
  const { trusses, towers, served, lamps } = spotsOf(bays, people);
  const lamp = panelLamp();
  return [
    markedMesh("rig trusses", trussModule(), coat, trusses),
    markedMesh("rig towers", towerFrame(false), coat, towers),
    markedMesh("rig towers", towerFrame(true), coat, served),
    markedMesh("rig fixtures", lamp.frame, coat, lamps),
    markedMesh("rig lamps", lamp.lens, lens, lamps),
  ].filter((mesh) => mesh !== null);
}
