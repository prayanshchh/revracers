import {
  type CameraPose,
  clamp01,
  type Course,
  curve,
  lapped,
  type Point,
  sampled,
  smooth,
} from "./buildup-shots.ts";
import { carField, carStride, carWheel, frameIndex } from "./frame-layout.ts";

const gaps = [0.14, 0.04, 0.18, 0.03, 0.13, 0.05];
const closest = 7.2;
const alongside = 2.6;
const wheelToWheel = 2.4;
const clearOf = 3.2;
const widest = 2;
const sways = [0.1, 0.9, -0.8, 1, -0.6, -1, 0.7];
const swayRoom = 4.2;
const closeSway = 0.8;
const wideSway = 3;
const slowest = 45;
const fastest = 80;
const axleReach = 1.7;
const trackReach = 0.8;
const wheelbase = 3.4;
const wheelRadius = 0.36;
const steerLock = 0.35;
const understeer = 1.15;
const hardBraking = 32;
const frameWheel = { stride: 7, spin: 4, yaw: 5, speed: 6 } as const;
const carSpin = 4;
const topGear = 8;
const gearSpeed = 11.5;
const lowRevs = 780;
const highRevs = 1240;
const railGap = 2;
const railReach = 4;
const unseenBehind = 15;

function cross(a: Point, b: Point): Point {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function direction(from: Point, to: Point): Point {
  const d: Point = [to[0] - from[0], to[1] - from[1], to[2] - from[2]];
  const size = Math.hypot(...d) || 1;
  return [d[0] / size, d[1] / size, d[2] / size];
}

function paved(course: Course): Course {
  const count = Math.round(course.length / railGap);
  const step = course.length / count;
  const rails = new Map<number, [Point, Point]>();
  const rail = (index: number): [Point, Point] => {
    const at = lapped(index, count);
    const found = rails.get(at) ?? [
      course.point(at * step, -railReach),
      course.point(at * step, railReach),
    ];
    rails.set(at, found);
    return found;
  };
  const point = (distance: number, lateral: number): Point => {
    const at = distance / step;
    const from = Math.floor(at);
    const share = (lateral + railReach) / (2 * railReach);
    const near = [-1, 0, 1, 2].map((k): Point => {
      const [right, left] = rail(from + k);
      return [
        right[0] + (left[0] - right[0]) * share,
        right[1] + (left[1] - right[1]) * share,
        right[2] + (left[2] - right[2]) * share,
      ];
    });
    return curve(near, (1 + at - from) / 3);
  };
  return { ...course, point };
}

class Timetable {
  private readonly times: number[] = [0];
  private readonly step: number;
  readonly lap: number;

  constructor(private readonly course: Course) {
    const { speed, length } = course;
    this.step = length / speed.length;
    let sum = 0;
    for (const v of speed) {
      sum += this.step / Math.max(1, v);
      this.times.push(sum);
    }
    this.lap = sum;
  }

  timeAt(distance: number): number {
    const { length } = this.course;
    const at = lapped(distance, length) / this.step;
    const k = Math.floor(at);
    const a = this.times[k] ?? 0;
    const b = this.times[k + 1] ?? this.lap;
    return Math.floor(distance / length) * this.lap + a + (b - a) * (at - k);
  }

  distanceAt(time: number): number {
    const laps = Math.floor(time / this.lap);
    const within = time - laps * this.lap;
    let low = 0;
    let high = this.times.length - 1;
    while (high - low > 1) {
      const middle = (low + high) >> 1;
      if ((this.times[middle] ?? 0) <= within) low = middle;
      else high = middle;
    }
    const a = this.times[low] ?? 0;
    const b = this.times[high] ?? a + 1;
    const share = b > a ? (within - a) / (b - a) : 0;
    return laps * this.course.length + (low + share) * this.step;
  }
}

interface Motion {
  distance: number;
  lateral: number;
  speed: number;
  yaw: number;
  brake: number;
  matrix: number[];
}

export class Convoy {
  private readonly times: Timetable;
  private readonly frame: Float64Array;
  private readonly cars: Float64Array | null;
  private readonly count: number;
  private readonly course: Course;

  constructor(
    course: Course,
    private readonly parked: Float64Array,
    private readonly field: Float64Array | null,
  ) {
    this.course = paved(course);
    this.times = new Timetable(course);
    this.frame = Float64Array.from(parked);
    this.cars = field ? Float64Array.from(field) : null;
    this.count = field ? Math.floor(field.length / carStride) : 1;
  }

  lead(at: number, seconds: number): number {
    return this.times.distanceAt(this.times.timeAt(at) + seconds);
  }

  behind(lead: number, cars: number): number {
    let distance = lead;
    for (let index = 0; index < cars; index++)
      distance = this.follower(distance, index);
    return distance;
  }

  private follower(ahead: number, index: number): number {
    const gap = gaps[index % gaps.length] ?? 0;
    return Math.min(ahead - this.room(ahead, index), this.lead(ahead, -gap));
  }

  private room(distance: number, index: number): number {
    const [ahead, next] = [index, index + 1].map((car) =>
      this.lateralAt(distance, sways[car % sways.length] ?? 0),
    );
    const apart = Math.abs((ahead ?? 0) - (next ?? 0));
    const paired = index % 2 === 1 ? 1 : 0;
    const free = clamp01((apart - wheelToWheel) / (clearOf - wheelToWheel));
    const gap = closest + (alongside - closest) * free * paired;
    return gap * this.stretch(distance, next ?? 0);
  }

  private stretch(distance: number, lateral: number): number {
    const from = this.course.point(distance, lateral);
    const to = this.course.point(distance - closest, lateral);
    return Math.min(
      widest,
      Math.max(1, closest / Math.hypot(from[0] - to[0], from[1] - to[1])),
    );
  }

  place(lead: number): { frame: Float64Array; cars: Float64Array | null } {
    let distance = lead;
    for (let index = 0; index < this.count; index++) {
      if (index > 0) distance = this.follower(distance, index - 1);
      const motion = this.motion(distance, sways[index % sways.length] ?? 0);
      if (index === 0) this.placePlayer(motion);
      if (this.cars) this.placeCar(this.cars, index, motion);
    }
    return { frame: this.frame, cars: this.cars };
  }

  hideBehind({ eye, target }: CameraPose): void {
    const { cars } = this;
    if (!cars) return;
    const forward = direction(eye, target);
    for (let at = 0; at < cars.length; at += carStride) {
      const ahead = forward.reduce(
        (sum, v, k) => sum + v * ((cars[at + 12 + k] ?? 0) - (eye[k] ?? 0)),
        0,
      );
      cars[at + carField.visible] = ahead > -unseenBehind ? 1 : 0;
    }
  }

  private lateralAt(distance: number, sway: number): number {
    const line = sampled(this.course.lateral, distance / this.course.length);
    const speed = sampled(this.course.speed, distance / this.course.length);
    const open = smooth(clamp01((speed - slowest) / (fastest - slowest)));
    const spread = closeSway + (wideSway - closeSway) * open;
    const room = Math.max(Math.abs(line), swayRoom);
    return Math.max(-room, Math.min(room, line + sway * spread));
  }

  private motion(distance: number, sway: number): Motion {
    const { point, length, speed } = this.course;
    const on = (d: number, across = 0): Point =>
      point(d, this.lateralAt(d, sway) + across);
    const [back, here, front] = [
      on(distance - axleReach),
      on(distance),
      on(distance + axleReach),
    ];
    const forward = direction(back, front);
    const left = direction(on(distance, -trackReach), on(distance, trackReach));
    const up = cross(forward, left);
    const across = cross(up, forward);
    const ahead = direction(here, on(distance + 2 * axleReach));
    const bend = cross(forward, ahead)[2] / axleReach;
    const v = sampled(speed, distance / length);
    const next = sampled(speed, (distance + axleReach) / length);
    const slowing = (v * (v - next)) / axleReach;
    return {
      distance,
      lateral: this.lateralAt(distance, sway),
      speed: v,
      yaw: Math.atan(bend * wheelbase) * understeer,
      brake: Math.max(0, Math.min(1, slowing / hardBraking)),
      matrix: [...forward, 0, ...across, 0, ...up, 0, ...here, 1],
    };
  }

  private seat(
    values: Float64Array,
    at: number,
    parked: Float64Array,
    distance: number,
    lateral: number,
    motion: Motion,
  ): void {
    const [, , ground] = this.course.point(distance, lateral);
    const ride = (parked[at + 14] ?? 0) - ground;
    values.set(motion.matrix, at);
    for (let k = 0; k < 3; k++)
      values[at + 12 + k] =
        (motion.matrix[12 + k] ?? 0) + (motion.matrix[8 + k] ?? 0) * ride;
  }

  private placePlayer(motion: Motion): void {
    const { frame, parked } = this;
    this.seat(
      frame,
      frameIndex.posMat,
      parked,
      parked[frameIndex.distFromStart] ?? 0,
      parked[frameIndex.toMiddle] ?? 0,
      motion,
    );
    for (let wheel = 0; wheel < 4; wheel++) {
      const at = frameIndex.wheels + wheel * frameWheel.stride;
      frame[at + frameWheel.spin] = motion.distance / wheelRadius;
      frame[at + frameWheel.yaw] = wheel < 2 ? motion.yaw : 0;
      frame[at + frameWheel.speed] = motion.speed / wheelRadius;
    }
    const gear = Math.min(topGear, 1 + Math.floor(motion.speed / gearSpeed));
    const revs = (motion.speed / gearSpeed) % 1;
    frame[frameIndex.speed] = motion.speed;
    frame[frameIndex.gear] = gear;
    frame[frameIndex.rpm] = lowRevs + (highRevs - lowRevs) * revs;
    frame[frameIndex.steer] = motion.yaw / steerLock;
    frame[frameIndex.brake] = motion.brake;
    frame[frameIndex.accel] = motion.brake > 0 ? 0 : 1;
    frame[frameIndex.distFromStart] = lapped(
      motion.distance,
      this.course.length,
    );
    frame[frameIndex.toMiddle] = motion.lateral;
  }

  private placeCar(cars: Float64Array, index: number, motion: Motion): void {
    const parked = this.field;
    if (!parked) return;
    const at = index * carStride;
    this.seat(
      cars,
      at,
      parked,
      parked[at + carField.distance] ?? 0,
      parked[at + carField.toMiddle] ?? 0,
      motion,
    );
    for (let wheel = 0; wheel < 4; wheel++) {
      const from = at + carWheel.from + wheel * carWheel.stride;
      cars[from + carSpin] = motion.distance / wheelRadius;
      cars[from + carWheel.yaw] = wheel < 2 ? motion.yaw : 0;
    }
    cars[at + carField.speed] = motion.speed;
    cars[at + carField.steer] = motion.yaw / steerLock;
    cars[at + carField.brake] = motion.brake;
    cars[at + carField.distance] = lapped(motion.distance, this.course.length);
    cars[at + carField.toMiddle] = motion.lateral;
  }
}
