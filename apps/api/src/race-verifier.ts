import { deflateRawSync, inflateRawSync } from "node:zlib";
import { launchEngine } from "./engine-start.ts";
import { entrySize, type InputEntry, inputSize } from "./race-inputs.ts";
import { type RacePlan, writeQuickRace } from "./race-plan.ts";
import {
  LapReader,
  type LapResult,
  type ReplayModule,
  restoreHeap,
  type RunSetup,
  startRun,
} from "./race-replay.ts";

const packLevel = 1;

export class RaceReplay {
  private snapshot: Uint8Array | null = null;
  private readonly input: number;
  private readonly reader: LapReader;

  constructor(
    private readonly module: ReplayModule,
    readonly plan: RacePlan,
  ) {
    this.input = module._malloc(inputSize * 8);
    this.reader = new LapReader(module);
  }

  static boot(
    module: ReplayModule,
    plan: RacePlan,
    files: [string, string | Uint8Array][],
  ): RaceReplay {
    for (const [target, data] of files) {
      module.FS.mkdirTree(target.slice(0, target.lastIndexOf("/")));
      module.FS.writeFile(target, data);
    }
    const replay = new RaceReplay(module, plan);
    writeQuickRace(module.FS, plan.conditions);
    launchEngine(module, { ...plan.launch, now: 0 });
    replay.snapshot = deflateRawSync(new Uint8Array(module.HEAPF64.buffer), {
      level: packLevel,
    });
    return replay;
  }

  reset(): void {
    if (!this.snapshot) throw new Error("race engine has not started");
    restoreHeap(
      new Uint8Array(this.module.HEAPF64.buffer),
      inflateRawSync(this.snapshot),
    );
  }

  simulate(session: number, knocked: number): LapResult[] {
    this.reset();
    this.module._sdSessionLoneRun(session, -1, 0, knocked);
    return this.reader.all(
      session,
      this.plan.launch.session?.field.entrants.length ?? 0,
    );
  }

  private apply(index: number, entry: InputEntry): void {
    const values = new Float64Array(
      this.module.HEAPF64.buffer,
      this.input,
      inputSize,
    );
    for (let k = 0; k < inputSize; k++) values[k] = entry[k + 1] ?? 0;
    this.module._sdCarInput(index, this.input);
  }

  replay(setup: RunSetup, entries: InputEntry[], until: number): LapResult {
    this.reset();
    startRun(this.module, setup);
    let tick = 0;
    for (const entry of entries) {
      if (entry.length !== entrySize) break;
      const at = entry[0] ?? 0;
      if (at > until) break;
      if (at > tick) {
        this.module._sdStep(at - tick);
        tick = at;
      }
      this.apply(setup.index, entry);
    }
    if (until > tick) this.module._sdStep(until - tick);
    return this.reader.lap(setup.index, setup.session, until);
  }
}
