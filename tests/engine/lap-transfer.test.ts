import { existsSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { frameIndex } from "../../apps/client/src/game/frame-layout.ts";
import { LapTrace } from "../../apps/client/src/game/laptrace.ts";
import { lapReference } from "../../apps/client/src/game/race-log.ts";
import { planWeekend } from "../../apps/client/src/game/weekend.ts";
import { compactTrace, expandTrace } from "../../apps/trace-codec.ts";
import { sessionKind, startField, subset } from "../support/race-weekend.ts";
import { wasm } from "../support/speed-dreams.ts";
import { frameOf, stewardCar, type Stewarded } from "../support/stewards.ts";

interface TimedCar extends Stewarded {
  _sdTrackLength: () => number;
  _sdTrackSectors: (out: number, limit: number) => number;
}

function recorder(m: TimedCar): LapTrace {
  const length = m._sdTrackLength();
  const limit = 16;
  const pointer = m._malloc(limit * Float64Array.BYTES_PER_ELEMENT);
  const count = m._sdTrackSectors(pointer, limit);
  const sectors = Array.from(
    new Float64Array(m.HEAPF64.buffer, pointer, count),
  );
  m._free(pointer);
  return new LapTrace(
    length,
    sectors.filter((d) => d > 0 && d < length).sort((a, b) => a - b),
  );
}

function flyingLap(m: TimedCar) {
  const trace = recorder(m);
  const frameRate = 60;
  const stepsPerSecond = 500;
  let steps = 0;
  for (let frame = 1; frame <= frameRate * 500; frame++) {
    const next = Math.round((frame * stepsPerSecond) / frameRate);
    m._sdStep(next - steps);
    steps = next;
    const state = frameOf(m);
    const steward = stewardCar(m, 0);
    const result = trace.sample(
      state[frameIndex.laps] ?? 0,
      state[frameIndex.distFromStart] ?? 0,
      state[frameIndex.curLapTime] ?? 0,
      state[frameIndex.lastLapTime] ?? 0,
      !steward.lastLapInvalid,
      !steward.lapInvalid,
    );
    if (!result?.best || result.lap < 2) continue;
    const best = trace.reference;
    if (best) return lapReference(best);
  }
  throw new Error("No valid flying lap recorded");
}

describe.runIf(existsSync(wasm))("personal best uploads", () => {
  test.each([
    "hill-country",
    "neon-boulevard",
    "dune-bay",
    "pearl-oasis",
    "monza",
  ])(
    "%s preserves the engine's timing samples in less than half the original JSON",
    async (track) => {
      const race = await startField({
        kind: sessionKind.race,
        laps: 4,
        seed: 42,
        plan: subset(planWeekend("corvus", 0, null), 2),
        autopilot: true,
        track,
      });
      const original = flyingLap(race as unknown as TimedCar);
      const { trace, ...timing } = original;
      const traceDeltas = compactTrace(trace);
      if (!traceDeltas) throw new Error("Lap trace was not compacted");
      expect(expandTrace(traceDeltas)).toBe(trace);
      expect(JSON.stringify({ ...timing, traceDeltas }).length).toBeLessThan(
        JSON.stringify(original).length / 2,
      );
    },
  );
});
