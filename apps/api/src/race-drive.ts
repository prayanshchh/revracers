import {
  carFields,
  parseCar,
  penaltyBadge,
} from "../../client/src/game/stewards.ts";
import { launchEngine } from "./engine-start.ts";
import {
  entrySize,
  type InputEntry,
  inputSize,
  wellFormed,
} from "./race-inputs.ts";
import { type Launch, type RacePlan, writeQuickRace } from "./race-plan.ts";
import type { Driving, ReplayModule } from "./race-replay.ts";

export interface SeatModule {
  _sdAiFuel(index: number, litres: number): void;
  _sdSessionShared(on: number): void;
}

export function seatHumans(module: SeatModule, plan: RacePlan): void {
  for (const human of plan.humans)
    module._sdAiFuel(human.index, plan.race.fuel);
  module._sdSessionShared(1);
}

export interface DriveModule extends ReplayModule, SeatModule {
  _free(pointer: number): void;
  _sdCarsNet(out: number): number;
  _sdCarPhysicsHash(index: number, out: number): void;
  _sdCarStateSize(index: number): number;
  _sdCarStateRead(index: number, out: number): number;
  _sdCarPitService(
    index: number,
    fuel: number,
    frontWing: number,
    compound: number,
  ): void;
  _sdFieldCarAutopilot(index: number, on: number): void;
  _sdRaceClock(out: number): void;
  _sdRaceControlShare(out: number): void;
  _sdTiming(out: number): void;
  _sdStewardsCar(index: number, out: number): void;
}

export interface Service {
  tick: number;
  fuel: number;
  wing: boolean;
  compound: number;
}

export interface CarSync {
  tick: number;
  clock: [number, number];
  state: string;
}

export interface Standing {
  index: number;
  position: number;
  status: number;
  laps: number;
  best: number;
  finishTime: number;
  finished: boolean;
  retired: boolean;
  disqualified: boolean;
  compound: number;
  pits: number;
  penalty: string;
}

export const tickMs = 2;
export const snapshotTicks = 16;
export const netFields = 26;
const sessionFields = 13;
const timingStride = 20;

const chequeredField = 6;
const compoundField = 8;
const pitsField = 10;
const finishedStatus = 1;
const retiredStatus = 2;
const disqualifiedStatus = 3;
const statusField = 12;
const maxBacklog = 600;
const maxServices = 8;

export const snapshotHeader = 8;
export const controlFields = 14;

export function controlOffset(cars: number, humans: number): number {
  return snapshotHeader + humans * 4 + cars * netFields * 4;
}

function snapshotBytes(cars: number, humans: number): number {
  return controlOffset(cars, humans) + controlFields * 8;
}

function encodeState(bytes: Uint8Array): string {
  let text = "";
  for (let k = 0; k < bytes.length; k += 0x8000)
    text += String.fromCharCode(...bytes.subarray(k, k + 0x8000));
  return btoa(text);
}

export function decodeState(text: string): Uint8Array {
  const raw = atob(text);
  const bytes = new Uint8Array(raw.length);
  for (let k = 0; k < raw.length; k++) bytes[k] = raw.charCodeAt(k);
  return bytes;
}

export function bootRaceEngine(
  module: DriveModule,
  plan: RacePlan,
  launch: Launch,
  files: [string, string | Uint8Array][],
): void {
  for (const [target, data] of files) {
    module.FS.mkdirTree(target.slice(0, target.lastIndexOf("/")));
    module.FS.writeFile(target, data);
  }
  writeQuickRace(module.FS, plan.conditions);
  launchEngine(module, { ...launch, now: 0 });
  seatHumans(module, plan);
}

interface Queue {
  entries: InputEntry[];
  services: Service[];
  lastTick: number;
  late: number;
}

export class RaceDrive {
  tick = 0;
  private readonly queues = new Map<number, Queue>();
  private readonly input: number;
  private readonly scratch: number;

  constructor(
    private readonly module: DriveModule,
    readonly humans: number[],
    private readonly cars: number,
  ) {
    this.input = module._malloc(inputSize * 8);
    this.scratch = module._malloc(
      Math.max(this.cars * netFields, this.cars * timingStride, 16) * 8,
    );
    for (const index of humans)
      this.queues.set(index, {
        entries: [],
        services: [],
        lastTick: -1,
        late: 0,
      });
  }

  get count(): number {
    return this.cars;
  }

  drive(index: number, driving: Driving): void {
    this.module._sdCarDriving(
      index,
      driving.assist ? 1 : 0,
      driving.antiLock ? 1 : 0,
      driving.sequential ? 1 : 0,
    );
  }

  autopilot(index: number, on: boolean): void {
    this.module._sdFieldCarAutopilot(index, on ? 1 : 0);
  }

  take(index: number, entries: unknown, services: unknown): string | null {
    const queue = this.queues.get(index);
    if (!queue) return "not a driver";
    if (!wellFormed(entries, queue.lastTick)) return "malformed inputs";
    const list = entries as InputEntry[];
    if (queue.entries.length + list.length > maxBacklog)
      return "too many inputs";
    for (const entry of list) {
      queue.entries.push(entry);
      queue.late = Math.max(queue.late, this.tick - (entry[0] ?? 0));
    }
    queue.lastTick = list.at(-1)?.[0] ?? queue.lastTick;
    for (const service of servicesOf(services)) {
      if (queue.services.length >= maxServices) break;
      queue.services.push(service);
    }
    return null;
  }

  lateness(index: number): number {
    const queue = this.queues.get(index);
    if (!queue) return 0;
    const late = queue.late;
    queue.late = Number.NEGATIVE_INFINITY;
    return Number.isFinite(late) ? late : 0;
  }

  private apply(): void {
    for (const [index, queue] of this.queues) {
      this.serve(index, queue.services);
      this.feed(index, queue.entries);
    }
  }

  private serve(index: number, services: Service[]): void {
    while ((services[0]?.tick ?? Infinity) <= this.tick) {
      const service = services.shift();
      if (service)
        this.module._sdCarPitService(
          index,
          service.fuel,
          service.wing ? 1 : 0,
          service.compound,
        );
    }
  }

  private feed(index: number, entries: InputEntry[]): void {
    while ((entries[0]?.[0] ?? Infinity) <= this.tick) {
      const entry = entries.shift();
      if (!entry || entry.length !== entrySize) continue;
      const values = new Float64Array(
        this.module.HEAPF64.buffer,
        this.input,
        inputSize,
      );
      for (let k = 0; k < inputSize; k++) values[k] = entry[k + 1] ?? 0;
      this.module._sdCarInput(index, this.input);
    }
  }

  step(): boolean {
    this.apply();
    this.module._sdStep(1);
    this.tick += 1;
    return this.tick % snapshotTicks === 0;
  }

  snapshot(): ArrayBuffer {
    const buffer = new ArrayBuffer(
      snapshotBytes(this.cars, this.humans.length),
    );
    const view = new DataView(buffer);
    view.setUint32(0, this.tick, true);
    view.setUint16(4, this.cars, true);
    view.setUint16(6, this.humans.length, true);
    const hash = new Float64Array(this.module.HEAPF64.buffer, this.scratch, 2);
    this.humans.forEach((index, k) => {
      this.module._sdCarPhysicsHash(index, this.scratch);
      view.setUint32(snapshotHeader + k * 4, hash[0] ?? 0, true);
    });
    this.module._sdCarsNet(this.scratch);
    const values = new Float64Array(
      this.module.HEAPF64.buffer,
      this.scratch,
      this.cars * netFields,
    );
    new Float32Array(
      buffer,
      snapshotHeader + this.humans.length * 4,
      this.cars * netFields,
    ).set(values);
    this.module._sdRaceControlShare(this.scratch);
    const control = new Float64Array(
      this.module.HEAPF64.buffer,
      this.scratch,
      controlFields,
    );
    const at = controlOffset(this.cars, this.humans.length);
    control.forEach((value, k) => {
      view.setFloat64(at + k * 8, value, true);
    });
    return buffer;
  }

  carState(index: number): CarSync {
    const size = this.module._sdCarStateSize(index);
    const pointer = this.module._malloc(size);
    this.module._sdCarStateRead(index, pointer);
    const state = encodeState(
      new Uint8Array(this.module.HEAPF64.buffer, pointer, size).slice(),
    );
    this.module._free(pointer);
    this.module._sdRaceClock(this.scratch);
    const clock = new Float64Array(this.module.HEAPF64.buffer, this.scratch, 2);
    return { tick: this.tick, clock: [clock[0] ?? 0, clock[1] ?? 0], state };
  }

  standings(): Standing[] {
    this.module._sdTiming(this.scratch);
    const v = new Float64Array(
      this.module.HEAPF64.buffer,
      this.scratch,
      this.cars * timingStride,
    ).slice();
    return Array.from({ length: this.cars }, (_, index) => {
      const at = (k: number) => v[index * timingStride + k] ?? 0;
      const status = at(statusField);
      return {
        index,
        position: at(0),
        status: at(1),
        laps: at(2),
        best: at(3),
        finishTime: at(13),
        finished: status === finishedStatus,
        retired: status === retiredStatus || status === disqualifiedStatus,
        disqualified: status === disqualifiedStatus,
        compound: at(compoundField),
        pits: at(pitsField),
        penalty: this.penalty(index),
      };
    });
  }

  private penalty(index: number): string {
    this.module._sdStewardsCar(index, this.scratch);
    return penaltyBadge(
      parseCar(
        new Float64Array(this.module.HEAPF64.buffer, this.scratch, carFields),
      ),
    );
  }

  chequered(): boolean {
    this.module._sdSessionInfo(this.scratch);
    return (
      new Float64Array(this.module.HEAPF64.buffer, this.scratch, sessionFields)[
        chequeredField
      ] !== 0
    );
  }

  settled(): boolean {
    if (!this.chequered()) return false;
    return this.standings().every((row) => row.finished || row.retired);
  }
}

function serviceOf(value: unknown): Service | null {
  if (typeof value !== "object" || value === null) return null;
  const { tick, fuel, wing, compound } = value as Record<string, unknown>;
  return Number.isInteger(tick) &&
    typeof fuel === "number" &&
    Number.isFinite(fuel) &&
    typeof wing === "boolean" &&
    Number.isInteger(compound) &&
    (compound as number) >= 0 &&
    (compound as number) < 5
    ? { tick: tick as number, fuel, wing, compound: compound as number }
    : null;
}

function servicesOf(value: unknown): Service[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((each) => {
    const service = serviceOf(each);
    return service ? [service] : [];
  });
}

export function startDrive(
  module: DriveModule,
  plan: RacePlan,
  launch: Launch,
  files: [string, string | Uint8Array][],
): RaceDrive {
  bootRaceEngine(module, plan, launch, files);
  return new RaceDrive(
    module,
    plan.humans.map((human) => human.index),
    plan.field.entrants.length,
  );
}
