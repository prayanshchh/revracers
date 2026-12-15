import {
  firstControl,
  inputSize,
  inputSlot,
} from "../../apps/api/src/race-inputs.ts";
import type { SpeedDreams } from "./speed-dreams.ts";

export type CarInput = Partial<Record<keyof typeof inputSlot, number>>;

export interface CarInputs extends SpeedDreams {
  _sdCarInput: (index: number, values: number) => number;
  _sdCarStateSize: (index: number) => number;
  _sdCarStateRead: (index: number, out: number) => number;
  _sdCarStateWrite: (index: number, data: number) => number;
  _sdCarStateHash: (index: number, out: number) => void;
}

const buffers = new WeakMap<CarInputs, number>();

function bufferOf(m: CarInputs): number {
  const known = buffers.get(m);
  if (known !== undefined) return known;
  const pointer = m._malloc(inputSize * 8);
  buffers.set(m, pointer);
  return pointer;
}

export function sendInput(
  m: CarInputs,
  index: number,
  input: CarInput,
): number {
  const pointer = bufferOf(m);
  const values = new Float64Array(m.HEAPF64.buffer, pointer, inputSize);
  values.fill(0, 0, firstControl);
  values.fill(-1, firstControl);
  for (const [name, value] of Object.entries(input))
    values[inputSlot[name as keyof typeof inputSlot]] = value;
  return m._sdCarInput(index, pointer);
}

export function stateHash(m: CarInputs, index: number): string {
  const pointer = bufferOf(m);
  m._sdCarStateHash(index, pointer);
  const [low = 0, high = 0] = new Float64Array(m.HEAPF64.buffer, pointer, 2);
  return high.toString(16).padStart(8, "0") + low.toString(16).padStart(8, "0");
}

export function fieldHash(m: CarInputs, cars: number): string[] {
  return Array.from({ length: cars }, (_, index) => stateHash(m, index));
}

export function readState(m: CarInputs, index: number): number {
  const pointer = m._malloc(m._sdCarStateSize(index));
  m._sdCarStateRead(index, pointer);
  return pointer;
}
