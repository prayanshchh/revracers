import createSpeedDreams, {
  type SpeedDreamsModule,
} from "../../wasm/speed-dreams.js";
import type { EngineFile } from "./circuits.ts";
import {
  type EngineLaunch,
  launchEngine,
} from "../../../api/src/engine-start.ts";
import { inputSlot, steerKind } from "../../../api/src/race-inputs.ts";
import { EngineSeat } from "./engine-seat.ts";
import type { EnergyInfo } from "./energy.ts";
import type { CarStatus } from "./mfd.ts";
import type { TyreInfo } from "./tyres.ts";
import type { WeatherInfo } from "./weather.ts";
import type { SetupSource } from "./settings.ts";
import type { CarAudio } from "./sound/sound-state.ts";
import type { TrackLocal } from "./sky.ts";
import {
  carFields,
  messageFields,
  parseCar,
  parseMessages,
  type StewardCar,
  type StewardMessage,
} from "./stewards.ts";

export { carField, carStride, carWheel, frameIndex } from "./frame-layout.ts";
import {
  carStride,
  dustStride,
  gravelStride,
  frameIndex,
  pitStateSize,
  tyreField,
} from "./frame-layout.ts";
import type { Pass } from "./highlights.ts";
import {
  type FieldSectors,
  fieldSectorsSize,
  parseFieldSectors,
  traceSlots,
} from "./field-timing.ts";

const telemetrySize = 40;
const damageParts = 11;
const tyreValues = 4 * tyreField.stride;
const lineFields = 6;
const barrierValues = 8;
const weatherFields = 13;
const telemetryWheels = 8;
const kerbStride = 4;
const wakeFields = 8;
const fullWakeDrag = 0.25;
export interface WheelGrip {
  slip: number;
  load: number;
}

export interface HudInfo {
  fuel: number;
  tank: number;
  damage: number;
  maxDamage: number;
  state: number;
  totalLaps: number;
  tyreTemp: number[];
  tyreOptimal: number[];
  tyreCondition: number[];
  tyreTread: number[];
}

export interface RaceControlInfo {
  state: number;
  safetyCarShown: boolean;
  signalTime: number;
  countdown: number;
  delta: number;
  redSectors: number;
  suspendedLeft: number;
  lineups: number;
  safetyCarLights: boolean;
  vscEndingLeft: number;
  restarts: number;
  caught: boolean;
}

export const sessionPhase = {
  running: 0,
  flag: 1,
  complete: 2,
  done: 3,
} as const;

export interface SessionInfo {
  kind: number;
  phase: number;
  segment: number;
  toRun: number;
  totalLaps: number;
  startDelay: number;
  chequered: boolean;
  leaderLaps: number;
  invalidLap: boolean;
  offTracks: number;
  playerRun: number;
  onTrack: number;
  changedCompound: boolean;
}

export interface CarTiming {
  index: number;
  position: number;
  status: number;
  laps: number;
  best: number;
  last: number;
  gapLeader: number;
  gapAhead: number;
  lapsDown: number;
  compound: number;
  tyreAge: number;
  pits: number;
  segmentBest: number;
  finished: boolean;
  retired: boolean;
  disqualified: boolean;
  finishTime: number;
  eliminated: boolean;
  contacts: number;
  progress: number;
  overtake: boolean;
  inPit: boolean;
  segments: number[];
}

const timingStride = 20;
const sessionFields = 13;
const messageBatch = 32;
const passBatch = 32;
const passFields = 5;
const raceControlFields = 16;
const marshalSectors = 24;

export async function loadSpeedDreams(): Promise<SpeedDreamsModule> {
  return createSpeedDreams({
    print: () => undefined,
    printErr: () => undefined,
  });
}

const engineData = "/sd/data/";

export async function installTrack(
  module: SpeedDreamsModule,
  files: EngineFile[],
): Promise<void> {
  const loaded = await Promise.all(
    files.map(async (file) => {
      const response = await fetch(file.url);
      if (!response.ok) throw new Error(`failed to load ${file.url}`);
      const data =
        file.compression && response.body
          ? new Response(
              response.body.pipeThrough(
                new DecompressionStream(file.compression),
              ),
            )
          : response;
      return {
        path: file.path,
        bytes: new Uint8Array(await data.arrayBuffer()),
      };
    }),
  );
  for (const { path, bytes } of loaded) {
    const target = `${engineData}${path}`;
    module.FS.mkdirTree(target.slice(0, target.lastIndexOf("/")));
    module.FS.writeFile(target, bytes);
  }
}

export function prepareTrack(
  module: SpeedDreamsModule,
  category: string,
  track: string,
): void {
  module.cwrap("sdPrepareTrack", null, ["string", "string"])(category, track);
}

export function setupSource(module: SpeedDreamsModule): SetupSource {
  const limits = module.cwrap("sdCarLimits", "number", [
    "string",
    "string",
    "string",
    "string",
    "number",
  ]);
  return {
    fs: module.FS,
    limits: (car, path, key, unit) => {
      const pointer = module._malloc(24);
      const found = limits(car, path, key, unit, pointer) !== 0;
      const [value = 0, min = 0, max = 0] = Array.from(
        new Float64Array(module.HEAPF64.buffer, pointer, 3),
      );
      module._free(pointer);
      return found ? { value, min, max } : null;
    },
  };
}

type Scratch =
  | "cars"
  | "timing"
  | "session"
  | "qualifying"
  | "damage"
  | "pits"
  | "tyres"
  | "barrier"
  | "passes"
  | "sectors"
  | "dust";

function scratchSizes(cars: number): Record<Scratch, number> {
  return {
    cars: cars * carStride,
    timing: cars * timingStride,
    session: sessionFields,
    qualifying: 3,
    damage: cars * damageParts,
    pits: cars * pitStateSize,
    tyres: cars * tyreValues,
    barrier: barrierValues,
    passes: passBatch * passFields,
    sectors: fieldSectorsSize(cars),
    dust: cars * dustStride,
  };
}

export class Engine {
  private postMemory = 0;
  private postRoom = 0;
  private posted = false;
  private readonly scratch = new Map<Scratch, number>();
  private readonly sizes: Record<Scratch, number>;
  private seat: EngineSeat | null = null;
  private dustView: Float64Array | null = null;
  private stepper: ((now: number) => void) | null = null;

  private constructor(
    private readonly module: SpeedDreamsModule,
    readonly carCount: number,
  ) {
    this.sizes = scratchSizes(carCount);
  }

  private memory(name: Scratch): number {
    let pointer = this.scratch.get(name);
    if (pointer === undefined) {
      pointer = this.module._malloc(this.sizes[name] * 8);
      this.scratch.set(name, pointer);
    }
    return pointer;
  }

  private view(name: Scratch, count = this.sizes[name]): Float64Array {
    return new Float64Array(
      this.module.HEAPF64.buffer,
      this.memory(name),
      count,
    );
  }

  share(index: number, rewindable = true): EngineSeat {
    for (const name of Object.keys(this.sizes) as Scratch[]) this.memory(name);
    this.seat = new EngineSeat(this.module, index, rewindable);
    return this.seat;
  }

  stepWith(stepper: (now: number) => void): void {
    this.stepper = stepper;
  }

  private local(index: number): number {
    return this.seat ? this.seat.local(index) : index;
  }

  private swapped<T extends Float64Array>(values: T, stride: number): T {
    return this.seat ? this.seat.swap(values, stride) : values;
  }

  static start(module: SpeedDreamsModule, launch: EngineLaunch): Engine {
    launchEngine(module, launch);
    return new Engine(
      module,
      launch.session ? launch.session.field.entrants.length : 1,
    );
  }

  cars(): Float64Array {
    this.module._sdCars(this.memory("cars"));
    return this.swapped(this.view("cars"), carStride);
  }

  session(): SessionInfo {
    this.module._sdSessionInfo(this.memory("session"));
    const v = this.view("session");
    const at = (i: number) => v[i] ?? 0;
    return {
      kind: at(0),
      phase: at(1),
      segment: at(2),
      toRun: at(3),
      totalLaps: at(4),
      startDelay: at(5),
      chequered: at(6) !== 0,
      leaderLaps: at(7),
      invalidLap: at(8) !== 0,
      offTracks: at(9),
      playerRun: at(10),
      onTrack: at(11),
      changedCompound: at(12) !== 0,
    };
  }

  timing(): CarTiming[] {
    this.module._sdTiming(this.memory("timing"));
    const v = this.view("timing").slice();
    const rows = Array.from({ length: this.carCount }, (_, index) => {
      const at = (k: number) => v[index * timingStride + k] ?? 0;
      this.module._sdQualifyingTimes(index, this.memory("qualifying"));
      const q = this.view("qualifying");
      return {
        index: this.local(index),
        position: at(0),
        status: at(1),
        laps: at(2),
        best: at(3),
        last: at(4),
        gapLeader: at(5),
        gapAhead: at(6),
        lapsDown: at(7),
        compound: at(8),
        tyreAge: at(9),
        pits: at(10),
        segmentBest: at(11),
        finished: at(12) === 1,
        retired: at(12) === 2 || at(12) === 3,
        disqualified: at(12) === 3,
        finishTime: at(13),
        eliminated: at(14) !== 0,
        contacts: at(15),
        progress: at(16),
        overtake: at(17) !== 0,
        inPit: at(18) !== 0,
        segments: [q[0] ?? 0, q[1] ?? 0, q[2] ?? 0],
      };
    });
    return this.seat ? this.seat.order(rows) : rows;
  }

  stewardMessages(after: number): StewardMessage[] {
    const pointer = this.module._malloc(messageBatch * messageFields * 8);
    const found: StewardMessage[] = [];
    let last = after;
    for (;;) {
      const count = this.module._sdStewardsMessages(
        pointer,
        messageBatch,
        last,
      );
      const batch = parseMessages(
        new Float64Array(
          this.module.HEAPF64.buffer,
          pointer,
          count * messageFields,
        ).slice(),
      ).map((message) => ({
        ...message,
        car: this.local(message.car),
        other: message.other < 0 ? message.other : this.local(message.other),
      }));
      found.push(...batch);
      last = batch.at(-1)?.id ?? last;
      if (count < messageBatch) break;
    }
    this.module._free(pointer);
    return found;
  }

  raceControl(): RaceControlInfo {
    const v = this.doubles(raceControlFields, (p) => {
      this.module._sdRaceControlInfo(p);
    });
    const at = (i: number) => v[i] ?? 0;
    return {
      state: at(0),
      safetyCarShown: at(1) !== 0,
      signalTime: at(4),
      countdown: at(5),
      delta: at(6),
      redSectors: at(7),
      suspendedLeft: at(9),
      lineups: at(10),
      safetyCarLights: at(11) !== 0,
      vscEndingLeft: at(12),
      restarts: at(14),
      caught: at(15) !== 0,
    };
  }

  safetyCarPose(): number[] | null {
    const pointer = this.module._malloc(16 * 8);
    const shown = this.module._sdSafetyCarPose(pointer) !== 0;
    const pose = Array.from(
      new Float64Array(this.module.HEAPF64.buffer, pointer, 16),
    );
    this.module._free(pointer);
    return shown ? pose : null;
  }

  stewardCar(index: number): StewardCar {
    return parseCar(
      this.doubles(carFields, (p) => {
        this.module._sdStewardsCar(this.local(index), p);
      }),
    );
  }

  stewardFlags(): number[] {
    return this.doubles(marshalSectors, (p) => {
      this.module._sdStewardsFlags(p, marshalSectors);
    });
  }

  grid(): number[] {
    const pointer = this.module._malloc(this.carCount * 4);
    const count = this.module._sdSessionGrid(pointer);
    const order = Array.from(
      new Int32Array(this.module.HEAPF64.buffer, pointer, count),
      (index) => this.local(index),
    );
    this.module._free(pointer);
    return order;
  }

  pitLaneClear(): boolean {
    return this.module._sdAiPlayerLaneClear() !== 0;
  }

  pitBoxTaken(): boolean {
    return this.module._sdAiPlayerBoxTaken() !== 0;
  }

  pitSideBlocked(): boolean {
    return this.module._sdAiPlayerSideBlocked() !== 0;
  }

  pitGrip(): number {
    return this.module._sdAiPlayerGrip();
  }

  playerPit(phase: number, serviceLeft: number): void {
    if (this.seat) return;
    this.module._sdAiPlayerPit(phase, serviceLeft);
  }

  advanceSession(): number {
    if (this.seat) return 0;
    return this.module._sdSessionAdvance();
  }

  simulateSession(): void {
    if (this.seat) return;
    this.module._sdSessionSimulate();
  }

  queuePlayerRun(): boolean {
    if (this.seat) return false;
    return this.module._sdSessionPlayerRun() !== 0;
  }

  timeScale(scale: number): void {
    if (this.seat) return;
    this.module._sdTimeScale(scale);
  }

  slowPlayer(speed: number): void {
    if (this.seat) return;
    this.module._sdPlayerSlowTo(speed);
  }

  setPitCompound(compound: number): void {
    if (this.seat) {
      this.seat.compound = compound;
      return;
    }
    this.module._sdSessionPitCompound(compound);
  }

  autopilot(on: boolean): void {
    if (this.seat) return;
    this.module._sdFieldAutopilot(on ? 1 : 0);
  }

  playerBox(): number {
    return this.module._sdFieldPlayerBox();
  }

  speedLimit(metresPerSecond: number): void {
    if (this.seat) {
      this.seat.set(inputSlot.speedLimit, metresPerSecond);
      return;
    }
    this.module._sdInputSpeedLimit(metresPerSecond);
  }

  pitHold(on: boolean): void {
    if (this.seat) {
      this.seat.set(inputSlot.pitHold, on ? 1 : 0);
      return;
    }
    this.module._sdInputPitHold(on ? 1 : 0);
  }

  pitService(fuel: number, frontWing: boolean): void {
    if (this.seat) {
      this.seat.serve?.(fuel, frontWing, this.seat.compound);
      return;
    }
    this.module._sdPitService(fuel, frontWing ? 1 : 0);
  }

  viewKey(code: number, ctrl: boolean): boolean {
    return this.module._sdViewKey(code, ctrl ? 1 : 0) !== 0;
  }

  viewResize(width: number, height: number): void {
    this.module._sdViewResize(Math.round(width), Math.round(height));
  }

  analog(
    input: {
      steer: number;
      throttle: number;
      brake: number;
      stick?: number;
    } | null,
    direct = false,
  ): void {
    if (this.seat) {
      this.seat.analog(input, direct);
      return;
    }
    this.module._sdInputSteerDirect(direct ? 1 : 0);
    this.module._sdInputStick(input?.stick ?? steerKind.tilt);
    if (input)
      this.module._sdInputAnalog(1, input.steer, input.throttle, input.brake);
    else this.module._sdInputAnalog(0, 0, 0, 0);
  }

  key(code: number, down: boolean): void {
    if (this.seat) {
      this.seat.key(code, down);
      return;
    }
    this.module._sdKey(code, down ? 1 : 0);
  }

  fieldPits(): Float64Array {
    this.module._sdFieldPits(this.memory("pits"));
    return this.swapped(this.view("pits"), pitStateSize);
  }

  obstacles(circles: ArrayLike<number>): void {
    if (this.seat) return;
    const count = Math.floor(circles.length / 3);
    if (count > this.postRoom) {
      if (this.postMemory) this.module._free(this.postMemory);
      this.postRoom = count + 32;
      this.postMemory = this.module._malloc(this.postRoom * 24);
    }
    if (count > 0)
      new Float64Array(
        this.module.HEAPF64.buffer,
        this.postMemory,
        count * 3,
      ).set(circles);
    if (count > 0 || this.posted)
      this.module._sdObstacles(this.postMemory, count);
    this.posted = count > 0;
  }

  teamBox(garage: number): number {
    return this.module._sdPitTeamBox(garage);
  }

  carsDamage(): Float64Array {
    const count = this.module._sdCarsDamage(this.memory("damage"));
    return this.swapped(
      this.view("damage", this.carCount * count).slice(),
      count,
    );
  }

  carsTyres(): Float64Array {
    const count = this.module._sdCarsTyres(this.memory("tyres"));
    return this.swapped(
      this.view("tyres", count * tyreValues).slice(),
      tyreValues,
    );
  }

  passes(from: number): { total: number; list: Pass[] } {
    const total = this.module._sdSessionPasses(
      this.memory("passes"),
      passBatch,
      from,
    );
    const count = Math.max(0, Math.min(passBatch, total - from));
    const v = this.view("passes", count * passFields);
    const list = Array.from({ length: count }, (_, k): Pass => {
      const at = (i: number) => v[k * passFields + i] ?? 0;
      return {
        time: at(0),
        passer: this.local(at(1)),
        passed: this.local(at(2)),
        position: at(3),
        lap: at(4),
      };
    });
    return { total, list };
  }

  fieldSectors(): FieldSectors {
    this.module._sdFieldSectors(this.memory("sectors"));
    const sectors = parseFieldSectors(this.view("sectors"), this.carCount);
    if (!this.seat) return sectors;
    return {
      ...sectors,
      cars: this.seat.order(sectors.cars),
      sessionHolders: sectors.sessionHolders.map((car) => this.local(car)),
      fastestCar: this.local(sectors.fastestCar),
    };
  }

  bestTrace(): { car: number; trace: number[] } {
    let car = -1;
    const trace = this.doubles(traceSlots, (p) => {
      car = this.module._sdSessionBestTrace(p);
    });
    return { car: car < 0 ? car : this.local(car), trace };
  }

  startTyres(compound: number): boolean {
    return this.module._sdSessionStartTyres(compound) !== 0;
  }

  heap(): Uint8Array {
    return new Uint8Array(this.module.HEAPF64.buffer);
  }

  resync(now: number): void {
    this.resume(now);
    if (!this.seat) this.module._sdInputRelease();
  }

  resume(now: number): void {
    this.module._sdResync(now);
  }

  update(now: number): Float64Array {
    if (this.stepper) {
      this.stepper(now);
      return this.frame();
    }
    this.seat?.flush();
    const steps = this.module._sdUpdate(now);
    this.seat?.advance(steps);
    return this.frame();
  }

  frame(): Float64Array {
    return new Float64Array(
      this.module.HEAPF64.buffer,
      this.module._sdFrame(),
      frameIndex.size,
    );
  }

  private doubles(count: number, fill: (pointer: number) => void): number[] {
    const pointer = this.module._malloc(count * 8);
    fill(pointer);
    const values = Array.from(
      new Float64Array(this.module.HEAPF64.buffer, pointer, count),
    );
    this.module._free(pointer);
    return values;
  }

  trackLocal(): TrackLocal {
    const v = this.doubles(10, (p) => {
      this.module._sdTrackInfo(p);
    });
    const at = (i: number) => v[i] ?? 0;
    return {
      timeOfDay: at(0),
      sunAscension: at(1),
      rain: at(2),
      visibility: at(3),
      worldX: at(7) - at(4) + 1,
      worldY: at(8) - at(5) + 1,
      worldZ: at(9) - at(6) + 1,
    };
  }

  weather(): WeatherInfo {
    const v = this.doubles(weatherFields, (p) => {
      this.module._sdWeatherInfo(p);
    });
    const at = (i: number) => v[i] ?? 0;
    return {
      rain: at(0),
      lineWater: at(1),
      offWater: at(2),
      carWater: at(3),
      clock: at(4),
      slickLimit: at(5),
      interLimit: at(6),
      forecast: v.slice(7, weatherFields),
    };
  }

  wheelGrip(): WheelGrip[] {
    const v = this.doubles(telemetrySize, (p) => {
      this.module._sdTelemetry(p);
    });
    return [0, 1, 2, 3].map((i) => {
      const at = (k: number) => v[telemetryWheels + i * 6 + k] ?? 0;
      return { slip: Math.hypot(at(0), at(1)), load: at(4) };
    });
  }

  carAudio(frame: Float64Array): CarAudio {
    const v = this.doubles(22, (p) => {
      this.module._sdAudio(p);
    });
    const at = (i: number) => v[i] ?? 0;
    return {
      rpm: frame[frameIndex.rpm] ?? 0,
      redline: frame[frameIndex.rpmRedLine] ?? 1,
      throttle: frame[frameIndex.accel] ?? 0,
      brake: frame[frameIndex.brake] ?? 0,
      gear: frame[frameIndex.gear] ?? 0,
      damage: frame[frameIndex.dammage] ?? 0,
      rain: 0,
      water: 0,
      wake: this.wake(),
      speed: at(20),
      wheels: [0, 1, 2, 3].map((i) => ({
        skid: at(i * 5),
        spin: at(i * 5 + 1),
        radius: at(i * 5 + 2),
        surface: at(i * 5 + 3),
        load: at(i * 5 + 4),
      })),
    };
  }

  private wake(): number {
    const [drag = 1] = this.doubles(wakeFields, (p) => {
      this.module._sdWakeInfo(this.local(0), p);
    });
    return Math.max(0, Math.min(1, (1 - drag) / fullWakeDrag));
  }

  hudInfo(): HudInfo {
    const v = this.doubles(22, (p) => {
      this.module._sdHudInfo(p);
    });
    const at = (i: number) => v[i] ?? 0;
    const wheels = (o: number) => [0, 1, 2, 3].map((i) => at(o + i));
    return {
      fuel: at(0),
      tank: at(1),
      damage: at(2),
      maxDamage: at(3),
      state: at(4),
      totalLaps: at(5),
      tyreTemp: wheels(6),
      tyreOptimal: wheels(10),
      tyreCondition: wheels(14),
      tyreTread: wheels(18),
    };
  }

  carsDust(): Float64Array {
    const pointer = this.memory("dust");
    this.module._sdCarsDust(pointer, this.carCount);
    const buffer = this.module.HEAPF64.buffer;
    if (this.dustView?.buffer !== buffer)
      this.dustView = new Float64Array(buffer, pointer, this.sizes.dust);
    return this.swapped(this.dustView, dustStride);
  }

  carsGravel(limit: number): Float64Array {
    const pointer = this.module._malloc(limit * gravelStride * 8);
    const count = this.module._sdCarsGravel(pointer, limit);
    const values = new Float64Array(
      this.module.HEAPF64.buffer,
      pointer,
      count * gravelStride,
    ).slice();
    this.module._free(pointer);
    return this.swapped(values, gravelStride);
  }

  carsKerb(limit: number): Float64Array {
    const pointer = this.module._malloc(limit * kerbStride * 8);
    const count = this.module._sdCarsKerb(pointer, limit);
    const values = new Float64Array(
      this.module.HEAPF64.buffer,
      pointer,
      count * kerbStride,
    ).slice();
    this.module._free(pointer);
    return this.swapped(values, kerbStride);
  }

  tyreInfo(): TyreInfo {
    const v = this.doubles(64, (p) => {
      this.module._sdTyresInfo(p);
    });
    const at = (i: number) => v[i] ?? 0;
    return {
      compound: at(0),
      age: at(1),
      low: at(2),
      high: at(3),
      wheels: [0, 1, 2, 3].map((i) => {
        const o = 4 + i * 15;
        return {
          surface: at(o),
          carcass: at(o + 1),
          pressure: at(o + 2),
          wear: at(o + 3),
          lock: at(o + 4),
          spin: at(o + 5),
          grip: at(o + 6),
          flat: at(o + 7),
          leak: at(o + 8),
          cut: at(o + 9),
          dirt: at(o + 10),
          gravel: at(o + 11),
          flatAt: at(o + 12),
          shred: at(o + 13),
          water: at(o + 14),
        };
      }),
    };
  }

  carStatus(): CarStatus {
    const v = this.doubles(19, (p) => {
      this.module._sdCarStatus(p);
    });
    const at = (i: number) => v[i] ?? 0;
    return {
      engineTemp: at(0),
      damage: {
        wingLeft: at(1),
        wingRight: at(2),
        sidepodLeft: at(3),
        sidepodRight: at(4),
        floor: at(5),
        diffuser: at(6),
        rearWing: at(7),
        suspension: [0, 1, 2, 3].map((i) => at(8 + i)),
      },
      brakes: [0, 1, 2, 3].map((i) => at(12 + i)),
      retired: at(16),
      stopped: at(17) !== 0,
    };
  }

  energyInfo(): EnergyInfo {
    const v = this.doubles(21, (p) => {
      this.module._sdEnergyInfo(p);
    });
    const at = (i: number) => v[i] ?? 0;
    return {
      battery: at(0),
      capacity: at(1),
      harvested: at(2),
      harvestLimit: at(3),
      deployed: at(4),
      motorPower: at(5),
      icePower: at(6),
      mode: at(7),
      fuelMix: at(8),
      overtakeActive: at(9) !== 0,
      overtakeArmed: at(10) !== 0,
      lastLapFuel: at(11),
      brakeBias: at(14),
      straightMode: at(16),
      differential: at(17),
      straightArmed: at(18) !== 0,
      straightEnabled: at(19) !== 0,
    };
  }

  setErsMode(mode: number): void {
    if (this.seat) this.seat.set(inputSlot.energyMode, mode);
    else this.module._sdEnergyMode(mode);
  }

  setFuelMix(mix: number): void {
    if (this.seat) this.seat.set(inputSlot.fuelMix, mix);
    else this.module._sdEnergyFuelMix(mix);
  }

  armOvertake(): void {
    if (this.seat) this.seat.set(inputSlot.overtake, 1);
    else this.module._sdEnergyOvertake(1);
  }

  setDifferential(percent: number): void {
    if (this.seat) this.seat.set(inputSlot.differential, percent);
    else this.module._sdEnergyDifferential(percent);
  }

  armStraight(): void {
    if (!this.seat) {
      this.module._sdEnergyStraight(0, 1);
      return;
    }
    this.seat.set(inputSlot.straightAssist, 0);
    this.seat.set(inputSlot.straightArmed, 1);
  }

  setBrakeBias(share: number): void {
    if (this.seat) this.seat.set(inputSlot.brakeBias, share);
    else this.module._sdEnergyBrakeBias(share);
  }

  racingLine(): { line: number; speed: number; pit: number }[] {
    const out = this.module._malloc(lineFields * 8);
    const points = Array.from(
      { length: this.module._sdAiLineCount() },
      (_, k) => {
        this.module._sdAiLine(k, out);
        const v = new Float64Array(this.module.HEAPF64.buffer, out, lineFields);
        return { line: v[0] ?? 0, speed: v[4] ?? 0, pit: v[5] ?? 0 };
      },
    );
    this.module._free(out);
    return points;
  }

  trackLength(): number {
    return this.module._sdTrackLength();
  }

  sectorBoundaries(): number[] {
    const pointer = this.module._malloc(16 * 8);
    const count = this.module._sdTrackSectors(pointer, 16);
    const values = Array.from(
      new Float64Array(this.module.HEAPF64.buffer, pointer, count),
    );
    this.module._free(pointer);
    const length = this.trackLength();
    return values.filter((d) => d > 0 && d < length).sort((a, b) => a - b);
  }

  groundHeight(x: number, y: number): number {
    return this.module._sdGroundHeight(x, y);
  }

  barriers(x: number, y: number): Float64Array {
    this.module._sdTrackBarrier(x, y, this.memory("barrier"));
    return this.view("barrier");
  }

  trackPoint(toStart: number, toMiddle: number): [number, number, number] {
    const out = this.module._malloc(12);
    this.module._sdTrackLocal2Global(toStart, toMiddle, out);
    const point = new Float32Array(this.module.HEAPF32.buffer, out, 3);
    const result: [number, number, number] = [
      point[0] ?? 0,
      point[1] ?? 0,
      point[2] ?? 0,
    ];
    this.module._free(out);
    return result;
  }
}
