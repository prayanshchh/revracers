import { heading, speedAt } from "./camera-operator.ts";
import { carField } from "./frame-layout.ts";
import type { ReplayTape, Spot } from "./replay.ts";
import type { TvCamera, TvCoverage } from "./tv-cameras.ts";

export interface Beat {
  from: number;
  to: number;
  cars: number[];
  rate?: number;
  room?: number;
  landmark?: { at: Spot; time: number };
}

interface Sighting {
  range: number;
  toward: number;
  height: number;
  pan: number;
  split: number;
}

export type Taste = (seen: Sighting) => number;

export interface Choice {
  camera: TvCamera;
  score: number;
}

const looks = 7;
const skyLooks = 25;
const carReach = 5;
const farthest = 330;
const nearest = 7;
const fastestPan = 1.5;
const flattest = 0.1;
const steepest = 0.36;
const splitScale = 4;

export function looksAcross(
  { from, to }: Pick<Beat, "from" | "to">,
  count = looks,
): number[] {
  return Array.from(
    { length: count },
    (_, k) => from + ((to - from) * k) / (count - 1),
  );
}

function bump(value: number, best: number, width: number): number {
  return Math.exp(-(((value - best) / width) ** 2));
}

function nearRange(range: number, best: number, width: number): number {
  return bump(Math.log(range), Math.log(best), width);
}

export const closing: Taste = ({ range, toward, height, pan }) =>
  2 * bump(toward, 0.92, 0.45) +
  nearRange(range, 130, 0.9) +
  0.4 * bump(height, 5, 6) -
  pan * 0.8;

export const homing: Taste = (seen) =>
  closing(seen) - 0.12 * Math.max(0, seen.height - 4);

export const passing: Taste = ({ range, toward, height, pan, split }) =>
  1.2 * bump(toward, 0.35, 0.6) +
  1.4 * nearRange(range, 38, 0.7) +
  0.7 * bump(height, 1.5, 4) +
  0.6 * Math.min(1, split) -
  pan * 0.3;

export const crossing: Taste = ({ range, toward, height }) =>
  1.6 * bump(toward, 0.15, 0.5) +
  1.4 * nearRange(range, 30, 0.7) +
  0.7 * bump(height, 1.5, 3);

export const sweeping: Taste = ({ range, toward, height, pan }) =>
  bump(toward, 0.5, 0.7) +
  1.2 * nearRange(range, 60, 0.8) +
  0.5 * bump(height, 3, 5) -
  pan * 0.4;

export function sightOf(
  tape: ReplayTape,
  time: number,
  eye: Spot,
  cars: readonly number[],
): Sighting {
  const [car = 0, other = car] = cars;
  const spot = tape.spot(time, car);
  const line: Spot = [eye[0] - spot[0], eye[1] - spot[1], eye[2] - spot[2]];
  const range = Math.max(1, Math.hypot(...line));
  const along = heading(tape, time, car);
  const toward = (line[0] * along[0] + line[1] * along[1]) / range;
  const across = Math.sqrt(Math.max(0, 1 - toward * toward));
  const second = tape.spot(time, other);
  const gap = [second[0] - spot[0], second[1] - spot[1]] as const;
  return {
    range,
    toward,
    height: line[2],
    split: Math.abs(gap[0] * line[1] - gap[1] * line[0]) / range / splitScale,
    pan: (speedAt(tape, time, car) * across) / range,
  };
}

function watches(
  tape: ReplayTape,
  coverage: TvCoverage,
  camera: TvCamera,
  beat: Beat,
): boolean {
  return looksAcross(beat).every((time) => {
    const near = beat.cars.map((car) =>
      tape.reading(time, car, carField.distance),
    );
    return coverage.sees(
      camera,
      near.flatMap((d) => [d - carReach, d + carReach]),
    );
  });
}

function worth(
  tape: ReplayTape,
  camera: TvCamera,
  beat: Beat,
  taste: Taste,
): number {
  let sum = 0;
  for (const time of looksAcross(beat)) {
    const seen = sightOf(tape, time, camera.eye, beat.cars);
    const pan = seen.pan * (beat.rate ?? 1);
    const slope = seen.height / seen.range;
    if (seen.range > farthest || seen.range < nearest || pan > fastestPan)
      return -Infinity;
    if (slope > steepest) return -Infinity;
    sum += taste({ ...seen, pan }) - 8 * Math.max(0, slope - flattest);
  }
  return sum / looks;
}

export function rankCameras(
  tape: ReplayTape,
  coverage: TvCoverage,
  beat: Beat,
  taste: Taste,
  against: (camera: TvCamera) => number,
): Choice[] {
  return coverage.plan.cameras
    .filter((camera) => watches(tape, coverage, camera, beat))
    .map((camera) => ({
      camera,
      score: worth(tape, camera, beat, taste) - against(camera),
    }))
    .filter(({ score }) => score > -Infinity)
    .sort((a, b) => b.score - a.score);
}

interface Rules {
  against: (camera: TvCamera) => number;
  accept: (camera: TvCamera) => boolean;
}

export function chooseCamera(
  tape: ReplayTape,
  coverage: TvCoverage,
  beat: Beat,
  taste: Taste,
  { against, accept }: Rules,
): Choice | null {
  return (
    rankCameras(tape, coverage, beat, taste, against).find(({ camera }) =>
      accept(camera),
    ) ?? null
  );
}

interface Flight {
  radius: number;
  height: number;
}

export function clearBearing(
  tape: ReplayTape,
  coverage: TvCoverage,
  beat: Beat,
  { radius, height }: Flight,
): number | null {
  const [car = 0] = beat.cars;
  const along = heading(tape, (beat.from + beat.to) / 2, car);
  const course = Math.atan2(along[1], along[0]);
  const elevation = (Math.atan2(height, radius) * 180) / Math.PI;
  for (const turn of [0.7, -0.7, 2.4, -2.4, 1.5, -1.5, 0.2, 3]) {
    const clear = looksAcross(beat, skyLooks).every((time) =>
      coverage.clearSky(
        tape.reading(time, car, carField.distance),
        course + turn,
        elevation,
      ),
    );
    if (clear) return course + turn;
  }
  return null;
}
