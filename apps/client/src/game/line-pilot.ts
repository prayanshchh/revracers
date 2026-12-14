import type { PitDrive, PitLayout } from "./pitstop.ts";

export interface LinePoint {
  line: number;
  speed: number;
  pit: number;
}

const minimumLook = 8;
const lookTime = 0.45;
const exitMerge = 120;
const decel = 18;
const horizonPad = 30;
const sampleStep = 4;
const leftLaneMargin = 300;

export class LinePilot {
  private inLane = true;

  constructor(
    private readonly points: LinePoint[],
    private readonly layout: PitLayout,
    private readonly pace: number,
  ) {}

  private at(distance: number): LinePoint {
    const { length } = this.layout;
    const wrapped = ((distance % length) + length) % length;
    const index = Math.min(
      this.points.length - 1,
      Math.floor((wrapped / length) * this.points.length),
    );
    return this.points[index] ?? { line: 0, speed: 0, pit: 0 };
  }

  private ahead(from: number, to: number): number {
    const { length } = this.layout;
    return (((to - from) % length) + length) % length;
  }

  private laneShare(distance: number): number {
    if (!this.inLane) return 0;
    const { boxDistance, exit } = this.layout;
    const along = this.ahead(boxDistance, distance);
    const toExit = this.ahead(boxDistance, exit);
    if (along > toExit + exitMerge + leftLaneMargin) return 1;
    if (along > toExit + exitMerge) {
      this.inLane = false;
      return 0;
    }
    return along <= toExit ? 1 : 1 - (along - toExit) / exitMerge;
  }

  private allowed(distance: number, speed: number): number {
    const horizon = (speed * speed) / (2 * decel) + horizonPad;
    let best = Infinity;
    for (let s = 0; s <= horizon; s += sampleStep) {
      const v = this.at(distance + s).speed * this.pace;
      best = Math.min(best, Math.sqrt(v * v + 2 * decel * s));
    }
    return best;
  }

  drive(distance: number, speed: number, limit: number): PitDrive {
    const look = Math.max(minimumLook, speed * lookTime);
    const target = this.at(distance + look);
    const lane = this.laneShare(distance);
    const lineSpeed = this.allowed(distance, speed);
    return {
      lateral: target.pit * lane + target.line * (1 - lane),
      lookahead: look,
      speed: limit > 0 ? Math.min(limit, lineSpeed) : lineSpeed,
    };
  }
}
