import { carField, carStride } from "./frame-layout.ts";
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
const followReach = 70;
const followSide = 2.2;
const followGap = 9;
const followDecel = 14;
const dodgeBelow = 8;
const dodgeBehind = -6;
const dodgeReach = 45;
const dodgeSide = 4.5;
const dodgeWidth = 3.6;
const dodgeSpeed = 12;

export interface Traffic {
  speed: number;
  lateral: number | null;
}

function avoid(found: Traffic, cars: Float64Array, row: number): void {
  const at = (k: number) => cars[k] ?? 0;
  if (at(row + carField.visible) === 0) return;
  const dx = at(row + 12) - at(12);
  const dy = at(row + 13) - at(13);
  const along = dx * at(0) + dy * at(1);
  const side = Math.abs(dx * at(4) + dy * at(5));
  const speed = Math.max(0, at(row + carField.speed));
  if (speed < dodgeBelow) {
    if (along < dodgeBehind || along > dodgeReach || side > dodgeSide) return;
    const middle = at(row + carField.toMiddle);
    found.lateral = middle > 0 ? middle - dodgeWidth : middle + dodgeWidth;
    found.speed = Math.min(found.speed, dodgeSpeed);
    return;
  }
  if (along <= 0 || along > followReach || side > followSide) return;
  const room = Math.max(0, along - followGap);
  found.speed = Math.min(
    found.speed,
    Math.sqrt(speed * speed + 2 * followDecel * room),
  );
}

export function traffic(cars: Float64Array): Traffic {
  const found: Traffic = { speed: Infinity, lateral: null };
  const count = Math.floor(cars.length / carStride);
  for (let i = 1; i < count; i++) avoid(found, cars, i * carStride);
  return found;
}

export class LinePilot {
  constructor(
    private readonly points: LinePoint[],
    private readonly layout: PitLayout,
    private readonly pace: number,
    private inLane = true,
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
