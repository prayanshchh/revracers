import { existsSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { planWeekend } from "../../apps/client/src/game/weekend.ts";
import {
  carPoses,
  sessionKind,
  startField,
  subset,
  timingOf,
  type Weekend,
} from "../support/race-weekend.ts";
import { wasm } from "../support/speed-dreams.ts";

interface Placing extends Weekend {
  _sdTrackLength: () => number;
  _sdCarBreakDown: (index: number) => void;
  _sdCarPlace: (
    index: number,
    distance: number,
    lateral: number,
    speed: number,
  ) => void;
}

const track = "neon-boulevard";
const raceLaps = 3;
const fieldSize = 22;
const watchSeconds = 60;
const arriveSeconds = 45;
const steps = 50;
const sampleSeconds = steps / 500;
const queueReach = 150;
const carLength = 6;
const standing = 3;

function aheadOf(from: number, to: number, length: number): number {
  return ((((to - from) % length) + length * 1.5) % length) - length / 2;
}

async function leaderStopsOnLapTwo(at: number, lateral: number, seed: number) {
  const m = (await startField({
    kind: sessionKind.race,
    laps: raceLaps,
    seed,
    plan: planWeekend("corvus", 10, null),
    track,
    rules: { safetyCar: 0, redFlags: false },
  })) as Placing;
  const length = m._sdTrackLength();
  let victim = -1;
  while (victim < 0) {
    m._sdStep(steps / 5);
    const cars = carPoses(m, fieldSize);
    victim = timingOf(m, fieldSize).findIndex(({ position, laps }, i) => {
      const past = aheadOf(at, cars[i]?.distance ?? 0, length);
      return position === 1 && laps === 2 && past > 0 && past < queueReach;
    });
  }
  m._sdCarPlace(victim, at, lateral, 0);
  m._sdCarBreakDown(victim);
  return { m, victim, length };
}

async function fieldPasses(at: number, lateral: number, seed: number) {
  const { m, victim, length } = await leaderStopsOnLapTwo(at, lateral, seed);
  const waited = new Array<number>(fieldSize).fill(0);
  const arrived = new Set<number>();
  const passed = new Set<number>();
  for (let t = 0; t < watchSeconds; t += sampleSeconds) {
    m._sdStep(steps);
    carPoses(m, fieldSize).forEach((car, i) => {
      if (i === victim) return;
      const past = aheadOf(at, car.distance, length);
      if (past < 0 && past > -queueReach) {
        if (t < arriveSeconds) arrived.add(i);
        if (Math.abs(car.speed) < standing)
          waited[i] = (waited[i] ?? 0) + sampleSeconds;
      }
      if (arrived.has(i) && past > carLength) passed.add(i);
    });
  }
  return {
    arrived: arrived.size,
    passed: passed.size,
    worst: Math.max(...waited),
  };
}

async function noseAgainstWall(at: number): Promise<Placing> {
  const m = (await startField({
    kind: sessionKind.race,
    laps: raceLaps,
    seed: 1,
    plan: subset(planWeekend("corvus", 0, null), 2),
    track,
    rules: { safetyCar: 0, redFlags: false },
  })) as Placing;
  for (let k = 0; k < 300; k++) m._sdStep(steps);
  m._sdFieldAutopilot(0);
  m._sdCarPlace(0, at, -2, 6);
  for (let k = 0; k < 300; k++) {
    m._sdInputAnalog(1, -1, 0.3, 0);
    m._sdStep(5);
  }
  const { distance = 0, toMiddle = 0 } = carPoses(m, 2)[0] ?? {};
  m._sdCarPlace(1, distance - 8, toMiddle + 3, 0);
  m._sdCarBreakDown(1);
  return m;
}

describe.runIf(existsSync(wasm))("a computer car stopped on the road", () => {
  test.each([
    { place: "the Strip", at: 4000, lateral: 3 },
    { place: "the exit of turn nine", at: 2330, lateral: -3.5 },
  ])(
    "the field drives round it on $place instead of queueing behind it",
    async ({ at, lateral }) => {
      const { arrived, passed, worst } = await fieldPasses(at, lateral, 1);
      expect(arrived).toBeGreaterThan(15);
      expect(passed).toBe(arrived);
      expect(worst).toBeLessThan(6);
    },
    300_000,
  );

  test("a car with its nose against the wall backs out although another car stands near its tail", async () => {
    const m = await noseAgainstWall(4000);
    const start = carPoses(m, 2)[0]?.distance ?? 0;
    m._sdFieldAutopilot(1);
    for (let k = 0; k < 200; k++) m._sdStep(steps);
    const [car, blocker] = carPoses(m, 2);
    expect(Math.abs(blocker?.speed ?? 1)).toBeLessThan(0.5);
    expect(
      aheadOf(start, car?.distance ?? 0, m._sdTrackLength()),
    ).toBeGreaterThan(100);
  }, 120_000);
});
