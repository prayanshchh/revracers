import { existsSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { frameIndex } from "../../apps/client/src/game/frame-layout.ts";
import {
  difficultyScale,
  planWeekend,
} from "../../apps/client/src/game/weekend.ts";
import { Pilot } from "../support/pilot.ts";
import { startRace } from "../support/race-systems.ts";
import { sessionKind, startField } from "../support/race-weekend.ts";
import { type SpeedDreams, wasm } from "../support/speed-dreams.ts";

const esses = { from: 1680, to: 2030 };
const topGear = 7;
const flyingLap = 2;
const samplesPerSecond = 100;
const stepsPerSample = 5;

interface Sample {
  distance: number;
  gear: number;
  revs: number;
  laps: number;
}

function sampleOf(m: SpeedDreams): Sample {
  const frame = new Float64Array(
    m.HEAPF64.buffer,
    m._sdFrame(),
    frameIndex.size,
  );
  return {
    distance: frame[frameIndex.distFromStart] ?? 0,
    gear: frame[frameIndex.gear] ?? 0,
    revs:
      (frame[frameIndex.rpm] ?? 0) /
      Math.max(1, frame[frameIndex.rpmRedLine] ?? 1),
    laps: frame[frameIndex.laps] ?? 0,
  };
}

function lowestInEsses(lap: Sample[]): number {
  return Math.min(
    ...lap
      .filter((s) => s.distance > esses.from && s.distance < esses.to)
      .map((s) => s.gear),
  );
}

async function rivalLap(difficulty: number): Promise<Sample[]> {
  const [player] = planWeekend("corvus", 0, null).entrants;
  if (!player) throw new Error("season data has no field");
  const m = await startField({
    kind: sessionKind.race,
    laps: flyingLap + 1,
    seed: 1,
    plan: { entrants: [player], slots: [0] },
    difficulty: difficultyScale(difficulty),
  });
  const lap: Sample[] = [];
  for (let i = 0; i < 400 * samplesPerSecond; i++) {
    m._sdStep(stepsPerSample);
    const sample = sampleOf(m);
    if (sample.laps > flyingLap) break;
    if (sample.laps === flyingLap) lap.push(sample);
  }
  return lap;
}

describe.runIf(existsSync(wasm))("gears round Hill Country", () => {
  test("a rival uses the whole gearbox without sitting on the rev limiter", async () => {
    const lap = await rivalLap(110);
    expect(Math.max(...lap.map((s) => s.gear))).toBe(topGear);
    const limited = lap.filter((s) => s.revs > 0.997).length;
    expect(limited / samplesPerSecond).toBeLessThan(0.1);
    expect(lowestInEsses(lap)).toBeGreaterThan(1);
  });

  test("a careful player on the automatic gearbox stays out of first in the esses", async () => {
    const m = await startRace({ fuel: 20 });
    m._sdStep(1000);
    const pilot = new Pilot(m, 0.9);
    const lap: Sample[] = [];
    pilot.driveUntil(() => {
      const sample = sampleOf(m);
      if (sample.laps === 1) lap.push(sample);
      return sample.laps === 1 && sample.distance > esses.to;
    });
    expect(lowestInEsses(lap)).toBeGreaterThan(1);
  });
});
