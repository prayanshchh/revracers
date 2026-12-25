import * as THREE from "three/webgpu";
import { lapBins, moodMap, sightReach } from "./crowd-pose.ts";
import { locate } from "./trackside-props.ts";
import { type Station, wrap } from "./training-layout.ts";
import { rememberFields, type Restore } from "./session-state.ts";

const channels = 4;
const seenFrom = 170;
const seenTo = 95;
const loudFrom = 75;
const loudTo = 28;
const riseFrom = 135;
const riseTo = 42;
const riseUp = 1 / 1.5;
const riseDown = 1 / 4.2;
const heatUp = 1 / 0.7;
const heatDown = 1 / 2.6;
const sweep = 7;
const settleStep = 4;
const slow = 6;
const quick = 32;
const fastest = 110;
const plainPass = 0.7;
const leaderCheer = 0.24;
const duelCheer = 0.2;
const duelGap = 28;
const gridCheer = 0.5;
const gridCars = 6;
const gridReach = 260;

export interface LapPlace {
  s: number;
  away: number;
  tx: number;
  tz: number;
  x: number;
  z: number;
}

export class LapFinder {
  private readonly turn: number;

  constructor(
    private readonly list: Station[],
    readonly length: number,
  ) {
    const [first, second] = list;
    const along =
      first && second
        ? (second.x - first.x) * first.lz - (second.z - first.z) * first.lx
        : 1;
    this.turn = Math.sign(along) || 1;
  }

  find(x: number, z: number): LapPlace | null {
    const station = locate(this.list, x, z)?.station;
    if (!station) return null;
    const tx = station.lz * this.turn;
    const tz = -station.lx * this.turn;
    return {
      s: station.s + (x - station.x) * tx + (z - station.z) * tz,
      away: Math.hypot(station.x - x, station.z - z),
      tx,
      tz,
      x: station.x,
      z: station.z,
    };
  }
}

interface Runner {
  s: number;
  speed: number;
  gone: number;
  cheer: number;
}

const ramp = (from: number, to: number, value: number): number => {
  const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

const passing = (
  offset: number,
  from: number,
  full: number,
  until: number,
  to: number,
): number =>
  offset < 0 ? ramp(-from, -full, offset) : 1 - ramp(until, to, offset);

const eased = (from: number, to: number, up: number, down: number): number =>
  Math.max(from - down, Math.min(from + up, to));

interface Feeling {
  rise: number;
  heat: number;
  look: number;
  seen: boolean;
}

export class CrowdMood {
  readonly map = moodMap();
  private readonly runners = new Map<number, Runner>();
  private before = -1;

  constructor(private readonly laps: LapFinder) {}

  private offset(car: number, bin: number): number {
    const { length } = this.laps;
    return wrap(car - bin + length / 2, length) - length / 2;
  }

  private follow(index: number, at: THREE.Vector3, dt: number): Runner | null {
    const known = this.runners.get(index);
    const found = this.laps.find(at.x, at.z);
    if (!found || found.away > 40) return null;
    const step = known ? this.offset(found.s, known.s) : 0;
    const pace = Math.min(fastest, Math.abs(step) / Math.max(dt, 1e-3));
    const runner = {
      s: found.s,
      speed: known
        ? known.speed + (pace - known.speed) * Math.min(1, dt * 3)
        : 0,
      gone: known ? known.gone + step : this.offset(found.s, 0),
      cheer: 0,
    };
    this.runners.set(index, runner);
    return runner;
  }

  private weigh(runners: Runner[], leader: Runner | undefined): void {
    for (const runner of runners) {
      const rolling = ramp(slow, quick, runner.speed);
      const near = (reach: number) =>
        runners.filter(
          (other) =>
            other !== runner &&
            Math.abs(this.offset(other.s, runner.s)) < reach,
        );
      const duel = near(duelGap).length > 0 ? duelCheer : 0;
      const waiting =
        runner.speed < slow && near(gridReach).length >= gridCars
          ? gridCheer
          : 0;
      runner.cheer = Math.max(
        waiting,
        rolling * (plainPass + duel + (runner === leader ? leaderCheer : 0)),
      );
    }
  }

  update(places: THREE.Vector3[], now: number): void {
    const fresh = this.before < 0;
    const dt = fresh ? 0 : Math.min(0.1, Math.max(0, now - this.before));
    this.before = now;
    const runners = places
      .map((place, index) => this.follow(index, place, dt))
      .filter((runner) => runner !== null);
    this.weigh(
      runners,
      runners.reduce<Runner | undefined>(
        (first, runner) =>
          !first || runner.gone > first.gone ? runner : first,
        undefined,
      ),
    );
    this.spread(runners, dt, fresh);
  }

  private felt(runners: Runner[], s: number): Feeling {
    const feeling: Feeling = { rise: 0, heat: 0, look: 0, seen: false };
    let nearest = Infinity;
    for (const { s: at, cheer } of runners) {
      const offset = this.offset(at, s);
      if (Math.abs(offset) > sightReach) continue;
      const rise = cheer * passing(offset, riseFrom, 70, 10, riseTo);
      const heat = cheer * passing(offset, seenFrom, loudFrom, loudTo, seenTo);
      feeling.rise = Math.max(feeling.rise, rise);
      feeling.heat = Math.max(feeling.heat, heat);
      const pull = Math.abs(offset + 12) / (0.35 + cheer);
      if (pull >= nearest || cheer <= 0.05) continue;
      nearest = pull;
      feeling.look = offset / sightReach;
      feeling.seen = true;
    }
    return feeling;
  }

  private spread(runners: Runner[], dt: number, fresh: boolean): void {
    const data = this.map.image.data as Float32Array;
    const steps = fresh ? settleStep : dt;
    for (let bin = 0; bin < lapBins; bin++) {
      const s = ((bin + 0.5) / lapBins) * this.laps.length;
      const { rise, heat, look, seen } = this.felt(runners, s);
      const now = data.subarray(bin * channels, (bin + 1) * channels);
      const [wasRise, wasHeat, wasLook, wasSeen] = now as unknown as [
        number,
        number,
        number,
        number,
      ];
      now[0] = eased(wasRise, rise, steps * riseUp, steps * riseDown);
      now[1] = eased(wasHeat, heat, steps * heatUp, steps * heatDown);
      if (seen)
        now[2] = wasLook + (look - wasLook) * Math.min(1, steps * sweep);
      now[3] = eased(wasSeen, seen ? 1 : 0, steps * 2.2, steps * 0.9);
    }
    this.map.needsUpdate = true;
  }

  remember(): Restore {
    const { before, runners, map } = this;
    const restore = rememberFields(this, { before, runners });
    const feeling = rememberFields(map.image, { data: map.image.data });
    return () => {
      restore();
      feeling();
      map.needsUpdate = true;
    };
  }
}
