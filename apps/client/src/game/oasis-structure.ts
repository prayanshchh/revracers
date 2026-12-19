import { charcoal, Frame, type Point } from "./desert-frame.ts";
import { facing } from "./street-layout.ts";
import { type Paint, painted } from "./street-pit.ts";
import type { Builder, Station } from "./training-layout.ts";

export const ivory: Paint = { colour: [0.94, 0.88, 0.77], glow: 0.44 };
export const steel: Paint = { colour: [0.21, 0.235, 0.25], glow: 0.19 };
export const red: Paint = { colour: [0.55, 0.018, 0.041], glow: 0.47 };
export const redLight: Paint = { colour: [0.98, 0.019, 0.042], glow: 1.55 };
export const creamLight: Paint = { colour: [1, 0.81, 0.53], glow: 1.8 };

export function pane(
  mesh: Builder,
  corners: Point[],
  normal: Point,
  paint: Paint,
) {
  const heights = corners.map(([, y]) => y);
  const low = Math.min(...heights);
  const high = Math.max(...heights);
  const finish = painted(paint);
  finish[0] = [(low + high) / 2, high - low];
  facing(
    mesh,
    corners,
    normal,
    corners.map(() => finish),
  );
}

export function venueFrame(
  mesh: Builder,
  s: Station,
  sign: number,
  lateral = 0,
) {
  return new Frame(
    mesh,
    [s.x + s.lx * sign * lateral, s.y, s.z + s.lz * sign * lateral],
    s.lz * sign,
    -s.lx * sign,
  );
}

export function screen(
  frame: Frame,
  screens: Builder,
  x: number,
  y: number,
  z: number,
  width: number,
  row: number,
) {
  const height = width * 0.25;
  frame.bar(x, y, z, width + 0.36, height + 0.35, 0.32, charcoal);
  frame.bar(x, y - height / 2 - 0.108, z - 0.174, width, 0.07, 0.063, redLight);
  const [a, , b] = frame.at(0, 0, 0);
  const [c, , d] = frame.at(0, 0, -1);
  const uv = [
    [0, 0],
    [0, 1],
    [1, 1],
    [1, 0],
  ];
  const points = uv.map(([u = 0, v = 0]) =>
    frame.at(x + width * (0.5 - u), y + height * (0.5 - v), z - 0.173),
  );
  facing(
    screens,
    points,
    [c - a, 0, d - b],
    uv.map(([u = 0, v = 0]) => [[u, (row + 0.008 + 0.984 * v) / 3]]),
  );
}
