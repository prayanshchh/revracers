export const inputSlot = {
  analog: 0,
  steer: 1,
  throttle: 2,
  brake: 3,
  clutch: 4,
  left: 5,
  right: 6,
  accelerate: 7,
  decelerate: 8,
  gearUp: 9,
  gearDown: 10,
  steerDirect: 11,
  speedLimit: 12,
  pitHold: 13,
  stick: 14,
  energyMode: 15,
  fuelMix: 16,
  overtake: 17,
  straightAssist: 18,
  straightArmed: 19,
  brakeBias: 20,
  differential: 21,
} as const;

export const steerKind = { tilt: 0, stick: 1, wheel: 2 } as const;

export const inputSize = 22;
export const entrySize = inputSize + 1;

export const firstControl = inputSlot.energyMode;

export type InputEntry = number[];

export function idleInput(): number[] {
  const values = new Array<number>(inputSize).fill(0);
  values.fill(-1, firstControl);
  return values;
}

const hashSeed = 0x811c9dc5;
const hashPrime = 16777619;

export function hashEntries(entries: InputEntry[], seed = hashSeed): number {
  const bytes = new Uint8Array(Float64Array.BYTES_PER_ELEMENT);
  const view = new DataView(bytes.buffer);
  let hash = seed >>> 0;
  for (const entry of entries)
    for (const value of entry) {
      view.setFloat64(0, value, true);
      for (const byte of bytes) hash = Math.imul(hash ^ byte, hashPrime) >>> 0;
    }
  return hash;
}

export function wellFormed(entries: unknown, after = -1): boolean {
  if (!Array.isArray(entries)) return false;
  let last = after;
  for (const entry of entries as unknown[]) {
    if (!Array.isArray(entry) || entry.length !== entrySize) return false;
    if (!entry.every((value) => typeof value === "number" && isFinite(value)))
      return false;
    const tick = entry[0] as number;
    if (!Number.isInteger(tick) || tick < last || tick < 0) return false;
    last = tick;
  }
  return true;
}

function same(a: number[], b: number[]): boolean {
  return a.length === b.length && a.every((value, k) => value === b[k]);
}

export class InputLog {
  readonly entries: InputEntry[] = [];
  readonly pending: number[];
  tick = 0;
  hash = hashSeed;
  private last: number[] | null = null;

  constructor(held: number[] = idleInput()) {
    this.pending = held.slice();
    this.pending.fill(-1, firstControl);
  }

  set(slot: number, value: number): void {
    this.pending[slot] = value;
  }

  take(): number[] | null {
    const values = this.pending.slice();
    this.pending.fill(-1, firstControl);
    if (this.last && same(values, this.last)) return null;
    this.last = values;
    const entry = [this.tick, ...values];
    this.entries.push(entry);
    this.hash = hashEntries([entry], this.hash);
    return values;
  }

  advance(steps: number): void {
    this.tick += steps;
  }
}
