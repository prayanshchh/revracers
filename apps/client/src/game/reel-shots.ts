import type { CameraPose } from "./buildup-shots.ts";
import {
  type Aerial,
  type Beside,
  carWidth,
  fly,
  heading,
  operate,
  trackAlong,
} from "./camera-operator.ts";
import { type Mount, mountedPose } from "./car-cameras.ts";
import { hiddenShare, wholeCar } from "./car-sight.ts";
import type { Beat } from "./camera-choice.ts";
import { carField } from "./frame-layout.ts";
import type { ReplayTape, Spot } from "./replay.ts";
import type { TvCamera, TvCoverage } from "./tv-cameras.ts";

type View =
  | { kind: "trackside"; camera: TvCamera; room: number }
  | { kind: "aerial"; aerial: Aerial }
  | { kind: "beside"; beside: Beside }
  | { kind: "mounted"; mount: Mount };

export interface Shot {
  view: View;
  cars: number[];
  from: number;
  to: number;
  rate: number;
}

const widthRatio = 16 / 9;
const carLength = 5.5;
const carBeam = 2;
const inWidth = 0.9;
const inHeight = 0.86;
const smallest = 0.035;
const largest = 0.85;
const checkEvery = 0.1;
const otherAngle = (40 * Math.PI) / 180;
const pastTheEdge = 1.2;
const mayLeave = 0.15;
const mostHidden = 0.3;
const partHidden = 0.6;
const outOfSight = 0.8;
const slowZoom = [1.3, 0.85] as const;
const liveZoom = [1.06, 0.95] as const;

export function shoot(
  { from, to, rate = 1, cars }: Beat,
  view: Shot["view"],
): Shot {
  return { view, cars, from, to, rate };
}

export function trackside(beat: Beat, camera: TvCamera): Shot {
  return shoot(beat, { kind: "trackside", camera, room: beat.room ?? 1 });
}

export function shotPose(
  tape: ReplayTape,
  shot: Shot,
  time: number,
): CameraPose {
  const { view, cars } = shot;
  if (view.kind === "trackside")
    return operate(
      tape,
      time,
      () => view.camera.eye,
      cars,
      view.room * zoomAt(shot, time),
    );
  if (view.kind === "aerial") return fly(tape, time, cars, view.aerial);
  if (view.kind === "beside") return trackAlong(tape, time, cars, view.beside);
  return mountedPose(tape, time, cars[0] ?? 0, view.mount);
}

const planned = new WeakMap<Shot, Map<number, CameraPose>>();

export function plannedPose(
  tape: ReplayTape,
  shot: Shot,
  time: number,
): CameraPose {
  const poses = planned.get(shot) ?? new Map<number, CameraPose>();
  planned.set(shot, poses);
  const pose = poses.get(time) ?? shotPose(tape, shot, time);
  poses.set(time, pose);
  return pose;
}

function zoomAt({ from, to, rate }: Shot, time: number): number {
  const t = Math.max(0, Math.min(1, (time - from) / (to - from || 1)));
  const [wide, close] = rate < 1 ? slowZoom : liveZoom;
  return wide + (close - wide) * t * t * (3 - 2 * t);
}

export function clearAround(
  tape: ReplayTape,
  coverage: TvCoverage,
  shot: Shot,
): boolean {
  const { view, cars } = shot;
  const [car = 0] = cars;
  if (view.kind !== "trackside") return true;
  const { eye } = view.camera;
  return timesOf(shot).every((time) => {
    const at = tape.spot(time, car);
    const line: Spot = [at[0] - eye[0], at[1] - eye[1], at[2] - eye[2]];
    const { target, fov } = plannedPose(tape, shot, time);
    const half =
      Math.hypot(...line) * Math.tan((fov * Math.PI) / 360) * widthRatio;
    const [ax, ay] = [target[0] - eye[0], target[1] - eye[1]];
    const along = heading(tape, time, car);
    const lateral = tape.reading(time, car, carField.toMiddle);
    const mx = line[0] + along[1] * lateral;
    const my = line[1] - along[0] * lateral;
    const aside = (ax * my - ay * mx) / Math.hypot(ax, ay);
    const distance = tape.reading(time, car, carField.distance);
    const wide = carWidth(tape, time, car, line);
    const picture = { left: half - aside, right: half + aside };
    return coverage.clears(view.camera, distance, wide, picture);
  });
}

export function framed(
  { eye, target, fov }: CameraPose,
  at: Spot,
  size = carLength,
  reach = 0,
): number {
  const ahead = [target[0] - eye[0], target[1] - eye[1], target[2] - eye[2]];
  const [ax = 0, ay = 0, az = 0] = ahead;
  const flat = Math.hypot(ax, ay) || 1e-6;
  const far = Math.hypot(flat, az);
  const [x, y, z] = [at[0] - eye[0], at[1] - eye[1], at[2] - eye[2]];
  const deep = (x * ax + y * ay + z * az) / far;
  if (deep <= 0) return 0;
  const tall = Math.tan((fov * Math.PI) / 360) * deep;
  const across = (x * ay - y * ax) / flat;
  const along = (x * ax + y * ay) / flat;
  const up = (z * flat - along * az) / far;
  const edge = Math.max(
    Math.abs(across) / inWidth,
    Math.abs(across) + (0.5 - mayLeave) * reach,
  );
  const inside = edge < tall * widthRatio && Math.abs(up) < tall * inHeight;
  return inside ? size / (2 * tall * widthRatio) : 0;
}

function bearingOf(
  tape: ReplayTape,
  time: number,
  car: number,
  { eye }: CameraPose,
): number {
  const at = tape.spot(time, car);
  const along = heading(tape, time, car);
  const [x, y] = [eye[0] - at[0], eye[1] - at[1]];
  return Math.atan2(along[0] * y - along[1] * x, along[0] * x + along[1] * y);
}

export function sideSeen(tape: ReplayTape, shot: Shot): number {
  const middle = (shot.from + shot.to) / 2;
  const pose = plannedPose(tape, shot, middle);
  return bearingOf(tape, middle, Math.min(...shot.cars), pose);
}

function acrossView(
  tape: ReplayTape,
  time: number,
  car: number,
  pose: CameraPose,
): number {
  const bearing = bearingOf(tape, time, car, pose);
  return (
    Math.abs(Math.sin(bearing)) * carLength +
    Math.abs(Math.cos(bearing)) * carBeam
  );
}

function lookAt(
  tape: ReplayTape,
  time: number,
  car: number,
  pose: CameraPose,
): number {
  const wide = acrossView(tape, time, car, pose);
  return framed(pose, tape.spot(time, car), wide);
}

export function smallestLook(tape: ReplayTape, shot: Shot): number {
  const looks = timesOf(shot).flatMap((time) => {
    const pose = plannedPose(tape, shot, time);
    return shot.cars.map((car) => lookAt(tape, time, car, pose));
  });
  return Math.min(...looks);
}

function strangers(tape: ReplayTape, cars: number[]): number[] {
  return Array.from({ length: tape.carCount }, (_, car) => car).filter(
    (car) => !cars.includes(car),
  );
}

export function covered(tape: ReplayTape, shot: Shot): boolean {
  const others = strangers(tape, shot.cars);
  return timesOf(shot).some((time) => {
    const { eye } = plannedPose(tape, shot, time);
    const hidden = (car: number, by: number[]) =>
      hiddenShare(tape, time, car, eye, by);
    return shot.cars.some(
      (car) =>
        hidden(car, others) >= mostHidden ||
        hidden(car, without(shot.cars, car)) >= outOfSight,
    );
  });
}

function without(cars: number[], car: number): number[] {
  return cars.filter((other) => other !== car);
}

export function plain(tape: ReplayTape, shot: Shot): boolean {
  return timesOf(shot).every((time) => {
    const pose = plannedPose(tape, shot, time);
    return shot.cars.every((car) => {
      const others = without(shot.cars, car);
      return (
        wholeCar(tape, time, car, pose) &&
        hiddenShare(tape, time, car, pose.eye, others) <= partHidden
      );
    });
  });
}

export function outshone(tape: ReplayTape, shot: Shot, by = 1): boolean {
  const others = strangers(tape, shot.cars);
  return timesOf(shot).some((time) => {
    const seen = plannedPose(tape, shot, time);
    const pose = { ...seen, fov: seen.fov * pastTheEdge };
    const own = Math.max(
      ...shot.cars.map((car) => lookAt(tape, time, car, pose)),
    );
    return others.some((car) => lookAt(tape, time, car, pose) * by > own);
  });
}

export function differs(tape: ReplayTape, shot: Shot, other: Shot): boolean {
  const live = shot.rate === 1 && other.to <= shot.from + checkEvery;
  const now = live ? shot.from : (shot.from + shot.to) / 2;
  const then = Math.max(other.from, Math.min(other.to, now));
  return shot.cars.every((car) => {
    const a = bearingOf(tape, now, car, plannedPose(tape, shot, now));
    const b = bearingOf(tape, then, car, plannedPose(tape, other, then));
    const turn = Math.abs(a - b);
    return Math.min(turn, 2 * Math.PI - turn) > otherAngle;
  });
}

export function showsCars(tape: ReplayTape, shot: Shot, time: number): boolean {
  const pose = plannedPose(tape, shot, time);
  const own = shot.view.kind === "mounted" ? 1 : 0;
  return shot.cars.slice(own).every((car) => {
    const wide = acrossView(tape, time, car, pose);
    const size = framed(pose, tape.spot(time, car), carLength, wide);
    return size > smallest && size < largest;
  });
}

function timesOf({ from, to }: Shot): number[] {
  const count = Math.max(1, Math.ceil((to - from) / checkEvery));
  return Array.from(
    { length: count + 1 },
    (_, k) => from + ((to - from) * k) / count,
  );
}

export function holds(tape: ReplayTape, shot: Shot): boolean {
  return timesOf(shot).every((time) => showsCars(tape, shot, time));
}
