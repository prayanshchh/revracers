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

interface Turning extends Weekend {
  _sdTrackLength: () => number;
  _sdCarPlace: (
    index: number,
    distance: number,
    lateral: number,
    speed: number,
  ) => void;
  _sdCarsNet: (out: number) => number;
  _sdCarsPose: (values: number, count: number) => void;
  _sdFieldPuppet: (index: number, on: number) => void;
}

const netFields = 26;
const motionFields = 12;
const yawField = 5;
const poseFields = 17;
const steps = 50;
const sampleSeconds = steps / 500;
const soaked = 0.8;
const roadHalf = 9;
const drivingSpeed = 12;
const patience = 30;

function turnRound(m: Turning, index: number, turn: number) {
  const net = m._malloc((index + 1) * netFields * 8);
  m._sdCarsNet(net);
  const motion = new Float64Array(
    m.HEAPF64.buffer,
    net + index * netFields * 8,
    motionFields,
  ).slice();
  m._free(net);
  motion[yawField] = (motion[yawField] ?? 0) + turn;
  const pose = m._malloc(poseFields * 8);
  new Float64Array(m.HEAPF64.buffer, pose, poseFields).set([
    index,
    ...motion,
    0,
    0,
    0,
    1,
  ]);
  m._sdFieldPuppet(index, 1);
  m._sdCarsPose(pose, 1);
  m._sdFieldPuppet(index, 0);
  m._free(pose);
}

async function secondsUntilDriving(at: number, lateral: number, turn: number) {
  const m = (await startField({
    kind: sessionKind.race,
    laps: 9,
    seed: 1,
    plan: subset(planWeekend("corvus", 0, null), 2),
    track: "hill-country",
    rules: { safetyCar: 0, redFlags: false },
  })) as Turning;
  for (let k = 0; k < 400; k++) m._sdStep(steps);
  m._sdWeatherSet(1, soaked, soaked);
  for (let k = 0; k < 20; k++) m._sdStep(steps);
  m._sdCarPlace(0, (at + 2500) % m._sdTrackLength(), 0, 40);
  m._sdCarPlace(1, at, lateral, 0);
  turnRound(m, 1, turn);
  for (let t = 0; t < patience; t += sampleSeconds) {
    m._sdStep(steps);
    const car = carPoses(m, 2)[1];
    if (timingOf(m, 2)[1]?.retired || !car) break;
    if (car.speed > drivingSpeed && Math.abs(car.toMiddle) < roadHalf) return t;
  }
  return Infinity;
}

describe.runIf(existsSync(wasm))("a computer car that spun in the wet", () => {
  test.each([
    { at: 4275, lateral: -34, turn: -1.4 },
    { at: 4085, lateral: 30, turn: 1.4 },
    { at: 4263, lateral: -36, turn: -2 },
  ])(
    "it turns round on slicks and drives back to the road from $at m",
    async ({ at, lateral, turn }) => {
      expect(await secondsUntilDriving(at, lateral, turn)).toBeLessThan(
        patience,
      );
    },
    120_000,
  );
});
