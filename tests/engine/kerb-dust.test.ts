import { existsSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { DustCloud } from "../../apps/client/src/game/dust-cloud.ts";
import {
  dustField,
  dustStride,
  frameIndex,
} from "../../apps/client/src/game/frame-layout.ts";
import { KerbDust, plainDust } from "../../apps/client/src/game/kerb-dust.ts";
import { Marbles } from "../../apps/client/src/game/marbles.ts";
import { SkidMarks } from "../../apps/client/src/game/skidmarks.ts";
import {
  type SpeedDreams,
  startCircuit,
  wasm,
} from "../support/speed-dreams.ts";

interface DustEngine extends SpeedDreams {
  _sdCarPlace: (
    index: number,
    distance: number,
    lateral: number,
    speed: number,
  ) => void;
  _sdCarsDust: (pointer: number, limit: number) => number;
}

const tick = 0.002;
const ticksPerFrame = 8;
const lateralIndex = 54;
const kerbSurface = 1;
const leftKerb = { distance: 985, lateral: 6.75 };
const straight = { distance: 3300, lateral: 0 };
const pace = 30;
const radii = [0.33, 0.33, 0.33, 0.33];

async function ride(spot: { distance: number; lateral: number }) {
  const m = await startCircuit<DustEngine>();
  m._sdStep(1000);
  m._sdCarPlace(0, spot.distance, spot.lateral, pace);
  m._sdStep(1);
  const pointer = m._malloc(dustStride * 8);
  const cloud = new DustCloud();
  const dust = new KerbDust(
    plainDust,
    cloud,
    new SkidMarks(4),
    new Marbles(),
    null,
    1,
  );
  const frame = () =>
    new Float64Array(m.HEAPF64.buffer, m._sdFrame(), frameIndex.size);
  const feed = () => {
    m._sdCarsDust(pointer, 1);
    return new Float64Array(m.HEAPF64.buffer, pointer, dustStride);
  };
  let previous = frame()[lateralIndex] ?? spot.lateral;
  let time = 0;
  const surfaces = new Set<number>();
  for (let f = 0; f < 45; f++) {
    for (let t = 0; t < ticksPerFrame; t++) {
      const lateral = frame()[lateralIndex] ?? spot.lateral;
      const drift = (lateral - previous) / tick;
      previous = lateral;
      const steer = Math.max(
        -1,
        Math.min(1, (spot.lateral - lateral) * 0.05 - drift * 0.03),
      );
      const speed = frame()[frameIndex.speed] ?? 0;
      m._sdInputAnalog(1, steer, Math.max(0, Math.min(1, pace - speed)), 0);
      m._sdStep(1);
    }
    time += tick * ticksPerFrame;
    const wheels = feed();
    for (let w = 0; w < 4; w++)
      surfaces.add(wheels[w * dustField.stride + dustField.surface] ?? -1);
    const pose = frame();
    const x = pose[frameIndex.posMat + 12] ?? 0;
    const y = pose[frameIndex.posMat + 13] ?? 0;
    dust.update(time, pose, radii, null, wheels, x, y, 0.33);
    cloud.update(tick * ticksPerFrame, cloud.mesh.position);
  }
  return { puffs: dust.puffs, film: Math.max(...dust.film), surfaces };
}

describe.runIf(existsSync(wasm))("dust brushed off by the wheels", () => {
  test("wheels riding a kerb raise dust and pick up a dust film, a clean straight raises none", async () => {
    const kerb = await ride(leftKerb);
    expect(kerb.surfaces).toContain(kerbSurface);
    expect(kerb.puffs).toBeGreaterThan(5);
    expect(kerb.film).toBeGreaterThan(0.1);
    const road = await ride(straight);
    expect([...road.surfaces]).toEqual([0]);
    expect(road.puffs).toBe(0);
    expect(road.film).toBe(0);
  }, 60_000);
});
