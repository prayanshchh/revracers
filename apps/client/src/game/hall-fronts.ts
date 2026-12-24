import { Vector2 } from "three";
import type { Works } from "./tiled-roof.ts";

type Tone = [number, number, number];
type Roll = (salt: number) => number;

interface Hall {
  site: Works;
  base: number;
  high: number;
  colour: Tone;
  ground: (x: number, z: number) => number;
}

interface Slot {
  middle: Vector2;
  along: Vector2;
  out: Vector2;
  foot: number;
  high: number;
  roll: Roll;
}

const pitch = 6.4;
const lowHall = 4.6;
const leaves: Tone[] = [
  [0.2, 0.235, 0.24],
  [0.32, 0.33, 0.31],
  [0.12, 0.19, 0.155],
  [0.36, 0.33, 0.26],
];
const dark: Tone = [0.021, 0.023, 0.025];
const pane: Tone = [0.052, 0.064, 0.071];
const zinc: Tone = [0.27, 0.285, 0.29];
const slab: Tone = [0.24, 0.235, 0.22];
const post: Tone = [0.42, 0.31, 0.045];

function shaded(tone: Tone, by: number): Tone {
  return [tone[0] * by, tone[1] * by, tone[2] * by];
}

function piece(
  { site, base }: Hall,
  { middle, along, out, foot }: Slot,
  [u, h, w]: [along: number, rise: number, out: number],
  size: [number, number, number],
  tone: Tone,
) {
  const p = middle.clone().addScaledVector(along, u).addScaledVector(out, w);
  site.block([p.x, base + foot + h, p.y], size, along, tone);
}

function shutter(hall: Hall, slot: Slot) {
  const { roll } = slot;
  const wide = 3.4 + 0.5 * Math.floor(roll(1) * 3);
  const tall = Math.min(4.3, slot.high - 1.7);
  const tone = leaves[Math.floor(roll(2) * leaves.length)] ?? zinc;
  const raised = roll(3) < 0.22 ? 0.5 + 1.6 * roll(4) : 0;
  piece(hall, slot, [0, tall / 2, 0.02], [wide, tall, 0.06], dark);
  const count = 5;
  const step = (tall - raised) / count;
  for (let i = 0; i < count; i++)
    piece(
      hall,
      slot,
      [0, raised + (i + 0.5) * step, 0.055],
      [wide, step - 0.025, 0.05],
      shaded(tone, 0.86 + 0.2 * roll(10 + i)),
    );
  for (const side of [-1, 1]) {
    piece(
      hall,
      slot,
      [side * (wide / 2 + 0.07), tall / 2, 0.07],
      [0.14, tall, 0.14],
      zinc,
    );
    piece(
      hall,
      slot,
      [side * (wide / 2 + 0.34), 0.42 - 0.05 * roll(20 + side), 0.75],
      [0.13, 0.95, 0.13],
      shaded(post, 0.7 + 0.4 * roll(22 + side)),
    );
  }
  piece(
    hall,
    slot,
    [0, tall + 0.2, 0.17],
    [wide + 0.3, 0.4, 0.34],
    shaded(zinc, 0.9),
  );
  piece(hall, slot, [0, 0.03, 0.9], [wide + 1.1, 0.12, 1.8], slab);
}

function wicket(hall: Hall, slot: Slot) {
  const tone = leaves[Math.floor(slot.roll(5) * leaves.length)] ?? zinc;
  piece(hall, slot, [0, 1.06, 0.03], [1.12, 2.16, 0.08], zinc);
  piece(hall, slot, [0, 1.05, 0.055], [0.94, 2.02, 0.06], tone);
  piece(hall, slot, [0, 2.42, 0.4], [1.7, 0.07, 0.8], shaded(zinc, 0.8));
  piece(hall, slot, [0.75, 2.3, 0.1], [0.26, 0.14, 0.14], shaded(slab, 1.6));
  piece(hall, slot, [0, 0.02, 0.5], [1.5, 0.14, 1], slab);
}

function clerestory(hall: Hall, slot: Slot) {
  const wide = pitch * 0.76;
  const middle = slot.high - 1.45;
  piece(hall, slot, [0, middle, 0.02], [wide, 0.95, 0.06], zinc);
  const count = 4;
  const step = wide / count;
  for (let i = 0; i < count; i++) {
    const roll = slot.roll(30 + i);
    const tone = roll > 0.9 ? shaded(hall.colour, 0.8) : pane;
    const ajar = roll < 0.12 ? 0.07 : 0;
    piece(
      hall,
      slot,
      [(i + 0.5) * step - wide / 2, middle - ajar, 0.045 + ajar],
      [step - 0.09, 0.82, 0.05],
      shaded(tone, 0.75 + 0.6 * roll),
    );
  }
}

function louvre(hall: Hall, slot: Slot) {
  const at = Math.min(slot.high - 2.9, 2.6);
  piece(hall, slot, [1.2, at, 0.04], [1.3, 0.9, 0.09], dark);
  for (let i = 0; i < 5; i++)
    piece(
      hall,
      slot,
      [1.2, at - 0.34 + i * 0.17, 0.09],
      [1.24, 0.07, 0.06],
      shaded(zinc, 0.75),
    );
}

function gutter(hall: Hall, slot: Slot, leaning: number) {
  const { high } = slot;
  const foot = 0.2 + 0.5 * slot.roll(40);
  const u = pitch / 2;
  piece(
    hall,
    slot,
    [u, (high + foot) / 2 - 0.1, 0.12],
    [0.13, high - foot, 0.13],
    shaded(zinc, 0.85 + 0.25 * slot.roll(41)),
  );
  piece(hall, slot, [u, high - 0.28, 0.14], [0.34, 0.3, 0.26], zinc);
  piece(hall, slot, [u, foot, 0.2 + leaning], [0.13, 0.13, 0.3], zinc);
}

function standing(
  { base, high, ground }: Hall,
  middle: Vector2,
  along: Vector2,
  roll: Roll,
): Slot {
  const foot = Math.max(0, ground(middle.x, middle.y) - base);
  const out = new Vector2(along.y, -along.x);
  return { middle, along, out, foot, high: high - foot, roll };
}

function footing(
  hall: Hall,
  span: number,
  slotAt: (d: number, index: number) => Slot,
) {
  const count = Math.ceil(span / 7.5);
  const step = span / count;
  for (let k = 0; k < count; k++) {
    const slot = slotAt((k + 0.5) * step, k);
    const tone = shaded(slab, 0.72 + 0.22 * slot.roll(50));
    piece(hall, slot, [0, 0, 0.01], [step - 0.02, 1.1, 0.08], tone);
  }
}

function dress(hall: Hall, slot: Slot, kind: number, glazed: boolean) {
  const tall = slot.high > lowHall;
  if (kind < 0.2 && tall) shutter(hall, slot);
  else if (kind < 0.27) wicket(hall, slot);
  else if (kind < 0.36) louvre(hall, slot);
  if (glazed && kind >= 0.2 && kind < 0.94) clerestory(hall, slot);
}

export function hallFronts(hall: Hall, ring: Vector2[], roll: Roll) {
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length] ?? a;
    const span = a.distanceTo(b);
    const along = b.clone().sub(a).normalize();
    const count = Math.floor((span - 1.6) / pitch);
    if (count < 1) return;
    const start = (span - count * pitch) / 2;
    const glazed = roll(i * 3.7) > 0.15 && hall.high > 5;
    const loading = Math.floor(roll(i * 2.9 + 5) * count);
    const slotAt = (d: number, k: number) =>
      standing(hall, a.clone().addScaledVector(along, d), along, (salt) =>
        roll(17 + i * 5.3 + k * 1.7 + salt * 0.61),
      );
    footing(hall, span, slotAt);
    for (let k = 0; k < count; k++) {
      const d = start + (k + 0.5) * pitch;
      const slot = slotAt(d, k);
      if (k % 3 === 0 && k < count - 1) gutter(hall, slot, 0.02);
      if (Math.abs(d - span / 2) > pitch * 0.6)
        dress(hall, slot, k === loading ? 0 : slot.roll(0), glazed);
    }
  });
}
