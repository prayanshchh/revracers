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
    flag: number,
  ): number;
  _sdSessionInfo(out: number): void;
  _sdRunBest(index: number, out: number): void;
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
  flag: number;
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
const sectorCount = 4;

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
    setup.flag,
  );
  module._sdCarDriving(
    setup.index,
    setup.driving.assist ? 1 : 0,
    setup.driving.antiLock ? 1 : 0,
    setup.driving.sequential ? 1 : 0,
  );
}

export const bestFields = 1 + sectorCount;

export function runBest(
  module: Pick<ReplayModule, "_sdRunBest" | "HEAPF64">,
  index: number,
  out: number,
): { lap: number; sectors: number[] } {
  module._sdRunBest(index, out);
  const [lap = 0, ...sectors] = new Float64Array(
    module.HEAPF64.buffer,
    out,
    bestFields,
  );
  return { lap, sectors: lap > 0 ? sectors : [] };
}

export class LapReader {
  private readonly info: number;
  private readonly best: number;

  constructor(private readonly module: ReplayModule) {
    this.info = module._malloc(sessionFields * 8);
    this.best = module._malloc(bestFields * 8);
  }

  private doubles(pointer: number, count: number): Float64Array {
    return new Float64Array(this.module.HEAPF64.buffer, pointer, count);
  }

  run(): number {
    this.module._sdSessionInfo(this.info);
    return this.doubles(this.info, sessionFields)[runField] ?? 0;
  }

  lap(index: number, tick: number): LapResult {
    return { ...runBest(this.module, index, this.best), run: this.run(), tick };
  }
}
