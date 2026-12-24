import { offence, stage } from "../../apps/client/src/game/stewards.ts";
import {
  difficultyScale,
  planWeekend,
} from "../../apps/client/src/game/weekend.ts";
import {
  carPoses,
  sessionKind,
  startField,
  timingOf,
  type Weekend,
} from "./race-weekend.ts";
import { driveTowards } from "./pilot.ts";
import { type Stewarded, stewardMessages } from "./stewards.ts";

export interface Duelling extends Weekend, Stewarded {
  _sdTrackLength: () => number;
  _sdAiLineCount: () => number;
  _sdAiLine: (sample: number, out: number) => void;
  _sdInputSteerDirect: (on: number) => void;
  _sdEnergyMode: (mode: number) => void;
  _sdEnergyStraight: (assisted: number, armed: number) => void;
  _sdWakeInfo: (car: number, out: number) => void;
}

interface Pose {
  distance: number;
  speed: number;
  toMiddle: number;
}

export interface Attack {
  from: number;
  to: number;
  alongside: boolean;
  aiTime: number;
  slowest: number;
  strayed: boolean;
}

export interface DuelResult {
  attacks: Attack[];
  aiBlamed: number;
}

const sampleStep = 2;
const lineFields = 6;
const frameFields = 88;
const timeIndex = 0;
const speedIndex = 45;
const distanceIndex = 53;
const ticksPerLook = 10;
const openingSeconds = 50;
const raceLineFrom = 50;
const diveFrom = 35;
const brakeDrop = 22;
const diveOffset = 3.5;
const diveRate = 0.05;
const takeRate = 0.025;
const diveBrakeLook = 0.6;
const diveScale = 1.02;
const diveSeconds = 7;
const takeSeconds = 12;
const alongsideGap = 2;
const followGap = 7;
const resetGap = 12;
const releaseGap = 15;
const resetScale = 0.75;
const resetCap = 0.85;
const resetFloor = 15;
const playerPower = 1.2;
const wakeFields = 8;
const frontIndex = 1;
const cleanAir = 0.95;
const boostMode = 3;
const roadMargin = 3;

function frameOf(m: Duelling): Float64Array {
  return new Float64Array(m.HEAPF64.buffer, m._sdFrame(), frameFields);
}

export function clockOf(m: Duelling): number {
  return frameOf(m)[timeIndex] ?? 0;
}

class LineModel {
  readonly line: number[] = [];
  readonly left: number[] = [];
  readonly right: number[] = [];
  readonly kappa: number[] = [];
  readonly speed: number[] = [];
  readonly length: number;

  constructor(m: Duelling) {
    this.length = m._sdTrackLength();
    const out = m._malloc(lineFields * 8);
    for (let i = 0; i < m._sdAiLineCount(); i++) {
      m._sdAiLine(i, out);
      const v = new Float64Array(m.HEAPF64.buffer, out, lineFields);
      this.line.push(v[0] ?? 0);
      this.left.push(v[1] ?? 0);
      this.right.push(v[2] ?? 0);
      this.kappa.push(v[3] ?? 0);
      this.speed.push(v[4] ?? 0);
    }
    m._free(out);
  }

  at(values: number[], distance: number): number {
    const x =
      (((distance % this.length) + this.length) % this.length) / sampleStep;
    const i = Math.floor(x) % values.length;
    const a = values[i] ?? 0;
    const b = values[(i + 1) % values.length] ?? 0;
    return a + (b - a) * (x - Math.floor(x));
  }

  gap(from: number, to: number): number {
    return ((to - from + this.length * 1.5) % this.length) - this.length / 2;
  }
}

class Driver {
  offset = 0;
  wide = 0;
  cap = Infinity;
  scale: number;
  brakeLook = 1;

  private relined = false;

  constructor(
    private readonly m: Duelling,
    public track: LineModel,
    readonly baseScale: number,
  ) {
    this.scale = baseScale;
    m._sdInputSteerDirect(1);
    m._sdEnergyStraight(1, 0);
    m._sdEnergyMode(boostMode);
  }

  private lateral(distance: number): number {
    const t = this.track;
    const wanted = t.at(t.line, distance) + this.offset;
    if (this.wide > 0) return t.at(t.right, distance) - this.wide;
    return Math.max(
      t.at(t.right, distance),
      Math.min(t.at(t.left, distance), wanted),
    );
  }

  private world(distance: number): [number, number] {
    const out = this.m._malloc(12);
    this.m._sdTrackLocal2Global(distance, this.lateral(distance), out);
    const [x = 0, y = 0] = new Float32Array(this.m.HEAPF64.buffer, out, 2);
    this.m._free(out);
    return [x, y];
  }

  private target(distance: number, speed: number): number {
    const at = (d: number) => this.track.at(this.track.speed, d) * this.scale;
    return Math.min(
      at(distance + speed * 0.25 * this.brakeLook),
      at(distance) + 3,
      this.cap,
    );
  }

  tick(): void {
    if (!this.relined && clockOf(this.m) > raceLineFrom) {
      this.track = new LineModel(this.m);
      this.relined = true;
    }
    const f = frameOf(this.m);
    const distance = f[distanceIndex] ?? 0;
    const speed = Math.abs(f[speedIndex] ?? 0);
    driveTowards(
      this.m,
      f,
      this.world(distance + Math.max(8, speed * 0.45)),
      this.target(distance, speed) - speed,
    );
  }

  ease(goal: number, rate: number): void {
    this.offset += Math.max(-rate, Math.min(rate, goal - this.offset));
  }
}

type Phase = "follow" | "dive" | "take" | "reset";

class Duel {
  phase: Phase = "follow";
  since = 0;
  side = 1;
  current: Attack | null = null;
  readonly attacks: Attack[] = [];

  constructor(
    private readonly m: Duelling,
    private readonly driver: Driver,
  ) {}

  private behind(ai: Pose, gap: number, keep: number): number {
    if (gap < -3 || gap > 80) return Infinity;
    return Math.min(
      Math.sqrt(Math.max(0, ai.speed ** 2 + 50 * (gap - keep))),
      Math.abs(ai.speed) + (gap - keep) * 0.8,
    );
  }

  private brakingAhead(me: Pose): boolean {
    const t = this.driver.track;
    for (let x = 60; x <= 240; x += 20)
      if (
        t.at(t.speed, me.distance + x) * this.driver.baseScale <
        Math.abs(me.speed) - brakeDrop
      )
        return true;
    return false;
  }

  private cornerSide(distance: number): number {
    const t = this.driver.track;
    let turn = 0;
    for (let x = 40; x < 300; x += 4) turn += t.at(t.kappa, distance + x);
    return turn > 0 ? 1 : -1;
  }

  private follow(me: Pose, ai: Pose, gap: number, now: number): void {
    const d = this.driver;
    d.ease(0, diveRate);
    d.brakeLook = 1;
    d.scale = d.baseScale;
    d.cap = this.behind(ai, gap, followGap);
    if (
      now < openingSeconds ||
      gap <= 0 ||
      gap >= diveFrom ||
      !this.brakingAhead(me)
    )
      return;
    this.side = this.cornerSide(me.distance);
    this.phase = "dive";
    this.since = now;
    this.current = {
      from: ai.distance,
      to: ai.distance,
      alongside: false,
      aiTime: now,
      slowest: 1,
      strayed: false,
    };
  }

  private inCleanAir(): boolean {
    const out = this.m._malloc(wakeFields * 8);
    this.m._sdWakeInfo(0, out);
    const front =
      new Float64Array(this.m.HEAPF64.buffer, out, wakeFields)[frontIndex] ?? 1;
    this.m._free(out);
    return front > cleanAir;
  }

  private dive(gap: number, now: number): void {
    const d = this.driver;
    const clean = this.inCleanAir();
    d.cap = Infinity;
    d.brakeLook = clean ? diveBrakeLook : 1;
    d.scale = d.baseScale * (clean ? diveScale : 1);
    d.ease(this.side * diveOffset, diveRate);
    if (gap < alongsideGap && this.current) {
      this.current.alongside = true;
      this.phase = "take";
    } else if (now - this.since > diveSeconds) this.finish(now);
  }

  private take(now: number): void {
    const d = this.driver;
    d.brakeLook = 1;
    d.cap = Infinity;
    d.scale = d.baseScale;
    d.ease(0, takeRate);
    if (now - this.since > takeSeconds) this.finish(now);
  }

  private reset(ai: Pose, gap: number): void {
    const d = this.driver;
    d.ease(0, diveRate);
    d.brakeLook = 1;
    d.scale = gap < releaseGap ? d.baseScale * resetScale : d.baseScale;
    d.cap =
      gap > 0
        ? this.behind(ai, gap, resetGap)
        : Math.max(resetFloor, Math.abs(ai.speed) * resetCap);
    if (gap > releaseGap) this.phase = "follow";
  }

  private finish(now: number): void {
    if (this.current) {
      this.current.aiTime = now - this.current.aiTime;
      this.attacks.push(this.current);
    }
    this.current = null;
    this.phase = "reset";
    this.since = now;
  }

  private strays(me: Pose): boolean {
    const t = this.driver.track;
    const left = t.at(t.left, me.distance) + roadMargin;
    const right = t.at(t.right, me.distance) - roadMargin;
    return me.toMiddle > left || me.toMiddle < right;
  }

  private watch(me: Pose, ai: Pose, solo: SoloLap): void {
    if (!this.current) return;
    this.current.strayed ||= this.strays(me);
    this.current.to = ai.distance;
    const usual = Math.max(1, solo.speedAt(ai.distance));
    this.current.slowest = Math.min(
      this.current.slowest,
      Math.abs(ai.speed) / usual,
    );
  }

  step(solo: SoloLap): void {
    const [me, ai] = carPoses(this.m, 2);
    if (!me || !ai) throw new Error("no poses for the duel");
    const now = clockOf(this.m);
    const gap = this.driver.track.gap(me.distance, ai.distance);
    this.watch(me, ai, solo);
    if (this.phase === "follow") this.follow(me, ai, gap, now);
    else if (this.phase === "dive") this.dive(gap, now);
    else if (this.phase === "take") this.take(now);
    else this.reset(ai, gap);
    for (let k = 0; k < ticksPerLook; k++) this.driver.tick();
  }
}

export interface SoloLap {
  timeAt: (distance: number) => number;
  speedAt: (distance: number) => number;
  lap: number;
}

function valueAt(values: number[], i: number): number {
  return values[i] ?? 0;
}

function interpolate(xs: number[], ys: number[], x: number): number {
  const last = xs.length - 1;
  const at = Math.max(valueAt(xs, 0), Math.min(valueAt(xs, last), x));
  let low = 0;
  let high = last;
  while (high - low > 1) {
    const mid = (low + high) >> 1;
    if (valueAt(xs, mid) <= at) low = mid;
    else high = mid;
  }
  const span = Math.max(1e-9, valueAt(xs, high) - valueAt(xs, low));
  const share = (at - valueAt(xs, low)) / span;
  return valueAt(ys, low) + (valueAt(ys, high) - valueAt(ys, low)) * share;
}

export async function soloLap(difficulty: number): Promise<SoloLap> {
  const [player] = planWeekend("corvus", 0, null).entrants;
  if (!player) throw new Error("season data has no field");
  const m = await startField({
    kind: sessionKind.race,
    laps: 4,
    seed: 1,
    plan: { entrants: [player], slots: [0] },
    difficulty: difficultyScale(difficulty),
  });
  const distances: number[] = [];
  const times: number[] = [];
  const speeds: number[] = [];
  for (let step = 0; step < 600 * 25; step++) {
    m._sdStep(20);
    const [car] = carPoses(m, 1);
    const [timing] = timingOf(m, 1);
    if (!car || !timing) throw new Error("no car on the solo lap");
    if (timing.laps === 3) break;
    if (timing.laps !== 2 || car.distance <= (distances.at(-1) ?? -1)) continue;
    distances.push(car.distance);
    times.push(times.length * 0.04);
    speeds.push(Math.abs(car.speed));
  }
  return {
    timeAt: (distance) => interpolate(distances, times, distance),
    speedAt: (distance) => interpolate(distances, speeds, distance),
    lap: times.at(-1) ?? 0,
  };
}

export function soloTime(solo: SoloLap, from: number, to: number): number {
  const there = solo.timeAt(to) - solo.timeAt(from);
  return to >= from ? there : there + solo.lap;
}

async function startDuel(
  seed: number,
  difficulty: number,
  slots: number[],
): Promise<Duelling> {
  const [player, rival] = planWeekend("corvus", 0, null).entrants;
  if (!player || !rival) throw new Error("season data has no field");
  const m = (await startField({
    kind: sessionKind.race,
    laps: 30,
    seed,
    plan: { entrants: [{ ...player, power: playerPower }, rival], slots },
    autopilot: false,
    difficulty: difficultyScale(difficulty),
  })) as Duelling;
  while (clockOf(m) < 0) {
    m._sdInputAnalog(1, 0, 0, 1);
    m._sdStep(5);
  }
  return m;
}

export async function duel(
  seed: number,
  seconds: number,
  difficulty: number,
  scale: number,
  solo: SoloLap,
): Promise<DuelResult> {
  const m = await startDuel(seed, difficulty, [2, 0]);
  const fight = new Duel(m, new Driver(m, new LineModel(m), scale));
  while (clockOf(m) < seconds) fight.step(solo);
  const aiBlamed = stewardMessages(m).filter(
    (message) =>
      message.car === 1 &&
      message.offence === offence.collision &&
      message.stage === stage.decision,
  ).length;
  return { attacks: fight.attacks, aiBlamed };
}

export async function escape(
  seconds: number,
  difficulty: number,
  scale: number,
): Promise<number> {
  const m = await startDuel(1, difficulty, [0, 2]);
  const driver = new Driver(m, new LineModel(m), scale);
  let lead = 0;
  while (clockOf(m) < seconds) {
    const [me, ai] = carPoses(m, 2);
    if (!me || !ai) throw new Error("no poses for the escape");
    lead = driver.track.gap(ai.distance, me.distance);
    for (let k = 0; k < ticksPerLook; k++) driver.tick();
  }
  return lead;
}

const cutFrom = 2800;
const cutWide = [2880, 3420] as const;
const cutGap = 25;
const cutWideBy = 5;
const cutScale = 1.15;
const settleSeconds = 60;
const yieldDrop = 8;
const yieldAside = 4;

class Cut {
  phase: "follow" | "cut" | "after" = "follow";
  rejoined = 0;

  constructor(
    private readonly m: Duelling,
    private readonly driver: Driver,
    private readonly giveBack: boolean,
  ) {}

  done(): boolean {
    return (
      this.phase === "after" && clockOf(this.m) > this.rejoined + settleSeconds
    );
  }

  private follow(at: number, ai: Pose, gap: number): void {
    const near = gap > -3 && gap < 80;
    this.driver.cap = near
      ? Math.abs(ai.speed) + (gap - followGap) * 0.8
      : Infinity;
    const lined = at > cutFrom && at < cutWide[0] && gap > 0 && gap < cutGap;
    if (clockOf(this.m) > openingSeconds && lined) this.phase = "cut";
  }

  private cut(at: number, gap: number): void {
    const d = this.driver;
    d.cap = Infinity;
    d.scale = d.baseScale * cutScale;
    d.wide = at > cutWide[0] && at < cutWide[1] ? cutWideBy : 0;
    if (at <= cutWide[1]) return;
    this.phase = gap > 0 ? "follow" : "after";
    this.rejoined = clockOf(this.m);
    d.scale = d.baseScale;
  }

  private after(ai: Pose, gap: number): void {
    const owed = stewardMessages(this.m).some(
      (x) => x.car === 0 && x.stage === stage.instruction,
    );
    const yielding = this.giveBack && owed && gap < 0;
    const behind = this.giveBack && gap > 0 && gap < 80;
    this.driver.cap = yielding
      ? Math.max(resetFloor, Math.abs(ai.speed) - yieldDrop)
      : behind
        ? Math.abs(ai.speed) + (gap - followGap) * 0.8
        : Infinity;
    this.driver.ease(yielding ? yieldAside : 0, diveRate);
  }

  step(): void {
    const [me, ai] = carPoses(this.m, 2);
    if (!me || !ai) throw new Error("no poses for the cut");
    const gap = this.driver.track.gap(me.distance, ai.distance);
    if (this.phase === "follow") this.follow(me.distance, ai, gap);
    else if (this.phase === "cut") this.cut(me.distance, gap);
    else this.after(ai, gap);
    for (let k = 0; k < ticksPerLook; k++) this.driver.tick();
  }
}

export async function passOffTrack(giveBack: boolean): Promise<Duelling> {
  const m = await startDuel(1, 40, [2, 0]);
  const cut = new Cut(m, new Driver(m, new LineModel(m), 0.93), giveBack);
  while (!cut.done()) cut.step();
  return m;
}

const wakeReach = 60;
const wakeKeep = 8;
const wakeBrake = 25;
const wakeFrom = 5.6;
const wakeTo = 20;
const wakeSide = 1.5;
const stepSeconds = 0.002;

function followCap(ai: Pose, gap: number): number {
  if (gap <= -wakeSide || gap >= wakeReach) return Infinity;
  return Math.min(
    Math.sqrt(Math.max(0, ai.speed ** 2 + 2 * wakeBrake * (gap - wakeKeep))),
    Math.abs(ai.speed) + (gap - wakeKeep) * 0.8,
  );
}

export async function wakeTime(
  seconds: number,
  difficulty: number,
  scale: number,
): Promise<number> {
  const m = await startDuel(1, difficulty, [2, 0]);
  const driver = new Driver(m, new LineModel(m), scale);
  let inWake = 0;
  while (clockOf(m) < seconds) {
    const [me, ai] = carPoses(m, 2);
    if (!me || !ai) throw new Error("no poses for the wake");
    const gap = driver.track.gap(me.distance, ai.distance);
    const side = Math.abs(ai.toMiddle - me.toMiddle);
    driver.cap = followCap(ai, gap);
    const behind = gap > wakeFrom && gap < wakeTo && side < wakeSide;
    if (clockOf(m) > openingSeconds && behind)
      inWake += ticksPerLook * stepSeconds;
    for (let k = 0; k < ticksPerLook; k++) driver.tick();
  }
  return inWake;
}
