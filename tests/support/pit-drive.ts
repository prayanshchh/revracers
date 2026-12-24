import { readFileSync } from "node:fs";
import path from "node:path";
import {
  PitStop,
  steerCommand,
  type PitControl,
  type PitDrive,
  type PitLayout,
  type PitPenalty,
} from "../../apps/client/src/game/pitstop.ts";
import { centrelineFrame } from "./centreline.ts";
import { type RaceSystems, statusReader } from "./race-systems.ts";
import { repoRoot } from "./repo.ts";

export function layoutOf(track: string): PitLayout {
  return (
    JSON.parse(
      readFileSync(
        path.join(repoRoot, `content/tracks/${track}/sd-frame.json`),
        "utf8",
      ),
    ) as { pit: PitLayout }
  ).pit;
}

export const layout = layoutOf("hill-country");

const noPenalty: PitPenalty = { kind: "none", seconds: 0 };

export interface PitOptions {
  track?: string;
  replaceWing?: boolean;
  penalty?: () => PitPenalty;
  settle?: number;
  driveOn?: number;
  chicaneSpeed?: number;
  exitSpeed?: number;
  crawl?: { from: number; to: number; speed: number };
  downpour?: { from: number; water: number };
}

interface StopCar extends RaceSystems {
  _sdAiPlayerGrip: () => number;
  _sdWeatherSet: (rain: number, line: number, off: number) => void;
}

export interface Lap {
  phases: Set<string>;
  finished: boolean;
  parkedAlong: number;
  parkedLateral: number;
  parkedAt: number;
  arrivalDrift: number;
  deepest: number;
  parkedHeading: number;
  launch: { run: number; offset: number; turn: number }[];
  fuelBefore: number;
  fuelAfter: number;
  startFuel: number;
  fastestInLane: number;
  stopTime: number;
  wingBefore: number;
  wingAfter: number;
  floorAfter: number;
}

const aheadOn = (pit: PitLayout, from: number, to: number) =>
  (((to - from) % pit.length) + pit.length) % pit.length;
const crewReach = 6;
const besideLane = new Set(["boxing", "release"]);

const cruise = 22;
const chicaneGap = 80;
const chicaneLead = 70;
const chicaneTail = 30;

const mouthRun = 60;

export interface PitMouth {
  from: number;
  lateral: (distance: number) => number;
}

export function pitMouth(track: string): PitMouth {
  const pit = layoutOf(track);
  const { pitLane } = JSON.parse(
    readFileSync(
      path.join(repoRoot, `content/tracks/${track}/track.json`),
      "utf8",
    ),
  ) as { pitLane: { entryRoad?: { rows: number[][] } } };
  const road = (pitLane.entryRoad?.rows ?? []).map((row): [number, number] => [
    row[6] ?? 0,
    row[7] ?? 0,
  ]);
  const [first] = road;
  const from = first ? first[0] - mouthRun : pit.entry - 30;
  return {
    from,
    lateral: (distance) => {
      const into = aheadOn(pit, from, distance);
      if (!first) return Math.min(pit.fastLane, into * 0.14);
      const next = road.findIndex(([s]) => s > distance);
      const [a, b] = [road[next - 1], road[next]];
      if (into < mouthRun) return (first[1] * into) / mouthRun;
      if (!a || !b) return pit.fastLane;
      return a[1] + ((b[1] - a[1]) * (distance - a[0])) / (b[0] - a[0]);
    },
  };
}

function chicanesOf(track: string): [number, number][] {
  const { turns = [] } = JSON.parse(
    readFileSync(
      path.join(repoRoot, `content/tracks/${track}/track.json`),
      "utf8",
    ),
  ) as { turns?: { distance: number; side: string }[] };
  return turns.flatMap((turn, i): [number, number][] => {
    const next = turns[i + 1];
    return next &&
      next.side !== turn.side &&
      next.distance - turn.distance < chicaneGap
      ? [[turn.distance - chicaneLead, next.distance + chicaneTail]]
      : [];
  });
}

interface Point {
  x: number;
  z: number;
}

function exitRoad(options: PitOptions): (distance: number) => number | null {
  if (options.exitSpeed === undefined) return () => null;
  const plan = planOf(options);
  const track = JSON.parse(
    readFileSync(
      path.join(
        repoRoot,
        `content/tracks/${options.track ?? "hill-country"}/track.json`,
      ),
      "utf8",
    ),
  ) as {
    length: number;
    centerline: Point[];
    pitLane: { centerline: Point[] };
  };
  const { lateralOf } = centrelineFrame(track);
  const road = track.pitLane.centerline
    .map(({ x, z }) => lateralOf(x, z))
    .filter(({ s }) => aheadOn(plan, plan.wallEnd, s) < plan.length / 2);
  return (distance) =>
    aheadOn(plan, plan.wallEnd, distance) <
    aheadOn(plan, plan.wallEnd, plan.exit)
      ? (road.find(({ s }) => s >= distance)?.lateral ?? null)
      : null;
}

function approach(
  pit: PitLayout,
  mouth: PitMouth,
  armed: boolean,
  distance: number,
  look: number,
  slow: (distance: number) => number,
  leaving: (distance: number) => number | null,
): PitDrive {
  const entering =
    armed &&
    aheadOn(pit, mouth.from, distance + look) <
      aheadOn(pit, mouth.from, pit.wallEnd);
  return {
    lateral: entering
      ? (pit.side ?? 1) * mouth.lateral(distance + look)
      : ((armed ? leaving(distance + look) : null) ?? 0),
    lookahead: look,
    speed: slow(distance),
  };
}

function sample(m: RaceSystems) {
  const frame = new Float64Array(m.HEAPF64.buffer, m._sdFrame(), 88);
  const [time, cos, sin] = [frame[0], frame[1], frame[2]].map((v) => v ?? 0);
  const [x, y] = [frame[13], frame[14]].map((v) => v ?? 0);
  const [speed, distance, toMiddle] = [frame[45], frame[53], frame[54]].map(
    (v) => v ?? 0,
  );
  return {
    time: time ?? 0,
    heading: Math.atan2(sin ?? 0, cos ?? 1),
    x: x ?? 0,
    y: y ?? 0,
    speed: Math.abs(speed ?? 0),
    distance: distance ?? 0,
    toMiddle: toMiddle ?? 0,
  };
}

function record(
  pit: PitLayout,
  lap: Lap,
  control: PitControl,
  car: ReturnType<typeof sample>,
  lateral: number,
  fuel: number,
): void {
  if (control.phase === "service" && !lap.phases.has("service")) {
    lap.parkedAlong = aheadOn(pit, car.distance, pit.boxDistance);
    lap.parkedLateral = lateral;
    lap.parkedAt = car.distance;
    lap.parkedHeading = car.heading;
    lap.fuelBefore = fuel;
  }
  if (
    control.phase === "boxing" &&
    aheadOn(pit, car.distance, pit.boxDistance) < crewReach
  )
    lap.arrivalDrift = Math.max(
      lap.arrivalDrift,
      Math.abs(lateral - pit.boxLateral),
    );
  if (control.phase === "release")
    lap.launch.push({
      run: aheadOn(pit, lap.parkedAt, car.distance),
      offset: lap.parkedLateral - lateral,
      turn: Math.atan2(
        Math.sin(lap.parkedHeading - car.heading),
        Math.cos(lap.parkedHeading - car.heading),
      ),
    });
  if (besideLane.has(control.phase))
    lap.deepest = Math.max(lap.deepest, lateral - pit.boxLateral);
  lap.phases.add(control.phase);
  if (control.limit > 0 && control.phase === "lane")
    lap.fastestInLane = Math.max(lap.fastestInLane, car.speed * 3.6);
  lap.finished = lap.phases.has("release") && control.phase === "lane";
}

function service(m: RaceSystems, lap: Lap, control: PitControl): void {
  m._sdPitService(lap.startFuel, control.wingChange ? 1 : 0);
  m._sdStep(1);
  lap.stopTime = control.stopTime ?? 0;
}

interface StopRun {
  layout: PitLayout;
  mouth: PitMouth;
  m: StopCar;
  pit: PitStop;
  lap: Lap;
  point: (d: number, l: number) => number[];
  fuel: () => number;
  status: ReturnType<typeof statusReader>;
  armed: boolean;
  slow: (distance: number) => number;
  leaving: (distance: number) => number | null;
  downpour: PitOptions["downpour"];
}

function soak(run: StopRun, distance: number): void {
  if (!run.downpour || !run.armed || distance < run.downpour.from) return;
  const { water } = run.downpour;
  run.m._sdWeatherSet(1, water, water);
  run.downpour = undefined;
}

function stepStop(run: StopRun): void {
  const { m, pit, lap, layout: plan } = run;
  const car = sample(m);
  run.armed ||= car.distance > 1000 && car.distance < 5000;
  soak(run, car.distance);
  const toTurn = aheadOn(plan, car.distance, plan.boxDistance - 34);
  const control = pit.update(
    { ...car, grip: m._sdAiPlayerGrip() },
    car.time,
    run.armed && toTurn / Math.max(car.speed, 1) < 0.04,
  );
  m._sdInputSpeedLimit(control.limit);
  m._sdInputPitHold(control.hold ? 1 : 0);
  const target =
    control.drive ??
    approach(
      plan,
      run.mouth,
      run.armed,
      car.distance,
      Math.max(8, car.speed * 0.45),
      run.slow,
      run.leaving,
    );
  const reach = car.distance + target.lookahead;
  const command = steerCommand(
    car,
    run.point(reach, target.lateral - pit.shiftAt(reach)),
    target.speed,
  );
  m._sdInputAnalog(1, command.steer, command.throttle, command.brake);
  record(
    plan,
    lap,
    control,
    car,
    (plan.side ?? 1) * (car.toMiddle + pit.shiftAt(car.distance)),
    run.fuel(),
  );
  if (control.serviceNow) {
    service(m, lap, control);
    lap.fuelAfter = run.fuel();
    lap.wingAfter = run.status().part(0);
    lap.floorAfter = run.status().part(4);
  }
  m._sdStep(1);
}

function freshLap(startFuel: number): Lap {
  return {
    phases: new Set(),
    finished: false,
    parkedAlong: 99,
    parkedLateral: 0,
    parkedAt: 0,
    arrivalDrift: 0,
    deepest: 0,
    parkedHeading: 0,
    launch: [],
    fuelBefore: 0,
    fuelAfter: 0,
    startFuel,
    fastestInLane: 0,
    stopTime: 0,
    wingBefore: 0.6,
    wingAfter: 0,
    floorAfter: 0,
  };
}

function planOf(options: PitOptions): PitLayout {
  return layoutOf(options.track ?? "hill-country");
}

function mouthOf(options: PitOptions): PitMouth {
  return pitMouth(options.track ?? "hill-country");
}

const tailBehind = 1.56;
const noseAhead = 2.66;
const halfWidth = 1;
const frontCrewPassed = 4.8;
const nextJackMan = 9.3;
const nextCrew = 10.9;
const nextBox: [number, number] = [11, 17];

export function launchClearance(lap: Lap) {
  const corner = (s: Lap["launch"][number]) => ({
    along: s.run + noseAhead * Math.cos(s.turn) + halfWidth * Math.sin(s.turn),
    lane:
      s.offset + noseAhead * Math.sin(s.turn) - halfWidth * Math.cos(s.turn),
  });
  const cornerAt = (along: number) =>
    corner(
      lap.launch.find((s) => corner(s).along >= along) ??
        lap.launch.at(-1) ?? { run: 0, offset: 0, turn: 0 },
    ).lane;
  return {
    rearSwing: Math.max(
      ...lap.launch
        .filter((s) => s.run <= frontCrewPassed)
        .map((s) => s.offset - tailBehind * Math.sin(s.turn)),
    ),
    pastJackMan: cornerAt(nextJackMan),
    pastCrew: cornerAt(nextCrew),
    pastCar: Math.min(
      ...lap.launch
        .filter((s) => s.run >= nextBox[0] && s.run <= nextBox[1])
        .map((s) => s.offset - halfWidth / Math.cos(s.turn)),
    ),
  };
}

function slowFor(options: PitOptions): (distance: number) => number {
  const { chicaneSpeed: speed, exitSpeed, crawl } = options;
  if (exitSpeed !== undefined) {
    const { wallEnd, exit, length } = planOf(options);
    const [from, to] = [wallEnd - 20, exit + 20];
    return (distance) =>
      (((distance - from) % length) + length) % length < to - from
        ? exitSpeed
        : cruise;
  }
  if (crawl)
    return (distance) =>
      distance >= crawl.from && distance <= crawl.to ? crawl.speed : cruise;
  if (speed === undefined) return () => cruise;
  const spans = chicanesOf(options.track ?? "hill-country");
  return (distance) =>
    spans.some(([from, to]) => distance >= from && distance <= to)
      ? speed
      : cruise;
}

export function driveStop(car: RaceSystems, options: PitOptions = {}): Lap {
  const m = car as StopCar;
  const out = m._malloc(12);
  const hud = m._malloc(8 * 32);
  const point = (d: number, l: number) => {
    m._sdTrackLocal2Global(d, l, out);
    return Array.from(new Float32Array(m.HEAPF32.buffer, out, 3));
  };
  const fuel = () => {
    m._sdHudInfo(hud);
    return new Float64Array(m.HEAPF64.buffer, hud, 32)[0] ?? 0;
  };
  const plan = planOf(options);
  const pit = new PitStop(plan, false);
  pit.requestWing(options.replaceWing ?? false);
  m._sdInputSteerDirect(1);
  m._sdStep(options.settle ?? 1000);
  const lap = freshLap(fuel());
  m._sdCarDamageSet(0, lap.wingBefore);
  m._sdCarDamageSet(4, 0.5);
  const run: StopRun = {
    layout: plan,
    mouth: mouthOf(options),
    m,
    pit,
    lap,
    point,
    fuel,
    status: statusReader(m),
    armed: false,
    slow: slowFor(options),
    leaving: exitRoad(options),
    downpour: options.downpour,
  };
  const driveOn = options.driveOn ?? 0;
  const penalty = options.penalty ?? (() => noPenalty);
  let after = 0;
  for (let tick = 0; tick < 200000; tick++) {
    if (after > 0 || lap.finished) after++;
    if (after > driveOn) break;
    pit.setPenalty(penalty());
    stepStop(run);
  }
  return lap;
}
