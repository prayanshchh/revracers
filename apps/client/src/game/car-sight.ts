import type { CameraPose } from "./buildup-shots.ts";
import type { Body, ReplayTape, Spot } from "./replay.ts";

const nose = 2.7;
const flank = 0.95;
const underneath = -0.3;
const top = 0.6;
const besideSight = 5;
const overEdge = 1.02;
const slabs = [
  [-nose, nose],
  [-flank, flank],
  [underneath, top],
] as const;
const outline = [
  ...spread([-1.9, 1.9], [-flank, flank], [underneath]),
  ...spread([-nose, nose], [-flank, flank], [-0.1, 0.6]),
];
const skin = spread([-2.2, -1.1, 0, 1.1, 2.2], [-0.7, 0.7], [-0.2, 0.15, 0.5]);

function spread(along: number[], aside: number[], rise: number[]): Spot[] {
  return along.flatMap((x) =>
    aside.flatMap((y) => rise.map((z): Spot => [x, y, z])),
  );
}

function minus(a: Spot, b: Spot): Spot {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function dot(a: Spot, b: Spot): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function placed({ at, forward, left, up }: Body, [x, y, z]: Spot): Spot {
  return [
    at[0] + forward[0] * x + left[0] * y + up[0] * z,
    at[1] + forward[1] * x + left[1] * y + up[1] * z,
    at[2] + forward[2] * x + left[2] * y + up[2] * z,
  ];
}

function seenFrom({ at, forward, left, up }: Body, point: Spot): Spot {
  const away = minus(point, at);
  return [dot(away, forward), dot(away, left), dot(away, up)];
}

function blocks(body: Body, eye: Spot, point: Spot): boolean {
  const from = seenFrom(body, eye);
  const line = minus(seenFrom(body, point), from);
  let enter = 0;
  let leave = 1;
  for (const [axis, [low, high]] of slabs.entries()) {
    const start = from[axis] ?? 0;
    const step = line[axis] || 1e-9;
    const [a, b] = [(low - start) / step, (high - start) / step];
    enter = Math.max(enter, Math.min(a, b));
    leave = Math.min(leave, Math.max(a, b));
  }
  return enter < leave;
}

function inTheWay(eye: Spot, car: Spot, other: Spot): boolean {
  const sight = minus(car, eye);
  const near = minus(other, eye);
  const along = dot(near, sight) / Math.hypot(...sight);
  if (along < 0 || along > Math.hypot(...sight)) return false;
  return Math.hypot(...near) ** 2 - along ** 2 < besideSight ** 2;
}

export function hiddenShare(
  tape: ReplayTape,
  time: number,
  car: number,
  eye: Spot,
  others: number[],
): number {
  const body = tape.body(time, car);
  const near = others
    .filter((other) => inTheWay(eye, body.at, tape.spot(time, other)))
    .map((other) => tape.body(time, other));
  if (near.length === 0) return 0;
  const hidden = skin
    .map((point) => placed(body, point))
    .filter((point) => near.some((other) => blocks(other, eye, point)));
  return hidden.length / skin.length;
}

export function wholeCar(
  tape: ReplayTape,
  time: number,
  car: number,
  { eye, target, fov }: CameraPose,
): boolean {
  const ahead = minus(target, eye);
  const flat = Math.hypot(ahead[0], ahead[1]);
  const far = Math.hypot(...ahead);
  const tall = Math.tan((fov * Math.PI) / 360);
  const body = tape.body(time, car);
  return outline.every((corner) => {
    const [x, y, z] = minus(placed(body, corner), eye);
    const along = (x * ahead[0] + y * ahead[1]) / flat;
    const deep = (along * flat + z * ahead[2]) / far;
    const across = (x * ahead[1] - y * ahead[0]) / flat;
    const up = (z * flat - along * ahead[2]) / far;
    const half = tall * deep * overEdge;
    return Math.abs(across) < (half * 16) / 9 && Math.abs(up) < half;
  });
}
