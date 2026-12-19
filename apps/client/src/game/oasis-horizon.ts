import { box, Builder, type Part } from "./training-layout.ts";

export interface Relief {
  x0: number;
  z0: number;
  cell: number;
  columns: number;
  rows: number;
  heights: number[];
}

type Colour = [number, number, number];

interface Town {
  x: [number, number];
  z: [number, number];
  count: number;
  size: [number, number];
  height: [number, number];
  seed: number;
}

interface Stack {
  x: number;
  z: number;
  height: number;
  flare: boolean;
}

const earthRadius = 6371000;
const plainLevel = 22;
const reliefSink = 1.5;
const reliefTaper = 5;
const sand: Colour = [0.56, 0.45, 0.31];
const rock: Colour = [0.4, 0.31, 0.22];
const shade: Colour = [0.33, 0.26, 0.19];
const townTones: Colour[] = [
  [0.6, 0.52, 0.4],
  [0.66, 0.61, 0.53],
  [0.52, 0.43, 0.31],
  [0.7, 0.69, 0.66],
];
const stackTone: Colour = [0.5, 0.5, 0.5];
const bandTone: Colour = [0.55, 0.12, 0.08];
const flameTone: Colour = [1, 0.55, 0.18];
const stucco = 1;
const lamp = 4;
const flame = 6;
const minaretEvery = 90;
const upright = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
];

const towns: Town[] = [
  {
    x: [-4600, -1600],
    z: [-9000, -3900],
    count: 900,
    size: [9, 22],
    height: [4, 10],
    seed: 11,
  },
  {
    x: [-1600, 6000],
    z: [-13000, -5600],
    count: 1300,
    size: [12, 30],
    height: [5, 14],
    seed: 23,
  },
  {
    x: [-4700, -3100],
    z: [-3200, 1600],
    count: 380,
    size: [10, 24],
    height: [4, 9],
    seed: 37,
  },
  {
    x: [3600, 8200],
    z: [-9200, -5200],
    count: 420,
    size: [10, 26],
    height: [4, 11],
    seed: 41,
  },
  {
    x: [1000, 9000],
    z: [-17000, -13000],
    count: 700,
    size: [16, 40],
    height: [6, 24],
    seed: 53,
  },
];

const stacks: Stack[] = [
  { x: 3760, z: -760, height: 48, flare: true },
  { x: 3830, z: -690, height: 36, flare: false },
  { x: 3700, z: -640, height: 30, flare: false },
  { x: 9600, z: -11800, height: 80, flare: true },
  { x: 9750, z: -11650, height: 70, flare: false },
  { x: 9480, z: -11950, height: 64, flare: false },
  { x: 9900, z: -11500, height: 58, flare: true },
];

function roll(seed: number) {
  const x = Math.sin(seed * 72.61) * 7925.743;
  return x - Math.floor(x);
}

function paint(colour: Colour, code: number, top = 0): number[][] {
  return [
    [0, 0],
    [colour[0], colour[1]],
    [colour[2], code * 100 + top],
  ];
}

function drop(x: number, z: number, from: [number, number]) {
  const d = Math.hypot(x - from[0], z - from[1]);
  return (d * d) / (2 * earthRadius);
}

function mixColour(a: Colour, b: Colour, t: number): Colour {
  return [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ];
}

function reliefPart(relief: Relief, centre: [number, number]): Part {
  const mesh = new Builder(3);
  const { columns, rows, cell, x0, z0, heights } = relief;
  const raw = (c: number, r: number) =>
    (heights[
      Math.min(rows - 1, Math.max(0, r)) * columns +
        Math.min(columns - 1, Math.max(0, c))
    ] ?? 0) / 10;
  const lift = (c: number, r: number) => {
    const edge = Math.min(c, r, columns - 1 - c, rows - 1 - r);
    const taper = Math.min(1, edge / reliefTaper);
    return Math.max(0, raw(c, r) - plainLevel) * taper;
  };
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < columns; c++) {
      const x = x0 + c * cell;
      const z = z0 + r * cell;
      const h = lift(c, r);
      const dx = (lift(c + 1, r) - lift(c - 1, r)) / (2 * cell);
      const dz = (lift(c, r + 1) - lift(c, r - 1)) / (2 * cell);
      const length = Math.hypot(dx, 1, dz);
      const slope = Math.min(1, Math.hypot(dx, dz) * 2.2);
      const grain = 0.92 + roll(r * 977 + c) * 0.12;
      const tone = mixColour(
        mixColour(sand, rock, Math.min(1, h / 60)),
        shade,
        slope * 0.5,
      );
      mesh.vertex(
        [x, (h > 0.5 ? h : -reliefSink) - drop(x, z, centre), z],
        [-dx / length, 1 / length, -dz / length],
        paint([tone[0] * grain, tone[1] * grain, tone[2] * grain], 0),
      );
    }
  mesh.grid(rows, columns, 0, true);
  return mesh.part("dukhan hills", "track oasis facade");
}

function townPart(centre: [number, number]): Part {
  const mesh = new Builder(3);
  for (const town of towns)
    for (let k = 0; k < town.count; k++) {
      const seed = town.seed * 1000 + k;
      const x = town.x[0] + (town.x[1] - town.x[0]) * roll(seed + 0.1);
      const z = town.z[0] + (town.z[1] - town.z[0]) * roll(seed + 0.2);
      const w = town.size[0] + (town.size[1] - town.size[0]) * roll(seed + 0.3);
      const d = town.size[0] + (town.size[1] - town.size[0]) * roll(seed + 0.4);
      const h =
        town.height[0] +
        (town.height[1] - town.height[0]) * roll(seed + 0.5) ** 2;
      const turn = roll(seed + 0.6) < 0.7 ? 0 : 0.6;
      const colour =
        townTones[Math.floor(roll(seed + 0.7) * townTones.length)] ?? sand;
      const y = -drop(x, z, centre);
      if (k % minaretEvery === 0) {
        const tall = 18 + 10 * roll(seed + 0.8);
        box(
          mesh,
          [x + w, y + tall / 2, z],
          [1.4, tall / 2, 1.4],
          upright,
          paint(townTones[1] ?? sand, 0),
        );
        box(
          mesh,
          [x + w, y + tall + 1.2, z],
          [0.8, 1.6, 0.8],
          upright,
          paint(townTones[3] ?? sand, 0),
        );
        box(
          mesh,
          [x + w, y + tall * 0.8, z],
          [2, 0.5, 2],
          upright,
          paint(townTones[1] ?? sand, 0),
        );
      }
      box(
        mesh,
        [x, y + h / 2 - 1, z],
        [w / 2, h / 2 + 1, d / 2],
        [
          [Math.cos(turn), 0, Math.sin(turn)],
          [0, 1, 0],
          [-Math.sin(turn), 0, Math.cos(turn)],
        ],
        paint(colour, stucco, h),
      );
    }
  return mesh.part("distant towns", "track oasis facade");
}

function stackParts(centre: [number, number]): Part[] {
  const steel = new Builder(3);
  const flames = new Builder(3);
  for (const stack of stacks) {
    const y = -drop(stack.x, stack.z, centre);
    const axes = [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ];
    const radius = stack.height / 40;
    box(
      steel,
      [stack.x, y + stack.height / 2, stack.z],
      [radius, stack.height / 2, radius],
      axes,
      paint(stackTone, 0),
    );
    box(
      steel,
      [stack.x, y + stack.height * 0.85, stack.z],
      [radius * 1.05, stack.height * 0.05, radius * 1.05],
      axes,
      paint(bandTone, 0),
    );
    box(
      steel,
      [stack.x, y + stack.height + 0.8, stack.z],
      [radius * 0.4, 0.8, radius * 0.4],
      axes,
      paint(bandTone, 0),
    );
    box(
      flames,
      [stack.x, y + stack.height + 1.6, stack.z],
      [0.6, 0.6, 0.6],
      axes,
      paint([1, 0.1, 0.05], lamp),
    );
    if (stack.flare)
      box(
        flames,
        [stack.x, y + stack.height + 4, stack.z],
        [radius * 1.6, 3, radius * 1.6],
        axes,
        paint(flameTone, flame),
      );
  }
  return [
    steel.part("distant stacks", "track oasis facade"),
    flames.part("distant flares", "track oasis facade"),
  ];
}

export function oasisHorizon(
  relief: Relief | undefined,
  centre: [number, number],
): Part[] {
  return [
    ...(relief ? [reliefPart(relief, centre)] : []),
    townPart(centre),
    ...stackParts(centre),
  ];
}
