import type { Frame, Point } from "./desert-frame.ts";
import { facet } from "./facet.ts";
import { type Canvas, curtain, drape } from "./monza-canvas.ts";
import type { Height } from "./monza-cutting.ts";
import {
  black,
  charcoal,
  lamp,
  type MonzaKit,
  scarlet,
  steel,
  white,
} from "./monza-kit.ts";
import type { Plot } from "./monza-tents.ts";
import { roller } from "./roller.ts";
import { type Paint, painted } from "./street-pit.ts";
import { hash } from "./street-shell.ts";
import { Builder, type Part } from "./training-layout.ts";

type Spot = [number, number];
type Range = [number, number];

const coats = ["white", "silver", "black", "blue"] as const;
export type Coat = (typeof coats)[number];
export type Fleet = Record<Coat, Builder>;

interface Truck {
  from: Spot;
  to: Spot;
  coat: Coat;
  cab?: boolean;
}

export interface Yard {
  trucks: Truck[];
  cabins: { from: Spot; to: Spot; deep: number; high: number }[];
  screens: Spot[][];
}

interface Rig {
  mesh: Builder;
  coat: Builder;
  at: (x: number, h: number, z: number) => Point;
  own: number;
}

const hauler = { wide: 2.55, high: 3.98, cab: 3.4 };

const floorLift = 0.05;
const mat = { colour: [0.17, 0.17, 0.165], glow: 0 };
const alloy = { colour: [0.6, 0.59, 0.56], glow: 0.01 };
const sheet = { colour: [0.61, 0.61, 0.585], glow: 0.01 };
const navy = { colour: [0.025, 0.05, 0.11], glow: 0.02 };
const glass = { colour: [0.02, 0.027, 0.032], glow: 0 };
const bands = [charcoal, scarlet, navy, steel];
const nose: Spot[] = [
  [0.45, 0.6],
  [0.45, 3.35],
  [1.5, 3.72],
  [2.35, 2.95],
  [2.72, 1.75],
  [2.78, 0.6],
];

export function fleetOf(): Fleet {
  return {
    white: new Builder(2),
    silver: new Builder(2),
    black: new Builder(2),
    blue: new Builder(2),
  };
}

export function fleetParts(fleet: Fleet): Part[] {
  return coats.map((coat) =>
    fleet[coat].part(`marquee trucks ${coat}`, `track vehicle ${coat}`),
  );
}

function sided(rig: Rig, points: Point[], outward: Point, paint?: Paint) {
  const [ox, oy, oz] = rig.at(0, 0, 0);
  const [x, y, z] = rig.at(...outward);
  facet(
    paint ? rig.mesh : rig.coat,
    points.map((p) => rig.at(...p)),
    [x - ox, y - oy, z - oz],
    points.map(([, h]) =>
      paint
        ? painted(paint)
        : [
            [h, rig.own],
            [9, 0],
          ],
    ),
  );
}

function crate(
  rig: Rig,
  [x0, x1]: Range,
  [h0, h1]: Range,
  [z0, z1]: Range,
  paint?: Paint,
) {
  for (const [x, out] of [
    [x0, -1],
    [x1, 1],
  ] as const)
    sided(
      rig,
      [
        [x, h0, z0],
        [x, h0, z1],
        [x, h1, z1],
        [x, h1, z0],
      ],
      [out, 0, 0],
      paint,
    );
  for (const [z, out] of [
    [z0, -1],
    [z1, 1],
  ] as const)
    sided(
      rig,
      [
        [x0, h0, z],
        [x1, h0, z],
        [x1, h1, z],
        [x0, h1, z],
      ],
      [0, 0, out],
      paint,
    );
  sided(
    rig,
    [
      [x0, h1, z0],
      [x1, h1, z0],
      [x1, h1, z1],
      [x0, h1, z1],
    ],
    [0, 1, 0],
    paint,
  );
}

function wheels(rig: Rig, axles: number[]) {
  const across = rig.at(0, 0, 1).map((v, k) => v - (rig.at(0, 0, 0)[k] ?? 0));
  for (const x of axles)
    for (const z of [0.24, hauler.wide - 0.24])
      roller(rig.mesh, rig.at(x, 0.5, z), across, [0.5, 0.17], 10);
}

function tractor(rig: Rig, start: number) {
  const { wide } = hauler;
  const [z0, z1] = [0.04, wide - 0.04];
  const from = start - 0.35;
  nose.forEach(([x, h], i) => {
    const [nx, nh] = nose[(i + 1) % nose.length] ?? [x, h];
    const window = i === 3;
    sided(
      rig,
      [
        [from + x, h, z0],
        [from + nx, nh, z0],
        [from + nx, nh, z1],
        [from + x, h, z1],
      ],
      i === 0 ? [-1, 0, 0] : [h - nh, nx - x || 0.01, 0],
      window ? glass : undefined,
    );
  });
  for (const [z, out] of [
    [z0, -1],
    [z1, 1],
  ] as const) {
    sided(
      rig,
      nose.map(([x, h]): Point => [from + x, h, z]),
      [0, 0, out],
    );
    sided(
      rig,
      [
        [from + 1.35, 1.9, z + 0.012 * out],
        [from + 2.55, 1.9, z + 0.012 * out],
        [from + 2.25, 2.78, z + 0.012 * out],
        [from + 1.35, 2.78, z + 0.012 * out],
      ],
      [0, 0, out],
      glass,
    );
  }
  crate(
    rig,
    [from + 2.7, from + 2.86],
    [0.4, 1.35],
    [0.12, wide - 0.12],
    black,
  );
  crate(
    rig,
    [from - 1.4, from + 2.6],
    [0.45, 0.85],
    [0.55, wide - 0.55],
    black,
  );
  wheels(rig, [from - 0.6, from + 2.05]);
}

function trailer(rig: Rig, long: number) {
  const { wide, high } = hauler;
  const roll = hash(rig.own * 91);
  const band = bands[Math.floor(roll * bands.length)] ?? charcoal;
  crate(rig, [0, long], [1.02, high], [0, wide]);
  crate(rig, [6.1, long - 1.9], [0.42, 1.02], [0.05, wide - 0.05]);
  crate(rig, [0.12, long - 0.2], [0.55, 1.03], [0.5, wide - 0.5], black);
  wheels(rig, [1.75, 3.05, 4.35]);
  for (const x of [long - 2.6, long - 2.2])
    crate(rig, [x, x + 0.12], [0.02, 1], [0.6, wide - 0.6], steel);
  for (const z of [0.32, wide / 2 - 0.01, wide - 0.34])
    crate(rig, [-0.03, 0], [1.05, high - 0.1], [z, z + 0.025], charcoal);
  for (const z of [0.08, wide - 0.38])
    crate(rig, [-0.04, 0.1], [0.78, 0.96], [z, z + 0.3], scarlet);
  if (roll > 0.3)
    crate(
      rig,
      [0.02, long - 0.02],
      [1.3 + roll * 0.4, 1.6 + roll],
      [-0.012, wide + 0.012],
      band,
    );
  for (const x of [0.28, 0.64])
    crate(
      rig,
      [long * x, long * x + 0.9 + roll],
      [high, high + 0.16],
      [0.5, wide - 0.6],
      sheet,
    );
}

function haul(rig: Rig, long: number, cab = false) {
  const body = cab ? long - hauler.cab : long;
  trailer(rig, body);
  if (cab) tractor(rig, body + 0.5);
}

interface Lean {
  plot: Plot;
  x: (along: number) => number;
  body: number;
  side: number;
  out: number;
}

function gable(
  { plot, x, side }: Lean,
  canvas: Canvas,
  along: number,
  [u0, u1]: Range,
  out: number,
) {
  const { eave, rise, deep } = plot.tent;
  const top = (u: number) => eave + rise * (1 - u);
  const across = (u: number) => u0 + (u1 - u0) * u;
  drape(canvas, {
    columns: 8,
    rows: 2,
    gores: Math.max(1, Math.round(((deep - side) * (u1 - u0)) / 2.5)),
    facing: () => [out, 0, 0],
    drop: (u, v) => (1 - v) * top(across(u)),
    at: (u, v) => [
      x(along) + 0.04 * out * Math.sin(u * 17 + canvas.seed * 5) * (1 - v),
      top(across(u)) * v,
      side + (deep - side) * across(u),
    ],
  });
}

function leanRoof(lean: Lean, i: number, wide: number) {
  const { plot, x, side } = lean;
  const { eave, rise, deep } = plot.tent;
  const canvas = plot.canvas(i, 0.45);
  const climb = Math.hypot(deep - side, rise);
  const slack = 0.06 + 0.12 * canvas.seed;
  drape(canvas, {
    columns: 4,
    rows: 5,
    gores: 1,
    facing: () => [0, 1, 0],
    drop: (_, v) => (1 - v) * climb,
    at: (u, v) => [
      x((i + u) * wide),
      eave +
        rise * (1 - v) -
        slack * Math.sin(Math.PI * u) * Math.sin(Math.PI * v),
      side + (deep - side) * v,
    ],
  });
}

function leanFrame({ plot, x, body, side }: Lean, wide: number) {
  const { tent, frame, low } = plot;
  const { deep, eave, rise, bays } = tent;
  const middle = (side + deep) / 2;
  const depth = floorLift - low + 0.1;
  frame.bar(
    x(body / 2),
    floorLift - depth / 2,
    middle,
    body - 0.1,
    depth,
    deep - side - 0.1,
    mat,
  );
  for (let i = 0; i <= bays[0]; i++) {
    const high = eave - low;
    frame.bar(x(i * wide), low + high / 2, deep, 0.09, high, 0.09, alloy);
    frame.beam(
      [x(i * wide), eave + rise - 0.1, side],
      [x(i * wide), eave - 0.1, deep],
      0.07,
      alloy,
      0.13,
    );
  }
  frame.bar(x(body / 2), eave - 0.08, deep, body, 0.1, 0.07, alloy);
  frame.bar(
    x(body * 0.5),
    eave + rise * 0.5 - 0.2,
    middle,
    1.2,
    0.06,
    0.1,
    lamp,
  );
}

function stores({ plot, x, body, side }: Lean) {
  const { tent, frame, canvas } = plot;
  const { seed } = canvas(71, 0);
  const room = tent.deep - side;
  frame.bar(
    x(body - 0.75),
    0.55,
    side + room * (0.3 + 0.2 * seed),
    0.7,
    1,
    room * 0.45,
    seed > 0.5 ? charcoal : navy,
  );
  frame.bar(
    x(body * (0.4 + 0.3 * seed)),
    0.5,
    tent.deep - 0.8,
    2.2 + seed,
    0.9,
    0.65,
    seed > 0.35 ? steel : scarlet,
  );
}

function walls(lean: Lean, wide: number) {
  const { plot, x, body, side, out } = lean;
  const { deep, eave, rise, bays } = plot.tent;
  gable(lean, plot.canvas(41, 0.4), body, [0, 1], out);
  const front = plot.canvas(43, 0.4);
  if (front.seed > 0.4)
    gable(lean, front, 0, front.seed > 0.7 ? [0, 0.34] : [0.62, 1], -out);
  for (let i = 0; i < bays[0]; i++) {
    const canvas = plot.canvas(i * 5 + 11, 0.4);
    const span: Range = [x(i * wide), x((i + 1) * wide)];
    if (i > 0 || canvas.seed > 0.3) curtain(canvas, span, deep, eave, 1);
    if (!side) curtain(canvas, span, 0, eave + rise, -1);
  }
}

export function awning(plot: Plot) {
  const { tent, long, low, kit, fleet, frame } = plot;
  const { coat, cab, turned, bays } = tent;
  const x = (along: number) => (turned ? long - along : along);
  const body = long - (cab ? hauler.cab : 0);
  const lean = {
    plot,
    x,
    body,
    side: coat ? hauler.wide : 0,
    out: turned ? -1 : 1,
  };
  const wide = body / bays[0];
  for (let i = 0; i < bays[0]; i++) leanRoof(lean, i, wide);
  leanFrame(lean, wide);
  stores(lean);
  walls(lean, wide);
  if (!coat) return;
  haul(
    {
      mesh: kit.metal,
      coat: fleet[coat],
      at: (along, h, z) => frame.at(x(along), h + low / 2, z),
      own: plot.canvas(97, 0).seed,
    },
    long,
    cab,
  );
}

function placed(kit: MonzaKit, ground: Height, from: Spot, to: Spot) {
  const long = Math.hypot(to[0] - from[0], to[1] - from[1]);
  const heights = [0, 0.5, 1].map((t) =>
    ground(from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t),
  );
  const foot = heights.reduce((sum, y) => sum + y, 0) / heights.length;
  const frame = kit.plot(
    [from[0], foot, from[1]],
    [(to[0] - from[0]) / long, (to[1] - from[1]) / long],
  );
  return { long, frame, foot, low: Math.min(...heights) - foot };
}

function cabin(frame: Frame, long: number, deep: number, high: number) {
  const middle = deep / 2;
  frame.bar(long / 2, high / 2 - 0.1, middle, long, high, deep, white);
  frame.bar(
    long / 2,
    high - 0.04,
    middle,
    long + 0.08,
    0.12,
    deep + 0.08,
    sheet,
  );
  const doors = Math.max(1, Math.round(long / 3));
  for (let i = 0; i < doors; i++) {
    const x = ((i + 0.5) * long) / doors;
    frame.bar(x, 1.08, -0.012, 0.86, 2, 0.03, sheet);
    frame.bar(x + 0.3, 1.1, -0.04, 0.05, 0.16, 0.04, charcoal);
    frame.bar(x - 0.95, 1.75, -0.012, 0.6, 0.5, 0.03, glass);
  }
}

function screened(kit: MonzaKit, ground: Height, line: Spot[]) {
  line.slice(1).forEach((to, i) => {
    const from = line[i];
    if (!from) return;
    const { long, frame, low } = placed(kit, ground, from, to);
    const cells = Math.ceil(long / 3.5);
    const wide = long / cells;
    for (let k = 0; k < cells; k++) {
      const [x, , z] = frame.at((k + 0.5) * wide, 0, 0);
      const foot = ground(x, z) - frame.at(0, 0, 0)[1];
      const slack = 0.05 * hash(k * 3.7 + i * 19);
      frame.bar(
        (k + 0.5) * wide,
        foot + 1.03,
        slack,
        wide,
        1.9 - slack,
        0.03,
        navy,
      );
      frame.bar(k * wide, foot + 1, 0.05, 0.05, 2.1, 0.05, steel);
      frame.bar(k * wide, low + 0.08, 0.05, 0.6, 0.14, 0.22, sheet);
    }
  });
}

export function yardParts(
  kit: MonzaKit,
  ground: Height,
  fleet: Fleet,
  { trucks, cabins, screens }: Yard,
) {
  trucks.forEach(({ from, to, coat, cab }, i) => {
    const { long, frame } = placed(kit, ground, from, to);
    haul(
      {
        mesh: kit.metal,
        coat: fleet[coat],
        at: (x, h, z) => frame.at(x, h, z),
        own: hash(i * 7.7 + 3),
      },
      long,
      cab,
    );
  });
  for (const { from, to, deep, high } of cabins) {
    const { long, frame } = placed(kit, ground, from, to);
    cabin(frame, long, deep, high);
  }
  for (const line of screens) screened(kit, ground, line);
}
