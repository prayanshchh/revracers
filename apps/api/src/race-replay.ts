import type { EngineStart } from "./engine-start.ts";
import type { TextFs } from "./race-plan.ts";

export interface ReplayModule extends EngineStart {
  HEAPF64: Float64Array;
  FS: TextFs & {
    writeFile(path: string, data: string | Uint8Array): void;
    mkdirTree(path: string): void;
  };
  _malloc(size: number): number;
  _sdStep(count: number): number;
  _sdCarInput(index: number, values: number): number;
  _sdCarDriving(
    index: number,
    assist: number,
    antiLock: number,
    sequential: number,
  ): number;
  _sdSessionLoneRun(
    segment: number,
    runner: number,
    compound: number,
    knocked: number,
  ): number;
  _sdSessionInfo(out: number): void;
  _sdQualifyingTimes(index: number, out: number): void;
  _sdFieldSectors(out: number): number;
}

export interface RaceFiles {
  fingerprint: string;
  common: string[][];
  tracks: Record<string, string[][]>;
}

export function raceFilesFor(
  files: RaceFiles,
  track: string,
): [string, string][] {
  return [...files.common, ...(files.tracks[track] ?? [])].map(
    ([target = "", data = ""]) => [target, data],
  );
}

export interface Driving {
  assist: boolean;
  antiLock: boolean;
  sequential: boolean;
}

export interface RunSetup {
  session: number;
  index: number;
  compound: number;
  knocked: number;
  driving: Driving;
}

export interface LapResult {
  lap: number;
  sectors: number[];
  run: number;
  tick: number;
}

export const runState = {
  queued: -1,
  waiting: 0,
  outLap: 1,
  flying: 2,
  done: 3,
} as const;

const sessionFields = 13;
const runField = 10;
const sectorFields = 12;
const sectorCount = 4;
const lastSectors = 4;
const sessionTail = 12;
const maxCars = 32;

export function knockedMask(indices: Iterable<number>): number {
  let mask = 0;
  for (const index of indices) if (index < 31) mask |= 1 << index;
  return mask;
}

export type RunModule = Pick<
  ReplayModule,
  "_sdFieldView" | "_sdSessionLoneRun" | "_sdCarDriving"
>;

export function restoreHeap(heap: Uint8Array, snapshot: Uint8Array): void {
  heap.set(snapshot);
  if (heap.length > snapshot.length) heap.fill(0, snapshot.length);
}

export function startRun(module: RunModule, setup: RunSetup): void {
  module._sdFieldView(setup.index);
  module._sdSessionLoneRun(
    setup.session,
    setup.index,
    setup.compound,
    setup.knocked,
  );
  module._sdCarDriving(
    setup.index,
    setup.driving.assist ? 1 : 0,
    setup.driving.antiLock ? 1 : 0,
    setup.driving.sequential ? 1 : 0,
  );
}

export class LapReader {
  private readonly info: number;
  private readonly times: number;
  private readonly sectors: number;

  constructor(private readonly module: ReplayModule) {
    this.info = module._malloc(sessionFields * 8);
    this.times = module._malloc(3 * 8);
    this.sectors = module._malloc((maxCars * sectorFields + sessionTail) * 8);
  }

  private doubles(pointer: number, count: number): Float64Array {
    return new Float64Array(this.module.HEAPF64.buffer, pointer, count);
  }

  run(): number {
    this.module._sdSessionInfo(this.info);
    return this.doubles(this.info, sessionFields)[runField] ?? 0;
  }

  lap(index: number, session: number, tick: number): LapResult {
    this.module._sdQualifyingTimes(index, this.times);
    const lap = this.doubles(this.times, 3)[session] ?? 0;
    const cars = this.module._sdFieldSectors(this.sectors);
    const all = this.doubles(this.sectors, cars * sectorFields);
    const from = index * sectorFields + lastSectors;
    const sectors =
      lap > 0 ? Array.from(all.slice(from, from + sectorCount)) : [];
    return { lap, sectors, run: this.run(), tick };
  }

  all(session: number, count: number): LapResult[] {
    return Array.from({ length: count }, (_, index) =>
      this.lap(index, session, 0),
    );
  }
}
