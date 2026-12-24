import { existsSync } from "node:fs";
import { describe, expect, test } from "vitest";
import {
  difficultyScale,
  planWeekend,
  type WeekendPlan,
} from "../../apps/client/src/game/weekend.ts";
import {
  duel,
  escape,
  soloLap,
  soloTime,
  wakeTime,
} from "../support/attacker.ts";
import {
  carPoses,
  sessionKind,
  startField,
  timingOf,
  type Weekend,
} from "../support/race-weekend.ts";
import { wasm } from "../support/speed-dreams.ts";

const laps = 5;
const stepsPerSecond = 500;
const tyreFields = 64;
const wheelFields = 15;
const mediumTop = 105;
const fieldSize = 22;
const turnOne = { from: 560, to: 760 };
const crawl = 5;
const openingSeconds = 45;
const sampleSteps = 20;

const raceLaps = 3;
const lapIndex = 49;
const speedIndex = 45;
const distanceIndex = 53;
const stopPoints = [3500, 4300];
const stopSeeds = [1, 2, 3, 4, 5, 6];
const heldRunsAllowed = 2;
const watchSeconds = 15;
const holdSteps = 5;
const queueReach = 40;
const carLength = 5.6;
const duelSeconds = 160;
const attackSeconds = 300;
const attackDifficulty = 75;
const attackerPace = 0.96;
const attackSeeds = Array.from({ length: 20 }, (_, i) => i + 1);
const blamedShare = 0.1;
const escapeSeconds = 250;
const escapePace = 0.9;
const turnOneSeeds = Array.from({ length: 24 }, (_, i) => i + 1);

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? (sorted[mid] ?? 0)
    : ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
}

function frameOf(m: Weekend): Float64Array {
  return new Float64Array(m.HEAPF64.buffer, m._sdFrame(), 88);
}

function clock(m: Weekend): number {
  return frameOf(m)[0] ?? 0;
}

async function stopOnLapTwo(at: number, seed: number): Promise<Weekend> {
  const m = await startField({
    kind: sessionKind.race,
    laps: raceLaps,
    seed,
    plan: planWeekend("corvus", raceLaps, null),
  });
  const frame = () => frameOf(m);
  while (!(
    (frame()[lapIndex] ?? 0) === 2 && (frame()[distanceIndex] ?? 0) > at
  ))
    m._sdStep(sampleSteps);
  m._sdFieldAutopilot(0);
  while (Math.abs(frame()[speedIndex] ?? 0) > 0.5) {
    m._sdInputAnalog(1, 0, 0, 1);
    m._sdStep(1);
  }
  return m;
}

function holdStill(m: Weekend): void {
  const moving = Math.abs(frameOf(m)[speedIndex] ?? 0) > 0.5;
  m._sdInputAnalog(1, 0, 0, moving ? 1 : 0);
  m._sdStep(holdSteps);
}

function queueBehind(m: Weekend) {
  const start = clock(m);
  const waited = new Array<number>(fieldSize).fill(0);
  const arrived = new Set<number>();
  const passed = new Set<number>();
  while (clock(m) < start + watchSeconds) {
    holdStill(m);
    const [player, ...rivals] = carPoses(m, fieldSize);
    if (!player) throw new Error("no pose for the player");
    rivals.forEach((car, k) => {
      const gap = player.distance - car.distance;
      if (gap > 0 && gap < queueReach) {
        arrived.add(k);
        if (Math.abs(car.speed) < crawl)
          waited[k] = (waited[k] ?? 0) + holdSteps / stepsPerSecond;
      }
      if (arrived.has(k) && gap < -carLength) passed.add(k);
    });
  }
  return {
    worst: Math.max(...waited),
    arrived: arrived.size,
    passed: passed.size,
  };
}

function alone(): WeekendPlan {
  const [player] = planWeekend("corvus", 0, null).entrants;
  if (!player) throw new Error("season data has no field");
  return { entrants: [player], slots: [0] };
}

async function soloRace(difficulty: number) {
  const m = await startField({
    kind: sessionKind.race,
    laps,
    seed: 1,
    plan: alone(),
    difficulty: difficultyScale(difficulty),
  });
  const tyres = m._malloc(tyreFields * 8);
  const lapTimes: number[] = [];
  const fronts: number[] = [];
  let seen = 0;
  for (let second = 0; second < (laps + 1) * 125; second++) {
    m._sdStep(stepsPerSecond);
    const [car] = timingOf(m, 1);
    if (!car) throw new Error("no timing for the car");
    if (car.laps !== seen) {
      if (seen > 1) lapTimes.push(car.lastLap);
      seen = car.laps;
    }
    if (car.laps >= laps - 1 && !car.finished) {
      m._sdTyresInfo(tyres);
      const v = new Float64Array(m.HEAPF64.buffer, tyres, tyreFields);
      fronts.push(((v[4] ?? 0) + (v[4 + wheelFields] ?? 0)) / 2);
    }
    if (car.finished) break;
  }
  const front = fronts.reduce((sum, t) => sum + t, 0) / fronts.length;
  return { lapTimes, best: Math.min(...lapTimes), front };
}

async function attackedAlongside() {
  const solo = await soloLap(attackDifficulty);
  const lost: number[] = [];
  const slowest: number[] = [];
  let count = 0;
  let aiBlamed = 0;
  for (const seed of attackSeeds) {
    const result = await duel(
      seed,
      attackSeconds,
      attackDifficulty,
      attackerPace,
      solo,
    );
    const alongside = result.attacks.filter((a) => a.alongside);
    count += alongside.length;
    for (const attack of alongside.filter((a) => !a.strayed)) {
      lost.push(attack.aiTime - soloTime(solo, attack.from, attack.to));
      slowest.push(attack.slowest);
    }
    aiBlamed += result.aiBlamed;
  }

  return {
    count,
    onRoad: lost.length,
    lost: median(lost),
    slowest: median(slowest),
    aiBlamed,
  };
}

async function turnOneOnLapOne(seed: number) {
  const m = await startField({ kind: sessionKind.race, laps, seed });
  const slowest = new Array<number>(fieldSize).fill(Infinity);
  for (
    let step = 0;
    step < openingSeconds * stepsPerSecond;
    step += sampleSteps
  ) {
    m._sdStep(sampleSteps);
    carPoses(m, fieldSize).forEach((car, i) => {
      if (car.distance > turnOne.from && car.distance < turnOne.to)
        slowest[i] = Math.min(slowest[i] ?? Infinity, Math.abs(car.speed));
    });
  }
  return slowest;
}

describe.runIf(existsSync(wasm))("AI pace and racecraft", () => {
  test("each difficulty step is worth about a tenth of a second a lap", async () => {
    const slowest = await soloRace(40);
    const fastest = await soloRace(110);
    expect(slowest.best - fastest.best).toBeGreaterThan(5.5);
    expect(slowest.best - fastest.best).toBeLessThan(8.5);
  });

  test("at full race pace the tyres run warm but never cook, so the laps hold up", async () => {
    const { lapTimes, best, front } = await soloRace(110);
    expect(best).toBeLessThan(102);
    expect(front).toBeGreaterThan(mediumTop);
    expect(front).toBeLessThan(mediumTop + 15);
    expect(Math.max(...lapTimes) - best).toBeLessThan(2.5);
  });

  test("the pack goes through turn one on the opening lap without queueing to a crawl", async () => {
    const lowest: number[] = [];
    const crawling: number[] = [];
    for (const seed of turnOneSeeds) {
      const slowest = await turnOneOnLapOne(seed);
      expect(slowest.every(Number.isFinite)).toBe(true);
      lowest.push(Math.min(...slowest));
      crawling.push(slowest.filter((speed) => speed < crawl).length);
    }
    expect(median(lowest)).toBeGreaterThan(2.2);
    expect(median(crawling)).toBeLessThanOrEqual(7);
  }, 600_000);

  test("the field drives round the player stopped on the track instead of queueing behind it", async () => {
    let held = 0;
    for (const seed of stopSeeds)
      for (const at of stopPoints) {
        const { worst, arrived, passed } = queueBehind(
          await stopOnLapTwo(at, seed),
        );
        expect(arrived).toBeGreaterThan(5);
        expect(passed).toBeGreaterThan(arrived / 2);
        if (worst >= 2) held++;
      }
    expect(held).toBeLessThanOrEqual(heldRunsAllowed);
  }, 600_000);

  test("an AI car holds its line with the player sitting in its wake instead of pulling aside", async () => {
    expect(await wakeTime(duelSeconds, 40, 0.95)).toBeGreaterThan(4);
  }, 600_000);

  test("when the player dives alongside and takes the line, the AI keeps racing at speed instead of braking to fall in behind, and is rarely blamed for contact", async () => {
    const { count, onRoad, lost, slowest, aiBlamed } =
      await attackedAlongside();
    expect(count).toBeGreaterThanOrEqual(2 * attackSeeds.length);
    expect(onRoad).toBeGreaterThanOrEqual(attackSeeds.length);
    expect(lost).toBeLessThan(1.3);
    expect(slowest).toBeGreaterThan(0.55);
    expect(aiBlamed).toBeLessThanOrEqual(count * blamedShare);
  }, 600_000);

  test("an AI car with a faster player driving away from it raises its own pace to hang on", async () => {
    const lead = await escape(escapeSeconds, attackDifficulty, escapePace);
    expect(lead).toBeGreaterThan(0);
    expect(lead).toBeLessThan(300);
  }, 600_000);
});
