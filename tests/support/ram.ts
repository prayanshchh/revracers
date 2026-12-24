import { planWeekend } from "../../apps/client/src/game/weekend.ts";
import { sessionKind, startField, type Weekend } from "./race-weekend.ts";
import { frameOf, type Stewarded } from "./stewards.ts";
import { carStride } from "../../apps/client/src/game/frame-layout.ts";

export interface Rammer extends Weekend, Stewarded {
  _sdCars: (out: number) => void;
  _sdInputSteerDirect: (on: number) => void;
  _sdCarPlace: (
    index: number,
    distance: number,
    lateral: number,
    speed: number,
  ) => void;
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

const launchFor = 3;
const launchThrottle = 0.3;
const approachFor = 1.2;
const strike = {
  distance: 2237,
  lane: -3.8,
  left: 0.8,
  gap: 7,
  speed: 63,
  faster: 10.5,
};
const alignWithin = 6.1;
const pushFor = 1.5;
const aimLeft = 0.8;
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
}

interface Punt {
  phase: "launch" | "approach" | "push" | "done";
  since: number;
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

function lineUp(m: Rammer, run: Punt, before: number) {
  const { distance, lane, left, gap, speed, faster } = strike;
  const chasing = speed + faster;
  m._sdCarPlace(1, distance - speed * before, lane, speed);
  m._sdCarPlace(0, distance - gap - chasing * before, lane + left, chasing);
  m._sdStep(1);
  run.since = frameOf(m)[0] ?? 0;
}

function prepare(m: Rammer, run: Punt) {
  const time = frameOf(m)[0] ?? 0;
  if (run.phase === "launch" && time > launchFor) {
    lineUp(m, run, approachFor);
    run.phase = "approach";
  } else if (run.phase === "approach" && time > run.since + approachFor) {
    lineUp(m, run, 0);
    run.phase = "push";
  }
}

function aimAtTail(frame: Float64Array, rival: Pose, heading: number) {
  const tx = rival.x - rival.hy * aimLeft - rival.hx * aimBehind;
  const ty = rival.y + rival.hx * aimLeft - rival.hy * aimBehind;
  const turn = Math.atan2(ty - (frame[14] ?? 0), tx - (frame[13] ?? 0));
  return damped(frame, turn - heading);
}

function controls(run: Punt, frame: Float64Array, rival: Pose, gap: number) {
  if (run.phase === "launch") return [0, launchThrottle, 0] as const;
  const speed = Math.abs(frame[speedIndex] ?? 0);
  if (run.phase === "done") return [0, 0, speed > rolling ? 1 : 0] as const;
  const heading = Math.atan2(frame[2] ?? 0, frame[1] ?? 1);
  const align = damped(frame, Math.atan2(rival.hy, rival.hx) - heading);
  const aim = aimAtTail(frame, rival, heading);
  return [gap < alignWithin ? align : aim, 1, 0] as const;
}

function puntStep(run: Punt, frame: Float64Array, cars: Float64Array) {
  const rival = rivalPose(cars);
  const gap = Math.hypot(
    rival.x - (frame[13] ?? 0),
    rival.y - (frame[14] ?? 0),
  );
  if (run.phase === "push") {
    run.closest = Math.min(run.closest, gap);
    run.trail.push([rival.x, rival.y]);
    if (run.trail.length > slipWindow + 1) run.trail.shift();
    const spun = Math.abs(slipOf(run.trail, rival)) > spunSlip;
    if (spun || (frame[0] ?? 0) > run.since + pushFor) run.phase = "done";
  }
  return controls(run, frame, rival, gap);
}

export function punt(m: Rammer, until: number): number {
  const cars = m._malloc(2 * carStride * 8);
  const run: Punt = {
    phase: "launch",
    since: 0,
    closest: Infinity,
    trail: [],
  };
  while ((frameOf(m)[0] ?? 0) < until) {
    prepare(m, run);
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
