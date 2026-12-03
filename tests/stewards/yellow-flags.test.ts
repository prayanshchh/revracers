import { existsSync } from "node:fs";
import { describe, expect, test } from "vitest";
import {
  flagCause,
  offence,
  stage,
  type StewardMessage,
} from "../../apps/client/src/game/stewards.ts";
import { planWeekend } from "../../apps/client/src/game/weekend.ts";
import { Pilot } from "../support/pilot.ts";
import { chase, duel } from "../support/ram.ts";
import type { RaceSystems } from "../support/race-systems.ts";
import {
  sessionKind,
  startField,
  subset,
  timingOf,
  type Weekend,
} from "../support/race-weekend.ts";
import { wasm } from "../support/speed-dreams.ts";
import {
  frameOf,
  type Stewarded,
  stewardMessages,
} from "../support/stewards.ts";

type Raced = Weekend & Stewarded & RaceSystems;

const fieldCars = 8;
const speedIndex = 45;
const lapIndex = 49;
const distanceIndex = 53;
const stopAt = 3000;
const passingStopAt = 2240;
const stopFor = 4;
const yellowWithin = 30;

function time(m: Weekend): number {
  return frameOf(m)[0] ?? 0;
}

function holdOnGrid(m: Weekend): void {
  while (time(m) < 0) {
    m._sdInputAnalog(1, 0, 0, 1);
    m._sdStep(5);
  }
}

function flags(m: Stewarded): StewardMessage[] {
  return stewardMessages(m).filter((message) => message.stage === stage.flag);
}

function playerYellowCalls(m: Raced): StewardMessage[] {
  return stewardMessages(m).filter(
    (message) =>
      message.offence === offence.yellowOvertake &&
      (message.other === 0 || message.stage === stage.instruction),
  );
}

async function reachStopPoint(at = stopAt) {
  const m = (await startField({
    kind: sessionKind.race,
    laps: 3,
    seed: 2,
    plan: subset(planWeekend("corvus", 3, null), fieldCars),
    autopilot: false,
  })) as unknown as Raced;
  holdOnGrid(m);
  const pilot = new Pilot(m, 0.85);
  pilot.driveUntil(
    () =>
      (frameOf(m)[lapIndex] ?? 0) === 1 &&
      (frameOf(m)[distanceIndex] ?? 0) > at,
  );
  return { m, pilot };
}

async function stopMidRace() {
  const { m, pilot } = await reachStopPoint();
  let stoppedAt = -1;
  while (stoppedAt < 0 || time(m) < stoppedAt + stopFor) {
    const speed = Math.abs(frameOf(m)[speedIndex] ?? 0);
    m._sdInputAnalog(1, 0, 0, speed > 0.5 ? 1 : 0);
    m._sdStep(1);
    if (speed < 0.5 && stoppedAt < 0) stoppedAt = time(m);
  }
  return { m, pilot, stoppedAt };
}

async function stopUntilYellow() {
  const { m, pilot } = await reachStopPoint(passingStopAt);
  const giveUp = time(m) + yellowWithin;
  while (!flags(m).some((message) => message.car === 0)) {
    if (time(m) > giveUp)
      throw new Error(
        `no yellow flag for the stopped player within ${String(yellowWithin)} s`,
      );
    const speed = Math.abs(frameOf(m)[speedIndex] ?? 0);
    m._sdInputAnalog(1, 0, 0, speed > 0.5 ? 1 : 0);
    m._sdStep(1);
  }
  return { m, pilot };
}

describe.runIf(existsSync(wasm))("yellow flags", () => {
  test("a car knocked into a spin by the player gets a yellow naming the spin and the contact with the player", async () => {
    const m = await duel();
    chase(m, 30);
    expect(flags(m).find((message) => message.car === 1)).toMatchObject({
      other: 0,
      points: flagCause.spun,
    });
  }, 120_000);

  test("stopping on track raises a double yellow that says the player stopped and how long ago it began", async () => {
    const { m, stoppedAt } = await stopMidRace();
    const [yellow] = flags(m);
    expect(yellow).toMatchObject({
      car: 0,
      count: 2,
      points: flagCause.stopped,
    });
    expect(yellow?.time ?? 0).toBeGreaterThan(stoppedAt);
    expect((yellow?.time ?? 0) - (yellow?.value ?? 0)).toBeLessThanOrEqual(
      stoppedAt + 0.1,
    );
  }, 600_000);

  test("cars may pass the player stopped under its own yellow and keep the place", async () => {
    const { m, pilot } = await stopUntilYellow();
    const before = timingOf(m, fieldCars).map((row) => row.position);
    const behind = before.flatMap((position, car) =>
      position > (before[0] ?? 0) ? [car] : [],
    );
    const end = time(m) + 20;
    while (time(m) < end) {
      m._sdInputAnalog(1, 0, 0, 1);
      m._sdStep(5);
    }
    const stopped = timingOf(m, fieldCars).map((row) => row.position);
    const passed = behind.filter(
      (car) => (stopped[car] ?? 0) < (stopped[0] ?? 0),
    );
    pilot.scale = 0.95;
    const finish = time(m) + 60;
    pilot.driveUntil(() => time(m) > finish);
    expect(behind.length).toBeGreaterThan(1);
    expect(passed.sort()).toEqual([...behind].sort());
    const after = timingOf(m, fieldCars).map((row) => row.position);
    for (const car of passed) expect(after[car]).toBeLessThan(after[0] ?? 0);
    expect(playerYellowCalls(m)).toEqual([]);
  }, 600_000);

  test("cars that pass the player limping back from the gravel under its own yellow keep the place and are never told to give it back", async () => {
    const { m, pilot } = await reachStopPoint();
    const before = timingOf(m, fieldCars).map((row) => row.position);
    const wide = time(m) + 3;
    pilot.offset = 14;
    pilot.driveUntil(() => time(m) > wide);
    pilot.offset = 0;
    const finish = time(m) + 40;
    pilot.driveUntil(() => time(m) > finish);
    const after = timingOf(m, fieldCars).map((row) => row.position);
    const passed = before.flatMap((position, car) =>
      position > (before[0] ?? 0) && (after[car] ?? 0) < (after[0] ?? 0)
        ? [car]
        : [],
    );
    expect(flags(m).filter((message) => message.car === 0)).not.toEqual([]);
    expect(passed.length).toBeGreaterThan(0);
    expect(playerYellowCalls(m)).toEqual([]);
  }, 600_000);
});
