import { Vector2 } from "three";
import { roofFittings } from "./desert-fittings.ts";
import { desertHorizon } from "./desert-horizon.ts";
import {
  amber,
  bronze,
  charcoal,
  Frame,
  lagoon,
  pearl,
  type Point,
  wine,
} from "./desert-frame.ts";
import { type StandSpec } from "./grandstand.ts";
import { frameCount } from "./stand-structure.ts";
import { wallAt } from "./street-layout.ts";
import { hash } from "./street-shell.ts";
import type { Venue } from "./street-venue.ts";
import {
  Builder,
  type Part,
  place,
  type Station,
  stationAt,
} from "./training-layout.ts";

type Paddock = NonNullable<Venue["paddock"]>;
type Sample = (s: number) => Station;
const pink = { colour: [1, 0.027, 0.17], glow: 1.8 };
const violet = { colour: [0.47, 0.044, 1], glow: 1.6 };
const ice = { colour: [0.8, 0.92, 1], glow: 2.1 };
const glass = { colour: [0.034, 0.071, 0.097], glow: 0.32 };
const floor = 10.05;
const lampPitch = 2.4;
const safety = { colour: [0.44, 0.022, 0.016], glow: 0.3 };
const casing = { colour: [0.42, 0.43, 0.42], glow: 0.22 };
const roofUnits = 26;

export function clubGuests(
  list: Station[],
  length: number,
  pad: Venue["paddock"],
) {
  const guests: number[] = [];
  if (!pad) return guests;
  const count = Math.floor((pad.to - pad.from) / pad.bay);
  for (let bay = 0; bay < count; bay++) {
    for (const level of [0, 1]) {
      const h = floor + 0.24 + (level * (pad.height - floor)) / 2;
      for (let k = 0; k < 17; k++) {
        const seed = Math.sin(177 * bay + 31 * k + 237 * level) * 3241.138;
        const roll = seed - Math.floor(seed);
        if (roll < 0.27) continue;
        const s = pad.from + (bay + (k + 1) / 18) * pad.bay;
        const lateral = pad.front - 0.65 + level * 0.45 + roll * 0.52;
        guests.push(...place(stationAt(list, length, s), -lateral, h));
      }
    }
  }
  return guests;
}

function balcony(
  frame: Frame,
  from: number,
  to: number,
  front: number,
  h: number,
  depth: number,
) {
  const width = to - from;
  const x = (from + to) / 2;
  frame.bar(x, h, front + depth / 2, width, 0.48, depth, pearl);
  frame.bar(x, h - 0.22, front, width, 0.09, 0.13, bronze);
  frame.bar(x, h - 0.26, front + 0.43, width, 0.06, 0.12, amber);
  frame.bar(x, h + 0.65, front + 0.36, width, 0.88, 0.06, glass);
  frame.bar(x, h + 1.1, front + 0.36, width, 0.06, 0.09, pearl);
  const count = Math.ceil(width / 2.5);
  for (let i = 0; i <= count; i++)
    frame.bar(
      from + (width * i) / count,
      h + 0.67,
      front + 0.36,
      0.057,
      0.94,
      0.1,
      pearl,
    );
}

function galleries(frame: Frame, pad: Paddock) {
  const { from, to, front, bay, height } = pad;
  const mid = (height + floor) / 2;
  const count = Math.round((to - from) / bay);
  for (let i = 0; i <= count; i++) {
    const s = from + bay * i;
    frame.bar(
      s,
      (floor + height) / 2,
      front + 0.13,
      0.46,
      height - floor,
      0.46,
      pearl,
    );

    if (i === count) break;
    balcony(frame, s, s + bay, front - 1.45, floor, 5.55);
    balcony(frame, s, s + bay, front - 1, mid, 5.1);
    frame.bar(s + bay / 2, height - 0.3, front + 1.45, bay, 0.8, 5.5, pearl);
    frame.bar(s + bay / 2, height - 0.44, front - 1.33, bay, 0.13, 0.09, wine);
    const glow = i % 7 < 3 ? pink : violet;
    for (const y of [mid, height]) {
      frame.bar(
        s + bay / 2,
        y - 0.76,
        front + 1.3,
        bay - 0.48,
        0.15,
        1.85,
        wine,
      );
      frame.bar(
        s + bay / 2,
        y - 0.85,
        front + 0.5,
        bay - 0.72,
        0.09,
        0.14,
        glow,
      );
      for (let j = 0; j < 4; j++)
        frame.bar(
          s + (bay * (j + 0.5)) / 4,
          y - 0.88,
          front + 1.83,
          0.95,
          0.09,
          0.16,
          ice,
        );
      frame.bar(s + 0.27, y - 2.48, front + 0.13, 0.08, 3.45, 0.38, glow);
    }
    for (const y of [floor, mid]) {
      frame.bar(s + bay / 2, y + 1.06, front + 2, 3.7, 0.15, 0.87, bronze);
      for (const d of [-1, 1])
        frame.bar(
          s + bay / 2 + d * 1.48,
          y + 0.6,
          front + 2,
          0.15,
          0.94,
          0.67,
          charcoal,
        );
    }
  }
}

function soffitLamps(
  frame: Frame,
  [x0, x1]: [number, number],
  [z0, z1]: [number, number],
  h: number,
) {
  const across = Math.max(1, Math.round((x1 - x0) / lampPitch));
  const back = Math.max(1, Math.round((z1 - z0) / lampPitch));
  for (let i = 0; i < across; i++)
    for (let k = 0; k < back; k++) {
      const x = x0 + ((x1 - x0) * (i + 0.5)) / across;
      const z = z0 + ((z1 - z0) * (k + 0.5)) / back;
      const roll = hash(x * 3.7 + z * 11.3 + h);
      const glow = roll < 0.06 ? 0.05 : 1.2 + roll * 1.6;
      frame.bar(x, h, z, 0.19, 0.03, 0.19, { colour: [1, 0.83, 0.6], glow });
    }
}

function lampedDecks(frame: Frame, pad: Paddock) {
  const { from, to, end, front, height, depth } = pad;
  const mid = (height + floor) / 2;
  soffitLamps(frame, [from, to], [front - 1.35, front - 0.1], floor - 0.26);
  soffitLamps(frame, [to, end], [front - 2.6, front], floor - 0.26);
  for (const y of [mid, height])
    soffitLamps(frame, [from, to], [front - 0.8, front + 0.2], y - 0.27);
  for (const y of [floor, 14.78, height])
    soffitLamps(
      frame,
      [from - 1.9, from - 0.4],
      [front, front + depth],
      y - 0.29,
    );
}

function pierFittings(frame: Frame, pad: Paddock) {
  const count = Math.round((pad.to - pad.from) / pad.bay);
  const z = pad.front;
  for (let i = 1; i <= count; i++) {
    const roll = hash(i * 7.31 + 2.7);
    const x = pad.from + pad.bay * i - 0.46;
    if (roll < 0.72) {
      for (const [k, tall] of [0.56, 0.5].entries()) {
        const at = x + k * 0.21;
        frame.bar(at, 0.12 + tall / 2, z - 0.13, 0.15, tall, 0.15, safety);
        frame.bar(at, 0.17 + tall, z - 0.13, 0.06, 0.09, 0.09, charcoal);
      }
      frame.bar(x + 0.1, 0.74, z - 0.03, 0.44, 0.04, 0.05, casing);
      frame.bar(x + 0.1, 1.52, z - 0.02, 0.19, 0.27, 0.02, safety);
    }
    const box = 1.36 + roll * 0.3;
    if (roll > 0.25) {
      frame.bar(x - 0.2, box, z - 0.07, 0.26, 0.38, 0.14, casing);
      frame.bar(
        x - 0.2,
        (box + 5.4) / 2,
        z - 0.03,
        0.03,
        5.4 - box,
        0.03,
        casing,
      );
    }
    if (roll < 0.5)
      frame.bar(x + 0.12, 2.85, z - 0.05, 0.15, 0.17, 0.1, safety);
    else frame.bar(x + 0.12, 3.1, z - 0.13, 0.12, 0.12, 0.27, charcoal);
  }
}

function roofPlant(mesh: Builder, frame: Frame, pad: Paddock) {
  const { from, end, front, height, depth } = pad;
  const corner = (x: number, z: number) => frame.at(x, height + 0.62, z);
  const ring = [
    corner(from + pad.bay * 2.4, front + 9),
    corner(end - 2, front + 9),
    corner(end - 2, front + depth - 1),
    corner(from + pad.bay * 2.4, front + depth - 1),
  ];
  const [a, b] = ring;
  if (!a || !b) return;
  roofFittings(
    {
      mesh,
      ring: ring.map(([x, , z]) => new Vector2(x, z)),
      top: a[1],
      along: new Vector2(b[0] - a[0], b[2] - a[2]).normalize(),
      seed: 4.2,
    },
    (end - from) * (depth - 10),
    roofUnits,
  );
}

function display(
  frame: Frame,
  screens: Builder,
  x: number,
  h: number,
  z: number,
  w: number,
  row: number,
) {
  const half = w / 2;
  const tall = w / 4;
  frame.bar(x, h, z, w + 0.4, tall + 0.45, 0.49, charcoal);
  frame.bar(x, h - tall / 2 - 0.13, z - 0.25, w, 0.06, 0.06, pink);
  const first = screens.count;
  const [a, , b] = frame.at(0, 0, 0);
  const [c, , d] = frame.at(0, 0, -1);
  for (const [u, v] of [
    [0, 0],
    [0, 1],
    [1, 1],
    [1, 0],
  ] as const)
    screens.vertex(
      frame.at(x + half - w * u, h + tall * (0.5 - v), z - 0.27),
      [c - a, 0, d - b],
      [[u, (row + 0.006 + 0.988 * v) / 3]],
    );
  screens.quad(first, first + 1, first + 2, first + 3);
}

function control(frame: Frame, screens: Builder, pad: Paddock) {
  const { from, height, front, depth } = pad;
  const span = pad.bay * 2;
  const x = from + span / 2;
  const z = front + depth / 2;
  for (const y of [floor, 14.78, height]) {
    frame.bar(from - 0.81, y, z, 2.3, 0.53, depth + 1.6, pearl);
    frame.bar(from - 1.97, y - 0.13, z, 0.085, 0.083, depth + 1.6, pink);
  }
  for (let i = 0; i < 14; i++)
    frame.bar(
      from - 0.22,
      9.65,
      front + 1 + i * 2.28,
      0.5,
      19.3,
      0.2,
      i % 4 === 0 ? bronze : charcoal,
    );
  frame.bar(x, height + 2.19, z, span, 5.24, depth, glass);
  for (const y of [height + 0.69, height + 4.74]) {
    frame.bar(x, y, z, span + 3, 0.6, depth + 3, pearl);
    frame.bar(x, y - 0.3, front - 1.13, span + 2, 0.12, 0.23, amber);
  }
  for (let i = 0; i <= 14; i++) {
    frame.bar(
      from + (span * i) / 14,
      height + 2.7,
      front,
      0.14,
      3.7,
      0.28,
      pearl,
    );
    frame.bar(
      from,
      height + 2.7,
      front + (depth * i) / 14,
      0.3,
      3.7,
      0.12,
      pearl,
    );
  }
  frame.bar(x, height + 5.28, z, span - 5, 1.35, depth - 7, charcoal);
  display(frame, screens, x, height + 2.78, front - 0.29, 13.5, 1);
  for (const s of [from + pad.bay * 6, from + pad.bay * 18, pad.end - 24]) {
    for (const side of [-1, 1])
      frame.bar(
        s + side * 7,
        height + 1.25,
        front + 5,
        0.62,
        3.75,
        0.68,
        charcoal,
      );
    display(
      frame,
      screens,
      s,
      height + 4.55,
      front + 5,
      24,
      s > pad.to ? 2 : 0,
    );
  }
}

function stairs(frame: Frame, x: number, z: number, top: number) {
  const steps = 112;
  frame.bar(x, top / 2, z, 0.54, top, 0.54, pearl);
  const point = (i: number, r: number, dh: number): Point => {
    const a = (i / 28) * 2 * Math.PI;
    return [x + r * Math.sin(a), (top * i) / steps + dh, z + r * Math.cos(a)];
  };
  for (let i = 0; i < steps; i++) {
    frame.beam(point(i, 0, 0), point(i, 2.25, 0), 0.53, pearl, 0.18);
    frame.beam(point(i, 2.23, 0.89), point(i + 1, 2.23, 0.89), 0.086, amber);
    frame.beam(
      point(i, 2.22, 0.42),
      point(i + 1, 2.22, 0.42),
      0.075,
      wine,
      0.82,
    );
  }
}

function club(frame: Frame, pad: Paddock) {
  const { to, end, height, front, depth } = pad;
  const mid = (height + floor) / 2;
  const width = end - to;
  const z = front + depth / 2;
  for (const h of [floor, mid, height]) {
    const inset = (h - floor) * 0.23;
    balcony(frame, to, end + 4 - inset, front - 3 + inset, h, 3.35 - inset);
    frame.bar(end + 2 - inset / 2, h, z, 4 - inset + 0.04, 0.53, depth, pearl);
    frame.bar(end + 4 - inset, h + 0.62, z, 0.085, 0.9, depth, lagoon);
    frame.bar(end + 4 - inset, h + 1.1, z, 0.09, 0.085, depth, pearl);
  }
  for (let i = 0; i < 6; i++) {
    const x = to + ((i + 0.5) * width) / 6;
    frame.bar(x, 4.28, front - 0.25, 0.82, 8.55, 0.68, pearl);
    frame.bar(
      x,
      height - 0.42,
      front - 0.87,
      width / 6 - 0.26,
      0.18,
      1.7,
      pink,
    );
    for (const d of [-1, 1]) {
      frame.beam(
        [x, floor, front - 1.8],
        [x + d * 4.3, height, front - 0.27],
        0.48,
        pearl,
      );
      frame.beam(
        [x, floor, front - 1.42],
        [x + d * 4.3, height, front + 0.1],
        0.22,
        violet,
      );
    }
  }
  for (const k of [-1, 0, 1]) {
    const lateral = z + 9.9 * k;
    frame.bar(end + 0.67, floor / 2, lateral, 1.4, floor, 1.35, pearl);
    for (const sign of [-1, 1])
      frame.beam(
        [end + 2.1, floor, lateral],
        [end + 1.1, height, lateral + sign * 4.4],
        0.6,
        pearl,
      );
  }
  frame.bar(end + 1.3, height * 0.5, z + 2, 3.4, height, 4, glass);
  stairs(frame, end + 5.2, z + 2, height);
  for (const h of [floor, mid, height]) {
    frame.bar(end + 3.04, h - 0.09, z + 2, 4.24, 0.22, 1.76, pearl);
  }
}

function stand(mesh: Builder, at: Sample, spec: StandSpec) {
  const { from, to, rows, side } = spec;
  const count = frameCount(to - from);
  const w = (to - from) / count;
  const top = (spec.top ?? 2.3 + rows * 0.45) + (spec.clearance ?? 5.2) + 0.7;
  const over = spec.overhang ?? 4.5;
  for (let i = 0; i < count; i++) {
    const s = at(from + (i + 0.5) * w);
    const face = new Frame(mesh, [s.x, s.y, s.z], -s.lz * side, s.lx * side);
    const front = -(spec.lateral ?? wallAt(s, side) + (spec.gap ?? 3.4)) + over;
    const back = front - rows * 0.8 - over - 2.6;
    face.bar(0, top, front, w + 0.06, 0.85, 0.32, pearl);
    face.bar(0, top - 0.17, front + 0.17, w + 0.06, 0.31, 0.04, wine);
    face.bar(0, top - 0.37, front + 0.19, w - 0.22, 0.07, 0.06, ice);
    face.bar(0, top - 0.76, back + 4, w, 0.16, 0.26, amber);
    if (i === 0 || i === count - 1) {
      const x = ((i === 0 ? -1 : 1) * side * w) / 2;
      face.bar(x, top / 2 - 0.52, back + 0.5, 0.84, top - 0.36, 1.12, wine);
      face.bar(x, top / 2 - 0.47, back + 1.08, 0.62, top - 0.5, 0.08, amber);
      face.bar(x, 0.1, back + 0.5, 1.6, 0.78, 1.94, pearl);
    }
  }
}

export function desertArchitecture(
  list: Station[],
  length: number,
  venue: Venue,
): Part[] {
  const mesh = new Builder(3);
  const screens = new Builder(1);
  const at = (s: number) => stationAt(list, length, s);
  const { paddock, stands } = venue;
  if (paddock) {
    const s = at(0);
    const frame = new Frame(mesh, [s.x, s.y, s.z], -s.lz, s.lx);
    galleries(frame, paddock);
    lampedDecks(frame, paddock);
    pierFittings(frame, paddock);
    roofPlant(mesh, frame, paddock);
    control(frame, screens, paddock);
    club(frame, paddock);
  }
  for (const spec of stands)
    if (spec.roof ?? spec.rows >= 16) stand(mesh, at, spec);
  return [
    desertHorizon(),
    mesh.part("Dune Bay decks", "track dune trim"),
    screens.part("Dune Bay screens", "track dune screens"),
  ];
}
