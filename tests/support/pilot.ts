import { readFileSync } from "node:fs";
import path from "node:path";
import { repoRoot } from "./repo.ts";
import type { SpeedDreams } from "./speed-dreams.ts";
import {
  type RaceSystems,
  speedIndex,
  startRace,
  tyreReader,
} from "./race-systems.ts";

interface Line {
  x: number[];
  z: number[];
  profile: { speed: number[] };
}

interface Frame {
  origin: number[];
  heading: number;
}

const trackFile = (track: string, file: string) =>
  readFileSync(path.join(repoRoot, "content/tracks", track, file), "utf8");

const opening = JSON.parse(
  trackFile("hill-country", "racing-line.json"),
) as Line;
const wheelbase = 3.5;
const steerLock = (30 * Math.PI) / 180;
const distanceIndex = 53;
const toMiddleIndex = 54;
const lapIndex = 49;
const lastLapIndex = 51;

function frameOf(m: RaceSystems): Float64Array {
  return new Float64Array(m.HEAPF64.buffer, m._sdFrame(), 88);
}

function lineIndex(distance: number, length: number, count: number): number {
  const wrapped = ((distance % length) + length) % length;
  return Math.min(count - 1, Math.floor((wrapped / length) * count));
}

export function driveTowards(
  m: SpeedDreams,
  f: Float64Array,
  [px, py]: [number, number],
  room: number,
): void {
  const speed = Math.abs(f[speedIndex] ?? 0);
  const dx = px - (f[13] ?? 0);
  const dy = py - (f[14] ?? 0);
  const angle = Math.atan2(dy, dx) - Math.atan2(f[2] ?? 0, f[1] ?? 1);
  const reach = Math.max(1, Math.hypot(dx, dy));
  const steer =
    Math.atan((2 * wheelbase * Math.sin(angle)) / reach) / steerLock;
  m._sdInputAnalog(
    1,
    Math.max(-1, Math.min(1, steer)),
    Math.max(0, Math.min(1, room * 0.5)),
    speed > 1 ? Math.max(0, Math.min(1, -room * 0.35)) : 0,
  );
  m._sdStep(1);
}

export class Pilot {
  private readonly length: number;
  private readonly startX: number;
  private readonly startY: number;
  private readonly frame: Frame;
  private readonly count: number;
  offset = 0;
  cap = Infinity;

  constructor(
    private readonly m: RaceSystems,
    public scale: number,
    private readonly line: Line = opening,
    track = "hill-country",
  ) {
    this.frame = JSON.parse(trackFile(track, "sd-frame.json")) as Frame;
    this.count = line.x.length;
    this.length = m._sdTrackLength();
    const out = m._malloc(12);
    m._sdTrackLocal2Global(0, 0, out);
    const [x = 0, y = 0] = new Float32Array(m.HEAPF32.buffer, out, 3);
    this.startX = x;
    this.startY = y;
    m._sdInputSteerDirect(1);
  }

  private world(index: number): [number, number] {
    const [ox = 0, , oz = 0] = this.frame.origin;
    const next = (index + 1) % this.count;
    const dx = (this.line.x[next] ?? 0) - (this.line.x[index] ?? 0);
    const dz = (this.line.z[next] ?? 0) - (this.line.z[index] ?? 0);
    const size = Math.hypot(dx, dz) || 1;
    const x = (this.line.x[index] ?? 0) - ox + (dz / size) * this.offset;
    const y = -((this.line.z[index] ?? 0) - (dx / size) * this.offset) + oz;
    const c = Math.cos(-this.frame.heading);
    const s = Math.sin(-this.frame.heading);
    return [this.startX + c * x - s * y, this.startY + s * x + c * y];
  }

  private targetSpeed(distance: number, speed: number): number {
    const at = (d: number) =>
      (this.line.profile.speed[lineIndex(d, this.length, this.count)] ?? 0) *
      this.scale;
    return Math.min(at(distance + speed * 0.25), at(distance) + 3, this.cap);
  }

  tick(): void {
    const f = frameOf(this.m);
    const distance = f[distanceIndex] ?? 0;
    const speed = Math.abs(f[speedIndex] ?? 0);
    const look = Math.max(8, speed * 0.45);
    driveTowards(
      this.m,
      f,
      this.world(lineIndex(distance + look, this.length, this.count)),
      this.targetSpeed(distance, speed) - speed,
    );
  }

  driveUntil(done: () => boolean, limit = 400000): void {
    for (let tick = 0; tick < limit && !done(); tick++) this.tick();
  }

  distance(): number {
    return frameOf(this.m)[distanceIndex] ?? 0;
  }

  lapsDone(): number {
    return frameOf(this.m)[lapIndex] ?? 0;
  }

  lastLapTime(): number {
    return frameOf(this.m)[lastLapIndex] ?? 0;
  }

  offLine(): number {
    const f = frameOf(this.m);
    const index = lineIndex(this.distance(), this.length, this.count);
    const [x, y] = this.world(index);
    const [nextX, nextY] = this.world((index + 1) % this.count);
    const [dx, dy] = [nextX - x, nextY - y];
    return Math.abs(
      (((f[13] ?? 0) - x) * dy - ((f[14] ?? 0) - y) * dx) / Math.hypot(dx, dy),
    );
  }

  offTrack(): number {
    return Math.abs(frameOf(this.m)[toMiddleIndex] ?? 0);
  }
}

type Analog = RaceSystems["_sdInputAnalog"];

export async function driveLap(
  through: ((send: Analog) => Analog) | null,
): Promise<number> {
  const m = await startRace({ wear: 0 });
  m._sdStep(1000);
  const pilot = new Pilot(m, 0.95);
  if (through) {
    m._sdInputSteerDirect(0);
    m._sdInputStick(2);
    m._sdInputAnalog = through(m._sdInputAnalog.bind(m));
  }
  pilot.driveUntil(() => pilot.lapsDone() >= 2, 80_000);
  return pilot.lastLapTime();
}

export interface Stint {
  lapsToWear: number;
  wearPerLap: number;
}

export async function runStint(
  compound: number,
  scale: number,
  wear: number,
): Promise<Stint> {
  const m = await startRace({ compound, fuel: 100, race: true });
  const tyres = tyreReader(m);
  m._sdStep(1000);
  const pilot = new Pilot(m, scale);
  const worst = () => {
    const t = tyres();
    return Math.max(t.wear(0), t.wear(1), t.wear(2), t.wear(3));
  };
  const fresh = () => {
    const t = tyres();
    return Math.min((t.grip(0) + t.grip(1)) / 2, (t.grip(2) + t.grip(3)) / 2);
  };
  const reference = fresh();
  let lastLap = pilot.lapsDone();
  let laps = 0;
  let tick = 0;
  pilot.driveUntil(() => {
    if (tick++ % 500 === 0)
      pilot.scale = scale * Math.sqrt(Math.min(1, fresh() / reference));
    if (pilot.lapsDone() !== lastLap) {
      lastLap = pilot.lapsDone();
      if (lastLap >= 2) laps++;
    }
    return worst() >= wear;
  }, 5000000);
  return { lapsToWear: laps, wearPerLap: wear / Math.max(1, laps) };
}
