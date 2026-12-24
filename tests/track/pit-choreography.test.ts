import path from "node:path";
import { readFileSync } from "node:fs";
import * as THREE from "three/webgpu";
import {
  GLTFLoader,
  type GLTF,
} from "three/examples/jsm/loaders/GLTFLoader.js";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { beforeAll, describe, expect, test, vi } from "vitest";
import type { PitCrew } from "../../apps/client/src/game/pit-crew.ts";
import {
  planStop,
  type StopPlan,
} from "../../apps/client/src/game/pit-service.ts";
import { readModel } from "../support/gltf.ts";
import { repoRoot } from "../support/repo.ts";

vi.stubGlobal("document", { querySelector: () => null });
const { newLook } = await import("../../apps/client/src/game/car-damage.ts");
const { tyreLook } = await import("../../apps/client/src/game/tyre-paint.ts");
const { PitCrew: Crew } =
  await import("../../apps/client/src/game/pit-crew.ts");
const { carShape } = await import("../../apps/client/src/game/pit-props.ts");

const file = path.join(repoRoot, "content/tracks/hill-country/crew.glb");
const lfsPointer = readFileSync(file)
  .subarray(0, 40)
  .toString("latin1")
  .startsWith("version https://git-lfs");
const fps = 60;
const braking = 7;
const arriving = 22;
const lane = 3.6;
const swervesIn = { from: -40, over: 26 };
const watched = [
  "pelvis",
  "spine_03",
  "Head",
  "calf_l",
  "calf_r",
  "foot_l",
  "foot_r",
];
const limbs = 0.1;
const tyreRadius = 0.36;

type Build = new (
  model: THREE.Object3D,
  clips: THREE.AnimationClip[],
  team: string,
) => PitCrew;

interface Pose {
  p: THREE.Vector3;
  q: THREE.Quaternion;
}

interface Tyres {
  corners: { oldAt: Pose; freshAt: Pose }[];
}

type Flat = [number, number];

interface Frame {
  time: number;
  speed: number;
  tyreGaps: number[];
  car: THREE.Matrix4;
  people: THREE.Vector3[][];
}

async function crewModel(): Promise<GLTF> {
  const document = await readModel(file);
  const root = document.getRoot();
  for (const texture of root.listTextures()) texture.dispose();
  for (const extension of root.listExtensionsUsed()) extension.dispose();
  const bytes = await new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .writeBinary(document);
  return new GLTFLoader().parseAsync(bytes.slice().buffer, "");
}

function wheels(car: THREE.Group) {
  const { axles, tracks, hubHeight } = carShape;
  const turned = new THREE.CylinderGeometry(0.36, 0.36, 0.3);
  turned.rotateZ(Math.PI / 2);
  return axles.map((x, corner) => {
    const across = tracks[corner] ?? 0;
    const spin = new THREE.Mesh(turned, new THREE.MeshStandardNodeMaterial());
    spin.position.set(x, across, hubHeight);
    spin.rotation.z = (Math.sign(across) * Math.PI) / 2;
    spin.userData = { look: tyreLook() };
    car.add(spin);
    return { spin, wheel: spin, radius: 0.36, width: 0.3 };
  });
}

function carAt(time: number): THREE.Matrix4 {
  const travel = (t: number) => (t < 0 ? -0.5 * braking * t * t : 0);
  const s = travel(time);
  const aside = (at: number) => {
    const k = THREE.MathUtils.smoothstep(
      (at - swervesIn.from) / swervesIn.over,
      0,
      1,
    );
    return -lane * (1 - k);
  };
  const yaw = Math.atan2(aside(s + 1.7) - aside(s - 1.7), 3.4);
  return new THREE.Matrix4().makeRotationZ(yaw).setPosition(s, aside(s), 0);
}

function outline({ p, q }: Pose, half: number): { axes: Flat[]; at: Flat[] } {
  const axle = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
  const length = Math.hypot(axle.x, axle.y);
  const [ax, ay] = [axle.x / length, axle.y / length];
  const at = [-1, 1].flatMap((along) =>
    [-1, 1].map((across): Flat => [
      p.x + ax * half * along - ay * tyreRadius * across,
      p.y + ay * half * along + ax * tyreRadius * across,
    ]),
  );
  return {
    axes: [
      [ax, ay],
      [-ay, ax],
    ],
    at,
  };
}

function tyreGap(old: Pose, fresh: Pose, half: number): number {
  const a = outline(old, half);
  const b = outline(fresh, half);
  const gaps = [...a.axes, ...b.axes].map(([x, y]) => {
    const along = (points: Flat[]) => points.map(([px, py]) => px * x + py * y);
    const [ours, theirs] = [along(a.at), along(b.at)];
    return Math.max(
      Math.min(...ours) - Math.max(...theirs),
      Math.min(...theirs) - Math.max(...ours),
    );
  });
  return Math.max(...gaps);
}

function filmed({ scene, animations }: GLTF, plan: StopPlan): Frame[] {
  const crew = new (Crew as unknown as Build)(scene, animations, "velza");
  const car = new THREE.Group();
  car.matrixAutoUpdate = false;
  crew.attachCar(wheels(car), null, newLook());
  crew.setAnchor(0, 0, 0, 0, 1);
  const bodies: THREE.Object3D[][] = [];
  crew.root.traverse((bone) => {
    if (bone.name === "pelvis" && bone.parent)
      bodies.push(
        watched.map((name) => bone.parent?.getObjectByName(name) ?? bone),
      );
  });
  const { corners } = Reflect.get(crew, "props") as Tyres;
  const eye = new THREE.Vector3(-3, -4, 2);
  const frames: Frame[] = [];
  const start = -arriving / braking;
  for (let i = 0; i <= (plan.duration - start) * fps; i++) {
    const time = start + i / fps;
    car.matrix.copy(carAt(time));
    car.updateMatrixWorld(true);
    crew.update(
      time < 0 ? "boxing" : "service",
      time < 0 ? null : plan,
      Math.max(0, time),
      car.matrixWorld,
      eye,
      100 + time,
    );
    crew.present();
    crew.root.updateMatrixWorld(true);
    frames.push({
      time,
      speed: Math.max(0, -time * braking),
      car: car.matrix.clone(),
      tyreGaps: corners.map(({ oldAt, freshAt }, corner) =>
        tyreGap(oldAt, freshAt, carShape.halfWidths[corner] ?? 0),
      ),
      people: bodies.map((bones) =>
        bones.map((bone) => bone.getWorldPosition(new THREE.Vector3())),
      ),
    });
  }
  return frames;
}

const carParts = [
  new THREE.Box3(
    new THREE.Vector3(2.25, -0.97, 0),
    new THREE.Vector3(carShape.noseTip, 0.97, 0.34),
  ),
  new THREE.Box3(
    new THREE.Vector3(carShape.rearPoint, -0.72, 0),
    new THREE.Vector3(2.5, 0.72, 0.8),
  ),
  ...carShape.axles.map((x, corner) => {
    const across = carShape.tracks[corner] ?? 0;
    const half = carShape.halfWidths[corner] ?? 0;
    return new THREE.Box3(
      new THREE.Vector3(x - 0.36, across - half, 0),
      new THREE.Vector3(x + 0.36, across + half, 0.72),
    );
  }),
];

function gapToCar({ car, people }: Frame): number {
  const inverse = car.clone().invert();
  const points = people.flat().map((at) => at.clone().applyMatrix4(inverse));
  return (
    Math.min(
      ...points.flatMap((at) => carParts.map((box) => box.distanceToPoint(at))),
    ) - limbs
  );
}

function trunks({ people }: Frame): THREE.Vector3[] {
  return people.flatMap(([hips, chest]) =>
    hips && chest ? [hips.clone().lerp(chest, 0.5)] : [],
  );
}

function crowding(frame: Frame): number {
  const all = trunks(frame);
  return Math.min(
    ...all.flatMap((a, i) => all.slice(i + 1).map((b) => a.distanceTo(b))),
  );
}

describe.skipIf(lfsPointer)("pit stop choreography", () => {
  const stop = (frontWing: boolean): StopPlan =>
    planStop({
      timingError: 0.05,
      frontWing,
      hold: 0,
      service: true,
      random: () => 0.5,
    });
  let frames: Frame[] = [];
  let wingChange: Frame[] = [];

  beforeAll(async () => {
    const model = await crewModel();
    frames = filmed(model, stop(false));
    wingChange = filmed(model, stop(true));
  });

  test("the wing is carried round the crew, not through them", () => {
    const working = wingChange.filter(({ time }) => time > 0);
    expect(working.length).toBeGreaterThan(5 * fps);
    expect(Math.min(...working.map(crowding))).toBeGreaterThan(0.35);
  });

  test("nobody is close to the car while it still rolls into the box", () => {
    const rolling = frames.filter(({ speed }) => speed > 2);
    expect(rolling.length).toBeGreaterThan(fps);
    expect(Math.min(...rolling.map(gapToCar))).toBeGreaterThan(0.25);
  });

  test("everybody moves at a human pace", () => {
    const paces = frames.slice(1).flatMap(({ people }, i) =>
      people.map((bones, who) => {
        const before = frames[i]?.people[who]?.[0];
        return before && bones[0] ? bones[0].distanceTo(before) * fps : 0;
      }),
    );
    expect(Math.max(...paces)).toBeLessThan(5.5);
  });

  test("the fresh tyre never passes through the old one", () => {
    const changing = frames.filter(({ time }) => time > 0.3 && time < 1.4);
    expect(changing.length).toBeGreaterThan(fps);
    const gaps = changing.flatMap(({ tyreGaps }) => tyreGaps);
    expect(Math.min(...gaps)).toBeGreaterThan(0);
  });
});
