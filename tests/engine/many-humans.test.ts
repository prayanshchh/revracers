import { existsSync } from "node:fs";
import { describe, expect, test } from "vitest";
import {
  carField,
  carStride,
} from "../../apps/client/src/game/frame-layout.ts";
import { stage } from "../../apps/client/src/game/stewards.ts";
import {
  planWeekend,
  type WeekendPlan,
} from "../../apps/client/src/game/weekend.ts";
import {
  type CarInput,
  type CarInputs,
  sendInput,
} from "../support/car-input.ts";
import {
  carPoses,
  sessionKind,
  startField,
  timingOf,
  type Weekend,
} from "../support/race-weekend.ts";
import { wasm } from "../support/speed-dreams.ts";
import { type Stewarded, stewardMessages } from "../support/stewards.ts";

type Field = Weekend &
  CarInputs &
  Stewarded & {
    _sdFieldView: (index: number) => void;
    _sdAiCarPit: (index: number, phase: number, serviceLeft: number) => void;
    _sdAiPlayerBoxTaken: () => number;
  };

const cars = 8;
const humans = [0, 3];
const stepsPerSecond = 500;
const stopPoints: Record<number, number> = { 0: 4300, 3: 3500 };
const mates: Record<number, number> = { 0: 1, 3: 4 };
const humanTrack = 0;
const humanService = 4;
const serviceLeft = 8;
const flagWait = 3;
const raceLimit = 600;
const sampleSteps = 5;
const handOver = 25;
const steered = 0.003;
const phaseSeconds = 0.5;
const slowed = 6;
const lastSteps = 125;

function teamsField(): WeekendPlan {
  const full = planWeekend("corvus", 4, null);
  const order = full.entrants
    .map((_, i) => i)
    .sort((a, b) => (full.slots[a] ?? 0) - (full.slots[b] ?? 0));
  const garage = (i: number) => full.entrants[i]?.garage;
  const player = order.find((i) => full.entrants[i]?.player) ?? 0;
  const mate = (i: number) =>
    order.find((j) => j !== i && garage(j) === garage(i)) ?? i;
  const picked = [player, mate(player)];
  const fresh = (j: number) =>
    !picked.includes(j) && !picked.some((k) => garage(k) === garage(j));
  const take = () => {
    const next = order.find(fresh) ?? 0;
    picked.push(next);
    return next;
  };
  take();
  picked.push(mate(take()));
  while (picked.length < cars) take();
  const ranked = [...picked].sort(
    (a, b) => (full.slots[a] ?? 0) - (full.slots[b] ?? 0),
  );
  return {
    entrants: picked.flatMap((i) => full.entrants[i] ?? []),
    slots: picked.map((i) => ranked.indexOf(i)),
  };
}

async function field(autopilot: boolean): Promise<Field> {
  return (await startField({
    kind: sessionKind.race,
    laps: 4,
    seed: 1,
    plan: teamsField(),
    autopilot,
    humans: [3],
  })) as unknown as Field;
}

function clock(m: Field): number {
  return new Float64Array(m.HEAPF64.buffer, m._sdFrame(), 1)[0] ?? 0;
}

function commands(m: Field) {
  const pointer = m._malloc(cars * carStride * 8);
  m._sdCars(pointer);
  const v = new Float64Array(m.HEAPF64.buffer, pointer, cars * carStride);
  const out = Array.from({ length: cars }, (_, i) => ({
    steer: v[i * carStride + carField.steer] ?? 0,
    brake: v[i * carStride + carField.brake] ?? 0,
  }));
  m._free(pointer);
  return out;
}

function driveFor(m: Field, seconds: number, inputs: Record<number, CarInput>) {
  const brakes: number[][] = [];
  const until = clock(m) + seconds;
  while (clock(m) < until) {
    for (const [index, input] of Object.entries(inputs))
      sendInput(m, Number(index), input);
    m._sdStep(1);
    brakes.push(commands(m).map((sent) => sent.brake));
  }
  const last = brakes.slice(-lastSteps);
  return snapshot(m).map((human, k) => ({
    ...human,
    brake: Math.max(...last.map((sent) => sent[humans[k] ?? 0] ?? 0)),
  }));
}

function snapshot(m: Field) {
  const poses = carPoses(m, cars);
  const sent = commands(m);
  return humans.map((h) => ({
    speed: Math.abs(poses[h]?.speed ?? 0),
    distance: poses[h]?.distance ?? 0,
    steer: sent[h]?.steer ?? 0,
  }));
}

function stopOnLapTwo(m: Field): number[] {
  const stopped = new Set<number>();
  const halted = new Set<number>();
  const stopStep = (h: number, lap: number, at: number, speed: number) => {
    if (!stopped.has(h) && lap === 2 && at > (stopPoints[h] ?? 0)) {
      stopped.add(h);
      m._sdFieldCarAutopilot(h, 0);
    }
    if (!stopped.has(h)) return;
    sendInput(m, h, { analog: 1, brake: speed > 0.5 ? 1 : 0 });
    if (speed < 0.5) halted.add(h);
  };
  while (halted.size < humans.length && clock(m) < raceLimit) {
    const timing = timingOf(m, cars);
    const poses = carPoses(m, cars);
    for (const h of humans)
      stopStep(
        h,
        timing[h]?.laps ?? 0,
        poses[h]?.distance ?? 0,
        Math.abs(poses[h]?.speed ?? 0),
      );
    m._sdStep(1);
  }
  return [...halted].sort();
}

describe.runIf(existsSync(wasm))("two human drivers in one race", () => {
  test("each human car steers, brakes and accelerates only from its own input", async () => {
    const m = await field(true);
    while (clock(m) < handOver) m._sdStep(sampleSteps);
    for (const h of humans) m._sdFieldCarAutopilot(h, 0);
    const start = snapshot(m);
    const split = driveFor(m, phaseSeconds, {
      0: { analog: 1, throttle: 1, steer: 0.15 },
      3: { analog: 1, brake: 1, steer: -0.15 },
    });
    const end = driveFor(m, phaseSeconds, {
      0: { analog: 1, brake: 1, steer: -0.15 },
      3: { analog: 1, throttle: 1, steer: 0.15 },
    });
    const [first0, third0] = start;
    const [first1, third1] = split;
    const [first2, third2] = end;
    if (!first0 || !third0 || !first1 || !third1 || !first2 || !third2)
      throw new Error("no state for the human cars");

    expect(first1.steer).toBeGreaterThan(steered);
    expect(first1.brake).toBeLessThan(0.05);
    expect(third1.steer).toBeLessThan(-steered);
    expect(third1.brake).toBeGreaterThan(0.3);
    expect(third0.speed - third1.speed).toBeGreaterThan(
      first0.speed - first1.speed + slowed,
    );

    expect(first2.steer).toBeLessThan(-steered);
    expect(first2.brake).toBeGreaterThan(0.3);
    expect(third2.steer).toBeGreaterThan(steered);
    expect(third2.brake).toBeLessThan(0.05);
    expect(first1.speed - first2.speed).toBeGreaterThan(
      third1.speed - third2.speed + slowed,
    );
  }, 600_000);

  test("the AI's pit-box rules and race control treat both humans as humans", async () => {
    const m = await field(true);
    expect(stopOnLapTwo(m)).toEqual(humans);
    m._sdStep(stepsPerSecond * flagWait);

    const flagged = new Set(
      stewardMessages(m)
        .filter((message) => message.stage === stage.flag)
        .map((message) => message.car),
    );
    expect(humans.filter((h) => flagged.has(h))).toEqual(humans);

    for (const h of humans) {
      m._sdFieldView(mates[h] ?? h);
      const before = m._sdAiPlayerBoxTaken();
      m._sdAiCarPit(h, humanService, serviceLeft);
      const during = m._sdAiPlayerBoxTaken();
      m._sdAiCarPit(h, humanTrack, 0);
      const after = m._sdAiPlayerBoxTaken();
      expect([h, before, during, after]).toEqual([h, 0, 1, 0]);
    }
  }, 600_000);
});
