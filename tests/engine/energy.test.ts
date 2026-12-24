import { existsSync } from "node:fs";
import { describe, expect, test } from "vitest";
import {
  difficultyScale,
  planWeekend,
} from "../../apps/client/src/game/weekend.ts";
import {
  accelerateTo,
  energyReader,
  lapsIndex,
  type RaceSystems,
  speedOf,
  startRace,
  statusReader,
} from "../support/race-systems.ts";
import {
  sessionKind,
  startField,
  timingOf,
  type Weekend,
} from "../support/race-weekend.ts";
import { wasm } from "../support/speed-dreams.ts";

const none = 0;
const medium = 1;
const boost = 3;
const full = 4e6;
const raceLaps = 5;
const sampleSteps = 20;
const sampleSeconds = sampleSteps / 500;

interface LapEnergy {
  boost: number;
  lowest: number;
  topped: number;
  harvested: number;
  deployed: number;
}

function freshLap(): LapEnergy {
  return { boost: 0, lowest: Infinity, topped: 0, harvested: 0, deployed: 0 };
}

function aiEnergyReader(m: RaceSystems) {
  const memory = m._malloc(21 * 8);
  return () => {
    m._sdEnergyInfo(memory);
    const v = new Float64Array(m.HEAPF64.buffer, memory, 21);
    return {
      battery: v[0] ?? 0,
      capacity: v[1] ?? 0,
      mode: v[7] ?? 0,
      lapDeployed: v[12] ?? 0,
      lapHarvested: v[13] ?? 0,
    };
  };
}

async function soloRaceEnergy(seed: number): Promise<LapEnergy[]> {
  const [driver] = planWeekend("corvus", 0, null).entrants;
  if (!driver) throw new Error("season data has no field");
  const m = (await startField({
    kind: sessionKind.race,
    laps: raceLaps,
    seed,
    plan: { entrants: [driver], slots: [0] },
    difficulty: difficultyScale(75),
  })) as unknown as Weekend & RaceSystems;
  const read = aiEnergyReader(m);
  const laps: LapEnergy[] = [];
  let lap = freshLap();
  let seen = 0;
  for (let step = 0; step < (raceLaps + 1) * 150 * 25; step++) {
    m._sdStep(sampleSteps);
    const now = read();
    const [car] = timingOf(m, 1);
    if (!car) throw new Error("no timing for the car");
    if (now.mode === boost) lap.boost += sampleSeconds;
    if (now.battery >= now.capacity) lap.topped += sampleSeconds;
    lap.lowest = Math.min(lap.lowest, now.battery);
    if (car.laps !== seen) {
      if (seen >= 1)
        laps.push({
          ...lap,
          harvested: now.lapHarvested,
          deployed: now.lapDeployed,
        });
      seen = car.laps;
      lap = freshLap();
    }
    if (car.finished) break;
  }
  return laps;
}

function fuelOf(m: RaceSystems): number {
  const memory = m._malloc(24 * 8);
  (m as unknown as { _sdHudInfo: (out: number) => void })._sdHudInfo(memory);
  return new Float64Array(m.HEAPF64.buffer, memory, 24)[0] ?? 0;
}

function flatOut(m: RaceSystems, ticks: number): void {
  for (let tick = 0; tick < ticks; tick++) {
    m._sdInputAnalog(1, 0, 1, 0);
    m._sdStep(1);
  }
}

describe.runIf(existsSync(wasm))("ERS and fuel from the engine", () => {
  test("Boost drains the battery at the full 350 kW", async () => {
    const m = await startRace({ mode: boost });
    const read = energyReader(m);
    expect(read().battery).toBe(full);
    accelerateTo(m, 40);
    const start = read().battery;
    flatOut(m, 1000);
    const used = start - read().battery;
    expect(used / 2).toBeGreaterThan(300e3);
    expect(used / 2).toBeLessThanOrEqual(351e3);
  });

  test("an empty battery means less acceleration than a charged one", async () => {
    const measure = async (mode: number) => {
      const m = await startRace({ mode });
      accelerateTo(m, 30);
      const from = speedOf(m);
      flatOut(m, 800);
      return speedOf(m) - from;
    };
    expect(await measure(boost)).toBeGreaterThan((await measure(none)) * 1.2);
  });

  test("None never deploys and Medium deploys less than Boost", async () => {
    const used = async (mode: number) => {
      const m = await startRace({ mode });
      const read = energyReader(m);
      accelerateTo(m, 20);
      const start = read().battery;
      flatOut(m, 800);
      return start - read().battery;
    };
    expect(await used(none)).toBeLessThanOrEqual(0);
    const mid = await used(medium);
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan((await used(boost)) * 0.6);
  });

  test("braking recharges the battery and lifting recharges it too", async () => {
    const m = await startRace({ mode: boost });
    const read = energyReader(m);
    accelerateTo(m, 60);
    const low = read().battery;
    expect(low).toBeLessThan(full);
    m._sdEnergyMode(none);
    m._sdInputAnalog(1, 0, 0, 0.35);
    m._sdStep(500);
    const braked = read().battery;
    expect(braked).toBeGreaterThan(low);
    expect(braked - low).toBeLessThanOrEqual(351e3 + 1);
    m._sdInputAnalog(1, 0, 0, 0);
    m._sdStep(100);
    expect(read().battery).toBeGreaterThan(braked);
  });

  test("harvesting stops at the per-lap limit and at a full battery", async () => {
    const m = await startRace({ mode: boost });
    const read = energyReader(m);
    for (let cycle = 0; cycle < 60; cycle++) {
      accelerateTo(m, 45);
      m._sdInputAnalog(1, 0, 0, 0.3);
      m._sdStep(400);
      const now = read();
      expect(now.battery).toBeLessThanOrEqual(full);
      expect(now.harvested).toBeLessThanOrEqual(now.harvestLimit + 1);
    }
    expect(read().harvestLimit).toBe(7.5e6);
  }, 120000);

  test("practice has overtake always on; a race arms it for the next lap only", async () => {
    expect(energyReader(await startRace())().overtake).toBe(true);
    const m = await startRace({ race: true });
    const read = energyReader(m);
    expect(read().overtake).toBe(false);
    expect(read().harvestLimit).toBe(8.5e6);
    m._sdEnergyOvertake(1);
    expect(read().armed).toBe(true);
    const lap = () =>
      new Float64Array(m.HEAPF64.buffer, m._sdFrame(), 88)[lapsIndex] ?? 0;
    for (let tick = 0; tick < 3000 && lap() < 1; tick++) {
      m._sdInputAnalog(1, 0, 0.5, 0);
      m._sdStep(1);
    }
    expect(lap()).toBeGreaterThanOrEqual(1);
    m._sdStep(1);
    expect(read().overtake).toBe(true);
    expect(read().armed).toBe(false);
    expect(read().harvestLimit).toBe(9e6);
  });

  test("fuel burns with throttle, and richer mixes burn more", async () => {
    const burn = async (mix: number) => {
      const m = await startRace({ mix, fuel: 50 });
      m._sdStep(1000);
      const start = fuelOf(m);
      flatOut(m, 2500);
      return start - fuelOf(m);
    };
    const standard = await burn(1);
    expect(standard).toBeGreaterThan(0.06);
    expect(standard).toBeLessThan(0.14);
    expect(await burn(0)).toBeLessThan(standard);
    expect(await burn(3)).toBeGreaterThan(standard);
  });
});

describe.runIf(existsSync(wasm))("AI energy management", () => {
  test.each([1, 2, 3, 4, 5])(
    "a racing AI car Boosts every lap and lives on what it harvests without running flat or sitting full, start %i",
    async (seed) => {
      const laps = await soloRaceEnergy(seed);
      expect(laps).toHaveLength(raceLaps);
      for (const lap of laps) {
        expect(lap.boost).toBeGreaterThan(8);
        expect(lap.lowest).toBeGreaterThan(0.25e6);
        expect(lap.topped).toBeLessThan(1);
        expect(lap.harvested).toBeGreaterThan(6.5e6);
      }
      const flying = laps.slice(1);
      const drained = flying.reduce(
        (sum, lap) => sum + lap.deployed - lap.harvested,
        0,
      );
      expect(Math.abs(drained / flying.length)).toBeLessThan(0.35e6);
    },
  );
});

describe.runIf(existsSync(wasm))("car status beyond Speed Dreams", () => {
  const wingLeft = 0;
  const wingRight = 1;
  const rearWing = 6;

  test("hitting a barrier head on damages the front wing, not the rear", async () => {
    const m = await startRace();
    const read = statusReader(m);
    let front = 0;
    let rear = 0;
    for (let tick = 0; tick < 30000 && front <= 0.02; tick++) {
      m._sdInputAnalog(1, 0, 1, 0);
      m._sdStep(1);
      const now = read();
      front = now.part(wingLeft) + now.part(wingRight);
      rear = now.part(rearWing);
    }
    expect(front).toBeGreaterThan(0.02);
    expect(rear).toBeLessThan(front);
  }, 120000);

  test("a wrecked front wing really takes load off the front tyres", async () => {
    const frontLoad = async (damaged: boolean) => {
      const m = await startRace();
      if (damaged) {
        m._sdCarDamageSet(wingLeft, 1);
        m._sdCarDamageSet(wingRight, 1);
      }
      accelerateTo(m, 60);
      const memory = m._malloc(40 * 8);
      let load = 0;
      const samples = 500;
      for (let tick = 0; tick < samples; tick++) {
        m._sdInputAnalog(1, 0, 1, 0);
        m._sdStep(1);
        m._sdTelemetry(memory);
        const v = new Float64Array(m.HEAPF64.buffer, memory, 40);
        load += (v[8 + 4] ?? 0) + (v[8 + 6 + 4] ?? 0);
      }
      return load / samples;
    };
    expect(await frontLoad(true)).toBeLessThan((await frontLoad(false)) * 0.97);
  });

  test("light throttle never slows the car down", async () => {
    const m = await startRace();
    accelerateTo(m, 30);
    m._sdInputAnalog(1, 0, 0.2, 0);
    m._sdStep(50);
    const from = speedOf(m);
    m._sdStep(300);
    expect(speedOf(m)).toBeGreaterThan(from);
  });

  test("brakes heat under braking and cool on the straight", async () => {
    const m = await startRace();
    const read = statusReader(m);
    accelerateTo(m, 60);
    const before = read().brake(2);
    m._sdInputAnalog(1, 0, 0, 0.4);
    m._sdStep(350);
    const hot = read().brake(2);
    expect(hot).toBeGreaterThan(before + 100);
    m._sdInputAnalog(1, 0, 0.4, 0);
    m._sdStep(1000);
    expect(read().brake(2)).toBeLessThan(hot);
  });

  test("the engine warms flat out and is modelled even on Rookie", async () => {
    const m = await startRace();
    const read = statusReader(m);
    const start = read().engine;
    flatOut(m, 2000);
    expect(read().engine).toBeGreaterThan(start);
  });

  test("a tighter differential evens out the rear wheels under power", async () => {
    const spread = async (percent: number) => {
      const m = await startRace();
      accelerateTo(m, 30);
      m._sdEnergyDifferential(percent);
      let total = 0;
      for (let tick = 0; tick < 400; tick++) {
        m._sdInputAnalog(1, 0.25, 0.7, 0);
        m._sdStep(1);
        const frame = new Float64Array(m.HEAPF64.buffer, m._sdFrame(), 88);
        total += Math.abs(
          (frame[17 + 2 * 7 + 6] ?? 0) - (frame[17 + 3 * 7 + 6] ?? 0),
        );
      }
      return total;
    };
    expect(await spread(100)).toBeLessThan(await spread(10));
  });
});
