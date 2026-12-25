import type { ReplayTape, Spot } from "./replay.ts";
import { speedAt } from "./camera-operator.ts";
import { looksAcross } from "./camera-choice.ts";
import { plannedPose, type Shot } from "./reel-shots.ts";

export interface Air {
  sight: number;
  wet: boolean;
}

interface Cloud {
  at: Spot;
  along: Spot;
  speed: number;
}

const readableSight = 0.4;
const sprayFrom = 12;
const denseSeconds = 0.8;
const spreadSeconds = 1.4;
const behindCar = 2.5;
const narrowest = 0.5;
const widening = 4.8;
const step = 2.5;
const mostSpray = 5;

function cloudsAt(tape: ReplayTape, time: number): Cloud[] {
  return Array.from({ length: tape.carCount }, (_, car) => {
    const { at, forward } = tape.body(time, car);
    return { at, along: forward, speed: speedAt(tape, time, car) };
  }).filter(({ speed }) => speed > sprayFrom);
}

function within({ at, along, speed }: Cloud, [x, y, z]: Spot): boolean {
  const [dx, dy] = [at[0] - x, at[1] - y];
  const behind = dx * along[0] + dy * along[1];
  if (behind < behindCar || behind > speed * denseSeconds) return false;
  const spread = Math.sqrt(behind / (speed * spreadSeconds));
  const radius = narrowest + widening * spread;
  const aside = Math.abs(dx * along[1] - dy * along[0]);
  return aside < radius && z - at[2] < radius * 1.3;
}

function throughSpray(clouds: Cloud[], eye: Spot, car: Spot): number {
  const range = Math.hypot(car[0] - eye[0], car[1] - eye[1], car[2] - eye[2]);
  const count = Math.ceil(range / step);
  const points = Array.from({ length: count }, (_, k): Spot => {
    const t = (k + 0.5) / count;
    return [
      eye[0] + (car[0] - eye[0]) * t,
      eye[1] + (car[1] - eye[1]) * t,
      eye[2] + (car[2] - eye[2]) * t,
    ];
  });
  const misted = points.filter((point) =>
    clouds.some((cloud) => within(cloud, point)),
  );
  return (misted.length * range) / Math.max(1, count);
}

export function clearAir(tape: ReplayTape, shot: Shot, air: Air): boolean {
  if (!air.wet) return true;
  return looksAcross(shot).every((time) => {
    const { eye } = plannedPose(tape, shot, time);
    const cars = shot.cars.map((car) => tape.spot(time, car));
    const far = cars.map((at) =>
      Math.hypot(at[0] - eye[0], at[1] - eye[1], at[2] - eye[2]),
    );
    if (Math.max(...far) > air.sight * readableSight) return false;
    const clouds = cloudsAt(tape, time);
    return cars.every((at) => throughSpray(clouds, eye, at) < mostSpray);
  });
}
