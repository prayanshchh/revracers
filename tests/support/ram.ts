import { planWeekend } from "../../apps/client/src/game/weekend.ts";
import { sessionKind, startField, type Weekend } from "./race-weekend.ts";
import { frameOf, type Stewarded } from "./stewards.ts";
import {
  carField,
  carStride,
} from "../../apps/client/src/game/frame-layout.ts";

export interface Rammer extends Weekend, Stewarded {
  _sdCars: (out: number) => void;
  _sdInputSteerDirect: (on: number) => void;
}

const steerGain = 0.5;
const calmAbove = 25;
const speedIndex = 45;

function damped(frame: Float64Array, turn: number) {
  const speed = Math.abs(frame[speedIndex] ?? 0);
  const gain = steerGain * Math.min(1, calmAbove / Math.max(1, speed));
  const steer = Math.atan2(Math.sin(turn), Math.cos(turn)) * gain;
  return Math.max(-1, Math.min(1, steer));
}

function aimAt(frame: Float64Array, rival: Float64Array) {
  const dx = (rival[carStride + 12] ?? 0) - (frame[13] ?? 0);
  const dy = (rival[carStride + 13] ?? 0) - (frame[14] ?? 0);
  const turn = Math.atan2(dy, dx) - Math.atan2(frame[2] ?? 0, frame[1] ?? 1);
  return { gap: Math.hypot(dx, dy), steer: damped(frame, turn) };
}

export function chase(m: Rammer, until: number, stopWithin = 0): number {
  const cars = m._malloc(2 * carStride * 8);
  let closest = Infinity;
  while ((frameOf(m)[0] ?? 0) < until && closest >= stopWithin) {
    m._sdCars(cars);
    const rival = new Float64Array(m.HEAPF64.buffer, cars, 2 * carStride);
    const { gap, steer } = aimAt(frameOf(m), rival);
    closest = Math.min(closest, gap);
    m._sdInputAnalog(1, steer, 1, 0);
    m._sdStep(1);
  }
  m._free(cars);
  return closest;
}

const standOff = 7.5;
const stalkGain = 0.5;
const strikeAfter = 3;
const rivalBrakingAbove = 30;
const rivalBrakeOn = 0.1;
const closingSpeed = 2;
const closingDecel = 8;
const dockedGap = 6;
const pushWithin = 5.8;
const alignWithin = 6.1;
const pushFor = 2.5;
const aimLeft = 0.5;
const aimBehind = 1.5;
const spunSlip = 0.5;
const slipWindow = 20;
const slipMinTravel = 0.2;
const rolling = 3;

interface Pose {
  x: number;
  y: number;
  hx: number;
  hy: number;
  speed: number;
  brake: number;
}

interface Punt {
  phase: "stalk" | "close" | "push" | "done";
  pushFrom: number;
  closest: number;
  trail: [number, number][];
}

function rivalPose(rival: Float64Array): Pose {
  const fx = rival[carStride] ?? 1;
  const fy = rival[carStride + 1] ?? 0;
  const norm = Math.hypot(fx, fy) || 1;
  return {
    x: rival[carStride + 12] ?? 0,
    y: rival[carStride + 13] ?? 0,
    hx: fx / norm,
    hy: fy / norm,
    speed: Math.abs(rival[carStride + carField.speed] ?? 0),
    brake: rival[carStride + carField.brake] ?? 0,
  };
}

function slipOf(trail: [number, number][], pose: Pose) {
  const first = trail[0];
  if (!first || trail.length <= slipWindow) return 0;
  const dx = pose.x - first[0];
  const dy = pose.y - first[1];
  if (Math.hypot(dx, dy) <= slipMinTravel) return 0;
  return Math.atan2(-dx * pose.hy + dy * pose.hx, dx * pose.hx + dy * pose.hy);
}

function strikes(run: Punt, time: number, rival: Pose) {
  const braking = rival.speed > rivalBrakingAbove && rival.brake > rivalBrakeOn;
  return run.phase === "stalk" && time > strikeAfter && braking;
}

function advance(
  run: Punt,
  time: number,
  gap: number,
  slip: number,
  rival: Pose,
) {
  if (strikes(run, time, rival)) run.phase = "close";
  if (run.phase !== "stalk" && Math.abs(slip) > spunSlip) run.phase = "done";
  if (run.phase === "close" && gap < pushWithin) {
    run.phase = "push";
    run.pushFrom = time;
  }
  if (run.phase === "push" && time > run.pushFrom + pushFor) run.phase = "done";
}

function pedals(speed: number, want: number) {
  const throttle = Math.max(0, Math.min(1, want - speed));
  const brake = speed < rolling ? 0 : Math.max(0, Math.min(1, speed - want));
  return [throttle, brake] as const;
}

function aimAtTail(frame: Float64Array, rival: Pose, heading: number) {
  const tx = rival.x - rival.hy * aimLeft - rival.hx * aimBehind;
  const ty = rival.y + rival.hx * aimLeft - rival.hy * aimBehind;
  const turn = Math.atan2(ty - (frame[14] ?? 0), tx - (frame[13] ?? 0));
  return damped(frame, turn - heading);
}

function controls(run: Punt, frame: Float64Array, rival: Pose, gap: number) {
  const speed = Math.abs(frame[speedIndex] ?? 0);
  const heading = Math.atan2(frame[2] ?? 0, frame[1] ?? 1);
  if (run.phase === "done") return [0, 0, speed > rolling ? 1 : 0] as const;
  const aim = aimAtTail(frame, rival, heading);
  if (run.phase === "push") {
    const align = damped(frame, Math.atan2(rival.hy, rival.hx) - heading);
    return [gap < alignWithin ? align : aim, 1, 0] as const;
  }
  const dock =
    closingSpeed + Math.sqrt(2 * closingDecel * Math.max(0, gap - dockedGap));
  const want = run.phase === "stalk" ? stalkGain * (gap - standOff) : dock;
  return [aim, ...pedals(speed, rival.speed + want)] as const;
}

function puntStep(run: Punt, frame: Float64Array, cars: Float64Array) {
  const rival = rivalPose(cars);
  const gap = Math.hypot(
    rival.x - (frame[13] ?? 0),
    rival.y - (frame[14] ?? 0),
  );
  run.closest = Math.min(run.closest, gap);
  run.trail.push([rival.x, rival.y]);
  if (run.trail.length > slipWindow + 1) run.trail.shift();
  advance(run, frame[0] ?? 0, gap, slipOf(run.trail, rival), rival);
  return controls(run, frame, rival, gap);
}

export function punt(m: Rammer, until: number): number {
  const cars = m._malloc(2 * carStride * 8);
  const run: Punt = {
    phase: "stalk",
    pushFrom: 0,
    closest: Infinity,
    trail: [],
  };
  while ((frameOf(m)[0] ?? 0) < until) {
    m._sdCars(cars);
    const rival = new Float64Array(m.HEAPF64.buffer, cars, 2 * carStride);
    const [steer, throttle, brake] = puntStep(run, frameOf(m), rival);
    m._sdInputAnalog(1, steer, throttle, brake);
    m._sdStep(1);
  }
  m._free(cars);
  return run.closest;
}

export async function duel(): Promise<Rammer> {
  const [player, rival] = planWeekend("corvus", 0, null).entrants;
  if (!player || !rival) throw new Error("season data has no field");
  const m = (await startField({
    kind: sessionKind.race,
    laps: 3,
    seed: 6,
    plan: { entrants: [player, rival], slots: [1, 0] },
    autopilot: false,
  })) as Rammer;
  m._sdInputSteerDirect(1);
  while ((frameOf(m)[0] ?? 0) < 0) {
    m._sdInputAnalog(1, 0, 0, 1);
    m._sdStep(5);
  }
  return m;
}
