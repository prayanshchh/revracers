import { existsSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { frameIndex } from "../../apps/client/src/game/frame-layout.ts";
import { planWeekend } from "../../apps/client/src/game/weekend.ts";
import {
  carPoses,
  sessionKind,
  startField,
  trackPoint,
  type Weekend,
} from "../support/race-weekend.ts";
import { wasm } from "../support/speed-dreams.ts";

interface Wake extends Weekend {
  _sdCarPlace: (
    index: number,
    distance: number,
    lateral: number,
    speed: number,
  ) => void;
  _sdInputSteerDirect: (on: number) => void;
  _sdWakeInfo: (index: number, out: number) => void;
}

interface Aero {
  front: number;
  rear: number;
  drag: number;
}

interface Run {
  top: number;
  follower: Aero;
  leader: Aero;
}

const wake = { fields: 8, drag: 5, front: 6, rear: 7 };
const kmh = 3.6;
const stepsPerSecond = 500;
const releaseSteps = 20_000;
const backStraight = { runUp: 2640, from: 2700, to: 3640, speed: 200 / kmh };
const farAhead = 2000;
const carWidthAside = 2.2;
const lookAhead = 45;
const wheelBase = 3.5;
const steerLock = (30 * Math.PI) / 180;
const esses = { place: 1000, from: 1150, to: 1900, speed: 60 };
const chaseGap = 12;
const warmSeconds = 70;
const stepLimit = 30_000;

function entrants(twin: boolean) {
  const [player, rival] = planWeekend("corvus", 0, null).entrants;
  if (!player || !rival) throw new Error("season data has no field");
  return [
    player,
    twin ? { ...rival, speed: 1, raceSpeed: 1, power: player.power } : rival,
  ];
}

function frameOf(m: Wake): Float64Array {
  return new Float64Array(m.HEAPF64.buffer, m._sdFrame(), frameIndex.size);
}

function released(m: Wake): boolean {
  const f = frameOf(m);
  return (f[frameIndex.accel] ?? 0) > 0.2 && (f[frameIndex.brake] ?? 1) < 0.1;
}

async function field(autopilot: boolean, twin: boolean): Promise<Wake> {
  const m = (await startField({
    kind: sessionKind.race,
    laps: 30,
    seed: 3,
    plan: { entrants: entrants(twin), slots: [0, 1] },
    autopilot,
  })) as Wake;
  while (clock(m) < 0) {
    m._sdInputAnalog(1, 0, 0, 1);
    m._sdStep(5);
  }
  for (let i = 0; i < releaseSteps && !released(m); i++) {
    m._sdInputAnalog(1, 0, 0.3, 0);
    m._sdStep(5);
  }
  m._sdInputSteerDirect(1);
  return m;
}

function clock(m: Wake): number {
  return frameOf(m)[frameIndex.time] ?? 0;
}

function driveFlatOut(m: Wake): void {
  const [me] = carPoses(m, 2);
  if (!me) throw new Error("no pose for the player");
  const target = trackPoint(m, me.distance + lookAhead, 0);
  const angle =
    Math.atan2(target.y - me.y, target.x - me.x) -
    Math.atan2(me.headingY, me.headingX);
  const wrapped = Math.atan2(Math.sin(angle), Math.cos(angle));
  const reach = Math.max(1, Math.hypot(target.x - me.x, target.y - me.y));
  const steer =
    Math.atan((2 * wheelBase * Math.sin(wrapped)) / reach) / steerLock;
  m._sdInputAnalog(1, Math.max(-1, Math.min(1, steer)), 1, 0);
  m._sdStep(1);
}

function aeroOf(m: Wake, index: number, out: number, speed: number): Aero {
  m._sdWakeInfo(index, out);
  const v = new Float64Array(m.HEAPF64.buffer, out, wake.fields);
  const square = Math.max(1, speed * speed);
  return {
    front: (v[wake.front] ?? 0) / square,
    rear: (v[wake.rear] ?? 0) / square,
    drag: (v[wake.drag] ?? 0) / square,
  };
}

function add(sum: Aero, next: Aero): void {
  sum.front += next.front;
  sum.rear += next.rear;
  sum.drag += next.drag;
}

function mean(sum: Aero, count: number): Aero {
  const n = Math.max(1, count);
  return { front: sum.front / n, rear: sum.rear / n, drag: sum.drag / n };
}

async function ghostRun(
  gap: number | null,
  aside = 0,
  measure = true,
): Promise<Run> {
  const m = await field(false, false);
  const out = m._malloc(wake.fields * 8);
  const { runUp, from, to, speed } = backStraight;
  m._sdCarPlace(0, runUp, 0, speed);
  m._sdCarPlace(1, gap === null ? runUp + farAhead : runUp + gap, aside, speed);
  const follower = { front: 0, rear: 0, drag: 0 };
  const leader = { front: 0, rear: 0, drag: 0 };
  let top = 0;
  let count = 0;
  for (let step = 0; step < stepLimit; step++) {
    driveFlatOut(m);
    const [me] = carPoses(m, 2);
    if (!me) throw new Error("no pose for the player");
    const v = Math.abs(me.speed);
    if (gap !== null)
      m._sdCarPlace(1, me.distance + gap, me.toMiddle + aside, v);
    if (me.distance >= to) break;
    if (me.distance < from) continue;
    top = Math.max(top, v * kmh);
    if (!measure) continue;
    add(follower, aeroOf(m, 0, out, v));
    add(leader, aeroOf(m, 1, out, v));
    count++;
  }
  m._free(out);
  return { top, follower: mean(follower, count), leader: mean(leader, count) };
}

function downforce(a: Aero): number {
  return a.front + a.rear;
}

async function placedForEsses(gap: number | null): Promise<Wake> {
  const m = await field(true, true);
  for (let i = 0; i < warmSeconds * stepsPerSecond; i += 20) m._sdStep(20);
  const { place, speed } = esses;
  m._sdCarPlace(1, gap === null ? place + farAhead : place, 0, speed);
  m._sdCarPlace(0, gap === null ? place : place - gap, 0, speed);
  return m;
}

async function chaseThroughEsses(gap: number | null) {
  const m = await placedForEsses(gap);
  const { from, to } = esses;
  let entered = Number.NaN;
  let widest = 0;
  for (let step = 0; step < stepLimit; step++) {
    m._sdStep(1);
    const [me, ahead] = carPoses(m, 2);
    if (!me || !ahead) throw new Error("no poses for the chase");
    if (me.distance < from) continue;
    if (Number.isNaN(entered)) entered = clock(m);
    widest = Math.max(widest, Math.abs(me.toMiddle));
    if (me.distance >= to)
      return {
        time: clock(m) - entered,
        gap: ahead.distance - me.distance,
        widest,
      };
  }
  throw new Error("the chasing car never got through the esses");
}

describe.runIf(existsSync(wasm))("slipstream and dirty air", () => {
  test("a car tucked in behind another on the back straight is towed faster the closer it sits, far less than the old engine's 45 km/h, and not at all a car width aside or 250 m back", async () => {
    const alone = await ghostRun(null, 0, false);
    const close = await ghostRun(10, 0, false);
    const further = await ghostRun(40, 0, false);
    const distant = await ghostRun(250, 0, false);
    const aside = await ghostRun(10, carWidthAside, false);
    const gain = (run: Run) => run.top - alone.top;
    expect(gain(close)).toBeGreaterThan(5);
    expect(gain(close)).toBeLessThan(16);
    expect(gain(further)).toBeGreaterThan(1);
    expect(gain(further)).toBeLessThan(Math.min(5, gain(close)));
    expect(Math.abs(gain(distant))).toBeLessThan(1);
    expect(gain(aside)).toBeLessThan(1.5);
  }, 600_000);

  test("following close behind costs downforce, the front wing more than the rear, fading with distance and gone a car width aside, while the car in front keeps its own", async () => {
    const alone = await ghostRun(null);
    const close = await ghostRun(10);
    const further = await ghostRun(40);
    const distant = await ghostRun(250);
    const aside = await ghostRun(10, carWidthAside);
    const lost = (run: Run) =>
      1 - downforce(run.follower) / downforce(alone.follower);
    const frontLost = 1 - close.follower.front / alone.follower.front;
    const rearLost = 1 - close.follower.rear / alone.follower.rear;
    expect(lost(close)).toBeGreaterThan(0.12);
    expect(lost(close)).toBeLessThan(0.3);
    expect(frontLost).toBeGreaterThan(1.3 * rearLost);
    expect(rearLost).toBeGreaterThan(0.03);
    expect(lost(further)).toBeGreaterThan(0.01);
    expect(lost(further)).toBeLessThan(Math.min(0.1, lost(close)));
    expect(Math.abs(lost(distant))).toBeLessThan(0.01);
    expect(Math.abs(lost(aside))).toBeLessThan(0.03);
    expect(
      Math.abs(downforce(close.leader) / downforce(aside.leader) - 1),
    ).toBeLessThan(0.01);
    expect(close.leader.drag / aside.leader.drag).toBeGreaterThan(0.97);
    expect(close.leader.drag / aside.leader.drag).toBeLessThan(1);
  }, 600_000);

  test("an AI car chasing an identical car through the esses runs slower than it does in clean air, drops back, and stays on the road", async () => {
    const alone = await chaseThroughEsses(null);
    const chasing = await chaseThroughEsses(chaseGap);
    expect(chasing.time).toBeGreaterThan(alone.time + 0.15);
    expect(chasing.gap).toBeGreaterThan(chaseGap + 5);
    expect(chasing.widest).toBeLessThan(alone.widest + 0.5);
  }, 600_000);
});
