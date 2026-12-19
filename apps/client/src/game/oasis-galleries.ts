import {
  creamLight,
  ivory,
  pane,
  red,
  redLight,
  screen,
  steel,
  venueFrame,
} from "./oasis-structure.ts";
import type { OasisSite } from "./oasis-site.ts";
import { charcoal, type Frame, pearl } from "./desert-frame.ts";
import type { DesertVenue } from "./desert-layout.ts";
import { Builder, type Part, type Station, wrap } from "./training-layout.ts";

type Paddock = NonNullable<DesertVenue["paddock"]>;
type Sample = (s: number) => Station;

const lowerDeck = 10.05;
const windowGlass = { colour: [0.047, 0.065, 0.082], glow: 0.55 };
const windowLit = { colour: [0.29, 0.155, 0.066], glow: 0.77 };
const railingGlass = { colour: [0.064, 0.076, 0.085], glow: 0.37 };
const solarGlass = { colour: [0.028, 0.072, 0.135], glow: 0.13 };

function glassFront(
  mesh: Builder,
  frame: Frame,
  width: number,
  z: number,
  low: number,
  high: number,
  bays: number,
  phase: number,
) {
  const [ox, , oz] = frame.at(0, 0, 0);
  const [nx, , nz] = frame.at(0, 0, -1);
  const normal: [number, number, number] = [nx - ox, 0, nz - oz];
  for (let i = 0; i < bays; i++) {
    const a = width * (i / bays - 0.5);
    const b = width * ((i + 1) / bays - 0.5);
    const lit = (phase * 11 + i * 5) % 9 < 5;
    pane(
      mesh,
      [
        frame.at(a, low, z),
        frame.at(b, low, z),
        frame.at(b, high, z),
        frame.at(a, high, z),
      ],
      normal,
      lit ? windowLit : windowGlass,
    );
    frame.bar(a, (low + high) / 2, z - 0.04, 0.108, high - low, 0.135, steel);
    frame.bar(
      (a + b) / 2,
      high - 0.35,
      z - 0.076,
      (b - a) * 0.87,
      0.039,
      0.07,
      lit ? creamLight : ivory,
    );
  }
}

function deck(
  frame: Frame,
  width: number,
  y: number,
  front: number,
  depth: number,
) {
  frame.bar(0, y, front + depth / 2, width, 0.48, depth, ivory);
  frame.bar(0, y - 0.062, front - 0.013, width, 0.17, 0.095, red);
  frame.bar(0, y - 0.154, front - 0.062, width, 0.082, 0.074, redLight);
  frame.bar(0, y - 0.264, front + 0.49, width, 0.075, 0.11, creamLight);
  frame.bar(0, y + 0.67, front + 0.23, width, 0.75, 0.052, railingGlass);
  frame.bar(0, y + 1.075, front + 0.23, width, 0.061, 0.097, pearl);
  const count = Math.ceil(width / 2.05);
  for (let i = 0; i < count; i++) {
    frame.bar(
      width * (i / count - 0.5),
      y + 0.67,
      front + 0.23,
      0.056,
      0.86,
      0.081,
      ivory,
    );
  }
}

function gallery(
  mesh: Builder,
  frame: Frame,
  pad: Paddock,
  width: number,
  bay: number,
) {
  const { front, height } = pad;
  const mid = (height + lowerDeck) / 2;
  deck(frame, width, lowerDeck, front - 1.53, 5.48);
  deck(frame, width, mid, front - 1.02, 4.97);
  for (const [bottom, top, edge] of [
    [lowerDeck, mid, -1.02],
    [mid, height, -0.67],
  ] as const) {
    glassFront(
      mesh,
      frame,
      width - 0.18,
      front + 3.87,
      bottom + 0.35,
      top - 0.39,
      6,
      bay,
    );
    frame.bar(0, top - 0.35, front + 1.64, width, 0.14, 4.55, ivory);
    frame.bar(
      0,
      top - 0.43,
      front + edge + 0.29,
      width - 0.22,
      0.074,
      0.11,
      creamLight,
    );
    frame.bar(
      -width / 2 + 0.15,
      (bottom + top) / 2,
      front + 0.23,
      0.35,
      top - bottom,
      0.68,
      ivory,
    );
    frame.bar(
      -width / 2 + 0.15,
      (bottom + top) / 2,
      front - 0.118,
      0.14,
      top - bottom - 0.55,
      0.055,
      red,
    );
    for (const x of [-0.29, 0, 0.29]) {
      frame.bar(width * x, top - 0.444, front + 1.54, 1.15, 0.09, 0.31, steel);
      frame.bar(
        width * x,
        top - 0.499,
        front + 1.54,
        1.05,
        0.034,
        0.23,
        creamLight,
      );
    }
  }
  frame.bar(0, height + 0.105, front + 1.57, width, 0.64, 4.68, ivory);
  frame.bar(0, height - 0.043, front - 0.78, width, 0.145, 0.085, red);
  frame.bar(0, height + 0.65, front + 4.42, width, 0.66, 0.27, pearl);
  if (bay % 3 === 1) {
    frame.bar(0, height + 0.96, front + 6.1, width * 0.55, 1.2, 2.78, steel);
    frame.bar(0, height + 1.55, front + 6.1, width * 0.58, 0.12, 2.91, ivory);
    for (let i = 0; i < 5; i++) {
      frame.bar(
        width * (i - 2) * 0.097,
        height + 1.04,
        front + 4.68,
        width * 0.07,
        0.35,
        0.14,
        charcoal,
      );
    }
  }
}

function control(mesh: Builder, frame: Frame, screens: Builder, pad: Paddock) {
  const { front, height, bay, depth } = pad;
  const width = 1.85 * bay;
  const span = Math.min(17.5, depth - 1);
  const z = front + 3.85;
  const y = height + 0.55;
  frame.bar(0, y + 2.02, z + span / 2, width, 4.04, span, charcoal);
  glassFront(mesh, frame, width - 0.2, z - 0.041, y + 0.25, y + 3.74, 12, 3);
  for (const side of [-1, 1]) {
    for (let i = 0; i < 6; i++) {
      const at = z + (span * (i + 0.5)) / 6;
      frame.bar(
        side * (width / 2 + 0.058),
        y + 2.03,
        at,
        0.15,
        3.6,
        span / 6 - 0.19,
        windowGlass,
      );
      frame.bar(
        side * (width / 2 + 0.154),
        y + 3.51,
        at,
        0.055,
        0.073,
        span / 6 - 0.47,
        creamLight,
      );
    }
  }
  for (const lift of [0.07, 3.9]) {
    frame.bar(0, y + lift, z + span / 2, width + 1.3, 0.47, span + 1.15, ivory);
    frame.bar(
      0,
      y + lift + 0.04,
      z - 0.608,
      width + 1.3,
      0.13,
      0.063,
      redLight,
    );
  }
  frame.bar(-width / 3.3, y + 5.1, z + span * 0.72, 0.115, 2.2, 0.115, steel);
  frame.bar(
    0,
    y + 4.37,
    z + span * 0.72,
    width * 0.55,
    0.8,
    span * 0.28,
    steel,
  );
  screen(frame, screens, 0, y + 1.97, z - 0.26, Math.min(13.5, width * 0.6), 1);
}

function hospitality(frame: Frame, pad: Paddock, span: number) {
  const width = span - 0.28;
  const { front, height } = pad;
  for (const [y, outset] of [
    [lowerDeck, 2.9],
    [(height + lowerDeck) / 2, 2.52],
    [height + 0.07, 2.16],
  ] as const) {
    deck(frame, width, y, front - outset, outset + 0.38);
    frame.bar(0, y - 0.37, front - 0.61, width - 0.32, 0.21, 1.3, red);
  }
  for (const side of [-1, 1]) {
    const x = (side * (width - 1.4)) / 2;
    frame.bar(x, height / 2, front - 1.34, 0.82, height, 0.81, ivory);
    frame.beam(
      [x, lowerDeck + 0.48, front - 1.71],
      [x - side * 2.1, height - 0.24, front - 1.71],
      0.34,
      pearl,
    );
  }
  frame.bar(0, height + 1.3, front + 1.9, width * 0.64, 1.06, 3.26, charcoal);
}

function roofServices(frame: Frame, pad: Paddock, width: number, bay: number) {
  const { height, front, depth } = pad;
  const rear = front + depth;
  frame.bar(0, height + 1.2, rear - 0.22, width, 0.85, 0.44, steel);
  frame.bar(0, height + 1.62, rear - 0.22, width, 0.14, 0.49, ivory);
  frame.bar(0, height + 1, rear - 3, width, 0.31, 2.25, pearl);
  if (bay < 2) return;
  if (bay % 5 === 4) {
    const x = width * 0.22;
    const y = height + 1.5;
    const z = front + 16;
    frame.bar(0, y, z, width * 0.86, 2.75, 7.5, steel);
    frame.bar(0, y + 1.42, z, width * 0.91, 0.2, 8.1, ivory);
    frame.bar(0, y + 1.19, z - 3.8, width * 0.86, 0.13, 0.1, creamLight);
    for (let i = 0; i < 5; i++) {
      frame.bar(
        -x,
        y - 0.32 + i * 0.25,
        z - 3.81,
        x * 1.45,
        0.14,
        0.16,
        charcoal,
      );
    }
    frame.bar(x, y + 3.5, z, 0.18, 4.15, 0.18, pearl);
    for (const sign of [-1, 1]) {
      frame.beam([x, y + 4.9, z], [x + sign * 2, y + 1.5, z], 0.06, steel);
    }
    frame.bar(x, y + 5.6, z, 0.28, 0.21, 0.28, redLight);
    return;
  }
  for (let row = 0; row < 3; row++) {
    const z = front + 11 + row * 5.4;
    const y = height + 0.65 + row * 0.18;
    frame.bar(0, y, z, width - 1, 0.72, 4.42, steel);
    for (let k = -2; k <= 2; k++) {
      const cell = (width - 1.4) / 5;
      frame.bar(k * cell, y + 0.39, z, cell - 0.08, 0.12, 4.17, solarGlass);
    }
    frame.bar(0, y + 0.46, z, width - 1.3, 0.062, 0.06, pearl);
  }
}

function paddockArchitecture(
  mesh: Builder,
  screens: Builder,
  at: Sample,
  length: number,
  pad: Paddock,
) {
  const sign = pad.sign ?? -1;
  const count = Math.round(wrap(pad.to - pad.from, length) / pad.bay);
  for (let bay = 0; bay < count; bay++) {
    const frame = venueFrame(mesh, at(pad.from + (bay + 0.5) * pad.bay), sign);
    gallery(mesh, frame, pad, pad.bay + 0.027, bay);
    roofServices(frame, pad, pad.bay, bay);
  }
  const controller = venueFrame(mesh, at(pad.from + pad.bay * 1.05), sign);
  control(mesh, controller, screens, pad);
  const tail = wrap(pad.end - pad.to, length);
  if (tail > 6) {
    const bays = Math.ceil(tail / 18);
    const width = tail / bays;
    for (let i = 0; i < bays; i++) {
      const frame = venueFrame(mesh, at(pad.to + (i + 0.5) * width), sign);
      hospitality(frame, pad, width);
      roofServices(frame, pad, width, i + count);
    }
    const display = venueFrame(mesh, at(pad.end - width / 2), sign);
    for (const x of [-1.9, 1.9])
      display.bar(x, pad.height + 1.6, pad.front + 0.5, 0.28, 3.3, 0.41, steel);
    screen(
      display,
      screens,
      0,
      pad.height + 2.65,
      pad.front + 0.22,
      Math.min(width * 0.75, 15.5),
      2,
    );
  }
}

export function galleryParts(site: OasisSite): Part[] {
  const galleries = new Builder(3);
  const screens = new Builder(1);
  const pad = site.venue.paddock;
  if (pad) paddockArchitecture(galleries, screens, site.at, site.length, pad);
  return [
    galleries.part("pit galleries", "track dune trim"),
    screens.part("pit screens", "track dune screens"),
  ];
}
