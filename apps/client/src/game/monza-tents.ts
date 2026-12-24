import type { Frame } from "./desert-frame.ts";
import type { Height } from "./monza-cutting.ts";
import {
  type Canvas,
  type Peak,
  curtain,
  gableEnd,
  peak,
  roofBay,
  tiedBack,
  valance,
} from "./monza-canvas.ts";
import { charcoal, lamp, type MonzaKit, steel, white } from "./monza-kit.ts";
import { membraneHall } from "./monza-membrane.ts";
import { terrace } from "./monza-terrace.ts";
import {
  awning,
  type Coat,
  type Fleet,
  fleetOf,
  fleetParts,
  type Yard,
  yardParts,
} from "./monza-village.ts";
import { hash } from "./street-shell.ts";
import { Builder, type Part } from "./training-layout.ts";

export interface Tent {
  kind: "terrace" | "pagoda" | "marquee" | "membrane" | "awning";
  from: [number, number];
  to: [number, number];
  deep: number;
  bays: [number, number];
  eave: number;
  rise: number;
  plain?: boolean;
  short?: number;
  skew?: number;
  coat?: Coat;
  cab?: boolean;
  turned?: boolean;
}

export interface Plot {
  kit: MonzaKit;
  tent: Tent;
  frame: Frame;
  glass: Frame;
  plaster: Frame;
  fleet: Fleet;
  long: number;
  low: number;
  canvas: (roll: number, glow: number) => Canvas;
}

const carpet = { colour: [0.19, 0.185, 0.17], glow: 0 };
const pvc = { colour: [0.29, 0.265, 0.225], glow: 0.5 };
const alloy = { colour: [0.6, 0.59, 0.56], glow: 0.01 };
const weight = { colour: [0.36, 0.355, 0.33], glow: 0 };
const linen = { colour: [0.72, 0.71, 0.67], glow: 0.08 };
const floorLift = 0.16;

function tentGround(tent: Tent, ground: Height) {
  const [ax, az] = tent.from;
  const [bx, bz] = tent.to;
  const long = Math.hypot(bx - ax, bz - az);
  const dx = (bx - ax) / long;
  const dz = (bz - az) / long;
  let high = -Infinity;
  let low = Infinity;
  for (let i = 0; i <= 6; i++)
    for (let j = 0; j <= 4; j++) {
      const z = (tent.deep * j) / 4;
      const x = (long * i) / 6 + ((tent.skew ?? 0) * j) / 4;
      const y = ground(ax + dx * x - dz * z, az + dz * x + dx * z);
      high = Math.max(high, y);
      low = Math.min(low, y);
    }
  return { long, dx, dz, high, low };
}

function legs({ frame, tent, low }: Plot, spots: [number, number][]) {
  for (const [x, z] of spots) {
    const high = tent.eave - low;
    frame.bar(x, low + high / 2, z, 0.12, high, 0.12, alloy);
    frame.bar(x, floorLift + 0.03, z, 0.3, 0.03, 0.3, steel);
  }
}

function deck({ frame, long, low, tent }: Plot, inset = 0) {
  const high = floorLift - low + 0.1;
  frame.bar(
    long / 2,
    floorLift - high / 2,
    tent.deep / 2,
    long - inset,
    high,
    tent.deep - inset,
    carpet,
  );
}

function ballast(frame: Frame, x: number, z: number, low: number) {
  frame.bar(x, low + 0.3, z, 1.05, 0.62, 0.5, weight);
  frame.bar(x, low + 0.64, z, 0.4, 0.05, 0.08, steel);
}

function table({ frame }: Plot, x: number, z: number) {
  const y = floorLift;
  frame.bar(x, y + 0.55, z, 0.34, 1.02, 0.34, linen);
  frame.bar(x, y + 1.08, z, 0.72, 0.05, 0.72, linen);
}

function pagodas(plot: Plot) {
  const { tent, frame, long } = plot;
  const [across, down] = tent.bays;
  const wide = long / across;
  const deep = tent.deep / down;
  deck(plot);
  const corners: [number, number][] = [];
  for (let i = 0; i <= across; i++)
    for (let j = 0; j <= down; j++) corners.push([i * wide, j * deep]);
  legs(plot, corners);
  for (let i = 0; i < across; i++)
    for (let j = 0; j < down; j++) {
      const canvas = plot.canvas(i * 7 + j * 3, 0.75);
      const spec: Peak = {
        x: [i * wide, (i + 1) * wide],
        z: [j * deep, (j + 1) * deep],
        eave: tent.eave,
        rise: tent.rise * (0.985 + 0.03 * canvas.seed),
      };
      peak(canvas, spec);
      valance(canvas, spec, 0.3);
      const x = (i + 0.5) * wide;
      const z = (j + 0.5) * deep;
      const top = tent.eave + spec.rise;
      frame.bar(x, top + 0.06, z, 0.07, 0.42, 0.07, white);
      frame.bar(x, top + 0.28, z, 0.11, 0.05, 0.11, white);
      frame.bar(x, top - 0.03, z, 0.36, 0.05, 0.36, alloy);
      frame.bar(x, tent.eave - 0.02, z, wide, 0.07, 0.05, alloy);
      frame.bar(x, tent.eave - 0.02, z, 0.05, 0.07, deep, alloy);
      frame.bar(x, tent.eave - 0.08, z, 0.4, 0.06, 0.4, lamp);
      if (!tent.plain) table(plot, x + wide * 0.2, z - deep * 0.22);
    }
  if (!tent.plain) {
    curtain(plot.canvas(3, 0.6), [0, long], tent.deep, tent.eave, 1);
    curtain(plot.canvas(5, 0.6), [0, wide * 0.94], 0, tent.eave, -1);
    ballast(frame, 0, -0.35, plot.low);
  }
}

function marqueeWall(plot: Plot, i: number, side: number) {
  const { tent, glass, frame, long } = plot;
  const wide = long / tent.bays[0];
  const x: [number, number] = [i * wide, (i + 1) * wide];
  const z = side * tent.deep;
  const out = side ? 1 : -1;
  const canvas = plot.canvas(i * 5 + side * 11, 0.7);
  if (tent.plain || canvas.seed < 0.34) {
    curtain(canvas, x, z, tent.eave, out);
    return;
  }
  if (canvas.seed < 0.62) {
    tiedBack(canvas, x, z, tent.eave, out);
    return;
  }
  const middle = (x[0] + x[1]) / 2;
  const high = tent.eave - 0.2;
  glass.bar(
    middle,
    floorLift + high / 2,
    z,
    wide - 0.14,
    high - 0.1,
    0.02,
    pvc,
  );
  for (const h of [floorLift + 0.06, 1.1, tent.eave - 0.08])
    frame.bar(middle, h, z, wide, 0.07, 0.06, alloy);
  for (const k of [-1, 0, 1])
    frame.bar(
      middle + (k * wide) / 3,
      1.4,
      z,
      0.05,
      tent.eave - 0.2,
      0.05,
      alloy,
    );
}

function rafters({ tent, frame }: Plot, x: number) {
  const { eave, rise, deep } = tent;
  for (const side of [0, 1])
    frame.beam(
      [x, eave - 0.1, side * deep],
      [x, eave + rise - 0.1, deep / 2],
      0.09,
      alloy,
      0.16,
    );
  frame.beam([x, eave - 0.05, 0], [x, eave - 0.05, deep], 0.05, alloy);
}

function cooler({ frame, tent, long, low }: Plot) {
  const z = tent.deep + 1.05;
  const x = long * 0.3;
  frame.bar(x, low + 0.78, z, 1.9, 1.25, 0.95, linen);
  frame.bar(x, low + 0.8, z + 0.49, 1.6, 0.86, 0.03, charcoal);
  frame.bar(x, low + 0.1, z, 2.05, 0.14, 1.05, steel);
  for (const k of [-0.55, 0.55])
    frame.beam(
      [x + k, low + 1.15, z - 0.4],
      [x + k, low + 1.75, z - 1.1],
      0.42,
      charcoal,
    );
}

function entrance({ tent, frame, glass }: Plot, x: number, out: number) {
  const z = tent.deep / 2;
  const top = floorLift + 2.25;
  glass.bar(x + out * 0.05, top / 2 + 0.08, z, 0.03, top - 0.2, 1.8, pvc);
  for (const k of [-0.94, 0, 0.94])
    frame.bar(
      x + out * 0.06,
      top / 2 + 0.08,
      z + k,
      0.07,
      top - 0.1,
      0.08,
      white,
    );
  for (const h of [floorLift + 0.04, 1.1, top])
    frame.bar(x + out * 0.06, h, z, 0.06, 0.09, 1.96, white);
  frame.bar(
    x + out * 0.75,
    floorLift / 2 - 0.02,
    z,
    1.4,
    floorLift,
    2.2,
    steel,
  );
}

function marquee(plot: Plot) {
  const { tent, frame, long, low } = plot;
  const [count] = tent.bays;
  const { deep, eave, rise } = tent;
  const wide = long / count;
  deck(plot, 0.06);
  for (let i = 0; i <= count; i++) {
    legs(plot, [
      [i * wide, 0],
      [i * wide, deep],
    ]);
    if (tent.plain) continue;
    rafters(plot, i * wide);
    for (const [z, out] of [
      [0, -0.42],
      [deep, 0.42],
    ] as const)
      ballast(frame, i * wide, z + out, low);
  }
  for (let i = 0; i < count; i++) {
    const x: [number, number] = [i * wide, (i + 1) * wide];
    roofBay(plot.canvas(i, 0.8), x, deep, eave, rise);
    marqueeWall(plot, i, 0);
    marqueeWall(plot, i, 1);
    if (tent.plain) continue;
    frame.bar(
      x[0] + wide / 2,
      eave + rise - 0.21,
      deep / 2,
      1.1,
      0.07,
      0.16,
      lamp,
    );
    table(plot, x[0] + wide * 0.3, deep * 0.3);
    table(plot, x[0] + wide * 0.65, deep * 0.62);
  }
  for (const z of [0, deep])
    frame.bar(long / 2, eave - 0.06, z, long, 0.13, 0.1, alloy);
  gableEnd(plot.canvas(41, 0.65), 0, deep, eave, rise, -1);
  gableEnd(plot.canvas(43, 0.65), long, deep, eave, rise, 1);
  if (tent.plain) return;
  frame.bar(long / 2, eave + rise - 0.13, deep / 2, long, 0.1, 0.1, alloy);
  cooler(plot);
  entrance(plot, 0, -1);
}

const makers = {
  terrace,
  pagoda: pagodas,
  marquee,
  membrane: membraneHall,
  awning,
};

export function tentParts(
  kit: MonzaKit,
  ground: Height,
  tents: Tent[] = [],
  yard?: Yard,
): Part[] {
  const cloth = new Builder(3);
  const fleet = fleetOf();
  tents.forEach((tent, index) => {
    const { long, dx, dz, high, low } = tentGround(tent, ground);
    const plot = (mesh?: Builder) =>
      kit.plot([tent.from[0], high, tent.from[1]], [dx, dz], mesh);
    const frame = plot();
    makers[tent.kind]({
      kit,
      tent,
      frame,
      glass: plot(kit.glass),
      plaster: plot(kit.plaster),
      fleet,
      long,
      low: low - high,
      canvas: (roll, glow) => ({
        mesh: cloth,
        frame,
        seed: hash(index * 17.3 + roll * 3.1),
        glow,
      }),
    });
  });
  if (yard) yardParts(kit, ground, fleet, yard);
  return [cloth.part("marquee cloth", "monza marquee"), ...fleetParts(fleet)];
}
