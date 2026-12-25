import {
  type Beat,
  type Choice,
  clearBearing,
  looksAcross,
  rankCameras,
  type Taste,
} from "./camera-choice.ts";
import { type Beside, heading } from "./camera-operator.ts";
import { type Mount, mounts } from "./car-cameras.ts";
import { type Air, clearAir } from "./clear-air.ts";
import type { Room } from "./open-road.ts";
import type { PitLayout } from "./pitstop.ts";
import {
  clearAround,
  covered,
  differs,
  framed,
  holds,
  outshone,
  plain,
  plannedPose,
  type Shot,
  shoot,
  smallestLook,
  trackside,
} from "./reel-shots.ts";
import type { ReplayTape, Spot } from "./replay.ts";
import type { TvCamera, TvCoverage } from "./tv-cameras.ts";

export interface Ground {
  coverage: TvCoverage;
  room: Room;
  pit: Pick<PitLayout, "side" | "pitWall" | "boxLateral">;
  flags: Spot[];
  light: Spot;
  air: Air;
}

export interface Ask extends Beat {
  landmark?: { at: Spot; time: number };
  least?: number;
  alone?: number;
  packed?: boolean;
  unlike?: Shot[];
}

interface Path extends Pick<Beside, "reach" | "rise" | "from" | "to" | "room"> {
  nearest?: number;
}

const helicopter = { radius: 62, height: 34, sweep: 0.05, room: 3.9 };
const paths = {
  sideOn: { reach: 7.4, rise: 0.8, from: 6.5, to: -3, room: 0.62 },
  highSide: { reach: 6.6, rise: 2.3, from: 8, to: 1.5, room: 0.62 },
  highQuarter: {
    reach: 5.4,
    rise: 2.4,
    from: 9,
    to: 4,
    room: 0.62,
    nearest: 2.2,
  },
  escort: { reach: 3.9, rise: 1.5, from: 10.5, to: 7, room: 0.8, nearest: 1 },
  overtaken: {
    reach: 4.6,
    rise: 1.8,
    from: 11,
    to: 8.5,
    room: 1.2,
    nearest: 1,
  },
  behind: { reach: 5, rise: 2.2, from: -9, to: -4.5, room: 0.62, nearest: 2.2 },
  inFront: { reach: 3.4, rise: 2, from: 13, to: 10, room: 0.75, nearest: 0.5 },
} satisfies Record<string, Path>;
export type PathName = keyof typeof paths;
const floodlit = 0.87;
const nearestBeside = 3.2;
const besideTries = [
  [1, 1],
  [1.3, 1],
  [1.6, 1],
  [1, 1.3],
  [1, 1.6],
  [1, 2],
] as const;
const wallMargin = 1;
const wallTouch = 0.7;
const lensClear = 3.6;
const hoverHeight = 3.4;
const hoverMargin = 1.5;
const sightMargin = 0.8;
const hovers = [
  [0.5, 3],
  [0.5, -3],
  [0.9, 3],
  [0.9, -3],
] as const;
const hoverRooms = [1.1, 1.5, 2];
const sameSpot = 25;
const worthCalm = 0.8;

interface Memory {
  used: TvCamera[];
  lastEye: Spot | null;
  rode: Set<Mount>;
}

function copied({ used, lastEye, rode }: Memory): Memory {
  return { used: [...used], lastEye, rode: new Set(rode) };
}

export class ReelViews {
  private used: TvCamera[] = [];
  private lastEye: Spot | null = null;
  private rode = new Set<Mount>();
  private rodeBefore = new Set<Mount>();

  constructor(private readonly ground: Ground) {}

  get trackSide(): number {
    return -(this.ground.pit.side ?? 1);
  }

  get underLamps(): boolean {
    return this.ground.light[2] > floodlit;
  }

  get wet(): boolean {
    return this.ground.air.wet;
  }

  clear(tape: ReplayTape, shot: Shot): boolean {
    return clearAir(tape, shot, this.ground.air);
  }

  begin(): void {
    if (this.rode.size > 0) this.rodeBefore = this.rode;
    this.rode = new Set();
  }

  attempt(film: () => Shot[]): Shot[] {
    const { used, lastEye, rode } = this;
    this.used = [...used];
    this.rode = new Set(rode);
    const shots = film();
    if (shots.length === 0) Object.assign(this, { used, lastEye, rode });
    return shots;
  }

  remembered(film: () => Shot[]): () => Shot[] {
    let told: { shots: Shot[]; after: Memory } | null = null;
    return () => {
      const { shots, after } = (told ??= {
        shots: film(),
        after: this.memory(),
      });
      Object.assign(this, copied(after));
      return shots;
    };
  }

  private memory(): Memory {
    const { used, lastEye, rode } = this;
    return copied({ used, lastEye, rode });
  }

  private repeated(camera: TvCamera): number {
    if (this.used.at(-1) === camera) return Infinity;
    if (this.used.includes(camera)) return 3;
    const last = this.lastEye;
    if (!last) return 0;
    const moved = Math.hypot(camera.eye[0] - last[0], camera.eye[1] - last[1]);
    return moved < sameSpot ? 0.8 : 0;
  }

  pick(tape: ReplayTape, ask: Ask, taste: Taste): Choice | null {
    const { coverage } = this.ground;
    const ranked = rankCameras(tape, coverage, ask, taste, (camera) =>
      this.repeated(camera),
    );
    let first: Choice | null = null;
    for (const choice of ranked) {
      if (first && choice.score <= first.score - worthCalm) break;
      const shot = trackside(ask, choice.camera);
      if (!clearAround(tape, coverage, shot) || !this.shows(tape, ask, shot))
        continue;
      if (!outshone(tape, shot) && !covered(tape, shot)) return choice;
      first ??= choice;
    }
    return first;
  }

  filmed(beat: Beat, camera: TvCamera): Shot {
    this.used.push(camera);
    this.lastEye = camera.eye;
    return trackside(beat, camera);
  }

  trackside(tape: ReplayTape, ask: Ask, taste: Taste): Shot | null {
    const pick = this.pick(tape, ask, taste);
    return pick && this.filmed(ask, pick.camera);
  }

  aerial(tape: ReplayTape, beat: Beat): Shot | null {
    const { coverage } = this.ground;
    const bearing = clearBearing(tape, coverage, beat, helicopter);
    if (bearing === null) return null;
    const aerial = { ...helicopter, bearing, begin: beat.from };
    const shot = shoot(beat, { kind: "aerial", aerial });
    return this.clear(tape, shot) ? shot : null;
  }

  beside(tape: ReplayTape, ask: Ask, name?: PathName): Shot | null {
    const [car = 0, other = car] = ask.cars;
    if (other !== car)
      return this.alongside(
        tape,
        ask,
        paths[name ?? "highQuarter"],
        sideOf(tape, ask, car, other),
      );
    const path = paths[name ?? (this.underLamps ? "highSide" : "sideOn")];
    const first = this.underLamps ? this.litSide(tape, ask) : this.trackSide;
    return (
      this.alongside(tape, ask, path, first) ??
      this.alongside(tape, ask, path, -first)
    );
  }

  nearIsLit(tape: ReplayTape, beat: Beat): boolean {
    const [car = 0, other = car] = beat.cars;
    return sideOf(tape, beat, car, other) === this.litSide(tape, beat);
  }

  private litSide(tape: ReplayTape, { from, to, cars }: Beat): number {
    const along = heading(tape, (from + to) / 2, cars[0] ?? 0);
    const { light } = this.ground;
    return along[0] * light[1] - along[1] * light[0] > 0 ? 1 : -1;
  }

  private alongside(
    tape: ReplayTape,
    ask: Ask,
    path: Path,
    side: number,
  ): Shot | null {
    const [car = 0] = ask.cars;
    const spare = Math.min(
      ...looksAcross(ask).map((time) => this.gap(tape, time, car, side)),
    );
    const reach = Math.min(path.reach, spare - wallMargin);
    const { nearest = nearestBeside, rise } = path;
    if (reach < nearest) return null;
    const span = { begin: ask.from, end: ask.to };
    const shots = besideTries.map(([wider, farther]) => {
      const room = path.room * wider;
      const from = path.from * farther;
      const to = path.to * farther;
      const beside = { ...span, from, to, rise, side, reach, room };
      return shoot(ask, { kind: "beside", beside });
    });
    const good = shots.find(
      (shot) => plain(tape, shot) && this.shows(tape, ask, shot),
    );
    return good && !this.crowded(tape, good) ? good : null;
  }

  private shows(tape: ReplayTape, ask: Ask, shot: Shot): boolean {
    const { landmark, unlike = [] } = ask;
    if (
      landmark &&
      !framed(plannedPose(tape, shot, landmark.time), landmark.at)
    )
      return false;
    return (
      holds(tape, shot) &&
      !this.walled(tape, shot) &&
      this.clear(tape, shot) &&
      this.stands(tape, ask, shot) &&
      unlike.every((other) => differs(tape, shot, other)) &&
      this.unhidden(tape, ask, shot)
    );
  }

  private unhidden(tape: ReplayTape, { packed }: Ask, shot: Shot): boolean {
    return packed ?? (shot.cars.length < 2 || !covered(tape, shot));
  }

  private stands(tape: ReplayTape, { least, alone }: Ask, shot: Shot): boolean {
    if (least === undefined) return true;
    return smallestLook(tape, shot) >= least && !outshone(tape, shot, alone);
  }

  private walled(tape: ReplayTape, shot: Shot): boolean {
    if (shot.view.kind === "trackside") return false;
    return looksAcross(shot).some((time) => {
      const [x, y] = plannedPose(tape, shot, time).eye;
      return this.margin(x, y) < wallTouch;
    });
  }

  private margin(x: number, y: number): number {
    const { left, right } = this.ground.room(x, y);
    return Math.min(left, right);
  }

  private crowded(tape: ReplayTape, shot: Shot): boolean {
    return looksAcross(shot).some((time) => {
      const [x, y] = plannedPose(tape, shot, time).eye;
      return Array.from({ length: tape.carCount }, (_, car) =>
        tape.spot(time, car),
      ).some((at) => Math.hypot(at[0] - x, at[1] - y) < lensClear);
    });
  }

  private gap(
    tape: ReplayTape,
    time: number,
    car: number,
    side: number,
  ): number {
    const [x, y] = tape.spot(time, car);
    const { left, right } = this.ground.room(x, y);
    return side > 0 ? left : right;
  }

  hover(tape: ReplayTape, ask: Ask): Shot | null {
    let busy: Shot | null = null;
    for (const shot of this.overhead(tape, ask)) {
      if (!outshone(tape, shot) && !covered(tape, shot)) return shot;
      busy ??= shot;
    }
    return busy;
  }

  private *overhead(tape: ReplayTape, ask: Ask): Generator<Shot> {
    const [car = 0] = ask.cars;
    for (const [lead, side] of hovers) {
      const at = Math.min(ask.to + lead, tape.end);
      const { at: spot, left } = tape.body(at, car);
      const eye: Spot = [
        spot[0] + left[0] * side,
        spot[1] + left[1] * side,
        spot[2] + hoverHeight,
      ];
      if (this.margin(eye[0], eye[1]) < hoverMargin) continue;
      for (const room of ask.landmark ? hoverRooms : [ask.room ?? 1]) {
        const shot = trackside({ ...ask, room }, { eye, sees: [] });
        if (this.shows(tape, ask, shot) && this.downTheRoad(tape, shot, eye))
          yield shot;
      }
    }
  }

  private downTheRoad(tape: ReplayTape, shot: Shot, eye: Spot): boolean {
    return looksAcross(shot).every((time) =>
      shot.cars.every((car) => {
        const [x, y] = tape.spot(time, car);
        const steps = Math.ceil(Math.hypot(eye[0] - x, eye[1] - y) / 5);
        return Array.from({ length: steps }, (_, k) => k / steps).every(
          (t) =>
            this.margin(x + (eye[0] - x) * t, y + (eye[1] - y) * t) >
            sightMargin * t,
        );
      }),
    );
  }

  onCar(tape: ReplayTape, ask: Ask): Shot | null {
    const [car = 0, rival] = ask.cars;
    const options: [Mount, number[]][] = [
      [mounts.chase, ask.cars],
      [mounts.lookBack, [...ask.cars].reverse()],
    ];
    if (rival !== undefined && !this.wet)
      options.push([mounts.drone, ask.cars], [mounts.drone, [rival, car]]);
    const good = options.filter(([mount, cars]) =>
      this.shows(tape, ask, mounted(ask, cars, mount)),
    );
    const unused = good.filter(([mount]) => !this.rode.has(mount));
    const pick =
      unused.find(([mount]) => !this.rodeBefore.has(mount)) ??
      unused[0] ??
      good[0];
    if (!pick) return null;
    this.rode.add(pick[0]);
    return mounted(ask, pick[1], pick[0]);
  }
}

export function mounted(beat: Beat, cars: number[], mount: Mount): Shot {
  return { ...shoot(beat, { kind: "mounted", mount }), cars };
}

function sideOf(
  tape: ReplayTape,
  { from, to }: Beat,
  car: number,
  other: number,
): number {
  const time = (from + to) / 2;
  const at = tape.spot(time, car);
  const theirs = tape.spot(time, other);
  const along = heading(tape, time, car);
  const aside = along[0] * (theirs[1] - at[1]) - along[1] * (theirs[0] - at[0]);
  return aside > 0 ? -1 : 1;
}
