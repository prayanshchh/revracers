import {
  inputSize,
  InputLog,
  inputSlot,
  steerKind,
} from "../../../api/src/race-inputs.ts";
import {
  bestFields,
  restoreHeap,
  runBest,
  type RunSetup,
  startRun,
} from "../../../api/src/race-replay.ts";
import type { SpeedDreamsModule } from "../../wasm/speed-dreams.js";
import { keySlot } from "./keys.ts";

export interface Steering {
  steer: number;
  throttle: number;
  brake: number;
  stick?: number;
}

const still: Steering = { steer: 0, throttle: 0, brake: 0 };

export type Serve = (fuel: number, wing: boolean, compound: number) => void;

export class EngineSeat {
  log = new InputLog();
  live = false;
  compound = 0;
  serve: Serve | null = null;
  private readonly input: number;
  private readonly bestAt: number;
  private readonly start: Uint8Array | null;

  constructor(
    private readonly module: SpeedDreamsModule,
    readonly index: number,
    rewindable: boolean,
  ) {
    this.input = module._malloc(inputSize * 8);
    this.bestAt = module._malloc(bestFields * 8);
    this.start = rewindable
      ? new Uint8Array(module.HEAPF64.buffer).slice()
      : null;
    module._sdFieldView(index);
  }

  local(index: number): number {
    if (index === 0) return this.index;
    return index === this.index ? 0 : index;
  }

  swap<T extends Float64Array>(values: T, stride: number): T {
    if (this.index === 0 || values.length < (this.index + 1) * stride)
      return values;
    const mine = values.slice(this.index * stride, (this.index + 1) * stride);
    values.copyWithin(this.index * stride, 0, stride);
    values.set(mine, 0);
    return values;
  }

  order<T>(rows: T[]): T[] {
    const out = rows.slice();
    const first = rows[0];
    const mine = rows[this.index];
    if (first === undefined || mine === undefined) return out;
    out[0] = mine;
    out[this.index] = first;
    return out;
  }

  key(code: number, down: boolean): void {
    const slot = keySlot(code);
    if (slot !== undefined) this.log.set(slot, down ? 1 : 0);
  }

  analog(input: Steering | null, direct: boolean): void {
    const held = input ?? still;
    this.log.set(inputSlot.steerDirect, direct ? 1 : 0);
    this.log.set(inputSlot.stick, held.stick ?? steerKind.tilt);
    this.log.set(inputSlot.analog, input ? 1 : 0);
    this.log.set(inputSlot.steer, held.steer);
    this.log.set(inputSlot.throttle, held.throttle);
    this.log.set(inputSlot.brake, held.brake);
  }

  set(slot: number, value: number): void {
    this.log.set(slot, value);
  }

  flush(): void {
    const values = this.log.take();
    if (!values) return;
    new Float64Array(this.module.HEAPF64.buffer, this.input, inputSize).set(
      values,
    );
    this.module._sdCarInput(this.index, this.input);
  }

  advance(steps: number): void {
    this.log.advance(steps);
  }

  pace(scale: number): void {
    this.module._sdTimeScale(scale);
  }

  rewind(): void {
    if (!this.start) throw new Error("this seat cannot rewind");
    restoreHeap(new Uint8Array(this.module.HEAPF64.buffer), this.start);
  }

  waiting(session: number, knocked: number): void {
    this.rewind();
    this.live = false;
    this.module._sdSessionLoneRun(session, -1, 0, knocked, 0);
    this.module._sdFieldView(this.index);
  }

  best(): { lap: number; sectors: number[] } {
    return runBest(this.module, this.index, this.bestAt);
  }

  begin(setup: RunSetup): void {
    this.rewind();
    startRun(this.module, setup);
    this.log = new InputLog(this.log.pending);
    this.live = true;
  }
}
