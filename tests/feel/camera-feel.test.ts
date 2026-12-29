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
  pixels: number;
  eye: THREE.Vector3;
}

const steady = (kmh: number) => (): Moment => ({ kmh });

function look(feel: CameraFeel, frame: Float64Array): Seen {
  const view = new THREE.Matrix4();
  feel.move(frame, view);
  const camera = view.clone().invert();
  const ahead = new THREE.Vector3(0, 0, -1).transformDirection(view);
  const focal = 540 / Math.tan(((frame[lens] ?? 0) * Math.PI) / 360);
  return {
    pixels: (Math.hypot(ahead.x, ahead.y) / -ahead.z) * focal,
    eye: new THREE.Vector3().setFromMatrixPosition(camera),
  };
}

function drive(
  feel: CameraFeel,
  moment: (time: number) => Moment,
  seconds: number,
  base = airbox,
  list = -1,
): Seen[] {
  const frame = new Float64Array(frameIndex.size);
  frame[lens] = base;
  frame[cameraList] = list;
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

const farthest = (seen: Seen[]) =>
  Math.max(...seen.map(({ eye }) => eye.length()));

describe("camera feel", () => {
  test("holds still while the car accelerates, changes gear, brakes and cruises", () => {
    const lap = (time: number) => ({
      kmh: time < 3 ? 80 + 80 * time : Math.max(80, 320 - 150 * (time - 3)),
      gear: 2 + Math.floor(time * 2),
    });
    for (const base of [52, airbox, 42.9, eyes, 60])
      for (const moment of [lap, steady(150), steady(310)])
        for (const { pixels, eye } of drive(awake(), moment, 6, base))
          expect([pixels, eye.length()]).toEqual([0, 0]);
  });

  test("keeps the head by the headrest through a crash, a spin and a reset", () => {
    const chaos = (time: number) => ({
      kmh: time < 1 ? 320 : 0,
      turn: time > 0.8 && time < 1.2 ? 40 : 0,
      gear: Math.floor(time * 60) % 7,
    });
    expect(farthest(drive(awake(), chaos, 2, eyes))).toBeLessThan(0.1);

    const feel = awake();
    const before = drive(feel, () => ({ kmh: 200, turn: 0.6 }), 1, eyes);
    expect(farthest(before)).toBeGreaterThan(0.01);
    const placed = drive(feel, steady(0), 0.1, eyes);
    expect(farthest(placed)).toBe(0);
  });

  test("leaves the view exactly alone when it is switched off", () => {
    const rough = (time: number) => ({ kmh: 320 - 90 * time, turn: 0.5 });
    for (const { pixels, eye } of drive(awake(0), rough, 2))
      expect([pixels, eye.length()]).toEqual([0, 0]);
  });

  test("leans every driving camera of the engine in a corner and no trackside camera", async () => {
    const m = await startCircuit();
    const press = m.cwrap("sdViewKey", "number", ["number", "number"]);
    const race = () => {
      m._sdStep(1);
      const from = m._sdFrame() / 8;
      const frame = m.HEAPF64.slice(from, from + frameIndex.size);
      const corner = () => ({ kmh: 200, turn: 0.6 });
      return farthest(
        drive(awake(), corner, 1, frame[lens], frame[cameraList]),
      );
    };
    for (let camera = 0; camera < cameras; camera++) {
      expect(race()).toBeGreaterThan(0);
      press(cameraKey, 0);
    }
    expect(press(tracksideKey, 0)).toBe(1);
    expect(race()).toBe(0);
  });
});
