import {
  PitStop,
  pitReport,
  steerCommand,
  type PitControl,
  type PitDrive,
} from "../../apps/client/src/game/pitstop.ts";
import { aiPitPhase } from "../../apps/client/src/game/frame-layout.ts";
import { planWeekend } from "../../apps/client/src/game/weekend.ts";
import { layoutOf, pitMouth } from "./pit-drive.ts";
import {
  carPoses,
  pitPhasesOf,
  runUntilComplete,
  sessionKind,
  startField,
  statsOf,
  subset,
  withStints,
  type Weekend,
} from "./race-weekend.ts";

interface Damaged extends Weekend {
  _sdCarDamageSet: (part: number, value: number) => void;
  _sdTyreDamage: (wheel: number, cut: number, flat: number) => void;
}

interface PitPlayer extends Weekend {
  _sdAiPlayerLaneClear: () => number;
  _sdAiPlayerBoxTaken: () => number;
  _sdAiPlayerSideBlocked: () => number;
  _sdAiPlayerGrip: () => number;
  _sdAiPlayerPit: (phase: number, serviceLeft: number) => void;
}

export interface BusyStop {
  aiInLane: number;
  serviced: boolean;
  held: number;
  playerContacts: number;
  playerTouches: number;
  aiTouches: number;
  stacked: number;
  passedRelease: number;
  scrapes: number;
  arrivalSpeed: number;
  rejoined: boolean;
}

type Pose = ReturnType<typeof carPoses>[number];

const cars = 22;
const rainAt = 150;
const dryArrival = { after: 60, from: 110, to: 60, decel: 25 };
const wetArrival = { after: 195, from: 60, to: 10, decel: 5 };
const laneSpeed = 22;
const trackSpeed = 70;
const followDecel = 4;
const followGap = 8;
const followReach = 60;
const followWidth = 2.4;
const bodyLength = 5.4;
const bodyWidth = 1.95;
const stackFrom = 5;
const stackTo = 15;
const stackSpeed = 0.3;
const exitRun = 50;
const passReach = 30;
const drySeconds = 90;
const rushSeconds = 420;
const callSeconds = 0.04;
const soaked = 0.7;
const lateSeconds = 300;
const frontWing = 1;
const rearTyre = 2;
const breaksBefore = 900;
const arrivalRun = 60;
const arrivalSeconds = 260;
const besideBox = 1;
const stepLimit = 120_000;
const plan = layoutOf("hill-country");
const mouth = pitMouth("hill-country");

const ahead = (from: number, to: number) =>
  (((to - from) % plan.length) + plan.length) % plan.length;

function frameOf(m: Weekend) {
  const f = new Float64Array(m.HEAPF64.buffer, m._sdFrame(), 88);
  const at = (k: number) => f[k] ?? 0;
  return {
    time: at(0),
    heading: Math.atan2(at(2), at(1)),
    x: at(13),
    y: at(14),
    speed: Math.abs(at(45)),
    distance: at(53),
    toMiddle: at(54),
  };
}

function playerContacts(m: Weekend): number {
  const pointer = m._malloc(8 * 8);
  m._sdSessionStats(pointer);
  const value = new Float64Array(m.HEAPF64.buffer, pointer, 7)[1] ?? 0;
  m._free(pointer);
  return value;
}

function local(from: Pose, to: Pose) {
  const size = Math.hypot(from.headingX, from.headingY) || 1;
  const hx = from.headingX / size;
  const hy = from.headingY / size;
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  return { along: dx * hx + dy * hy, across: -dx * hy + dy * hx };
}

function touching(a: Pose, b: Pose): boolean {
  const { along, across } = local(a, b);
  return Math.abs(along) < bodyLength && Math.abs(across) < bodyWidth;
}

const arrivalOf = (alone: boolean) => (alone ? dryArrival : wetArrival);

async function raceToPitEntry(
  seed: number,
  alone: boolean,
): Promise<PitPlayer> {
  const race = alone
    ? { plan: subset(planWeekend("corvus", 0, null), 1) }
    : {
        weather: {
          story: "rain" as const,
          start: 0,
          shifts: [{ at: rainAt, level: 2 }],
        },
      };
  const m = (await startField({
    kind: sessionKind.race,
    laps: 8,
    seed,
    ...race,
  })) as PitPlayer;
  const { after, from, to } = arrivalOf(alone);
  const field = alone ? 1 : cars;
  for (let step = 0; step < 400_000; step++) {
    m._sdStep(1);
    const car = frameOf(m);
    const toEntry = ahead(car.distance, plan.entry);
    const ready =
      car.time > after && (pitPhasesOf(m, field)[0] ?? 0) < aiPitPhase.lane;
    if (ready && toEntry < from && toEntry > to) break;
  }
  m._sdFieldAutopilot(0);
  m._sdInputSteerDirect(1);
  return m;
}

function wallTouches(m: Weekend, alone: boolean): number {
  const { walls, pitWalls } = statsOf(m);
  return alone ? walls + pitWalls : pitWalls;
}

function followCap(poses: Pose[], speed: number): number {
  const me = poses[0];
  if (!me) return speed;
  let cap = speed;
  for (const other of poses.slice(1)) {
    const { along, across } = local(me, other);
    if (along <= 0 || along > followReach || Math.abs(across) > followWidth)
      continue;
    const room = Math.max(0, along - followGap);
    cap = Math.min(
      cap,
      Math.sqrt(2 * followDecel * room) + Math.max(0, other.speed),
    );
  }
  return cap;
}

function laneDrive(
  control: PitControl,
  car: ReturnType<typeof frameOf>,
  poses: Pose[],
  decel: number,
): PitDrive {
  const look = Math.max(8, car.speed * 0.45);
  const pitting = (at: number) =>
    control.phase !== "track" ||
    ahead(mouth.from, at) < ahead(mouth.from, plan.wallEnd);
  const toEntry = pitting(car.distance) ? 0 : ahead(car.distance, plan.entry);
  const braking = Math.sqrt(
    laneSpeed ** 2 + 2 * decel * Math.max(0, toEntry - 40),
  );
  const speed =
    control.phase === "track" ? Math.min(trackSpeed, braking) : laneSpeed;
  return {
    lateral: pitting(car.distance + look)
      ? mouth.lateral(car.distance + look)
      : 0,
    lookahead: look,
    speed: control.phase === "track" ? speed : followCap(poses, speed),
  };
}

interface Watch {
  stop: BusyStop;
  touching: Set<string>;
  phase: string;
  doneAt: number | null;
  wasAhead: Map<number, boolean>;
  aiSeen: Set<number>;
  stackSeen: Set<number>;
}

function pitPair(a: number, b: number, phases: number[]): boolean {
  const pitting = (i: number) => (phases[i] ?? 0) >= aiPitPhase.lane;
  return a === 0 || pitting(a) || pitting(b);
}

function watchPair(watch: Watch, poses: Pose[], a: number, b: number): void {
  const pa = poses[a];
  const pb = poses[b];
  const key = `${String(a)}-${String(b)}`;
  if (!pa || !pb || !touching(pa, pb)) {
    watch.touching.delete(key);
    return;
  }
  if (watch.touching.has(key)) return;
  watch.touching.add(key);
  if (a === 0) watch.stop.playerTouches++;
  else watch.stop.aiTouches++;
}

function watchTouches(watch: Watch, poses: Pose[], phases: number[]): void {
  for (let a = 0; a < poses.length; a++)
    for (let b = a + 1; b < poses.length; b++)
      if (pitPair(a, b, phases)) watchPair(watch, poses, a, b);
      else watch.touching.delete(`${String(a)}-${String(b)}`);
}

function watchRelease(watch: Watch, poses: Pose[]): void {
  const me = poses[0];
  if (!me || watch.phase !== "release") return;
  poses.forEach((other, i) => {
    if (i === 0) return;
    const gap = ahead(me.distance, other.distance);
    const past = gap < passReach;
    const behind = plan.length - gap < passReach;
    if (watch.wasAhead.get(i) === false && past) watch.stop.passedRelease++;
    if (past || behind) watch.wasAhead.set(i, past);
  });
}

function watchField(
  watch: Watch,
  m: Weekend,
  poses: Pose[],
  boxes: number[],
): void {
  const phases = pitPhasesOf(m, poses.length);
  phases.forEach((phase, i) => {
    if (i > 0 && phase >= aiPitPhase.lane) watch.aiSeen.add(i);
    const pose = poses[i];
    const box = boxes[i] ?? 0;
    if (i === 0 || phase !== aiPitPhase.boxing || !pose) return;
    const toBox = ahead(pose.distance, box);
    const waiting = Math.abs(pose.speed) < stackSpeed;
    if (waiting && toBox > stackFrom && toBox < stackTo) watch.stackSeen.add(i);
  });
  watchTouches(watch, poses, phases);
}

function pitBoxes(m: Weekend, cars: number): number[] {
  const size = 7;
  const pointer = m._malloc(cars * size * 8);
  m._sdFieldPits(pointer);
  const pits = new Float64Array(m.HEAPF64.buffer, pointer, cars * size);
  const boxes = Array.from({ length: cars }, (_, i) => pits[i * size + 3] ?? 0);
  m._free(pointer);
  return boxes;
}

function note(watch: Watch, control: PitControl): void {
  if (control.phase === watch.phase) return;
  if (control.phase === "service") watch.stop.serviced = true;
  if (control.phase === "release" && watch.doneAt !== null)
    watch.stop.held = Math.max(0, (control.stopTime ?? 0) - watch.doneAt);
  watch.phase = control.phase;
}

function freshWatch(arrivalSpeed: number): Watch {
  return {
    stop: {
      aiInLane: 0,
      serviced: false,
      held: 0,
      playerContacts: 0,
      playerTouches: 0,
      aiTouches: 0,
      stacked: 0,
      passedRelease: 0,
      scrapes: 0,
      arrivalSpeed,
      rejoined: false,
    },
    touching: new Set(),
    phase: "track",
    doneAt: null,
    wasAhead: new Map(),
    aiSeen: new Set(),
    stackSeen: new Set(),
  };
}

function playerPit(
  m: PitPlayer,
  pit: PitStop,
  car: ReturnType<typeof frameOf>,
  box: number,
): PitControl {
  const control = pit.update(
    {
      ...car,
      laneClear: m._sdAiPlayerLaneClear() === 1,
      boxTaken: m._sdAiPlayerBoxTaken() === 1,
      sideBlocked: m._sdAiPlayerSideBlocked() === 1,
      grip: m._sdAiPlayerGrip(),
    },
    car.time,
    ahead(car.distance, box - 34) / Math.max(car.speed, 1) < 0.04,
  );
  m._sdAiPlayerPit(...pitReport(control));
  m._sdInputSpeedLimit(control.limit);
  m._sdInputPitHold(control.hold ? 1 : 0);
  if (control.serviceNow) m._sdPitService(100, 0);
  return control;
}

export async function busyPitStop(
  seed: number,
  alone = false,
): Promise<BusyStop> {
  const m = await raceToPitEntry(seed, alone);
  const { decel } = arrivalOf(alone);
  const box = m._sdFieldPlayerBox();
  const pit = new PitStop({ ...plan, boxDistance: box }, false, () => 0.5);
  const out = m._malloc(12);
  const point = (d: number, l: number) => {
    m._sdTrackLocal2Global(d, l, out);
    return Array.from(new Float32Array(m.HEAPF32.buffer, out, 3));
  };
  const contactsBefore = playerContacts(m);
  const scrapesBefore = wallTouches(m, alone);
  const watch = freshWatch(frameOf(m).speed);
  for (let step = 0; step < stepLimit && !watch.stop.rejoined; step++) {
    const car = frameOf(m);
    const control = playerPit(m, pit, car, box);
    if (control.phase === "service" && control.plan)
      watch.doneAt = control.plan.duration;
    note(watch, control);
    const poses = carPoses(m, alone ? 1 : cars);
    const target = control.drive ?? laneDrive(control, car, poses, decel);
    const reach = car.distance + target.lookahead;
    const command = steerCommand(
      car,
      point(reach, target.lateral - pit.shiftAt(reach)),
      target.speed,
    );
    m._sdInputAnalog(1, command.steer, command.throttle, command.brake);
    if (step % 10 === 0) {
      watchField(watch, m, poses, pitBoxes(m, poses.length));
      watchRelease(watch, poses);
    }
    watch.stop.rejoined =
      watch.stop.serviced && ahead(plan.exit, car.distance) < exitRun;
    m._sdStep(1);
  }
  watch.stop.playerContacts = playerContacts(m) - contactsBefore;
  watch.stop.scrapes = wallTouches(m, alone) - scrapesBefore;
  watch.stop.aiInLane = watch.aiSeen.size;
  watch.stop.stacked = watch.stackSeen.size;
  return watch.stop;
}

export async function lateCall(at: number): Promise<{
  gaveUp: number;
  waited: number;
  serviced: boolean;
}> {
  const m = (await startField({
    kind: sessionKind.race,
    laps: 6,
    seed: 3,
    plan: subset(planWeekend("corvus", 0, null), 1),
  })) as Damaged;
  let passes = 0;
  let gaveUp = 0;
  let phase = 0;
  let distance = plan.length;
  runUntilComplete(m, lateSeconds, undefined, () => {
    if (phase === aiPitPhase.stopped) return;
    const was = { distance, phase };
    distance = carPoses(m, 1)[0]?.distance ?? 0;
    [phase = 0] = pitPhasesOf(m, 1);
    if (was.phase === aiPitPhase.approach && phase === aiPitPhase.none)
      gaveUp++;
    if (was.distance >= at || distance < at) return;
    if (passes === 0) m._sdCarDamageSet(frontWing, 0.5);
    passes++;
  });
  const serviced = phase === aiPitPhase.stopped;
  return { gaveUp, waited: passes - 1, serviced };
}

export async function damagedArrival(
  track: string,
  puncture: boolean,
): Promise<{ seconds: number; scrapes: number }> {
  const pit = layoutOf(track);
  const toEntry = (at: number) =>
    (((pit.entry - at) % pit.length) + pit.length) % pit.length;
  const pair = subset(planWeekend("corvus", 0, null), 2);
  const cars = pair.entrants.length;
  const m = (await startField({
    kind: sessionKind.race,
    laps: 6,
    seed: 3,
    track,
    plan: withStints(pair, []),
  })) as Damaged;
  let broken = false;
  let arrived = 0;
  let stopped = 0;
  let clock = 0;
  const breakAt = (run: number) => {
    if (broken || run >= breaksBefore || run <= breaksBefore - arrivalRun)
      return;
    m._sdCarDamageSet(frontWing, 0.5);
    if (puncture) m._sdTyreDamage(rearTyre, 1, 0);
    broken = true;
  };
  runUntilComplete(m, arrivalSeconds, undefined, () => {
    clock += callSeconds;
    const run = toEntry(carPoses(m, cars)[0]?.distance ?? 0);
    const [phase] = pitPhasesOf(m, cars);
    breakAt(run);
    if (broken && run < arrivalRun) arrived ||= clock;
    if (phase === aiPitPhase.stopped) stopped ||= clock;
  });
  const { walls, pitWalls } = statsOf(m);
  return { seconds: stopped - arrived, scrapes: walls + pitWalls };
}

interface WetRush {
  stops: number;
  longest: number;
  touches: number;
  parked: number;
  beside: number;
}

export async function wetRush(
  seed: number,
  seconds = rushSeconds,
  track = "hill-country",
): Promise<WetRush> {
  const pit = layoutOf(track);
  const m = await startField({ kind: sessionKind.race, laps: 10, seed, track });
  runUntilComplete(m, drySeconds);
  m._sdWeatherSet(1, soaked, soaked);
  const touched = statsOf(m).pitWalls;
  const row = (pit.side ?? 1) * pit.boxLateral - pit.shift;
  const entered = new Array<number>(cars).fill(-1);
  const phases = new Array<number>(cars).fill(aiPitPhase.none);
  const stops: number[] = [];
  const offsets: number[] = [];
  let clock = 0;
  runUntilComplete(m, seconds, undefined, () => {
    clock += callSeconds;
    pitPhasesOf(m, cars).forEach((phase, car) => {
      const inLane = phase >= aiPitPhase.lane;
      const was = entered[car] ?? -1;
      if (inLane && was < 0) entered[car] = clock;
      if (!inLane && was >= 0) {
        stops.push(clock - was);
        entered[car] = -1;
      }
      if (phase === aiPitPhase.stopped && phases[car] === aiPitPhase.boxing)
        offsets.push(carPoses(m, cars)[car]?.toMiddle ?? 0);
      phases[car] = phase;
    });
  });
  const open = entered.filter((at) => at >= 0).map((at) => clock - at);
  return {
    stops: stops.length,
    longest: Math.max(0, ...stops, ...open),
    touches: statsOf(m).pitWalls - touched,
    parked: offsets.length,
    beside: offsets.filter((at) => Math.abs(at - row) > besideBox).length,
  };
}
