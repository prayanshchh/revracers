import {
  carField,
  carStride,
  dustField,
  dustStride,
  frameIndex,
  gravelStride,
} from "./frame-layout.ts";
import type { PitControl } from "./pitstop.ts";

export const tapeRate = 30;
const tapeSeconds = 180;
const closeBy = 22;
const frameWheelStride = 7;
const carWheelStride = 6;
const carWheelsFrom = 16;
const spinSlot = 4;
const spinSpeedSlot = 6;
const steeringSlots = [3, 5];
const rollingRadius = 0.36;
const wholeTurn = 2 * Math.PI;
const groundRow = 1 + dustStride + gravelStride;
const plainRoad = new Float32Array(0);

interface Sample {
  time: number;
  frame: Float32Array;
  cars: Float32Array;
  ground: Float32Array;
  pit: PitWork | null;
}

interface Blend {
  before: Sample;
  from: Sample;
  to: Sample;
  after: Sample;
  t: number;
  span: number;
}

export interface GroundFeed {
  dust: Float64Array;
  gravel: Float64Array;
}

export interface PitWork {
  control: PitControl;
  tyre: number;
}

export type Spot = [number, number, number];

export interface Body {
  at: Spot;
  forward: Spot;
  left: Spot;
  up: Spot;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function turnBetween(a: number, b: number): number {
  const d = (b - a) % wholeTurn;
  if (d > Math.PI) return d - wholeTurn;
  return d < -Math.PI ? d + wholeTurn : d;
}

function lerpAngle(a: number, b: number, t: number): number {
  return a + turnBetween(a, b) * t;
}

function lerpSpin(a: number, b: number, rolled: number, t: number): number {
  const short = turnBetween(a, b);
  const turns = Math.round((rolled - short) / wholeTurn);
  return a + (short + turns * wholeTurn) * t;
}

function curve(p: number, a: number, b: number, n: number, t: number): number {
  const into = (b - p) / 2;
  const away = (n - a) / 2;
  const c = 3 * (b - a) - 2 * into - away;
  const d = 2 * (a - b) + into + away;
  return a + t * (into + t * (c + t * d));
}

function follow(
  { before, from, to, after, t }: Blend,
  source: "frame" | "cars",
  at: number,
): number {
  const a = from[source][at] ?? 0;
  const b = to[source][at] ?? 0;
  return curve(before[source][at] ?? a, a, b, after[source][at] ?? b, t);
}

function blendPose(
  blend: Blend,
  source: "frame" | "cars",
  from: number,
  out: Float64Array,
): void {
  for (let k = 0; k < 16; k++) out[from + k] = follow(blend, source, from + k);
  for (let column = 0; column < 3; column++) {
    const at = from + column * 4;
    const x = out[at] ?? 0;
    const y = out[at + 1] ?? 0;
    const z = out[at + 2] ?? 0;
    const size = Math.hypot(x, y, z) || 1;
    out[at] = x / size;
    out[at + 1] = y / size;
    out[at + 2] = z / size;
  }
}

function blendWheels(
  a: Float32Array,
  b: Float32Array,
  from: number,
  out: Float64Array,
  stride: number,
  t: number,
  rolled: (wheel: number) => number,
): void {
  for (let w = 0; w < 4; w++)
    for (let k = 0; k < stride; k++) {
      const i = from + w * stride + k;
      const x = a[i] ?? 0;
      const y = b[i] ?? 0;
      if (k === spinSlot) out[i] = lerpSpin(x, y, rolled(w), t);
      else if (steeringSlots.includes(k)) out[i] = lerpAngle(x, y, t);
      else out[i] = lerp(x, y, t);
    }
}

function blendFrame(blend: Blend, out: Float64Array): void {
  const { t, span } = blend;
  const a = blend.from.frame;
  const b = blend.to.frame;
  for (let k = 0; k < frameIndex.size; k++)
    out[k] = lerp(a[k] ?? 0, b[k] ?? 0, t);
  blendPose(blend, "frame", frameIndex.posMat, out);
  const spin = (w: number) =>
    frameIndex.wheels + w * frameWheelStride + spinSpeedSlot;
  blendWheels(
    a,
    b,
    frameIndex.wheels,
    out,
    frameWheelStride,
    t,
    (w) => lerp(a[spin(w)] ?? 0, b[spin(w)] ?? 0, 0.5) * span,
  );
  const nearest = t < 0.5 ? a : b;
  out[frameIndex.energySignal] = nearest[frameIndex.energySignal] ?? 0;
}

function blendCar(blend: Blend, out: Float64Array, car: number): void {
  const { t, span } = blend;
  const a = blend.from.cars;
  const b = blend.to.cars;
  const base = car * carStride;
  for (let k = 0; k < carStride; k++)
    out[base + k] = lerp(a[base + k] ?? 0, b[base + k] ?? 0, t);
  blendPose(blend, "cars", base, out);
  const rolled = ((out[base + carField.speed] ?? 0) / rollingRadius) * span;
  blendWheels(a, b, base + carWheelsFrom, out, carWheelStride, t, () => rolled);
  const nearest = t < 0.5 ? a : b;
  for (const k of [carField.compound, carField.visible, carField.energySignal])
    out[base + k] = nearest[base + k] ?? 0;
}

function offTheRoad(dust: Float64Array, car: number): boolean {
  for (let wheel = 0; wheel < 4; wheel++) {
    const at = car * dustStride + wheel * dustField.stride;
    if ((dust[at + dustField.surface] ?? 0) !== 0) return true;
    if ((dust[at + dustField.side] ?? 0) !== 0) return true;
  }
  return false;
}

function groundUnder({ dust, gravel }: GroundFeed, cars: number): Float32Array {
  const rows: number[] = [];
  for (let car = 0; car < cars; car++) {
    if (!offTheRoad(dust, car)) continue;
    const row = [
      car,
      ...dust.subarray(car * dustStride, (car + 1) * dustStride),
    ];
    rows.push(
      ...row,
      ...gravel.subarray(car * gravelStride, (car + 1) * gravelStride),
    );
  }
  return rows.length > 0 ? new Float32Array(rows) : plainRoad;
}

function working(pit: PitWork | null): PitWork | null {
  return pit?.control.phase === "track" ? null : pit;
}

export class ReplayTape {
  private readonly capacity: number;
  private samples: Sample[] = [];
  private near = 0;
  private found: { time: number; blend: Blend | null } | null = null;

  constructor(
    readonly carCount: number,
    seconds = tapeSeconds,
  ) {
    this.capacity = Math.ceil(tapeRate * seconds) + 1;
  }

  get start(): number {
    return this.samples[0]?.time ?? 0;
  }

  get end(): number {
    return this.samples.at(-1)?.time ?? 0;
  }

  get empty(): boolean {
    return this.samples.length < 2;
  }

  record(
    frame: Float64Array,
    cars: Float64Array | null,
    ground: (() => GroundFeed) | null = null,
    pit: PitWork | null = null,
  ): void {
    const time = frame[frameIndex.time] ?? 0;
    this.cut(time);
    const last = this.samples.at(-1)?.time ?? -Infinity;
    if (time - last < 1 / tapeRate - 1e-6) return;
    this.found = null;
    this.samples.push({
      time,
      frame: new Float32Array(frame.subarray(0, frameIndex.size)),
      cars: this.placed(cars),
      ground: ground ? groundUnder(ground(), this.carCount) : plainRoad,
      pit: working(pit),
    });
    if (this.samples.length > this.capacity) this.samples.shift();
  }

  private placed(cars: Float64Array | null): Float32Array {
    const kept = new Float32Array(this.carCount * carStride);
    if (cars) kept.set(cars.subarray(0, kept.length));
    return kept;
  }

  copy(from: number, to: number): ReplayTape {
    const clip = new ReplayTape(this.carCount);
    clip.samples = this.samples.slice(this.find(from), this.find(to) + 1);
    return clip;
  }

  cut(after: number): void {
    while (this.samples.length > 0 && this.end > after) this.samples.pop();
    this.found = null;
  }

  private find(time: number): number {
    const last = this.samples.length - 1;
    const timeOf = (at: number) => this.samples[at]?.time ?? 0;
    let at = Math.max(0, Math.min(this.near, last));
    while (at > 0 && timeOf(at) > time) at -= 1;
    while (at < last && timeOf(at + 1) <= time) at += 1;
    this.near = at;
    return at;
  }

  private at(time: number): Blend | null {
    if (this.found?.time !== time)
      this.found = { time, blend: this.between(time) };
    return this.found.blend;
  }

  private between(time: number): Blend | null {
    const i = this.find(time);
    const from = this.samples[i];
    const to = this.samples[i + 1] ?? from;
    if (this.empty || !from || !to) return null;
    const span = to.time - from.time;
    return {
      before: this.samples[i - 1] ?? from,
      from,
      to,
      after: this.samples[i + 2] ?? to,
      t: span > 0 ? Math.max(0, Math.min(1, (time - from.time) / span)) : 0,
      span,
    };
  }

  spot(time: number, car: number): Spot {
    return this.column(time, car, 3);
  }

  body(time: number, car: number): Body {
    return {
      at: this.column(time, car, 3),
      forward: this.column(time, car, 0),
      left: this.column(time, car, 1),
      up: this.column(time, car, 2),
    };
  }

  private column(time: number, car: number, column: number): Spot {
    const blend = this.at(time);
    if (!blend) return [0, 0, 0];
    const base = car * carStride + column * 4;
    return [
      follow(blend, "cars", base),
      follow(blend, "cars", base + 1),
      follow(blend, "cars", base + 2),
    ];
  }

  nearest(time: number, car: number): number | null {
    const at = this.spot(time, car);
    const gaps = Array.from({ length: this.carCount }, (_, other) => {
      const [x, y] = this.spot(time, other);
      return other === car ? Infinity : Math.hypot(x - at[0], y - at[1]);
    });
    const least = Math.min(...gaps);
    return least < closeBy ? gaps.indexOf(least) : null;
  }

  reading(time: number, car: number, field: number): number {
    const sample = this.samples[this.find(time)];
    return sample?.cars[car * carStride + field] ?? 0;
  }

  ground(time: number, { dust, gravel }: GroundFeed): void {
    dust.fill(0);
    gravel.fill(0);
    const rows = this.samples[this.find(time)]?.ground ?? plainRoad;
    for (let at = 0; at < rows.length; at += groundRow) {
      const car = rows[at] ?? 0;
      const from = at + 1 + dustStride;
      dust.set(rows.subarray(at + 1, from), car * dustStride);
      gravel.set(rows.subarray(from, at + groundRow), car * gravelStride);
    }
  }

  pit(time: number): PitWork | null {
    const blend = this.at(time);
    const work = blend?.from.pit;
    const next = blend?.to.pit?.control;
    if (!blend || !work || work.control.phase !== next?.phase)
      return work ?? null;
    const { serviceTime } = work.control;
    const control = {
      ...work.control,
      serviceTime: lerp(serviceTime, next.serviceTime, blend.t),
    };
    return { ...work, control };
  }

  sample(time: number, frame: Float64Array, cars: Float64Array): boolean {
    const blend = this.at(time);
    if (!blend) return false;
    blendFrame(blend, frame);
    frame[frameIndex.time] = Math.max(this.start, Math.min(this.end, time));
    for (let c = 0; c < this.carCount; c++) blendCar(blend, cars, c);
    return true;
  }
}
