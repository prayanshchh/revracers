import * as THREE from "three/webgpu";
import { describe, expect, test } from "vitest";
import { CameraFeel } from "../../apps/client/src/game/camera-feel.ts";
import { frameIndex } from "../../apps/client/src/game/frame-layout.ts";
import { startCircuit } from "../support/speed-dreams.ts";

const refresh = 1 / 60;
const airbox = 50;
const eyes = 43;
const lens = frameIndex.camera + 16;
const cameraList = frameIndex.camera + 21;
const cameraKey = "c".charCodeAt(0);
const tracksideKey = (1 << 30) | 60;
const cameras = 6;

interface Moment {
  kmh: number;
  turn?: number;
  gear?: number;
}

interface Seen {
  fov: number;
  pixels: number;
  eye: THREE.Vector3;
}

const steady = (kmh: number) => (): Moment => ({ kmh });

function look(feel: CameraFeel, frame: Float64Array): Seen {
  const view = new THREE.Matrix4();
  const fov = feel.move(frame, view);
  const camera = view.clone().invert();
  const ahead = new THREE.Vector3(0, 0, -1).transformDirection(view);
  const focal = 540 / Math.tan((fov * Math.PI) / 360);
  return {
    fov,
    pixels: (Math.hypot(ahead.x, ahead.y) / -ahead.z) * focal,
    eye: new THREE.Vector3().setFromMatrixPosition(camera),
  };
}

function drive(
  feel: CameraFeel,
  moment: (time: number) => Moment,
  seconds: number,
  base = airbox,
): Seen[] {
  const frame = new Float64Array(frameIndex.size);
  frame[lens] = base;
  frame[cameraList] = -1;
  const seen: Seen[] = [];
  let heading = 0;
  let x = 0;
  let y = 0;
  for (let k = 0; k * refresh < seconds; k++) {
    const { kmh, turn = 0, gear = 5 } = moment(k * refresh);
    const speed = kmh / 3.6;
    heading += turn * refresh;
    x += Math.cos(heading) * speed * refresh;
    y += Math.sin(heading) * speed * refresh;
    frame[frameIndex.time] = k * refresh;
    frame[frameIndex.speed] = speed;
    frame[frameIndex.gear] = gear;
    frame.set([Math.cos(heading), Math.sin(heading)], frameIndex.posMat);
    frame.set([x, y], frameIndex.posMat + 12);
    seen.push(look(feel, frame));
  }
  return seen;
}

function awake(strength = 1): CameraFeel {
  const feel = new CameraFeel();
  feel.strength = strength;
  return feel;
}

const typical = (seen: Seen[]) =>
  Math.sqrt(seen.reduce((sum, s) => sum + s.pixels ** 2, 0) / seen.length);
const farthest = (seen: Seen[]) =>
  Math.max(...seen.map(({ eye }) => eye.length()));

describe("camera feel", () => {
  test("is still at a standstill and buzzes harder the faster the car goes", () => {
    const [still, slow, fast, flat] = [0, 150, 220, 310].map((kmh) =>
      typical(drive(awake(), steady(kmh), 4).slice(30)),
    ) as [number, number, number, number];
    expect(still).toBe(0);
    expect(slow).toBeGreaterThan(0);
    expect(fast).toBeGreaterThan(slow * 1.5);
    expect(flat).toBeGreaterThan(fast * 1.2);
    expect(flat).toBeGreaterThan(0.8);
    expect(flat).toBeLessThan(2.5);
  });

  test("never turns the buzz into a slow sway on a 60 Hz screen", () => {
    const seen = drive(awake(), steady(310), 20).slice(30);
    const reach = 7;
    const sway = seen.slice(reach, -reach).map((_, i) => {
      const near = seen.slice(i, i + 2 * reach + 1);
      return near.reduce((sum, { eye }) => sum + eye.y, 0) / near.length;
    });
    const size = (values: number[]) =>
      Math.sqrt(values.reduce((sum, v) => sum + v * v, 0) / values.length);
    expect(size(sway)).toBeLessThan(size(seen.map(({ eye }) => eye.y)) * 0.25);
  });

  test("moves the head forward under braking and settles without swinging back", () => {
    const stop = (time: number) => ({
      kmh: 300 - 120 * Math.min(1, Math.max(0, time - 1)),
    });
    const seen = drive(awake(), stop, 3, eyes);
    const ahead = (time: number) => -(seen[Math.round(time * 60)]?.eye.z ?? 0);
    expect(ahead(1.3)).toBeGreaterThan(0.02);
    expect(ahead(1.9)).toBeLessThan(0.06);
    expect(ahead(2.4)).toBeLessThan(0.002);
    expect(ahead(2.4)).toBeGreaterThan(-0.002);
  });

  test("keeps the head by the headrest through a crash, a spin and a reset", () => {
    const chaos = (time: number) => ({
      kmh: time < 1 ? 320 : 0,
      turn: time > 0.8 && time < 1.2 ? 40 : 0,
      gear: Math.floor(time * 60) % 7,
    });
    expect(farthest(drive(awake(), chaos, 2, eyes))).toBeLessThan(0.1);

    const feel = awake();
    const before = drive(feel, (time) => ({ kmh: 300 - 100 * time }), 1, eyes);
    expect(farthest(before)).toBeGreaterThan(0.01);
    const placed = drive(feel, steady(0), 0.1, eyes);
    expect(farthest(placed)).toBe(0);
    expect(placed[0]?.fov).toBe(placed.at(-1)?.fov);
  });

  test("widens the view with speed without jumping on a gear change", () => {
    const shifts = (time: number) => ({
      kmh: 80 + 60 * time - (time % 0.5 < 0.05 ? 1 : 0),
      gear: 2 + Math.floor(time * 2),
    });
    const seen = drive(awake(), shifts, 3.9);
    const steps = seen.slice(1).map(({ fov }, i) => fov - (seen[i]?.fov ?? 0));
    expect(Math.min(...steps)).toBeGreaterThan(-0.001);
    expect(Math.max(...steps)).toBeLessThan(0.1);
  });

  test("leaves the view exactly alone when it is switched off", () => {
    const rough = (time: number) => ({ kmh: 320 - 90 * time, turn: 0.5 });
    for (const { fov, pixels, eye } of drive(awake(0), rough, 2))
      expect([fov, pixels, eye.length()]).toEqual([airbox, 0, 0]);
  });

  test("moves every driving camera of the engine and no trackside camera", async () => {
    const m = await startCircuit();
    const press = m.cwrap("sdViewKey", "number", ["number", "number"]);
    const race = () => {
      m._sdStep(1);
      const from = m._sdFrame() / 8;
      const frame = m.HEAPF64.slice(from, from + frameIndex.size);
      frame[frameIndex.speed] = 85;
      return look(awake(), frame).pixels;
    };
    for (let camera = 0; camera < cameras; camera++) {
      expect(race()).toBeGreaterThan(0);
      press(cameraKey, 0);
    }
    expect(press(tracksideKey, 0)).toBe(1);
    expect(race()).toBe(0);
  });
});
