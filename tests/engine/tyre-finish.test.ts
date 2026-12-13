import { existsSync } from "node:fs";
import { describe, expect, test } from "vitest";
import {
  frameIndex,
  tyreField,
} from "../../apps/client/src/game/frame-layout.ts";
import { planWeekend } from "../../apps/client/src/game/weekend.ts";
import {
  sessionKind,
  startField,
  subset,
  type Weekend,
} from "../support/race-weekend.ts";
import { wasm } from "../support/speed-dreams.ts";

const cars = 2;
const wheels = 4;
const second = 500;

function readFinish(m: Weekend) {
  const length = cars * wheels * tyreField.stride;
  const pointer = m._malloc(length * Float64Array.BYTES_PER_ELEMENT);
  expect(m._sdCarsTyres(pointer)).toBe(cars);
  const state = new Float64Array(m.HEAPF64.buffer, pointer, length);
  const finish = Array.from({ length: cars * wheels }, (_, i) => ({
    scrub: state[i * tyreField.stride + tyreField.scrub] ?? -1,
    grain: state[i * tyreField.stride + tyreField.grain] ?? -1,
  }));
  m._free(pointer);
  return finish;
}

function completeLap(m: Weekend, lap: number) {
  for (let i = 0; i < 180; i++) {
    const frame = new Float64Array(
      m.HEAPF64.buffer,
      m._sdFrame(),
      frameIndex.size,
    );
    if ((frame[frameIndex.laps] ?? 0) > lap) return readFinish(m);
    m._sdStep(second);
  }
  throw new Error("The test car did not finish its lap");
}

describe.runIf(existsSync(wasm))("the visible tread", () => {
  test("fresh tyres scrub in before graining and a pit change resets only the serviced car", async () => {
    const m = await startField({
      kind: sessionKind.race,
      laps: 6,
      seed: 11,
      plan: subset(planWeekend("corvus", 0, null), cars),
    });
    const fresh = { scrub: 0, grain: 0 };
    m._sdStep(2 * second);
    const grid = readFinish(m);
    for (const tyre of grid) expect(tyre).toEqual(fresh);
    m._sdStep(12 * second);
    const early = readFinish(m);
    for (const tyre of early.slice(0, wheels)) {
      expect(tyre.scrub).toBeGreaterThan(0);
      expect(tyre.scrub).toBeLessThan(1);
      expect(tyre.grain).toBeLessThan(0.05);
    }
    const first = completeLap(m, 1);
    const secondLap = completeLap(m, 2);
    for (const tyre of first) {
      expect(tyre.scrub).toBe(1);
      expect(tyre.grain).toBeGreaterThan(0.01);
      expect(tyre.grain).toBeLessThan(1);
    }
    expect(first[0]?.grain).not.toBe(first[1]?.grain);
    expect(secondLap[0]?.grain).not.toBe(first[0]?.grain);
    m._sdPitService(0, 0);
    const refitted = readFinish(m);
    expect(refitted.slice(0, wheels)).toEqual(grid.slice(0, wheels));
    expect(refitted.slice(wheels)).toEqual(secondLap.slice(wheels));
  }, 30000);
});
