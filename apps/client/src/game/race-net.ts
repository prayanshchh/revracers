import {
  type CarSync,
  controlFields,
  controlOffset,
  decodeState,
  netFields,
  type Service,
  snapshotHeader,
  tickMs,
} from "../../../api/src/race-drive.ts";
import { type InputEntry, inputSize } from "../../../api/src/race-inputs.ts";

export interface NetModule {
  HEAPF64: Float64Array;
  _malloc(size: number): number;
  _free(pointer: number): void;
  _sdStep(count: number): number;
  _sdCarInput(index: number, values: number): number;
  _sdCarsPose(values: number, count: number): void;
  _sdCarPhysicsHash(index: number, out: number): void;
  _sdCarsNet(out: number): number;
  _sdCarStateAdopt(index: number, state: number): number;
  _sdCarResimBegin(currentTime: number, lastRobot: number): void;
  _sdCarResimStep(index: number): void;
  _sdCarResimEnd(): void;
  _sdCarPitService(
    index: number,
    fuel: number,
    frontWing: number,
    compound: number,
  ): void;
  _sdFieldPuppet(index: number, on: number): void;
  _sdRaceControlImpose(values: number): void;
}

export interface Snapshot {
  tick: number;
  hashes: number[];
  cars: Float32Array;
  count: number;
  control: Float64Array | null;
}

const net = {
  x: 0,
  yaw: 5,
  vx: 6,
  vyaw: 11,
  ax: 12,
  ayaw: 15,
  steer: 16,
  accel: 17,
  brake: 18,
  gear: 19,
  rpm: 20,
  compound: 21,
  flap: 22,
  energy: 23,
  state: 24,
  visible: 25,
} as const;

const poseFields = 17;
const longestGuess = 0.5;
const settleSeconds = 0.12;
const snapDistance = 6;

export function readSnapshot(buffer: ArrayBuffer): Snapshot {
  const view = new DataView(buffer);
  const tick = view.getUint32(0, true);
  const count = view.getUint16(4, true);
  const humans = view.getUint16(6, true);
  const hashes = Array.from({ length: humans }, (_, k) =>
    view.getUint32(snapshotHeader + k * 4, true),
  );
  const cars = new Float32Array(
    buffer.slice(
      snapshotHeader + humans * 4,
      snapshotHeader + humans * 4 + count * netFields * 4,
    ),
  );
  const at = controlOffset(count, humans);
  const control =
    buffer.byteLength >= at + controlFields * 8
      ? Float64Array.from({ length: controlFields }, (_, k) =>
          view.getFloat64(at + k * 8, true),
        )
      : null;
  return { tick, hashes, cars, count, control };
}

export class RaceControlFollower {
  private readonly buffer: number;
  private lastTick = -1;

  constructor(private readonly module: NetModule) {
    this.buffer = module._malloc(controlFields * 8);
  }

  heard(snapshot: Snapshot): void {
    if (!snapshot.control || snapshot.tick <= this.lastTick) return;
    this.lastTick = snapshot.tick;
    this.module.HEAPF64.set(snapshot.control, this.buffer / 8);
    this.module._sdRaceControlImpose(this.buffer);
  }
}

function wrapAngle(angle: number): number {
  return Math.atan2(Math.sin(angle), Math.cos(angle));
}

interface Guess {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

export class RemoteCars {
  private latest: Snapshot | null = null;
  private readonly offsets: Guess[];
  private readonly buffer: number;
  private lastTick = 0;

  constructor(
    private readonly module: NetModule,
    readonly own: number,
    readonly count: number,
  ) {
    this.buffer = module._malloc(count * poseFields * 8);
    this.offsets = Array.from({ length: count }, () => ({
      x: 0,
      y: 0,
      z: 0,
      yaw: 0,
    }));
    for (let index = 0; index < count; index++)
      if (index !== own) module._sdFieldPuppet(index, 1);
  }

  get snapshot(): Snapshot | null {
    return this.latest;
  }

  heard(snapshot: Snapshot): void {
    if (this.latest && snapshot.tick <= this.latest.tick) return;
    const before = this.latest;
    this.latest = snapshot;
    if (!before) return;
    for (let index = 0; index < this.count; index++)
      if (index !== this.own) this.blend(before, snapshot, index);
  }

  private blend(before: Snapshot, snapshot: Snapshot, index: number): void {
    const old = this.guess(before, index, this.lastTick);
    const fresh = this.guess(snapshot, index, this.lastTick);
    const offset = this.offsets[index];
    if (!old || !fresh || !offset) return;
    const dx = old.x + offset.x - fresh.x;
    const dy = old.y + offset.y - fresh.y;
    const dz = old.z + offset.z - fresh.z;
    const keep = Math.hypot(dx, dy, dz) > snapDistance ? 0 : 1;
    offset.x = dx * keep;
    offset.y = dy * keep;
    offset.z = dz * keep;
    offset.yaw = wrapAngle(old.yaw + offset.yaw - fresh.yaw) * keep;
  }

  private guess(snapshot: Snapshot, index: number, tick: number): Guess | null {
    const at = index * netFields;
    const c = snapshot.cars;
    if (at + netFields > c.length) return null;
    const t = Math.min(
      longestGuess,
      Math.max(0, ((tick - snapshot.tick) * tickMs) / 1000),
    );
    const v = (k: number) => c[at + k] ?? 0;
    return {
      x: v(0) + v(6) * t + 0.5 * v(12) * t * t,
      y: v(1) + v(7) * t + 0.5 * v(13) * t * t,
      z: v(2) + v(8) * t + 0.5 * v(14) * t * t,
      yaw: v(5) + v(11) * t + 0.5 * v(15) * t * t,
    };
  }

  pose(tick: number): void {
    const snapshot = this.latest;
    if (!snapshot) return;
    const decay = Math.exp(
      -(Math.max(0, tick - this.lastTick) * tickMs) / 1000 / settleSeconds,
    );
    this.lastTick = tick;
    const t = Math.min(
      longestGuess,
      Math.max(0, ((tick - snapshot.tick) * tickMs) / 1000),
    );
    const out = new Float64Array(
      this.module.HEAPF64.buffer,
      this.buffer,
      this.count * poseFields,
    );
    let written = 0;
    for (let index = 0; index < this.count; index++) {
      if (index === this.own) continue;
      const guess = this.guess(snapshot, index, tick);
      const offset = this.offsets[index];
      if (!guess || !offset) continue;
      offset.x *= decay;
      offset.y *= decay;
      offset.z *= decay;
      offset.yaw *= decay;
      const c = snapshot.cars;
      const at = index * netFields;
      const v = (k: number) => c[at + k] ?? 0;
      const row = written * poseFields;
      out[row] = index;
      out[row + 1] = guess.x + offset.x;
      out[row + 2] = guess.y + offset.y;
      out[row + 3] = guess.z + offset.z;
      out[row + 4] = v(3);
      out[row + 5] = v(4);
      out[row + 6] = wrapAngle(guess.yaw + offset.yaw);
      out[row + 7] = v(6) + v(12) * t;
      out[row + 8] = v(7) + v(13) * t;
      out[row + 9] = v(8) + v(14) * t;
      out[row + 10] = v(9);
      out[row + 11] = v(10);
      out[row + 12] = v(11) + v(15) * t;
      out[row + 13] = v(net.steer);
      out[row + 14] = v(net.accel);
      out[row + 15] = v(net.brake);
      out[row + 16] = v(net.gear);
      written += 1;
    }
    this.module._sdCarsPose(this.buffer, written);
  }

  dress(cars: Float64Array, stride: number, local: (index: number) => number) {
    const snapshot = this.latest;
    if (!snapshot) return;
    for (let index = 0; index < this.count; index++) {
      if (index === this.own) continue;
      const at = index * netFields;
      const row = local(index) * stride;
      const v = (k: number) => snapshot.cars[at + k] ?? 0;
      cars[row + 43] = v(net.rpm);
      cars[row + 44] = v(net.gear);
      cars[row + 45] = v(net.compound);
      cars[row + 46] = v(net.visible);
      cars[row + 49] = v(net.flap);
      cars[row + 50] = v(net.energy);
    }
  }
}

interface Held {
  tick: number;
  hash: number;
  pose: number[];
}

export type Verdict = "same" | "close" | "off";

const keptHashes = 256;
const keptTicks = 6000;
const closeMetres = 0.03;
const closeSpeed = 0.05;
const closeYaw = 0.003;

function poseOf(cars: ArrayLike<number>, index: number): number[] {
  const at = index * netFields;
  return [0, 1, 2, 6, 7, 8, 5].map((k) => cars[at + k] ?? 0);
}

function apart(a: number[], b: number[], from: number, to: number): number {
  let sum = 0;
  for (let k = from; k < to; k++) sum += ((a[k] ?? 0) - (b[k] ?? 0)) ** 2;
  return Math.sqrt(sum);
}

function closeTo(a: number[], b: number[]): boolean {
  const yaw = Math.abs(wrapAngle(apart(a, b, 6, 7)));
  return (
    apart(a, b, 0, 3) < closeMetres &&
    apart(a, b, 3, 6) < closeSpeed &&
    yaw < closeYaw
  );
}

export class OwnCar {
  private readonly hashes: Held[] = [];
  private readonly entries: InputEntry[] = [];
  private readonly services: Service[] = [];
  private readonly scratch: number;
  private readonly input: number;
  private readonly cars: number;
  mismatches = 0;
  syncs = 0;
  error = 0;

  constructor(
    private readonly module: NetModule,
    readonly index: number,
    count: number,
  ) {
    this.scratch = module._malloc(16);
    this.input = module._malloc(inputSize * 8);
    this.cars = module._malloc(count * netFields * 8);
  }

  physicsHash(): number {
    this.module._sdCarPhysicsHash(this.index, this.scratch);
    return (
      new Float64Array(this.module.HEAPF64.buffer, this.scratch, 2)[0] ?? 0
    );
  }

  private pose(): number[] {
    const count = this.module._sdCarsNet(this.cars);
    return poseOf(
      new Float64Array(
        this.module.HEAPF64.buffer,
        this.cars,
        count * netFields,
      ),
      this.index,
    );
  }

  record(tick: number): void {
    this.hashes.push({ tick, hash: this.physicsHash(), pose: this.pose() });
    if (this.hashes.length > keptHashes) this.hashes.shift();
  }

  logged(entry: InputEntry): void {
    this.entries.push(entry);
    const oldest = (entry[0] ?? 0) - keptTicks;
    while (this.entries.length > 1 && (this.entries[1]?.[0] ?? 0) <= oldest)
      this.entries.shift();
  }

  serviced(service: Service): void {
    this.services.push(service);
    if (this.services.length > 16) this.services.shift();
  }

  verdict(snapshot: Snapshot, slot: number): Verdict | null {
    const mine = this.hashes.find((held) => held.tick === snapshot.tick);
    const theirs = snapshot.hashes[slot];
    if (!mine || theirs === undefined) return null;
    const server = poseOf(snapshot.cars, this.index);
    this.error = Math.hypot(
      (mine.pose[0] ?? 0) - (server[0] ?? 0),
      (mine.pose[1] ?? 0) - (server[1] ?? 0),
    );
    if (mine.hash === theirs) return "same";
    this.mismatches += 1;
    return closeTo(mine.pose, server) ? "close" : "off";
  }

  adopt(sync: CarSync, now: number): void {
    const bytes = decodeState(sync.state);
    const pointer = this.module._malloc(bytes.length);
    new Uint8Array(this.module.HEAPF64.buffer, pointer, bytes.length).set(
      bytes,
    );
    this.module._sdCarStateAdopt(this.index, pointer);
    this.module._free(pointer);
    this.module._sdCarResimBegin(sync.clock[0], sync.clock[1]);
    let next = this.entries.findIndex((entry) => (entry[0] ?? 0) >= sync.tick);
    if (next < 0) next = this.entries.length;
    for (let tick = sync.tick; tick < now; tick++) {
      this.serveAt(tick);
      next = this.feedAt(tick, next);
      this.module._sdCarResimStep(this.index);
    }
    this.module._sdCarResimEnd();
    this.hashes.length = 0;
    this.syncs += 1;
  }

  private serveAt(tick: number): void {
    for (const service of this.services)
      if (service.tick === tick)
        this.module._sdCarPitService(
          this.index,
          service.fuel,
          service.wing ? 1 : 0,
          service.compound,
        );
  }

  private feedAt(tick: number, from: number): number {
    const values = new Float64Array(
      this.module.HEAPF64.buffer,
      this.input,
      inputSize,
    );
    let next = from;
    let entry = this.entries[next];
    while (entry?.[0] === tick) {
      for (let k = 0; k < inputSize; k++) values[k] = entry[k + 1] ?? 0;
      this.module._sdCarInput(this.index, this.input);
      next += 1;
      entry = this.entries[next];
    }
    return next;
  }
}

interface Sample {
  rtt: number;
  offset: number;
}

const keptSamples = 16;
const marginMs = 12;
const mostMargin = 120;
const leastLead = 2;
const mostLead = 200;

export class RaceClock {
  private readonly samples: Sample[] = [];
  private extra = 0;
  startAt: number | null = null;

  get synced(): boolean {
    return this.samples.length > 0;
  }

  get sampled(): number {
    return this.samples.length;
  }

  get rtt(): number {
    const sorted = this.samples.map((each) => each.rtt).sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)] ?? 0;
  }

  private get jitter(): number {
    const rtts = this.samples.map((each) => each.rtt);
    if (rtts.length === 0) return 0;
    return Math.max(...rtts) - Math.min(...rtts);
  }

  private get offset(): number {
    let best: Sample | null = null;
    for (const each of this.samples)
      if (!best || each.rtt < best.rtt) best = each;
    return best?.offset ?? 0;
  }

  sample(sentAt: number, serverNow: number, heardAt: number): void {
    const rtt = Math.max(0, heardAt - sentAt);
    this.samples.push({ rtt, offset: serverNow - (sentAt + rtt / 2) });
    if (this.samples.length > keptSamples) this.samples.shift();
  }

  late(ticks: number): void {
    if (ticks > 0)
      this.extra = Math.min(mostMargin, this.extra + ticks * tickMs + 2);
    else this.extra = Math.max(0, this.extra - 0.5);
  }

  get lead(): number {
    const ms = this.rtt / 2 + Math.min(this.jitter, 40) + marginMs + this.extra;
    return Math.min(mostLead, Math.max(leastLead, Math.ceil(ms / tickMs)));
  }

  serverNow(clientNow: number): number {
    return clientNow + this.offset;
  }

  target(clientNow: number): number | null {
    if (this.startAt === null || !this.synced) return null;
    const tick = Math.floor(
      (this.serverNow(clientNow) - this.startAt) / tickMs,
    );
    return Math.max(0, tick + this.lead);
  }
}
