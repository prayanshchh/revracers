import { facet, shadeUnder } from "./facet.ts";
import { roller, tyre } from "./roller.ts";
import { at, type Frame, type Kit, lamp, solid } from "./service-kit.ts";
import { beam } from "./street-layout.ts";
import type { Builder } from "./training-layout.ts";

type Profile = [along: number, rise: number][];
type Corner = [along: number, rise: number, across: number];

const vanProfile: Profile = [
  [-2.78, 0.42],
  [-2.8, 1.2],
  [-2.72, 2.26],
  [-2.6, 2.36],
  [1.02, 2.42],
  [1.32, 2.34],
  [2.2, 1.5],
  [2.68, 1.28],
  [2.8, 0.98],
  [2.82, 0.42],
];
const cabProfile: Profile = [
  [1.92, 0.62],
  [1.92, 2.72],
  [2.05, 2.86],
  [3.42, 2.84],
  [3.62, 2.7],
  [3.86, 1.72],
  [3.92, 0.62],
];

function girth(half: number, rise: number) {
  return half - 0.085 * Math.max(0, rise - 1.25);
}

const coat = ([, h]: [number, number]) => [
  [h, 0.35],
  [0, 0],
];

function shell(mesh: Builder, frame: Frame, profile: Profile, half: number) {
  const count = profile.length;
  const middle = profile
    .reduce<[number, number]>(
      (sum, p) => [sum[0] + p[0], sum[1] + p[1]],
      [0, 0],
    )
    .map((v) => v / count);
  const [ma = 0, mh = 0] = middle;
  const edge = ([a, h]: [number, number], side: number) =>
    at(frame, a, h, side * girth(half, h));
  profile.forEach((p, i) => {
    const q = profile[(i + 1) % count] ?? p;
    const outward = at(
      frame,
      (p[0] + q[0]) / 2 - ma,
      (p[1] + q[1]) / 2 - mh,
      0,
    );
    facet(
      mesh,
      [edge(p, -1), edge(q, -1), edge(q, 1), edge(p, 1)],
      outward.map((v, k) => v - (frame.centre[k] ?? 0)),
      [p, q, q, p].map(coat),
    );
    for (const side of [-1, 1]) {
      const hub = edge([ma, mh], side);
      facet(
        mesh,
        [hub, edge(p, side), edge(q, side)],
        frame.across.map((v) => v * side),
        [[ma, mh] as [number, number], p, q].map(coat),
      );
    }
  });
}

function glazing(kit: Kit, frame: Frame, half: number, corners: Corner[]) {
  for (const side of [-1, 1])
    facet(
      kit.glass,
      corners.map(([a, h, out]) =>
        at(frame, a, h, side * (girth(half, h) + out)),
      ),
      frame.across.map((v) => v * side),
    );
}

function screen(kit: Kit, frame: Frame, low: Corner, high: Corner) {
  const forward = high[0] - low[0] > 0 ? -1 : 1;
  facet(
    kit.glass,
    [
      at(frame, low[0], low[1], -low[2]),
      at(frame, low[0], low[1], low[2]),
      at(frame, high[0], high[1], high[2]),
      at(frame, high[0], high[1], -high[2]),
    ],
    frame.along.map((v, i) => v * forward + (i === 1 ? 0.6 : 0)),
  );
}

export function wheels(
  kit: Kit,
  frame: Frame,
  axles: number[],
  track: number,
  arches = false,
): void {
  for (const a of axles)
    for (const side of [-1, 1]) {
      const middle = at(frame, a, 0.38, side * track);
      tyre(kit.dark, kit.paint, middle, frame.across, [0.38, 0.13]);
      if (!arches) continue;
      const arch = at(frame, a, 0.42, side * (track - 0.04));
      roller(kit.dark, arch, frame.across, [0.47, 0.118], 20);
    }
}

function nose(kit: Kit, frame: Frame, front: number, half: number) {
  solid(kit.dark, frame, front + 0.03, 0.55, 0, [0.09, 0.16, half + 0.01]);
  solid(kit.dark, frame, front, 0.98, 0, [0.05, 0.11, half * 0.52]);
  for (const side of [-1, 1]) {
    solid(
      kit.glass,
      frame,
      front - 0.06,
      1.0,
      side * half * 0.8,
      [0.12, 0.1, 0.13],
    );
    solid(
      kit.dark,
      frame,
      front - 0.86,
      1.62,
      side * (half + 0.13),
      [0.05, 0.14, 0.09],
    );
  }
}

export function van(kit: Kit, frame: Frame): number {
  const half = 0.98;
  shadeUnder(kit.shade, frame.centre, [frame.along, frame.across], [3.2, 1.4]);
  shell(kit.paint, frame, vanProfile, half);
  screen(kit, frame, [2.17, 1.55, 0.86], [1.36, 2.33, 0.8]);
  screen(kit, frame, [-2.8, 1.45, 0.74], [-2.755, 2.02, 0.71]);
  glazing(kit, frame, half, [
    [0.92, 1.46, 0.012],
    [1.98, 1.46, 0.012],
    [1.28, 2.16, 0.012],
    [0.92, 2.16, 0.012],
  ]);
  nose(kit, frame, 2.8, half);
  solid(kit.dark, frame, -2.82, 0.52, 0, [0.07, 0.12, 0.98]);
  solid(kit.dark, frame, -2.81, 1.35, 0, [0.012, 0.86, 0.01]);
  for (const side of [-1, 1]) {
    const out = side * (half + 0.004);
    solid(kit.dark, frame, -0.35, 0.72, out, [1.45, 0.05, 0.012]);
    for (const a of [-0.62, 0.82, 2.02])
      solid(kit.dark, frame, a, 1.02, out, [0.008, 0.52, 0.008]);
    solid(kit.dark, frame, 0.96, 1.22, out, [0.09, 0.02, 0.022]);
    solid(kit.dark, frame, -0.74, 1.22, out, [0.09, 0.02, 0.022]);
    solid(kit.yellow, frame, -1.4, 1.02, out, [1.05, 0.08, 0.004]);
    solid(kit.dark, frame, -0.6, 2.46, side * 0.62, [1.5, 0.025, 0.02]);
  }
  lamp(kit, frame, 0.72, 2.5, 0, [0.11, 0.06, 0.5]);
  wheels(kit, frame, [-1.72, 1.86], 0.86, true);
  return 6.2;
}

function bed(kit: Kit, frame: Frame) {
  solid(kit.dark, frame, -0.45, 0.72, 0, [3.35, 0.13, 0.42]);
  solid(kit.dark, frame, -0.95, 1.04, 0, [2.85, 0.07, 1.22]);
  solid(kit.paint, frame, 1.82, 1.62, 0, [0.04, 0.62, 1.2]);
  for (const side of [-1, 1]) {
    solid(kit.paint, frame, -0.95, 1.24, side * 1.21, [2.84, 0.16, 0.025]);
    for (let k = 0; k <= 4; k++)
      solid(
        kit.dark,
        frame,
        -3.7 + k * 1.37,
        1.24,
        side * 1.245,
        [0.035, 0.2, 0.02],
      );
    solid(kit.dark, frame, 0.55, 0.68, side * 0.98, [0.55, 0.2, 0.2]);
    solid(kit.yellow, frame, -3.82, 0.78, side * 0.86, [0.02, 0.09, 0.3]);
  }
  solid(kit.dark, frame, -3.8, 0.62, 0, [0.05, 0.08, 1.15]);
}

function jib(kit: Kit, frame: Frame) {
  solid(kit.yellow, frame, 1.42, 1.5, 0, [0.24, 0.42, 0.24]);
  roller(kit.dark, at(frame, 1.42, 1.98, 0), [0, 1, 0], [0.25, 0.06], 14);
  const elbow = at(frame, 0.2, 3.55, 0);
  const tip = at(frame, -2.5, 4.15, 0);
  beam(kit.yellow, at(frame, 1.42, 2, 0), elbow, 0.26);
  beam(kit.yellow, elbow, tip, 0.2);
  beam(
    kit.paint,
    at(frame, 1.36, 2.5, 0.16),
    at(frame, 0.45, 3.45, 0.16),
    0.07,
  );
  beam(kit.paint, at(frame, 0.05, 3.32, 0), at(frame, -1.1, 3.72, 0), 0.07);
  roller(kit.dark, elbow, frame.across, [0.17, 0.17], 12);
  beam(kit.dark, tip, at(frame, -2.5, 3.1, 0), 0.03);
  solid(kit.dark, frame, -2.5, 3, 0, [0.06, 0.14, 0.05]);
}

export function truck(kit: Kit, frame: Frame): number {
  const half = 1.18;
  shadeUnder(kit.shade, frame.centre, [frame.along, frame.across], [4.5, 1.6]);
  shell(kit.paint, frame, cabProfile, half);
  screen(kit, frame, [3.86, 1.78, 1.04], [3.66, 2.66, 0.98]);
  glazing(kit, frame, half, [
    [2.6, 1.72, 0.012],
    [3.62, 1.72, 0.012],
    [3.44, 2.55, 0.012],
    [2.6, 2.55, 0.012],
  ]);
  nose(kit, frame, 3.92, half);
  for (const side of [-1, 1]) {
    const out = side * (half + 0.004);
    for (const a of [2.5, 3.7])
      solid(kit.dark, frame, a, 1.32, out, [0.008, 0.6, 0.008]);
    for (const h of [0.5, 0.8])
      solid(kit.dark, frame, 3.52, h, out, [0.2, 0.025, 0.08]);
  }
  bed(kit, frame);
  jib(kit, frame);
  lamp(kit, frame, 2.9, 2.95, 0, [0.15, 0.06, 0.8]);
  wheels(kit, frame, [-2.8, -1.86, 2.9], 1.05, true);
  return 9.6;
}
