import { Vector2 } from "three";
import type { Footprint } from "./desert-buildings.ts";
import { charcoal, Frame } from "./desert-frame.ts";
import { paddockSide } from "./desert-frontages.ts";
import type { Paint } from "./street-pit.ts";
import { hash, inside } from "./street-shell.ts";
import type { Builder, Station } from "./training-layout.ts";

const storey = 3.6;
export const bayWidth = 2.8;
const parapet = 0.9;
const copingOver = 0.09;
const copingTall = 0.11;
const pipeEvery = 19;
const lobbyHalf = 4.6;
const pipeSize = 0.11;
const strapEvery = 2.4;
const unitWide = 0.86;
const unitTall = 0.6;
const unitDeep = 0.34;
const unitChance = 0.3;
const roofRoom = 160;
const rowMost = 6;
const tries = 24;
const coping: Paint = { colour: [0.5, 0.47, 0.41], glow: 0.03 };
const casing: Paint = { colour: [0.55, 0.54, 0.5], glow: 0.03 };
const zinc: Paint = { colour: [0.36, 0.37, 0.37], glow: 0.03 };
const tank: Paint = { colour: [0.6, 0.57, 0.5], glow: 0.03 };
const pipePaints: Paint[] = [
  { colour: [0.5, 0.45, 0.36], glow: 0.03 },
  { colour: [0.34, 0.35, 0.35], glow: 0.03 },
  { colour: [0.6, 0.58, 0.53], glow: 0.03 },
];

interface Wall {
  face: Frame;
  width: number;
  height: number;
  seed: number;
  start: number;
  dressed: boolean;
}

function pier({ start, width }: Wall, x: number): number {
  const along = start + width / 2;
  const at = Math.round((x + along) / bayWidth) * bayWidth - along;
  return Math.abs(at) < width / 2 - 0.3 ? at : x;
}

function downpipe({ face, height }: Wall, x: number, paint: Paint): void {
  const top = height - 0.5;
  face.bar(x, top / 2 + 0.1, -0.1, pipeSize, top - 0.2, pipeSize, paint);
  face.bar(x, top + 0.06, -0.12, 0.32, 0.26, 0.2, paint);
  face.bar(x, 0.16, -0.2, pipeSize, 0.12, 0.24, paint);
  for (let y = 1.2; y < top - 0.6; y += strapEvery)
    face.bar(x, y, -0.08, 0.22, 0.04, 0.17, zinc);
}

function cooler({ face }: Wall, x: number, y: number): void {
  face.bar(x, y, -0.09 - unitDeep / 2, unitWide, unitTall, unitDeep, casing);
  face.bar(x - 0.12, y, -0.1 - unitDeep, 0.5, 0.46, 0.02, charcoal);
  for (const side of [-0.3, 0.3])
    face.bar(x + side, y - unitTall / 2 - 0.03, -0.24, 0.05, 0.05, 0.46, zinc);
  face.bar(x + 0.5, y - 0.75, -0.03, 0.035, 1.5, 0.035, zinc);
}

function wallFittings(wall: Wall): void {
  const { face, width, height, seed } = wall;
  face.bar(
    0,
    height + parapet + copingTall / 2,
    0,
    width + copingOver * 2,
    copingTall,
    0.3 + copingOver * 2,
    coping,
  );
  if (width < 5 || wall.dressed) return;
  const paint = pipePaints[Math.floor(hash(seed * 3.1) * pipePaints.length)];
  const pipes = Math.max(1, Math.round(width / pipeEvery));
  for (let k = 0; k < pipes; k++) {
    const share = (k + 0.12 + hash(seed + k * 2.3) * 0.2) / pipes;
    const x = pier(wall, (share - 0.5) * width);
    if (Math.abs(x) > lobbyHalf) downpipe(wall, x, paint ?? coping);
  }
  const floors = Math.floor(height / storey);
  const bays = Math.floor(width / 5.6);
  for (let level = 1; level < floors; level++)
    for (let bay = 0; bay < bays; bay++) {
      const roll = hash(seed * 7.7 + level * 13.1 + bay * 3.7);
      if (roll > unitChance) continue;
      const x = ((bay + 0.5) / bays - 0.5) * width + (roll - 0.15) * 3;
      cooler(wall, pier(wall, x) - 0.5, level * storey + 0.56);
    }
}

export interface Deck {
  mesh: Builder;
  ring: Vector2[];
  top: number;
  along: Vector2;
  seed: number;
}

function deckFrame(deck: Deck, at: Vector2): Frame {
  const { mesh, top, along } = deck;
  return new Frame(mesh, [at.x, top, at.y], along.x, along.y);
}

function condensers(deck: Deck, at: Vector2, roll: number): void {
  const face = deckFrame(deck, at);
  const count = 2 + Math.floor(roll * (rowMost - 1));
  const run = count * 1.15;
  for (const z of [-0.32, 0.32])
    face.bar(0, 0.1, z, run + 0.3, 0.1, 0.09, zinc);
  for (let k = 0; k < count; k++) {
    const x = (k + 0.5) * 1.15 - run / 2;
    const tall = 0.86 + hash(roll * 71 + k) * 0.12;
    face.bar(x, 0.15 + tall / 2, 0, 0.92, tall, 0.86, casing);
    face.bar(x, 0.17 + tall, 0, 0.62, 0.05, 0.62, charcoal);
    face.bar(x, 0.2 + tall / 2, -0.44, 0.76, tall * 0.7, 0.02, charcoal);
  }
  face.bar(run / 2 + 1.2, 0.32, 0, 2.2, 0.09, 0.32, zinc);
}

function waterTank(deck: Deck, at: Vector2, roll: number): void {
  const wide = 1.2 + roll * 0.7;
  for (const turn of [0, Math.PI / 4]) {
    const axis = deck.along.clone().rotateAround(new Vector2(), turn);
    const face = deckFrame({ ...deck, along: axis }, at);
    face.bar(0, 1.05, 0, wide, 1.5, wide, tank);
    face.bar(0, 1.85, 0, wide * 0.62, 0.14, wide * 0.62, tank);
  }
  const face = deckFrame(deck, at);
  face.bar(0, 0.16, 0, wide + 0.4, 0.3, wide + 0.4, coping);
  face.bar(wide * 0.7, 0.8, 0, 0.07, 1.4, 0.07, zinc);
}

function duct(deck: Deck, at: Vector2, roll: number): void {
  const face = deckFrame(deck, at);
  const run = 3 + roll * 5;
  face.bar(0, 0.62, 0, run, 0.46, 0.62, zinc);
  face.bar(-run / 2, 0.42, 0, 0.7, 0.85, 0.7, zinc);
  face.bar(run / 2 + 0.6, 0.85, 0, 1.7, 1.45, 1.4, casing);
  face.bar(run / 2 + 0.6, 0.85, -0.71, 1.3, 1, 0.02, charcoal);
  for (let x = -run / 2 + 1; x < run / 2; x += 1.6)
    face.bar(x, 0.2, 0, 0.06, 0.4, 0.66, zinc);
}

function mast(deck: Deck, at: Vector2, roll: number): void {
  const face = deckFrame(deck, at);
  const tall = 2.6 + roll * 2.6;
  face.bar(0, tall / 2, 0, 0.07, tall, 0.07, zinc);
  face.bar(0, tall * 0.82, 0, 0.9, 0.03, 0.03, zinc);
  face.bar(0, tall * 0.92, 0, 0.6, 0.03, 0.03, zinc);
  face.bar(0.22, tall * 0.6, -0.12, 0.42, 0.42, 0.06, casing);
}

export function roofFittings(deck: Deck, area: number, most = 9): void {
  const { ring, seed } = deck;
  const count = Math.min(most, 1 + Math.floor(area / 210));
  const xs = ring.map((p) => p.x);
  const zs = ring.map((p) => p.y);
  const low = new Vector2(Math.min(...xs), Math.min(...zs));
  const size = new Vector2(Math.max(...xs), Math.max(...zs)).sub(low);
  const placed: Vector2[] = [];
  for (let k = 0; k < count * tries && placed.length < count; k++) {
    const roll = (salt: number) => hash(seed * 19.3 + k * 5.9 + salt);
    const at = new Vector2(roll(0.1), roll(0.4)).multiply(size).add(low);
    const clear = [0, 1, 2, 3].every((turn) =>
      inside(
        ring,
        at
          .clone()
          .add(new Vector2(4.2, 0).rotateAround(new Vector2(), turn * 1.5708)),
      ),
    );
    if (!clear || placed.some((p) => p.distanceTo(at) < 6)) continue;
    placed.push(at);
    const kind = roll(0.7);
    const own = roll(0.9);
    if (kind < 0.42) condensers(deck, at, own);
    else if (kind < 0.62) waterTank(deck, at, own);
    else if (kind < 0.85) duct(deck, at, own);
    else mast(deck, at, own);
  }
}

export function fittings(
  mesh: Builder,
  ring: Vector2[],
  building: Footprint,
  origin: Station,
  index: number,
): void {
  const { height } = building;
  const base = origin.y;
  let long = 0;
  let along = new Vector2(1, 0);
  let area = 0;
  let reached = 0;
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length] ?? a;
    area += (a.x * b.y - b.x * a.y) / 2;
    const width = a.distanceTo(b);
    const start = reached;
    if (width >= 0.01) reached += width;
    if (width < 0.6) return;
    const dir = b.clone().sub(a).divideScalar(width);
    if (width > long) {
      long = width;
      along = dir;
    }
    const middle = a.clone().lerp(b, 0.5);
    wallFittings({
      face: new Frame(mesh, [middle.x, base, middle.y], dir.x, dir.y),
      width,
      height,
      seed: index * 1.7 + i * 0.61,
      start,
      dressed: paddockSide(origin, a, b),
    });
  });
  if (Math.abs(area) < roofRoom) return;
  roofFittings(
    { mesh, ring, top: base + height, along, seed: index + 0.5 },
    Math.abs(area),
  );
}
