import { existsSync } from "node:fs";
import { describe, expect, test } from "vitest";
import {
  difficultyScale,
  planWeekend,
} from "../../apps/client/src/game/weekend.ts";
import {
  carPoses,
  sessionKind,
  startField,
  timingOf,
} from "../support/race-weekend.ts";
import { wasm } from "../support/speed-dreams.ts";

const kmh = 1 / 3.6;
const realShare = 0.85;
const hairpins = [
  { name: "turn one", from: 600, to: 740, realApex: 84 * kmh },
  { name: "turn eleven", from: 2500, to: 2660, realApex: 75 * kmh },
];
const watchedLaps = [2, 3];
const stepsPerSample = 20;
const sampleLimit = 25 * 400;

async function slowestThroughHairpins(): Promise<number[][]> {
  const [player] = planWeekend("corvus", 0, null).entrants;
  if (!player) throw new Error("season data has no field");
  const m = await startField({
    kind: sessionKind.race,
    laps: Math.max(...watchedLaps) + 1,
    seed: 1,
    plan: { entrants: [player], slots: [0] },
    difficulty: difficultyScale(110),
  });
  const slowest = watchedLaps.map(() => hairpins.map(() => Infinity));
  for (let sample = 0; sample < sampleLimit; sample++) {
    m._sdStep(stepsPerSample);
    const [timing] = timingOf(m, 1);
    const [car] = carPoses(m, 1);
    if (!timing || !car) throw new Error("no state for the car");
    const lap = watchedLaps.indexOf(timing.laps);
    const row = slowest[lap];
    if (row)
      hairpins.forEach((corner, k) => {
        if (car.distance > corner.from && car.distance < corner.to)
          row[k] = Math.min(row[k] ?? Infinity, Math.abs(car.speed));
      });
    if (timing.laps > Math.max(...watchedLaps)) break;
  }
  return slowest;
}

describe.runIf(existsSync(wasm))("AI through slow corners", () => {
  test("at full difficulty the AI carries close to a real pole lap's speed through the Hill Country hairpins", async () => {
    const laps = await slowestThroughHairpins();
    for (const lap of laps)
      hairpins.forEach((corner, k) => {
        expect(lap[k]).toBeGreaterThan(corner.realApex * realShare);
      });
  });
});
