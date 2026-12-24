export type Place = [distance: number, lateral: number, height: number];

export interface Path {
  through: "air" | "road" | "convoy";
  keys: Place[];
}

export interface Shot {
  eye: Path;
  look: Path;
  fov: [number, number];
  roll?: number[];
  pace?: number[];
  shake?: number;
  cars?: { at: number; when: number; follow?: number };
}

export interface Course {
  length: number;
  point: (distance: number, lateral: number) => [number, number, number];
  lateral: number[];
  speed: number[];
  turns: { number: number; distance: number; side?: string }[];
}

export interface CameraPose {
  eye: [number, number, number];
  target: [number, number, number];
  fov: number;
  roll?: number;
}

export type Point = [number, number, number];

const easing = 0.5;
const roadHalf = 6;
const paceSteps = 48;
const loneArrival = 0.9;

export function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

export function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}

export function lapped(distance: number, length: number): number {
  return ((distance % length) + length) % length;
}

export function sampled(values: number[], share: number): number {
  const at = lapped(share, 1) * values.length;
  const k = Math.floor(at) % values.length;
  const a = values[k] ?? 0;
  const b = values[(k + 1) % values.length] ?? a;
  return a + (b - a) * (at - Math.floor(at));
}

function between(values: number[], t: number): number {
  const at = clamp01(t) * (values.length - 1);
  const k = Math.min(values.length - 2, Math.floor(at));
  const a = values[k] ?? values[0] ?? 0;
  const b = values[k + 1] ?? a;
  return a + (b - a) * smooth(at - k);
}

function filmed(shot: Shot, progress: number): number {
  const { pace } = shot;
  const end = clamp01(progress);
  if (!pace) return end;
  let sum = 0;
  for (let k = 0; k < paceSteps; k++)
    sum += between(pace, ((k + 0.5) / paceSteps) * end);
  return (sum / paceSteps) * end;
}

export function leadTime(
  shot: Shot,
  progress: number,
  seconds: number,
  alone = false,
): number {
  const when = shot.cars?.when ?? 0;
  const from = alone ? Math.max(when, loneArrival) : when;
  return (filmed(shot, progress) - filmed(shot, from)) * seconds;
}

export function curve(points: Point[], t: number): Point {
  const last = points.length - 1;
  const at = clamp01(t) * last;
  const k = Math.min(Math.max(0, last - 1), Math.floor(at));
  const f = at - k;
  const p = (i: number) => points[Math.max(0, Math.min(last, i))] ?? [0, 0, 0];
  const [a, b, c, d] = [p(k - 1), p(k), p(k + 1), p(k + 2)];
  const axis = (i: 0 | 1 | 2) =>
    b[i] +
    0.5 *
      f *
      (c[i] -
        a[i] +
        f *
          (2 * a[i] -
            5 * b[i] +
            4 * c[i] -
            d[i] +
            f * (3 * (b[i] - c[i]) + d[i] - a[i])));
  return [axis(0), axis(1), axis(2)];
}

function placed([distance, lateral, height]: Point, course: Course): Point {
  const [x, y] = course.point(distance, lateral);
  const onRoad = Math.max(-roadHalf, Math.min(roadHalf, lateral));
  const [, , ground] = course.point(distance, onRoad);
  return [x, y, ground + height];
}

function along(path: Path, t: number, course: Course, lead: number): Point {
  if (path.through === "air")
    return curve(
      path.keys.map((key) => placed(key, course)),
      t,
    );
  const [distance, lateral, height] = curve(path.keys, t);
  const from = path.through === "convoy" ? lead : 0;
  return placed([distance + from, lateral, height], course);
}

function aimed(path: Path, t: number, course: Course, lead: number): Point {
  if (path.through !== "convoy") return along(path, t, course, lead);
  const [distance, lateral, height] = curve(path.keys, t);
  const at = lead + distance;
  const line = sampled(course.lateral, at / course.length);
  return placed([at, line + lateral, height], course);
}

function shaken(point: Point, amount: number, seconds: number): Point {
  const sway = (k: number) =>
    Math.sin(seconds * 31 + k * 2.1) * 0.6 +
    Math.sin(seconds * 53 + k * 4.7) * 0.4;
  return [
    point[0] + sway(0) * amount,
    point[1] + sway(1) * amount,
    point[2] + sway(2) * amount,
  ];
}

export function poseAt(
  shot: Shot,
  progress: number,
  course: Course,
  lead = 0,
): CameraPose {
  const moved = filmed(shot, progress) / filmed(shot, 1);
  const t = moved + (smooth(moved) - moved) * easing;
  const eye = along(shot.eye, t, course, lead);
  const target = aimed(shot.look, t, course, lead);
  const reach = Math.hypot(...eye.map((v, k) => v - (target[k] ?? 0)));
  return {
    eye,
    target: shaken(target, (shot.shake ?? 0) * reach * 0.001, progress * 2),
    fov: between(shot.fov, t),
    roll: shot.roll ? between(shot.roll, t) : 0,
  };
}

export interface Landing {
  over: Place[];
  look: Place;
  roll: number[];
  fov: number;
}

export function landingAt(
  landing: Landing,
  progress: number,
  course: Course,
  from: number,
  seat: CameraPose,
): CameraPose {
  const t = settled(clamp01(progress));
  const [x, y, z] = seat.target.map((v, k) => v - (seat.eye[k] ?? 0)) as Point;
  const away = (back: number, up: number): Point => [
    seat.eye[0] - x * back,
    seat.eye[1] - y * back,
    seat.eye[2] - z * back + up,
  ];
  const at = ([distance, lateral, height]: Place) =>
    placed([from + distance, lateral, height], course);
  return {
    eye: curve([...landing.over.map(at), away(1.2, 2.6), seat.eye], t),
    target: curve([at(landing.look), at(landing.look), seat.target], t),
    fov: between([landing.fov, landing.fov, seat.fov], t),
    roll: between([...landing.roll, 0, seat.roll ?? 0], t),
  };
}

function settled(t: number): number {
  return 1 - (1 - smooth(t) * 0.35 - t * 0.65) ** 2.2;
}
