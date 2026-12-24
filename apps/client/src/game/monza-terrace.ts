import type { Point } from "./desert-frame.ts";
import { peak } from "./monza-canvas.ts";
import { black, charcoal, lamp, print, sign, steel } from "./monza-kit.ts";
import type { Plot } from "./monza-tents.ts";
import { hash } from "./street-shell.ts";

type Pair = [number, number];
type Bay = { i: number; x: Pair; middle: number };

const deck = 2.35;
const step = { count: 4, rise: 0.29, run: 1.35, from: 2.5 };
const stair = { wide: 1.7 };
const chord = { low: 5.32, high: 5.84 };
const over = 0.72;
const enamel = { colour: [0.92, 0.87, 0.77], glow: 0.03 };
const tile = { colour: [0.3, 0.295, 0.28], glow: 0 };
const baize = { colour: [0.06, 0.14, 0.085], glow: 0 };
const post = { colour: [0.35, 0.35, 0.335], glow: 0.01 };
const tube = { colour: [0.76, 0.73, 0.67], glow: 0.02 };
const pane = { colour: [0.07, 0.066, 0.056], glow: 0.1 };
const timber = { colour: [0.3, 0.19, 0.105], glow: 0.02 };
const seat = { colour: [0.84, 0.79, 0.7], glow: 0.02 };
const leaf = { colour: [0.045, 0.11, 0.032], glow: 0 };

function baysOf({ long, tent }: Plot): Bay[] {
  const wide = long / tent.bays[0];
  return Array.from({ length: tent.bays[0] }, (_, i) => ({
    i,
    x: [i * wide, (i + 1) * wide],
    middle: (i + 0.5) * wide,
  }));
}

function rowsAt({ tent }: Plot, i: number) {
  return i < (tent.short ?? 0) ? 1 : tent.bays[1];
}

function depthAt(plot: Plot, i: number) {
  return (plot.tent.deep * rowsAt(plot, i)) / plot.tent.bays[1];
}

function lodge(plot: Plot, bay: Bay) {
  const { frame, glass, plaster, low } = plot;
  const wide = bay.x[1] - bay.x[0];
  const deep = depthAt(plot, bay.i);
  const high = deck - 0.22 - low;
  plaster.bar(
    bay.middle,
    low + high / 2,
    deep / 2 + 0.2,
    wide,
    high,
    deep - 0.6,
    tile,
  );
  frame.bar(
    bay.middle,
    deck - 0.11,
    deep / 2 + 0.03,
    wide,
    0.22,
    deep + 0.1,
    tile,
  );
  frame.bar(bay.middle, (0.39 + low) / 2, 0.45, wide, 0.39 - low, 0.12, tile);
  const door = bay.i % 3 === 1;
  for (const [k, side] of [-0.27, 0.23].entries()) {
    const x = bay.middle + side * wide;
    const open = door && k === 0;
    const sill = open ? 0.1 : 0.62;
    const top = 1.86;
    const width = open ? 1.05 : 1.9;
    glass.bar(x, (sill + top) / 2, 0.47, width, top - sill, 0.05, pane);
    for (const h of [sill, top])
      frame.bar(x, h, 0.44, width + 0.16, 0.09, 0.14, enamel);
    const bars = open ? 1 : 4;
    for (let n = 0; n <= bars; n++)
      frame.bar(
        x + width * (n / bars - 0.5),
        (sill + top) / 2,
        0.43,
        0.055,
        top - sill,
        0.1,
        enamel,
      );
    if (!open)
      frame.bar(x, (sill + top) / 2 + 0.2, 0.43, width, 0.05, 0.09, enamel);
  }
  frame.bar(bay.x[1] - 0.35, 1.0, 0.42, 0.09, 2.1, 0.09, steel);
}

function parapet(plot: Plot, bay: Bay) {
  const { kit, frame } = plot;
  const wide = bay.x[1] - bay.x[0];
  frame.bar(bay.middle, deck - 0.12, -0.035, wide, 0.72, 0.03, charcoal);
  sign(
    kit,
    frame.at(bay.x[1], deck - 0.46, -0.066),
    frame.at(bay.x[0], deck - 0.46, -0.066),
    0.66,
    print.race,
  );
  rail(plot, [bay.x[0], 0.12], [bay.x[1], 0.12], deck, 6);
}

function rail(
  { frame }: Plot,
  from: Pair,
  to: Pair,
  base: number,
  posts: number,
) {
  for (const h of [0.42, 0.74, 1.08])
    frame.beam(
      [from[0], base + h, from[1]],
      [to[0], base + h, to[1]],
      h > 1 ? 0.06 : 0.035,
      enamel,
    );
  for (let k = 0; k < posts; k++) {
    const t = k / posts;
    frame.bar(
      from[0] + (to[0] - from[0]) * t,
      base + 0.54,
      from[1] + (to[1] - from[1]) * t,
      0.05,
      1.08,
      0.05,
      enamel,
    );
  }
}

function steps(plot: Plot, bay: Bay) {
  const wide = bay.x[1] - bay.x[0];
  for (let k = 0; k < step.count; k++) {
    const z = step.from + k * step.run;
    const high = (k + 1) * step.rise;
    plot.plaster.bar(
      bay.middle,
      deck + high / 2,
      z + step.run / 2,
      wide,
      high,
      step.run,
      tile,
    );
    plot.frame.bar(
      bay.middle,
      deck + high - 0.02,
      z + 0.03,
      wide,
      0.05,
      0.05,
      seat,
    );
  }
}

function truss({ frame }: Plot, from: Pair, to: Pair, cells: number) {
  const at = (t: number, h: number): Point => [
    from[0] + (to[0] - from[0]) * t,
    h,
    from[1] + (to[1] - from[1]) * t,
  ];
  for (const h of [chord.low, chord.high])
    frame.beam(at(0, h), at(1, h), 0.09, enamel);
  for (let k = 0; k < cells; k++) {
    const rising = k % 2 === 0;
    frame.beam(
      at(k / cells, rising ? chord.low : chord.high),
      at((k + 1) / cells, rising ? chord.high : chord.low),
      0.05,
      enamel,
    );
  }
}

function columns(plot: Plot) {
  const { frame, tent, low } = plot;
  const wide = plot.long / tent.bays[0];
  for (let i = 0; i <= tent.bays[0]; i++) {
    const rows = Math.max(rowsAt(plot, i - 1), rowsAt(plot, i));
    for (let j = 0; j <= rows; j++) {
      const z = (tent.deep * j) / tent.bays[1];
      const high = chord.high - low;
      frame.bar(i * wide, low + high / 2, z, 0.2, high, 0.2, post);
      frame.bar(i * wide, chord.high + 0.08, z, 0.34, 0.12, 0.34, tube);
    }
  }
}

function tripod({ frame }: Plot, x: Pair, z: Pair, top: number) {
  const cx = (x[0] + x[1]) / 2;
  const cz = (z[0] + z[1]) / 2;
  for (const px of x)
    for (const pz of z) {
      const foot = (gap: number): Point => [
        px + (cx - px) * gap,
        chord.high + 0.1,
        pz,
      ];
      frame.beam(foot(0.02), [cx - (cx - px) * 0.05, top, cz], 0.09, tube);
      frame.beam(
        [
          px + (cx - px) * 0.52,
          chord.high + 0.16 + (top - chord.high) * 0.53,
          pz + (cz - pz) * 0.52,
        ],
        [
          px + (cx - px) * 0.5,
          chord.high + (top - chord.high) * 0.262,
          pz + (cz - pz) * 0.5,
        ],
        0.035,
        tube,
      );
    }
  frame.bar(cx, top, cz, 0.7, 0.08, 0.16, tube);
  frame.bar(cx, top - over / 2, cz, 0.05, over, 0.05, steel);
  frame.bar(cx, top - over, cz, 0.42, 0.12, 0.42, tube);
}

function roof(plot: Plot, bay: Bay) {
  const { frame, tent } = plot;
  const deep = tent.deep / tent.bays[1];
  const rows = rowsAt(plot, bay.i);
  for (let j = 0; j < rows; j++) {
    const z: Pair = [j * deep, (j + 1) * deep];
    const canvas = plot.canvas(bay.i * 9 + j * 4, 0.9);
    const rise = tent.rise * (0.985 + 0.03 * canvas.seed);
    peak(canvas, { x: bay.x, z, eave: tent.eave, rise });
    tripod(plot, bay.x, z, tent.eave + rise + over - 0.05);
    frame.bar(bay.middle, chord.low - 0.075, z[1], 1.4, 0.07, 0.18, lamp);
    truss(plot, [bay.x[0], z[1]], [bay.x[1], z[1]], j + 1 === rows ? 10 : 4);
    if (bay.i > 0) truss(plot, [bay.x[0], z[0]], [bay.x[0], z[1]], 4);
  }
  truss(plot, [bay.x[0], 0], [bay.x[1], 0], 14);
}

function stool({ frame }: Plot, x: number, z: number) {
  frame.bar(x, deck + 0.38, z, 0.05, 0.74, 0.05, steel);
  frame.bar(x, deck + 0.76, z, 0.34, 0.05, 0.34, seat);
  frame.bar(x, deck + 0.02, z, 0.36, 0.03, 0.36, steel);
}

function chair({ frame }: Plot, x: number, y: number, z: number) {
  frame.bar(x, y + 0.45, z, 0.42, 0.035, 0.4, seat);
  for (const h of [0.66, 0.82])
    frame.bar(x, y + h, z + 0.21, 0.4, 0.09, 0.03, seat);
  for (const k of [-0.18, 0.18]) {
    frame.beam([x + k, y, z - 0.18], [x + k, y + 0.88, z + 0.22], 0.03, steel);
    frame.beam([x + k, y, z + 0.2], [x + k, y + 0.45, z - 0.14], 0.03, steel);
  }
}

function planter(
  { frame }: Plot,
  x: number,
  z: number,
  y: number,
  seed: number,
) {
  frame.bar(x, y + 0.27, z, 1.15, 0.54, 0.42, charcoal);
  for (let k = 0; k < 5; k++) {
    const high = 0.42 + 0.34 * hash(seed + k);
    frame.beam(
      [x - 0.44 + k * 0.22, y + 0.5, z - 0.04 + 0.08 * hash(seed - k)],
      [
        x - 0.46 + k * 0.23,
        y + 0.5 + high,
        z + 0.1 * (hash(seed + 9 * k) - 0.5),
      ],
      0.24,
      leaf,
    );
  }
}

function counter({ frame }: Plot, x: number, y: number, z: number) {
  frame.bar(x, y + 0.53, z, 4.6, 1.06, 0.6, timber);
  frame.bar(x, y + 1.08, z - 0.06, 4.8, 0.06, 0.82, black);
  frame.bar(x, y + 1.0, z + 2.0, 4.4, 2.0, 0.4, charcoal);
  for (const k of [-1.4, 0, 1.4])
    frame.bar(x + k, y + 1.45, z + 1.78, 1.1, 0.62, 0.05, lamp);
}

function furniture(plot: Plot, bay: Bay) {
  const { frame } = plot;
  const wide = bay.x[1] - bay.x[0];
  const roll = (k: number) => hash(bay.i * 13.7 + k);
  for (const t of [0.2, 0.52, 0.82]) {
    const x = bay.x[0] + wide * t + 0.3 * roll(t);
    frame.bar(x, deck + 0.53, 1.35, 0.06, 1.04, 0.06, steel);
    frame.bar(x, deck + 1.06, 1.35, 0.66, 0.05, 0.66, timber);
    stool(plot, x - 0.62, 1.42 + 0.2 * roll(t + 1));
    stool(plot, x + 0.6, 1.24 + 0.24 * roll(t + 2));
  }
  for (let k = 0; k < step.count; k++) {
    const y = deck + (k + 1) * step.rise;
    const z = step.from + k * step.run + 0.72;
    for (let n = 0; n < 9; n++) {
      if (roll(k * 11 + n) < 0.26) continue;
      chair(plot, bay.x[0] + 0.75 + n * 0.78 + 0.08 * roll(n - k), y, z);
    }
  }
  const back = step.from + step.count * step.run;
  planter(plot, bay.x[0] + 1.3, back + 0.4, deck, bay.i * 5.1);
  if (bay.i % 3 === 2) counter(plot, bay.middle, deck, back + 1.7);
}

function lounge(plot: Plot, bay: Bay) {
  const front = plot.tent.deep / plot.tent.bays[1];
  const deep = depthAt(plot, bay.i);
  const wide = bay.x[1] - bay.x[0];
  const start = step.from + step.count * step.run;
  plot.frame.bar(
    bay.middle,
    deck + 0.02,
    (start + deep) / 2,
    wide,
    0.04,
    deep - start,
    baize,
  );
  rail(plot, [bay.x[0], deep - 0.1], [bay.x[1], deep - 0.1], deck, 4);
  if (deep > front + 1)
    planter(plot, bay.middle, deep - 1.2, deck, bay.i * 3.3);
}

function flanks(plot: Plot) {
  const { long, tent } = plot;
  const last = depthAt(plot, tent.bays[0] - 1);
  rail(plot, [long - 0.1, 0.2], [long - 0.1, last - stair.wide], deck, 14);
  rail(plot, [0.1, 0.2], [0.1, depthAt(plot, 0)], deck, 8);
}

function gable({ frame, glass, long, tent }: Plot) {
  for (const z of [3.1, 6.4, 9.7, 13]) {
    glass.bar(long - 0.02, 1.24, z, 0.05, 1.2, 1.7, pane);
    for (const h of [0.62, 1.44, 1.86])
      frame.bar(long + 0.02, h, z, 0.12, 0.07, 1.86, enamel);
    for (const k of [-0.85, -0.28, 0.28, 0.85])
      frame.bar(long + 0.02, 1.24, z + k, 0.09, 1.24, 0.055, enamel);
  }
  frame.bar(long + 0.03, 1.0, 0.7, 0.09, 2.1, 0.09, steel);
  frame.bar(long + 0.03, 1.0, tent.deep - 0.5, 0.09, 2.1, 0.09, steel);
}

function stairway(plot: Plot) {
  const { frame, long, tent, low } = plot;
  const z = tent.deep - stair.wide / 2 - 0.1;
  const treads = 13;
  const run = 0.29;
  const reach = treads * run;
  for (let k = 0; k < treads; k++)
    frame.bar(
      long + (k + 0.5) * run,
      deck - ((k + 1) * (deck - low)) / (treads + 1),
      z,
      run,
      0.05,
      stair.wide - 0.1,
      steel,
    );
  for (const side of [-0.5, 0.5]) {
    const at = z + side * (stair.wide - 0.06);
    frame.beam([long, deck, at], [long + reach, low, at], 0.06, post, 0.26);
    for (const h of [0.55, 1.05])
      frame.beam(
        [long, deck + h, at],
        [long + reach, low + h, at],
        0.045,
        enamel,
      );
    for (const t of [0.02, 0.35, 0.68, 0.98])
      frame.bar(
        long + reach * t,
        deck + (low - deck) * t + 0.52,
        at,
        0.045,
        1.05,
        0.045,
        enamel,
      );
  }
}

export function terrace(plot: Plot) {
  columns(plot);
  flanks(plot);
  gable(plot);
  stairway(plot);
  const { long } = plot;
  const deep = (i: number): Pair => [0, depthAt(plot, i)];
  truss(plot, [0, 0], [0, deep(0)[1]], 14);
  truss(plot, [long, 0], [long, deep(plot.tent.bays[0] - 1)[1]], 26);
  for (const bay of baysOf(plot)) {
    lodge(plot, bay);
    parapet(plot, bay);
    steps(plot, bay);
    roof(plot, bay);
    furniture(plot, bay);
    lounge(plot, bay);
  }
}
