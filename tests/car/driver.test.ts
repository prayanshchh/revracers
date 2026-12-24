import { readFileSync } from "node:fs";
import path from "node:path";
import * as THREE from "three/webgpu";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { beforeEach, describe, expect, test } from "vitest";
import { Driver, steeringColumn } from "../../apps/client/src/game/driver.ts";
import { boostMode } from "../../apps/client/src/game/energy.ts";
import { frameIndex } from "../../apps/client/src/game/frame-layout.ts";
import { lfsMissing } from "../support/lfs.ts";
import { repoRoot } from "../support/repo.ts";

const fullLock = 2;
const tick = 1 / 60;
const wheelCentre = new THREE.Vector3(0, 0.6, 0.535);
const file = "content/cars/shared/driver.glb";
const bytes = readFileSync(path.join(repoRoot, file));

let driver: Driver;
let wheel: THREE.Group;
let paddle: THREE.Mesh;
let frame: Float64Array;

function levers(): THREE.Mesh {
  const geometry = new THREE.BufferGeometry();
  const corners = [0.05, 0, 0.04, 0.1, 0, 0.04, 0.05, 0.03, 0.04];
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(
      [...corners, ...corners.map((v, k) => (k % 3 === 0 ? -v : v))],
      3,
    ),
  );
  geometry.setIndex([0, 1, 2, 3, 5, 4]);
  return new THREE.Mesh(
    geometry,
    new THREE.MeshBasicMaterial({ name: "wheel-metal" }),
  );
}

beforeEach(async () => {
  const model = await new GLTFLoader().parseAsync(
    bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
    "",
  );
  driver = new Driver(model, { value: new THREE.Vector2() });
  wheel = new THREE.Group();
  paddle = levers();
  wheel.add(paddle);
  driver.hold(wheel);
  frame = new Float64Array(512);
  frame[frameIndex.gear] = 3;
  run(0, 0.5);
});

function pose(angle: number): void {
  driver.pose(frame, angle);
  driver.root.updateMatrixWorld(true);
}

function run(angle: number, seconds: number, each?: () => void): void {
  for (let k = 0; k < Math.round(seconds / tick); k++) {
    frame[frameIndex.time] = (frame[frameIndex.time] ?? 0) + tick;
    driver.follow(frame);
    pose(angle);
    each?.();
  }
}

function at(bone: string): THREE.Vector3 {
  const found = driver.root.getObjectByName(bone);
  if (!found) throw new Error(`no ${bone}`);
  return found.getWorldPosition(new THREE.Vector3());
}

function tips(): Record<string, THREE.Vector3> {
  return Object.fromEntries(
    ["left", "right"].flatMap((side) =>
      [1, 2, 3, 4, 5].map((digit) => {
        const name = `${side}-finger${String(digit)}`;
        return [name, at(`${name}-3`)];
      }),
    ),
  );
}

function strayed(rest: Record<string, THREE.Vector3>, act: () => void) {
  const most: Record<string, number> = {};
  act();
  run(0, 0.6, () => {
    for (const [name, spot] of Object.entries(tips()))
      most[name] = Math.max(
        most[name] ?? 0,
        spot.distanceTo(rest[name] ?? spot),
      );
  });
  return Object.keys(most).filter((name) => (most[name] ?? 0) > 0.0015);
}

function turned(): number[] {
  return wheel.children.map((lever) => 2 * Math.acos(lever.quaternion.w));
}

describe.skipIf(lfsMissing(file))("the driver at the wheel", () => {
  test("the hands stay on the rim at every steering angle while the arms keep their length", () => {
    const wrist = at("left-wrist");
    const spans = (side: string) => {
      const [upper, lower, hand] = ["upper", "lower", "wrist"].map((bone) =>
        at(`${side}-${bone}`),
      );
      if (!upper || !lower || !hand) throw new Error("no arm");
      return [upper.distanceTo(lower), lower.distanceTo(hand)];
    };
    const rest = spans("left");
    for (let angle = -fullLock; angle <= fullLock; angle += 0.25) {
      run(angle, 0.1);
      const held = wrist
        .clone()
        .sub(wheelCentre)
        .applyAxisAngle(steeringColumn, angle)
        .add(wheelCentre);
      expect(at("left-wrist").distanceTo(held)).toBeLessThan(0.02);
      for (const side of ["left", "right"])
        spans(side).forEach((span, k) => {
          expect(Math.abs(span / (rest[k] ?? 0) - 1)).toBeLessThan(0.03);
        });
    }
  });

  test("nothing jumps while the wheel turns from lock to lock", () => {
    const watched = ["left", "right"].flatMap((side) =>
      ["upper", "lower", "wrist", "finger1-3", "finger5-3"].map(
        (bone) => `${side}-${bone}`,
      ),
    );
    const step = 0.02;
    let last: THREE.Vector3[] | null = null;
    for (let angle = -fullLock; angle <= fullLock; angle += step) {
      run(angle, tick);
      const now = watched.map(at);
      now.forEach((spot, k) => {
        if (last) expect(spot.distanceTo(last[k] ?? spot)).toBeLessThan(0.012);
      });
      last = now;
    }
  });

  test("the right hand pulls its paddle on an upshift and the left hand on a downshift", () => {
    const rest = tips();
    expect(
      strayed(rest, () => {
        frame[frameIndex.gear] = 4;
      }),
    ).toEqual(["right-finger2", "right-finger3"]);
    frame[frameIndex.gear] = 5;
    run(0, 0.08);
    const [leftPaddle = 0, rightPaddle = 0] = turned();
    expect(leftPaddle).toBeLessThan(1e-6);
    expect(rightPaddle).toBeGreaterThan(0.05);
    run(0, 0.6);
    expect(Math.max(...turned())).toBeLessThan(1e-6);
    expect(
      strayed(rest, () => {
        frame[frameIndex.gear] = 4;
      }),
    ).toEqual(["left-finger2", "left-finger3"]);
  });

  test("a thumb presses for boost and the other one for a new energy mode", () => {
    driver.watchButtons(0, false);
    run(0, 0.2);
    const rest = tips();
    const press = (mode: number, overtake: boolean) =>
      strayed(rest, () => {
        driver.watchButtons(mode, overtake);
      });
    expect(press(boostMode, false)).toEqual(["left-finger1"]);
    expect(press(boostMode, false)).toEqual([]);
    expect(press(0, false)).toEqual(["left-finger1"]);
    expect(press(1, false)).toEqual(["right-finger1"]);
    expect(press(1, true)).toEqual(["left-finger1"]);
  });

  test("a rewind drops the shift in progress, a replay inset does not", () => {
    const rest = tips();
    frame[frameIndex.gear] = 4;
    run(0, 0.08);
    const pulling = at("right-finger2-3");
    expect(
      pulling.distanceTo(rest["right-finger2"] ?? pulling),
    ).toBeGreaterThan(0.0015);
    const live = frame;
    frame = live.slice();
    frame[frameIndex.time] = (live[frameIndex.time] ?? 0) - 5;
    pose(0.4);
    frame = live;
    pose(0);
    expect(at("right-finger2-3").distanceTo(pulling)).toBeLessThan(1e-6);
    frame[frameIndex.time] = (live[frameIndex.time] ?? 0) - 5;
    frame[frameIndex.gear] = 2;
    driver.follow(frame);
    pose(0);
    expect(
      at("right-finger2-3").distanceTo(rest["right-finger2"] ?? pulling),
    ).toBeLessThan(1e-3);
  });
});
