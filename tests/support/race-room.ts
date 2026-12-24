import { readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { Entrant } from "../../apps/api/src/lobby.ts";
import type { RaceSettings } from "../../apps/api/src/lobby-settings.ts";
import {
  InputLog,
  inputSize,
  inputSlot,
} from "../../apps/api/src/race-inputs.ts";
import { planRace, type RacePlan } from "../../apps/api/src/race-plan.ts";
import {
  LapReader,
  type LapResult,
  type RaceFiles,
  raceFilesFor,
  type ReplayModule,
  type RunSetup,
  runState,
  startRun,
} from "../../apps/api/src/race-replay.ts";
import { nodeRaceModule } from "../../apps/api/src/race-rooms.ts";
import { LinePilot } from "../../apps/client/src/game/line-pilot.ts";
import { PitStop, steerCommand } from "../../apps/client/src/game/pitstop.ts";
import { teams } from "../../apps/client/src/game/weekend.ts";
import { layoutOf } from "./pit-drive.ts";
import { repoRoot } from "./repo.ts";
import { wasm } from "./speed-dreams.ts";

export interface BotModule extends ReplayModule {
  HEAPF32: Float32Array;
  _sdFrame(): number;
  _sdTrackLocal2Global(toStart: number, toMiddle: number, out: number): number;
  _sdAiLine(sample: number, out: number): void;
  _sdAiLineCount(): number;
  _sdFieldPlayerBox(): number;
}

export const circuits = [
  "hill-country",
  "neon-boulevard",
  "dune-bay",
  "pearl-oasis",
  "monza",
];

export function raceSettings(track: string): RaceSettings {
  return {
    track: track as RaceSettings["track"],
    compound: "medium",
    tyreWear: "real",
    startType: "standing",
    timeOfDay: "afternoon",
    clouds: "scarce clouds",
    rain: "none",
    season: "now",
    laps: 10,
    weatherSeed: 7,
    buildUp: false,
  };
}

const firstTeams = ["meridian", "velza", "halden", "corvus"];
const teamSeats = [
  ...firstTeams,
  ...teams.map((team) => team.car).filter((car) => !firstTeams.includes(car)),
];

export function lobbyDrivers(count: number): Entrant[] {
  return Array.from({ length: count }, (_, k) => ({
    id: `driver-${String(k)}`,
    firstName: `Racer${String(k)}`,
    lastName: `Number${String(k)}`,
    nationality: "GB",
    number: 10 + k,
    team: teamSeats[k % teamSeats.length] ?? "velza",
  }));
}

export function planFor(track: string, humans = 2): RacePlan {
  return planRace(
    raceSettings(track),
    lobbyDrivers(humans),
    4242,
    new Date("2026-11-15T20:00:00Z"),
  );
}

export function trackFiles(track: string): [string, Uint8Array][] {
  const root = `/sd/data/tracks/circuit/${track}`;
  return [
    [
      `${root}/${track}.xml`,
      readFileSync(path.join(repoRoot, `content/tracks/${track}/${track}.xml`)),
    ],
    [
      `${root}/ai.dat`,
      readFileSync(path.join(repoRoot, `apps/client/wasm/${track}-ai.txt`)),
    ],
  ];
}

export async function clientEngine(): Promise<BotModule> {
  const loaded = (await import(pathToFileURL(wasm).href)) as {
    default: (options: object) => Promise<BotModule>;
  };
  return loaded.default({ print: () => undefined, printErr: () => undefined });
}

const serverBuild = path.join(repoRoot, "apps/api/wasm");

export function serverFiles(track: string): [string, string][] {
  const listing = path.join(serverBuild, "race-files.json");
  return raceFilesFor(
    JSON.parse(readFileSync(listing, "utf8")) as RaceFiles,
    track,
  );
}

export async function serverEngine(): Promise<BotModule> {
  return (await nodeRaceModule(serverBuild)) as BotModule;
}

export interface BotRun {
  log: InputLog;
  lap: LapResult;
}

const frameSteps = 8;
const distanceIndex = 53;
const toMiddleIndex = 54;
const speedIndex = 45;
const posMat = 1;
const lineFields = 6;
const runLimit = 300_000;

function linePoints(m: BotModule) {
  const out = m._malloc(lineFields * 8);
  const count = m._sdAiLineCount();
  return Array.from({ length: count }, (_, k) => {
    m._sdAiLine(k, out);
    const v = new Float64Array(m.HEAPF64.buffer, out, lineFields);
    return { line: v[0] ?? 0, speed: v[4] ?? 0, pit: v[5] ?? 0 };
  });
}

function carState(m: BotModule) {
  const f = new Float64Array(m.HEAPF64.buffer, m._sdFrame(), 88);
  return {
    distance: f[distanceIndex] ?? 0,
    toMiddle: f[toMiddleIndex] ?? 0,
    speed: Math.abs(f[speedIndex] ?? 0),
    x: f[posMat + 12] ?? 0,
    y: f[posMat + 13] ?? 0,
    heading: Math.atan2(f[posMat + 1] ?? 0, f[posMat] ?? 1),
  };
}

export function botDriver(
  m: BotModule,
  track: string,
  pace: number,
  fromGarage = true,
) {
  const layout = { ...layoutOf(track), boxDistance: m._sdFieldPlayerBox() };
  const pit = new PitStop(layout, !fromGarage, () => 0.5);
  if (fromGarage) {
    pit.startInGarage();
    pit.goToTrack();
  }
  const pilot = new LinePilot(linePoints(m), layout, pace);
  const out = m._malloc(12);
  const point = (d: number, l: number) => {
    m._sdTrackLocal2Global(d, l, out);
    return Array.from(new Float32Array(m.HEAPF32.buffer, out, 3));
  };
  return (log: InputLog, step: number) => {
    const car = carState(m);
    const control = pit.update(car, step * 0.002, false);
    const drive =
      control.drive ?? pilot.drive(car.distance, car.speed, control.limit);
    const ahead = car.distance + drive.lookahead;
    const shift = control.drive ? pit.shiftAt(ahead) : 0;
    const command = steerCommand(
      car,
      point(ahead, drive.lateral - shift),
      drive.speed,
    );
    log.set(inputSlot.analog, 1);
    log.set(inputSlot.steer, command.steer);
    log.set(inputSlot.throttle, command.throttle);
    log.set(inputSlot.brake, command.brake);
    log.set(inputSlot.steerDirect, 1);
    log.set(inputSlot.speedLimit, control.limit);
    log.set(inputSlot.pitHold, control.hold ? 1 : 0);
    return control;
  };
}

export function raceBot(m: BotModule, track: string, pace: number) {
  const layout = { ...layoutOf(track), boxDistance: m._sdFieldPlayerBox() };
  const pilot = new LinePilot(linePoints(m), layout, pace, false);
  const out = m._malloc(12);
  const point = (d: number, l: number) => {
    m._sdTrackLocal2Global(d, l, out);
    return Array.from(new Float32Array(m.HEAPF32.buffer, out, 3));
  };
  return (log: InputLog) => {
    const car = carState(m);
    const raceTime = new Float64Array(m.HEAPF64.buffer, m._sdFrame(), 1)[0];
    const drive = pilot.drive(car.distance, car.speed, 0);
    const command = steerCommand(
      car,
      point(car.distance + drive.lookahead, drive.lateral),
      drive.speed,
    );
    const waiting = (raceTime ?? 0) < 0;
    log.set(inputSlot.analog, 1);
    log.set(inputSlot.steer, waiting ? 0 : command.steer);
    log.set(inputSlot.throttle, waiting ? 0 : command.throttle);
    log.set(inputSlot.brake, waiting ? 1 : command.brake);
    log.set(inputSlot.steerDirect, 1);
  };
}

export function botRun(
  m: BotModule,
  setup: RunSetup,
  track: string,
  pace = 0.8,
  stop?: (log: InputLog) => boolean,
): BotRun {
  startRun(m, setup);
  const reader = new LapReader(m);
  const drive = botDriver(m, track, pace);
  const log = new InputLog();
  const input = m._malloc(inputSize * 8);
  for (let k = 0; k < runLimit / frameSteps; k++) {
    drive(log, k * frameSteps);
    const values = log.take();
    if (values) {
      new Float64Array(m.HEAPF64.buffer, input, inputSize).set(values);
      m._sdCarInput(setup.index, input);
    }
    m._sdStep(frameSteps);
    log.advance(frameSteps);
    if (stop?.(log) || reader.run() === runState.done) break;
  }
  return { log, lap: reader.lap(setup.index, log.tick) };
}
