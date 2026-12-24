import type { DesertVenue } from "./desert-layout.ts";
import { podium } from "./monza-podium.ts";
import { place, type Station, stationAt, wrap } from "./training-layout.ts";
import { chance } from "./crowd-chance.ts";
import {
  type MonzaKit,
  white,
  steel,
  scarlet,
  charcoal,
  tricolore,
  green,
  lamp,
  flag,
  sign,
  print,
} from "./monza-kit.ts";

type Paddock = NonNullable<DesertVenue["paddock"]>;
const blueGlass = { colour: [0.023, 0.072, 0.106], glow: 0.03 };
const weathered = { colour: [0.42, 0.42, 0.39], glow: 0.01 };
const inkPanel = { colour: [0.012, 0.023, 0.047], glow: 0.01 };
const seaGlass = { colour: [0.07, 0.175, 0.171], glow: 0.05 };

function timingTower(kit: MonzaKit, s: number, z: number) {
  const f = kit.frame(s),
    glass = kit.frame(s, kit.glass);
  f.bar(0, 16.9, z, 6.75, 4.3, 7.4, white);
  for (const side of [-1, 1]) {
    f.bar(side * 3.33, 16.8, z - 3.78, 0.54, 7.1, 0.54, steel);
    f.bar(
      side * 3.35,
      16.8,
      z - 4.08,
      0.3,
      7.1,
      0.14,
      side < 0 ? green : scarlet,
    );
  }
  for (const level of [13.8, 17.25, 20.7]) {
    f.bar(0, level - 0.19, z, 9.5, 0.45, 9.55, white);
    f.bar(0, level + 0.07, z, 9.15, 0.18, 9.2, charcoal);
    if (level > 20) continue;
    glass.bar(0, level + 1.64, z, 8.32, 3, 8.3, blueGlass);
    for (let i = -3; i <= 3; i++) {
      f.bar(i * 1.39, level + 1.63, z - 4.17, 0.093, 3.1, 0.11, white);
      f.bar(-4.17, level + 1.63, z + i * 1.39, 0.11, 3.1, 0.093, white);
    }
  }
  f.bar(0, 21.62, z, 8.6, 1.62, 8.6, inkPanel);
  sign(
    kit,
    f.at(-4.32, 20.83, z - 4.3),
    f.at(-4.32, 20.83, z + 4.3),
    1.6,
    print.clock,
  );
  sign(
    kit,
    f.at(4.3, 20.83, z - 4.32),
    f.at(-4.3, 20.83, z - 4.32),
    1.6,
    print.timing,
  );
  f.bar(0, 22.52, z, 9.42, 0.22, 9.42, white);
  roofPlant(kit, s, z);
  for (const x of [-2, 0, 2]) {
    f.bar(x, 24.6, z + 2, 0.11, 4 + x * 0.55 + 1.2, 0.11, steel);
    f.bar(x, 25.8 + x * 0.28, z + 2, 1.38, 0.1, 0.1, charcoal);
  }
  flag(kit, f, 0, 22.63, z - 2.81, 2.3, 0.65);
}

function roofPlant(kit: MonzaKit, s: number, z: number) {
  const f = kit.frame(s);
  const edge = 4.5;
  for (const side of [-1, 1])
    for (const h of [23.05, 23.55]) {
      f.beam(
        [side * edge, h, z - edge],
        [side * edge, h, z + edge],
        0.05,
        steel,
      );
      f.beam(
        [-edge, h, z + side * edge],
        [edge, h, z + side * edge],
        0.05,
        steel,
      );
    }
  for (let i = 0; i < 12; i++) {
    const along = -edge + (2 * edge * (i % 6)) / 5;
    const side = i < 6 ? -edge : edge;
    f.bar(side, 23.1, z + along, 0.05, 0.95, 0.05, steel);
    f.bar(along, 23.1, z + side, 0.05, 0.95, 0.05, steel);
  }
  for (const [x, deep] of [
    [-2.9, 1.2],
    [2.4, -0.6],
  ] as const) {
    f.bar(x, 23.12, z + deep, 1.5, 0.95, 0.9, weathered);
    f.bar(x, 23.14, z + deep - 0.47, 1.2, 0.66, 0.04, charcoal);
  }
}

const guestStep = 0.62;
const galleryFloor = 8.7;
const galleryRows = [1.14, 0.5] as const;

export function galleryGuests(
  list: Station[],
  length: number,
  { from, to, front }: Paddock,
  sign: number,
): number[] {
  const span = wrap(to - from, length);
  return galleryRows.flatMap((ahead, row) => {
    const spots: number[] = [];
    for (let s = 1; s < span - 1; s += guestStep) {
      const crowdy = chance(Math.floor(s / 7), row, 84);
      if (chance(s, row, 85) > 0.15 + crowdy * (row ? 0.35 : 0.8)) continue;
      const lateral = sign * (front - ahead + 0.12 * chance(s, row, 86));
      const at = stationAt(list, length, wrap(from + s, length));
      spots.push(...place(at, lateral, galleryFloor));
    }
    return spots;
  });
}

export function monzaPits(
  kit: MonzaKit,
  pit: Paddock,
  podiumAt: number,
  towerAt: number,
  towerLateral: number,
) {
  const { from, to, front, height } = pit;
  const length = wrap(to - from, kit.track.length);
  const bays = Math.round(length / pit.bay);
  const pitch = length / bays;
  const low = 8.6,
    high = height - 0.18;
  for (let i = 0; i < bays; i++) {
    const s = from + (i + 0.5) * pitch;
    const f = kit.frame(s),
      glass = kit.frame(s, kit.glass);
    const half = pitch / 2;
    glass.bar(
      0,
      (low + high) / 2,
      front + 1.39,
      pitch - 0.04,
      high - low,
      0.44,
      i % 4 === 1 ? seaGlass : blueGlass,
    );
    for (let j = 0; j < 4; j++) {
      const x = -half + (j * pitch) / 4;
      f.bar(
        x,
        (low + high) / 2,
        front + 1.13,
        j === 0 ? 0.19 : 0.089,
        high - low,
        0.18,
        white,
      );
      f.bar(x, low + 0.56, front - 1.38, 0.057, 1.2, 0.075, steel);
    }
    for (const y of [low, high - 1.12, high - 0.91, high]) {
      f.bar(0, y, front + 1.08, pitch, 0.14, 0.22, white);
    }
    f.bar(0, low + 1.16, front - 1.38, pitch, 0.092, 0.095, white);
    f.bar(0, low + 0.48, front - 1.38, pitch, 0.055, 0.055, white);
    f.bar(0, 7.56, front - 0.58, pitch, 0.22, 2.1, charcoal);
    f.bar(
      0,
      7.54,
      front - 1.67,
      pitch,
      0.31,
      0.15,
      tricolore[Math.floor(i / 2) % 3] ?? scarlet,
    );
    f.bar(0, 7.4, front - 1.16, pitch * 0.9, 0.07, 0.13, lamp);
    f.bar(0, height + 0.16, front - 0.36, pitch, 0.27, 4.22, white);
    f.bar(0, height - 0.05, front - 2.43, pitch, 0.27, 0.16, charcoal);
    f.bar(0, height - 0.25, front - 2.41, pitch, 0.14, 0.2, white);
    f.beam(
      [-half, high - 1.4, front + 1.05],
      [-half, height, front - 2.45],
      0.13,
      steel,
    );
    f.beam(
      [-half, height + 0.25, front - 2.25],
      [-half, height + 1.22, front + 4.2],
      0.115,
      steel,
    );
    f.bar(-half, height + 0.49, front + 4.2, 0.105, 1.47, 0.105, steel);
    if (i % 3 === 0)
      flag(kit, f, -half, height + 0.28, front + 0.18, 1.5, 0.92 * i);
    sign(
      kit,
      f.at(half, low + 0.04, front - 1.49),
      f.at(-half, low + 0.04, front - 1.49),
      0.97,
      i % 4 < 2 ? print.tifosi : print.race,
    );
  }
  podium(kit, podiumAt, front);
  timingTower(kit, towerAt, towerLateral);
}
