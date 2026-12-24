import { existsSync } from "node:fs";
import * as THREE from "three";
import { describe, expect, test } from "vitest";
import { Convoy } from "../../apps/client/src/game/buildup-convoy.ts";
import {
  type BuildUpScenes,
  buildUpScenes,
} from "../../apps/client/src/game/buildup-scenes.ts";
import {
  type CameraPose,
  type Course,
  landingAt,
  leadTime,
  poseAt,
  type Shot,
} from "../../apps/client/src/game/buildup-shots.ts";
import {
  buildUpStages,
  type Stage,
  stageAt,
} from "../../apps/client/src/game/buildup-timeline.ts";
import {
  carField,
  carStride,
  frameIndex,
} from "../../apps/client/src/game/frame-layout.ts";
import { type Surroundings, surroundings } from "../support/course.ts";
import { wasm } from "../support/speed-dreams.ts";

const circuits = [
  "hill-country",
  "neon-boulevard",
  "dune-bay",
  "pearl-oasis",
  "monza",
];
const films = [
  ...circuits.map((id) => [id, "usual light"] as const),
  ["pearl-oasis", "dawn"] as const,
  ["dune-bay", "dawn"] as const,
];
const samples = 40;
const overFence = 6;
const lowest = 0.5;
const wallRoom = 0.7;
const clearSight = 0.8;
const farSight = 70;
const carLength = 5.6;
const carWidth = 2;
const stages = buildUpStages();
const gridSlot = 211;

function parkedField(course: Course): Float64Array {
  const cars = new Float64Array(22 * carStride);
  for (let k = 0; k < 22; k++) {
    const at = k * carStride;
    const distance = gridSlot + 88 - k * 8;
    const place = course.point(distance, k % 2 ? 3 : -3);
    cars.set([...place, 1], at + 12);
    cars[at + carField.distance] = distance;
    cars[at + carField.toMiddle] = k % 2 ? 3 : -3;
  }
  return cars;
}

function parkedFrame(course: Course): Float64Array {
  const frame = new Float64Array(frameIndex.size);
  frame.set([...course.point(gridSlot, 0), 1], frameIndex.posMat + 12);
  frame[frameIndex.distFromStart] = gridSlot;
  return frame;
}

function seatOf(course: Course): CameraPose {
  const [x, y, z] = course.point(gridSlot - 6, 0);
  const [tx, ty, tz] = course.point(gridSlot + 6, 0);
  return {
    eye: [x, y, z + 2],
    target: [tx, ty, tz + 1],
    fov: 61,
    roll: 0.01,
  };
}

function shotOf(scenes: BuildUpScenes, stage: Stage): Shot | null {
  if (stage.kind === "opening") return scenes.opening;
  return stage.kind === "corner"
    ? (scenes.corners[stage.index - 1]?.shot ?? null)
    : null;
}

interface Take {
  pose: CameraPose;
  cars: number[][];
}

function takesOf(
  scenes: BuildUpScenes,
  stage: Stage,
  course: Course,
  alone = false,
): Take[] {
  const convoy = new Convoy(course, parkedFrame(course), parkedField(course));
  const shot = shotOf(scenes, stage);
  return Array.from({ length: samples + 1 }, (_, k) => {
    const t = k / samples;
    if (!shot)
      return {
        pose: landingAt(scenes.landing, t, course, gridSlot, seatOf(course)),
        cars: [],
      };
    const { at, follow } = shot.cars ?? { at: 0 };
    const seconds = stage.end - stage.start;
    const lead = convoy.lead(at, leadTime(shot, t, seconds, alone));
    const behind = alone ? 0 : (follow ?? 0);
    return {
      pose: poseAt(shot, t, course, convoy.behind(lead, behind)),
      cars: matricesOf(convoy.place(lead).cars).slice(0, alone ? 1 : 22),
    };
  });
}

function matricesOf(cars: Float64Array | null): number[][] {
  return Array.from({ length: 22 }, (_, k) =>
    Array.from(cars?.subarray(k * carStride, k * carStride + 16) ?? []),
  );
}

function inPicture(pose: CameraPose, [x = 0, y = 0, z = 0]: number[]): boolean {
  const camera = new THREE.PerspectiveCamera(pose.fov, 16 / 9, 0.5, 3000);
  camera.up.set(0, 0, 1);
  camera.position.set(...pose.eye);
  camera.lookAt(...pose.target);
  camera.updateMatrixWorld();
  const {
    x: across,
    y: up,
    z: deep,
  } = new THREE.Vector3(x, y, z).project(camera);
  return Math.abs(across) < 1 && Math.abs(up) < 1 && deep < 1;
}

function problem(
  pose: CameraPose,
  { walls, blocked, course }: Surroundings,
): string | null {
  const [x, y, z] = pose.eye;
  const { left, right } = walls(x, y);
  const room = Math.min(left, right);
  const height = z - nearestGround(course, pose.eye);
  if (room > 0 && height < lowest) return "under the ground";
  if (height < overFence && room < wallRoom) return "in or behind the barrier";
  return blocked(pose.eye) ?? hidden(pose, blocked);
}

function hidden(
  { eye, target }: CameraPose,
  blocked: Surroundings["blocked"],
): string | null {
  const reach = Math.hypot(...target.map((v, k) => v - (eye[k] ?? 0)));
  for (let gone = 2; gone < Math.min(reach * clearSight, farSight); gone += 2) {
    const [x = 0, y = 0, z = 0] = eye.map(
      (v, k) => v + (((target[k] ?? 0) - v) * gone) / reach,
    );
    const found = blocked([x, y, z]);
    if (found) return `the view is behind ${found}`;
  }
  return null;
}

function nearestGround(course: Course, eye: [number, number, number]): number {
  let best = { gap: Infinity, z: 0 };
  for (let d = 0; d < course.length; d += 8) {
    const [x, y, z] = course.point(d, 0);
    const gap = Math.hypot(x - eye[0], y - eye[1]);
    if (gap < best.gap) best = { gap, z };
  }
  return best.z;
}

function touching(car: number[], other: number[]): boolean {
  const away = [12, 13].map((k) => (other[k] ?? 0) - (car[k] ?? 0));
  const along = (from: number) =>
    Math.abs(
      (away[0] ?? 0) * (car[from] ?? 0) + (away[1] ?? 0) * (car[from + 1] ?? 0),
    );
  return along(0) < carLength && along(4) < carWidth;
}

describe("build-up timeline", () => {
  test("the whole sequence is short and has no gaps", () => {
    const end = stages.at(-1)?.end ?? 0;
    expect(end).toBeGreaterThanOrEqual(15);
    expect(end).toBeLessThanOrEqual(18);
    for (let t = 0; t < end; t += 0.05)
      expect(stageAt(stages, t), `no shot at ${String(t)} s`).not.toBeNull();
    expect(stageAt(stages, end)).toBeNull();
  });

  test("corner shots are fast cuts", () => {
    const corners = stages.filter((stage) => stage.kind === "corner");
    expect(corners.length).toBeGreaterThanOrEqual(5);
    for (const { start, end } of corners) {
      expect(end - start).toBeGreaterThanOrEqual(1.4);
      expect(end - start).toBeLessThanOrEqual(2.2);
    }
  });
});

const eachFilm = describe.runIf(existsSync(wasm)).each(films);

eachFilm("%s build-up, %s", (id, hour) => {
  const loaded = surroundings(id);

  test.each([
    ["its own shots", id],
    ["the automatic shots", "a new circuit"],
  ])("%s keep the camera in free space", async (_, scene) => {
    const around = await loaded;
    const scenes = buildUpScenes(scene, around.course, hour);
    const wrong = stages.flatMap((stage) =>
      takesOf(scenes, stage, around.course).flatMap(({ pose }, k) => {
        const found = problem(pose, around);
        return found
          ? [`${stage.kind} ${String(stage.index)} at ${String(k)}: ${found}`]
          : [];
      }),
    );
    expect(wrong).toEqual([]);
  });

  test("every corner shot has a car in the picture from start to end", async () => {
    const { course } = await loaded;
    const scenes = buildUpScenes(id, course, hour);
    for (const stage of stages.filter(({ kind }) => kind === "corner"))
      takesOf(scenes, stage, course).forEach(({ pose, cars }, k) => {
        expect(
          cars.some((car) => inPicture(pose, car.slice(12, 15))),
          `corner ${String(stage.index)} at ${String(k)}`,
        ).toBe(true);
      });
  });

  test("a car alone in practice is in the picture for most of a corner shot", async () => {
    const { course } = await loaded;
    const scenes = buildUpScenes(id, course, hour);
    for (const stage of stages.filter(({ kind }) => kind === "corner")) {
      const takes = takesOf(scenes, stage, course, true);
      const seen = takes.filter(({ pose, cars }) =>
        cars.some((car) => inPicture(pose, car.slice(12, 15))),
      );
      expect(
        seen.length / takes.length,
        `corner ${String(stage.index)}`,
      ).toBeGreaterThan(0.75);
    }
  });

  test("the camera always moves and never jumps inside a shot", async () => {
    const { course } = await loaded;
    const scenes = buildUpScenes(id, course, hour);
    for (const stage of stages) {
      const poses = takesOf(scenes, stage, course).map(({ pose }) => pose);
      const step = (stage.end - stage.start) / samples;
      const gone = poses.slice(1).map(({ eye, target }, k) => {
        const last = poses[k] ?? { eye, target };
        return (
          Math.hypot(...eye.map((v, i) => v - (last.eye[i] ?? 0))) +
          Math.hypot(...target.map((v, i) => v - (last.target[i] ?? 0)))
        );
      });
      const name = `${stage.kind} ${String(stage.index)}`;
      expect(Math.max(...gone) / step, name).toBeLessThan(360);
      expect(
        gone.reduce((sum, v) => sum + v, 0),
        name,
      ).toBeGreaterThan(8);
    }
  });

  test("the last shot ends in the player's own camera", async () => {
    const { course } = await loaded;
    const seat = seatOf(course);
    const { landing } = buildUpScenes(id, course, hour);
    const last = landingAt(landing, 1, course, gridSlot, seat);
    const before = landingAt(landing, 0.99, course, gridSlot, seat);
    expect(last.fov).toBeCloseTo(seat.fov, 6);
    expect(last.roll).toBeCloseTo(seat.roll ?? 0, 6);
    last.eye.forEach((v, k) => {
      expect(v).toBeCloseTo(seat.eye[k] ?? 0, 6);
      expect(last.target[k]).toBeCloseTo(seat.target[k] ?? 0, 6);
      expect(Math.abs(v - (before.eye[k] ?? 0))).toBeLessThan(0.3);
    });
  });

  test("the filmed cars keep to the road at real speed and never touch", async () => {
    const { course, walls } = await loaded;
    const convoy = new Convoy(course, parkedFrame(course), parkedField(course));
    for (const { shot } of buildUpScenes(id, course, hour).corners) {
      const at = shot.cars?.at ?? 0;
      const lead = convoy.lead(at, 0);
      const speed = (convoy.lead(at, 0.005) - lead) / 0.005;
      const sample = Math.floor((lead / course.length) * course.speed.length);
      const crossed = course.speed.slice(sample, sample + 2);
      expect(speed).toBeGreaterThan(Math.min(...crossed) - 0.01);
      expect(speed).toBeLessThan(Math.max(...crossed) + 0.01);
      const { cars } = convoy.place(lead);
      const matrices = matricesOf(cars);
      matrices.forEach((matrix, k) => {
        const [x = 0, y = 0] = matrix.slice(12);
        const { left, right } = walls(x, y);
        expect(Math.min(left, right)).toBeGreaterThan(1);
        for (const other of matrices.slice(k + 1))
          expect(touching(matrix, other), `cars at ${String(at)}`).toBe(false);
      });
    }
  });
});
