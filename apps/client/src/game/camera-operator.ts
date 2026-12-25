import type { CameraPose } from "./buildup-shots.ts";
import { carField } from "./frame-layout.ts";
import type { ReplayTape, Spot } from "./replay.ts";

const degrees = 180 / Math.PI;
const aspect = 16 / 9;
const bodyHeight = 0.45;
const taps = [-4, -3, -2, -1, 0, 1, 2, 3, 4];
const panReach = 0.42;
const craneReach = 1.7;
const together = 36;
const apart = 60;
const headOnWidth = 11;
const sideOnWidth = 17;
const leadTime = 0.3;
const mostLead = 0.24;
const headroom = 0.09;
const sway = 0.013;
const tightest = 1.3;
const widest = 48;

interface Look {
  turn: number;
  tilt: number;
  half: number;
}

interface Glance extends Look {
  weight: number;
}

function weightOf(tap: number): number {
  return Math.exp(-((tap / 2.2) ** 2));
}

function minus(a: Spot, b: Spot): Spot {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function flat(v: Spot): number {
  return Math.hypot(v[0], v[1]);
}

function share(near: number, far: number, value: number): number {
  const t = Math.max(0, Math.min(1, (value - near) / (far - near)));
  return 1 - t * t * (3 - 2 * t);
}

function turned(angle: number): number {
  return Math.atan2(Math.sin(angle), Math.cos(angle));
}

export function heading(tape: ReplayTape, time: number, car: number): Spot {
  const reach = 0.25;
  const travel = minus(
    tape.spot(time + reach, car),
    tape.spot(time - reach, car),
  );
  const size = Math.hypot(...travel);
  if (size < 0.5)
    return [
      tape.reading(time, car, 0),
      tape.reading(time, car, 1),
      tape.reading(time, car, 2),
    ];
  return [travel[0] / size, travel[1] / size, travel[2] / size];
}

function smoothSpot(
  tape: ReplayTape,
  time: number,
  car: number,
  reach: number,
): Spot {
  const sum: Spot = [0, 0, 0];
  let total = 0;
  for (const tap of taps) {
    const weight = weightOf(tap);
    const spot = tape.spot(time + (tap / 4) * reach, car);
    total += weight;
    for (const k of [0, 1, 2] as const) sum[k] += spot[k] * weight;
  }
  return [sum[0] / total, sum[1] / total, sum[2] / total];
}

export function carWidth(
  tape: ReplayTape,
  time: number,
  car: number,
  sight: Spot,
): number {
  const along = heading(tape, time, car);
  const size = flat(sight) || 1;
  const across = Math.abs(along[0] * sight[1] - along[1] * sight[0]) / size;
  return headOnWidth + (sideOnWidth - headOnWidth) * across;
}

function glance(
  tape: ReplayTape,
  time: number,
  eye: Spot,
  cars: readonly number[],
  room: number,
): Look {
  const [lead = 0, ...others] = cars;
  const first = tape.spot(time, lead);
  const sight = minus(first, eye);
  sight[2] += bodyHeight;
  const range = Math.max(1, Math.hypot(...sight));
  const turn = Math.atan2(sight[1], sight[0]);
  const tilt = Math.atan2(sight[2], flat(sight));
  const wide = [0];
  const tall = [0];
  for (const other of others) {
    const spot = tape.spot(time, other);
    const near = share(together, apart, Math.hypot(...minus(spot, first)));
    const line = minus(spot, eye);
    line[2] += bodyHeight;
    wide.push(turned(Math.atan2(line[1], line[0]) - turn) * near);
    tall.push((Math.atan2(line[2], flat(line)) - tilt) * near);
  }
  const margin = (carWidth(tape, time, lead, sight) * room) / 2 / range;
  const [left, right] = [Math.min(...wide), Math.max(...wide)];
  const [low, high] = [Math.min(...tall), Math.max(...tall)];
  return {
    turn: turn + (left + right) / 2,
    tilt: tilt + (low + high) / 2,
    half:
      margin +
      Math.max(
        ((right - left) / 2) * Math.cos(tilt),
        ((high - low) / 2) * aspect,
      ),
  };
}

function settle(glances: Glance[]): Look & { drift: number } {
  const from = glances[0]?.turn ?? 0;
  let total = 0;
  let turn = 0;
  let tilt = 0;
  let half = 0;
  for (const each of glances) {
    total += each.weight;
    turn += turned(each.turn - from) * each.weight;
    tilt += each.tilt * each.weight;
    half += Math.log(each.half) * each.weight;
  }
  const last = glances.at(-1)?.turn ?? from;
  return {
    turn: from + turn / total,
    tilt: tilt / total,
    half: Math.exp(half / total),
    drift: turned(last - from) / (2 * panReach),
  };
}

function wander(time: number, seed: number): number {
  return (
    Math.sin(time * 1.9 + seed) +
    0.6 * Math.sin(time * 4.7 + seed * 2.3) +
    0.3 * Math.sin(time * 9.1 + seed * 3.1)
  );
}

export function operate(
  tape: ReplayTape,
  time: number,
  eyeAt: (time: number) => Spot,
  cars: readonly number[],
  room = 1,
): CameraPose {
  const eye = eyeAt(time);
  const look = settle(
    taps.map((tap) => {
      const at = time + (tap / 4) * panReach;
      return {
        ...glance(tape, at, eyeAt(at), cars, room),
        weight: weightOf(tap),
      };
    }),
  );
  const half = Math.min(look.half, 0.7);
  const lead = Math.max(
    -mostLead,
    Math.min(mostLead, (look.drift * leadTime) / half),
  );
  const turn = look.turn + half * (lead + sway * wander(time, 1));
  const tilt = look.tilt + half * (headroom + sway * 0.7 * wander(time, 5));
  const fov = 2 * Math.atan(Math.tan(half) / aspect) * degrees;
  const range = Math.hypot(...minus(tape.spot(time, cars[0] ?? 0), eye));
  const level = Math.cos(tilt) * range;
  return {
    eye,
    target: [
      eye[0] + Math.cos(turn) * level,
      eye[1] + Math.sin(turn) * level,
      eye[2] + Math.sin(tilt) * range,
    ],
    fov: Math.max(tightest, Math.min(widest, fov)),
  };
}

export interface Aerial {
  bearing: number;
  radius: number;
  height: number;
  sweep: number;
  begin: number;
  room: number;
}

export function fly(
  tape: ReplayTape,
  time: number,
  cars: readonly number[],
  { bearing, radius, height, sweep, begin, room }: Aerial,
): CameraPose {
  const eyeAt = (when: number): Spot => {
    const centre = smoothSpot(tape, when, cars[0] ?? 0, craneReach);
    const at = bearing + sweep * (when - begin);
    return [
      centre[0] + Math.cos(at) * radius,
      centre[1] + Math.sin(at) * radius,
      centre[2] + height,
    ];
  };
  return operate(tape, time, eyeAt, cars, room);
}

export interface Beside {
  side: number;
  reach: number;
  rise: number;
  room: number;
  from: number;
  to: number;
  begin: number;
  end: number;
}

function alongside(
  tape: ReplayTape,
  time: number,
  [lead = 0, other = lead]: readonly number[],
  { side, reach, rise, from, to, begin, end }: Beside,
): Spot {
  const a = smoothSpot(tape, time, lead, panReach);
  const b = other === lead ? a : smoothSpot(tape, time, other, panReach);
  const gap = Math.hypot(...minus(a, b));
  const along = heading(tape, time, lead);
  const apartBy = (b[0] - a[0]) * along[0] + (b[1] - a[1]) * along[1];
  const lean = (share(8, 16, gap) * apartBy) / 2;
  const t = Math.max(0, Math.min(1, (time - begin) / (end - begin)));
  const travel = lean + from + (to - from) * t;
  return [
    a[0] + along[0] * travel - along[1] * side * reach,
    a[1] + along[1] * travel + along[0] * side * reach,
    a[2] + rise,
  ];
}

export function trackAlong(
  tape: ReplayTape,
  time: number,
  cars: readonly number[],
  beside: Beside,
): CameraPose {
  const eyeAt = (when: number) => alongside(tape, when, cars, beside);
  return operate(tape, time, eyeAt, cars, beside.room);
}

export function speedAt(tape: ReplayTape, time: number, car: number): number {
  return Math.abs(tape.reading(time, car, carField.speed));
}
