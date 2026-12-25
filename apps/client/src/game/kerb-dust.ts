import { blankPuff, type DustCloud } from "./dust-cloud.ts";
import {
  carField,
  carStride,
  carWheel,
  dustField,
  dustStride,
  frameIndex,
} from "./frame-layout.ts";
import type { Fling, GravelSpray } from "./gravel-spray.ts";
import type { Marbles } from "./marbles.ts";
import { markStrength } from "./mark-strength.ts";
import type { SkidMarks } from "./skidmarks.ts";
import { rememberFields, type Restore } from "./session-state.ts";

type Rgb = readonly [number, number, number];

export interface DustLook {
  tint: Rgb;
  amount: number;
  flecks: readonly Rgb[];
}

export const plainDust: DustLook = {
  tint: [0.5, 0.47, 0.42],
  amount: 1,
  flecks: [
    [0.42, 0.39, 0.34],
    [0.32, 0.3, 0.27],
    [0.5, 0.46, 0.4],
  ],
};

const kerb = 1;
const grass = 2;
const gravel = 3;
const minSpeed = 6;
const fullPace = 50;
const kerbDust = 0.25;
const strikeDust = 0.55;
const runoffDust = 1;
const edgeDust = 0.25;
const edgeBand = 1.4;
const edgeInner = 0.2;
const streamRate = 10;
const streamPerSpeed = 0.8;
const strikeFrom = 0.22;
const strikeGap = 0.14;
const strikeEntry = 0.55;
const strikeTravel = 1.1;
const travelFloor = 0.12;
const burstPuffs = 4;
const burstFlecks = 7;
const dustReach = 180;
const thinFrom = 70;
interface PuffKind {
  start: number;
  peak: readonly [number, number];
  life: readonly [number, number];
  alpha: readonly [number, number];
  carry: readonly [number, number];
  thrown: readonly [number, number];
  up: readonly [number, number];
}

const treadKind: PuffKind = {
  start: 0.08,
  peak: [0.2, 0.4],
  life: [0.15, 0.3],
  alpha: [0.1, 0.16],
  carry: [0.15, 0.45],
  thrown: [0.3, 1.5],
  up: [0.3, 1],
};

const runoffKind: PuffKind = {
  start: 0.1,
  peak: [0.3, 0.6],
  life: [0.25, 0.5],
  alpha: [0.1, 0.16],
  carry: [0.15, 0.45],
  thrown: [0.4, 2],
  up: [0.4, 1.2],
};

const strikeKind: PuffKind = {
  start: 0.08,
  peak: [0.2, 0.35],
  life: [0.18, 0.32],
  alpha: [0.12, 0.2],
  carry: [0.35, 0.7],
  thrown: [0.5, 2],
  up: [0.5, 1.4],
};

const floorKind: PuffKind = {
  start: 0.12,
  peak: [0.3, 0.42],
  life: [0.25, 0.4],
  alpha: [0.3, 0.42],
  carry: [0.55, 0.8],
  thrown: [-0.3, 0.3],
  up: [0.3, 0.9],
};

const shedKind: PuffKind = {
  start: 0.06,
  peak: [0.15, 0.3],
  life: [0.15, 0.3],
  alpha: [0.06, 0.1],
  carry: [0.3, 0.6],
  thrown: [0.2, 1],
  up: [0.2, 0.7],
};

const inwardShare = 0.35;
const floorAhead = 0.35;
const floorInset = 0.55;
const floorFrom = 0.3;
const floorPuffs = 3;
const shedFrom = 0.05;
const shedPuffRate = 3;
const shedGrainRate = 0.15;
const dustDrag = 3.2;
const dustRise = 0.15;
interface GrainKind {
  size: readonly [number, number];
  carry: readonly [number, number];
  thrown: readonly [number, number];
  up: readonly [number, number];
}

const kerbGrain: GrainKind = {
  size: [0.0025, 0.006],
  carry: [0.2, 0.6],
  thrown: [0.6, 3],
  up: [0.8, 3],
};

const shedGrain: GrainKind = {
  size: [0.0015, 0.0035],
  carry: [0.3, 0.7],
  thrown: [0.2, 1.5],
  up: [0.3, 1.5],
};
const pickRate = 0.9;
const gravelPick = 1.6;
const grassPick = 0.6;
const pickSpeed = 15;
const cleanDistance = 320;
const markWidths = [0.13, 0.13, 0.16, 0.16];
const minMarkLoad = 300;
const scuffFrom = 0.3;
const scuffLength = 0.5;
const scuffPerStrike = 0.9;
const scuffStrength = 0.38;
const marbleRate = 5;
const marbleSlip = 1.4;
const marbleSlipSpan = 4;
const marbleLoad = 4500;
const marbleSpeed = 18;
const marbleSizeLow = 0.003;
const marbleSizeHigh = 0.008;
const teleport = 25;
const playerWheelStride = 7;
const fallbackRadius = 0.33;
const left = [false, true, false, true];

const random = (low: number, high: number) =>
  low + Math.random() * (high - low);

const pick = (range: readonly [number, number]) => random(range[0], range[1]);

const smooth = (from: number, to: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

function read(values: ArrayLike<number>, i: number): number {
  return values[i] ?? 0;
}

function surfaceDust(surface: number, side: number, edge: number): number {
  if (surface === kerb) return kerbDust;
  if (surface !== 0) return 0;
  if (side > 0) return runoffDust;
  return edgeDust * smooth(edgeBand, edgeInner, edge);
}

function pickup(surface: number, dusty: number): number {
  if (surface === gravel) return gravelPick;
  if (surface === grass) return grassPick;
  return dusty;
}

interface WheelSample {
  surface: number;
  side: number;
  edge: number;
  slip: number;
  load: number;
}

export class KerbDust {
  readonly film: Float32Array;
  private readonly spec = blankPuff();
  private readonly fleck: Fling = {
    x: 0,
    y: 0,
    z: 0,
    ground: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    size: 0,
    tone: [0, 0, 0],
    graded: false,
  };
  private readonly wheel: WheelSample = {
    surface: 0,
    side: 0,
    edge: 0,
    slip: 0,
    load: 0,
  };
  private readonly lastSurface: Int8Array;
  private readonly lastHeight: Float32Array;
  private readonly owed: Float32Array;
  private readonly marbleOwed: Float32Array;
  private readonly grainOwed: Float32Array;
  private readonly cooldown: Float32Array;
  private readonly scuff: Float32Array;
  private readonly lastX: Float32Array;
  private readonly lastY: Float32Array;
  private readonly lastHeading: Float32Array;
  private readonly seen: Uint8Array;
  private readonly m = new Float64Array(16);
  private readonly contact = new Float64Array(3);
  private lastTime: number | null = null;
  private emitted = 0;
  private jumped = true;
  private yawRate = 0;
  private near = false;
  private thin = 1;
  private pace = 0;
  private speed = 0;
  private dt = 0;

  constructor(
    private readonly look: DustLook,
    private readonly cloud: DustCloud,
    private readonly marks: SkidMarks,
    private readonly marbles: Marbles,
    private readonly spray: GravelSpray | null,
    readonly cars = 22,
  ) {
    const slots = cars * 4;
    this.film = new Float32Array(slots);
    this.lastSurface = new Int8Array(slots).fill(-1);
    this.lastHeight = new Float32Array(slots);
    this.owed = new Float32Array(slots);
    this.marbleOwed = new Float32Array(slots);
    this.grainOwed = new Float32Array(slots);
    this.cooldown = new Float32Array(slots);
    this.scuff = new Float32Array(slots);
    this.lastX = new Float32Array(cars);
    this.lastY = new Float32Array(cars);
    this.lastHeading = new Float32Array(cars);
    this.seen = new Uint8Array(cars);
  }

  get puffs(): number {
    return this.emitted;
  }

  clear(): void {
    this.lastTime = null;
    this.lastSurface.fill(-1);
    this.owed.fill(0);
    this.marbleOwed.fill(0);
    this.grainOwed.fill(0);
    this.cooldown.fill(0);
    this.scuff.fill(0);
    this.seen.fill(0);
    this.marbles.clear();
    for (let s = 0; s < this.cars * 4; s++) this.marks.lift(s);
  }

  update(
    time: number,
    frame: Float64Array,
    radii: readonly number[],
    cars: Float64Array | null,
    feed: Float64Array,
    eyeX: number,
    eyeY: number,
    aiRadius: number,
  ): void {
    const dt =
      this.lastTime === null
        ? 0
        : Math.max(0, Math.min(0.1, time - this.lastTime));
    this.lastTime = time;
    if (dt <= 0) return;
    this.dt = dt;
    const fed = Math.min(this.cars, Math.floor(feed.length / dustStride));
    if (fed > 0) {
      this.pose(0, frame, frameIndex.posMat, eyeX, eyeY);
      this.speed = read(frame, frameIndex.speed);
      this.wheels(0, frame, frameIndex.wheels, playerWheelStride, radii, feed);
    }
    const field = Math.min(fed, cars ? Math.floor(cars.length / carStride) : 0);
    for (let c = 1; c < field; c++)
      if (cars) this.rival(c, cars, feed, eyeX, eyeY, aiRadius);
    this.marbles.update(dt);
  }

  private rival(
    c: number,
    cars: Float64Array,
    feed: Float64Array,
    eyeX: number,
    eyeY: number,
    aiRadius: number,
  ): void {
    const at = c * carStride;
    if (read(cars, at + carField.visible) === 0) {
      this.seen[c] = 0;
      return;
    }
    this.pose(c, cars, at, eyeX, eyeY);
    this.speed = read(cars, at + carField.speed);
    this.wheels(c, cars, at + carWheel.from, carWheel.stride, aiRadius, feed);
  }

  private pose(
    c: number,
    source: Float64Array,
    at: number,
    eyeX: number,
    eyeY: number,
  ): void {
    const m = this.m;
    for (let k = 0; k < 16; k++) m[k] = read(source, at + k);
    const x = read(m, 12);
    const y = read(m, 13);
    const heading = Math.atan2(read(m, 1), read(m, 0));
    this.jumped =
      this.seen[c] === 0 ||
      Math.hypot(x - read(this.lastX, c), y - read(this.lastY, c)) > teleport;
    const turn = Math.atan2(
      Math.sin(heading - read(this.lastHeading, c)),
      Math.cos(heading - read(this.lastHeading, c)),
    );
    this.yawRate = this.jumped ? 0 : turn / this.dt;
    this.lastX[c] = x;
    this.lastY[c] = y;
    this.lastHeading[c] = heading;
    this.seen[c] = 1;
    const reach = Math.hypot(x - eyeX, y - eyeY);
    this.near = reach < dustReach;
    this.thin = reach > thinFrom ? 0.5 : 1;
  }

  private wheels(
    c: number,
    source: Float64Array,
    wheelsAt: number,
    stride: number,
    radius: readonly number[] | number,
    feed: Float64Array,
  ): void {
    this.pace = Math.min(1, Math.abs(this.speed) / fullPace);
    for (let i = 0; i < 4; i++) {
      const base = wheelsAt + i * stride;
      const r =
        typeof radius === "number" ? radius : (radius[i] ?? fallbackRadius);
      this.sample(feed, (c * 4 + i) * dustField.stride);
      this.place(
        read(source, base),
        read(source, base + 1),
        read(source, base + 2) - r,
      );
      this.wheelStep(c * 4 + i, i, read(source, base + 2));
    }
  }

  private sample(feed: Float64Array, o: number): void {
    const w = this.wheel;
    w.surface = read(feed, o + dustField.surface);
    w.side = read(feed, o + dustField.side);
    w.edge = read(feed, o + dustField.edge);
    w.slip = read(feed, o + dustField.slip);
    w.load = read(feed, o + dustField.load);
  }

  private place(lx: number, ly: number, lz: number): void {
    const m = this.m;
    const p = this.contact;
    for (let k = 0; k < 3; k++)
      p[k] =
        read(m, k) * lx +
        read(m, 4 + k) * ly +
        read(m, 8 + k) * lz +
        read(m, 12 + k);
  }

  private strike(slot: number, height: number): number {
    const w = this.wheel;
    const travel = this.jumped
      ? 0
      : (height - read(this.lastHeight, slot)) / this.dt;
    const entering =
      !this.jumped && w.surface === kerb && this.lastSurface[slot] !== kerb;
    this.lastHeight[slot] = height;
    this.lastSurface[slot] = w.surface;
    if (w.surface !== kerb) return 0;
    const hit =
      (entering ? strikeEntry : 0) +
      Math.max(0, Math.abs(travel) - travelFloor) * strikeTravel;
    return Math.min(1.5, hit * this.pace);
  }

  private wheelStep(slot: number, i: number, height: number): void {
    const w = this.wheel;
    const strike = this.strike(slot, height);
    const dusty = surfaceDust(w.surface, w.side, w.edge) * this.look.amount;
    const film = read(this.film, slot);
    this.updateFilm(slot, pickup(w.surface, dusty));
    this.cooldown[slot] = Math.max(0, read(this.cooldown, slot) - this.dt);
    this.markWheel(slot, i, strike);
    if (!this.near || Math.abs(this.speed) < minSpeed) {
      this.owed[slot] = 0;
      return;
    }
    const outward = left[i] ? 1 : -1;
    this.stream(slot, dusty, outward, film);
    if (strike > strikeFrom && read(this.cooldown, slot) <= 0)
      this.burst(
        slot,
        i,
        Math.max(dusty, strikeDust * this.look.amount),
        strike,
      );
    this.shedMarbles(slot);
  }

  private streamKind(dusty: number): PuffKind {
    if (dusty <= 0) return shedKind;
    return this.wheel.side > 0 && this.wheel.surface === 0
      ? runoffKind
      : treadKind;
  }

  private streamRate(dusty: number, film: number): number {
    if (dusty > 0)
      return (
        dusty * (streamRate + streamPerSpeed * Math.abs(this.speed)) * this.thin
      );
    const w = this.wheel;
    const clean = w.surface === 0 && w.side === 0 && film > shedFrom;
    return clean ? film * shedPuffRate * this.thin : 0;
  }

  private stream(
    slot: number,
    dusty: number,
    outward: number,
    film: number,
  ): void {
    const rate = this.streamRate(dusty, film);
    if (rate <= 0) {
      this.owed[slot] = 0;
      this.grainOwed[slot] = 0;
      return;
    }
    const kind = this.streamKind(dusty);
    const owed = read(this.owed, slot) + rate * this.dt;
    const count = Math.floor(owed);
    this.owed[slot] = owed - count;
    const p = this.contact;
    for (let k = 0; k < count; k++)
      this.puff(
        kind,
        read(p, 0),
        read(p, 1),
        read(p, 2),
        outward,
        Math.max(dusty, film),
      );
    if (dusty <= 0 && this.thin === 1) this.shedGrains(slot, film, outward);
  }

  private shedGrains(slot: number, film: number, outward: number): void {
    const rate = film * film * Math.abs(this.speed) * shedGrainRate;
    const owed = read(this.grainOwed, slot) + rate * this.dt;
    const count = Math.floor(owed);
    this.grainOwed[slot] = owed - count;
    for (let k = 0; k < count; k++) this.throwFleck(outward, shedGrain);
  }

  private burst(slot: number, i: number, dust: number, strike: number): void {
    this.cooldown[slot] = strikeGap;
    const outward = left[i] ? 1 : -1;
    const p = this.contact;
    const puffs = Math.round(burstPuffs * strike * this.thin);
    for (let k = 0; k < puffs; k++)
      this.puff(
        strikeKind,
        read(p, 0),
        read(p, 1),
        read(p, 2),
        Math.random() < inwardShare ? -outward : outward,
        dust,
      );
    if (i >= 2 && strike > floorFrom) this.floorPuff(outward, dust, strike);
    const flecks = Math.round(burstFlecks * strike * this.look.amount);
    for (let k = 0; k < flecks; k++) this.throwFleck(outward, kerbGrain);
  }

  private floorPuff(outward: number, dust: number, strike: number): void {
    const m = this.m;
    const p = this.contact;
    const inset = -outward * floorInset;
    const count = Math.round((floorPuffs + strike) * this.thin);
    for (let k = 0; k < count; k++)
      this.puff(
        floorKind,
        read(p, 0) + read(m, 0) * floorAhead + read(m, 4) * inset,
        read(p, 1) + read(m, 1) * floorAhead + read(m, 5) * inset,
        read(p, 2),
        -outward,
        dust,
      );
  }

  private updateFilm(slot: number, pick: number): void {
    const film = read(this.film, slot);
    const rolling = Math.abs(this.speed);
    if (pick > 0) {
      const rate = pick * pickRate * Math.min(1, rolling / pickSpeed);
      this.film[slot] = film + (1 - film) * (1 - Math.exp(-rate * this.dt));
    } else
      this.film[slot] =
        film * Math.max(0, 1 - (rolling * this.dt) / cleanDistance);
  }

  private scuffing(slot: number, strike: number): boolean {
    const onKerb = this.wheel.surface === kerb;
    const remaining = onKerb
      ? Math.max(
          strike > scuffFrom ? scuffLength + strike * scuffPerStrike : 0,
          read(this.scuff, slot),
        )
      : 0;
    this.scuff[slot] = Math.max(0, remaining - Math.abs(this.speed) * this.dt);
    return remaining > 0 && this.wheel.load > minMarkLoad;
  }

  private markWheel(slot: number, i: number, strike: number): void {
    const w = this.wheel;
    const strength = Math.max(
      markStrength(w.slip, this.speed, w.load, w.surface === kerb),
      this.scuffing(slot, strike) ? scuffStrength : 0,
    );
    if (strength <= 0) {
      this.marks.lift(slot);
      return;
    }
    const m = this.m;
    const p = this.contact;
    this.marks.lay(
      slot,
      read(p, 0),
      read(p, 1),
      read(p, 2),
      read(m, 4),
      read(m, 5),
      read(m, 6),
      markWidths[i] ?? 0.14,
      strength,
    );
  }

  private puff(
    kind: PuffKind,
    ox: number,
    oy: number,
    oz: number,
    outward: number,
    dusty: number,
  ): void {
    const m = this.m;
    const fx = read(m, 0);
    const fy = read(m, 1);
    const sx = read(m, 4) * outward;
    const sy = read(m, 5) * outward;
    const back = random(0.05, 0.2);
    const out = random(0, 0.12);
    const carry = pick(kind.carry) * this.speed;
    const thrown = pick(kind.thrown);
    const scale = (2 - this.thin) * (0.75 + 0.35 * Math.min(1.5, dusty));
    const puff = this.spec;
    puff.x = ox - fx * back + sx * out;
    puff.y = oy - fy * back + sy * out;
    puff.z = oz + 0.08;
    puff.ground = oz;
    puff.vx = fx * carry + sx * thrown;
    puff.vy = fy * carry + sy * thrown;
    puff.vz = pick(kind.up);
    puff.start = kind.start;
    puff.peak = pick(kind.peak) * scale;
    puff.life =
      pick(kind.life) * (0.8 + 0.25 * Math.min(1.6, this.look.amount));
    puff.alpha = pick(kind.alpha) * Math.min(1.2, 0.6 + 0.5 * dusty);
    puff.drag = dustDrag;
    puff.rise = dustRise;
    const tint = this.look.tint;
    puff.r = tint[0];
    puff.g = tint[1];
    puff.b = tint[2];
    this.cloud.emit(puff);
    this.emitted += 1;
  }

  private throwFleck(outward: number, grain: GrainKind): void {
    if (!this.spray) return;
    const m = this.m;
    const p = this.contact;
    const carry = pick(grain.carry) * this.speed;
    const thrown = pick(grain.thrown) * outward;
    const tones = this.look.flecks;
    const fleck = this.fleck;
    fleck.x = read(p, 0) - read(m, 0) * random(0, 0.2);
    fleck.y = read(p, 1) - read(m, 1) * random(0, 0.2);
    fleck.z = read(p, 2) + 0.02;
    fleck.ground = read(p, 2);
    fleck.vx = read(m, 0) * carry + read(m, 4) * thrown;
    fleck.vy = read(m, 1) * carry + read(m, 5) * thrown;
    fleck.vz = pick(grain.up);
    fleck.size = pick(grain.size);
    fleck.tone =
      tones[Math.floor(Math.random() * tones.length)] ?? this.look.tint;
    this.spray.fling(fleck);
  }

  private shedding(): number {
    const w = this.wheel;
    if (Math.abs(this.speed) < marbleSpeed || w.surface !== 0 || w.side > 0)
      return 0;
    const slide = Math.max(
      0,
      Math.min(1, (w.slip - marbleSlip) / marbleSlipSpan),
    );
    return slide * Math.min(1.5, w.load / marbleLoad);
  }

  private shedMarbles(slot: number): void {
    const shed = this.shedding();
    if (shed <= 0) {
      this.marbleOwed[slot] = 0;
      return;
    }
    const owed = read(this.marbleOwed, slot) + shed * marbleRate * this.dt;
    const count = Math.floor(owed);
    this.marbleOwed[slot] = owed - count;
    const m = this.m;
    const p = this.contact;
    const outside = this.yawRate > 0 ? -1 : 1;
    for (let k = 0; k < count; k++) {
      const carry = random(0.45, 0.85) * this.speed;
      const thrown = random(3, 9) * outside;
      this.marbles.fling(
        read(p, 0),
        read(p, 1),
        read(p, 2) + 0.05,
        read(m, 0) * carry + read(m, 4) * thrown,
        read(m, 1) * carry + read(m, 5) * thrown,
        random(0.6, 2.2),
        read(p, 2),
        random(marbleSizeLow, marbleSizeHigh),
      );
    }
  }

  remember(): Restore {
    const {
      lastTime,
      emitted,
      jumped,
      yawRate,
      near,
      thin,
      pace,
      speed,
      dt,
      film,
      lastSurface,
      lastHeight,
      owed,
      marbleOwed,
      grainOwed,
      cooldown,
      scuff,
      lastX,
      lastY,
      lastHeading,
      seen,
      cloud,
    } = this;
    return rememberFields(this, {
      lastTime,
      emitted,
      jumped,
      yawRate,
      near,
      thin,
      pace,
      speed,
      dt,
      film,
      lastSurface,
      lastHeight,
      owed,
      marbleOwed,
      grainOwed,
      cooldown,
      scuff,
      lastX,
      lastY,
      lastHeading,
      seen,
      cloud,
    });
  }
}
