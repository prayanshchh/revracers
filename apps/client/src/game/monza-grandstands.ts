import { hungBanner } from "./hung-print.ts";
import {
  type StandSpec,
  type StandLine,
  emptyStand,
  lineStandParts,
} from "./grandstand.ts";
import { Frame, type Point } from "./desert-frame.ts";
import { structureParts } from "./stand-footing.ts";
import { frameCount } from "./stand-structure.ts";
import { wallAt } from "./street-layout.ts";
import { hash } from "./street-shell.ts";
import { wrap } from "./training-layout.ts";
import {
  charcoal,
  flag,
  green,
  type MonzaKit,
  print,
  scarlet,
  sign,
  steel,
  tricolore,
  white,
} from "./monza-kit.ts";

export interface Screen {
  at: number;
  side: number;
  lateral: number;
  width: number;
  height: number;
}

export function scoreboards(kit: MonzaKit, screens: Screen[]) {
  for (const { at, side, lateral, width, height } of screens) {
    const f = kit.frame(at);
    const z = -side * Math.abs(lateral);
    const y = 5.25;
    for (const x of [-width * 0.31, width * 0.31]) {
      f.bar(x, y / 2 - 0.45, z, 0.56, y + 1.25, 0.64, steel);
      f.beam([x, y, z], [x, 0, z - side * 2.3], 0.22, steel);
    }
    f.bar(0, y + height / 2, z, width + 0.45, height + 0.48, 0.65, charcoal);
    const edge = (x: number, level: number) =>
      f.at(x * side, y + level, z + side * 0.35);
    sign(
      kit,
      edge(-width / 2, 0),
      edge(width / 2, 0),
      height * 0.22,
      print.race,
    );
    sign(
      kit,
      edge(-width / 2, height * 0.22),
      edge(width / 2, height * 0.22),
      height * 0.57,
      print.monza,
    );
    sign(
      kit,
      edge(-width / 2, height * 0.79),
      edge(width / 2, height * 0.79),
      height * 0.21,
      print.timing,
    );
  }
}

export function tifosi(kit: MonzaKit, spec: StandSpec) {
  const { from, to, side, rows } = spec;
  const length = wrap(to - from, kit.track.length);
  const high = (spec.top ?? 2.3 + 0.45 * rows) + (spec.lift ?? 0);
  const roof = high + (spec.clearance ?? 5.2) + 0.7;
  const overhang = spec.overhang ?? 4.5;
  const back = 1.4 + rows * 0.8;
  const front = (s: number) =>
    spec.lateral ?? wallAt(kit.at(s), side) + (spec.gap ?? 3.4);
  const count = frameCount(length);
  const pitch = length / count;
  if (spec.roof)
    for (let i = 0; i <= count; i++) {
      const s = from + i * pitch;
      const f = kit.frame(s);
      const root = -side * (front(s) + back + 0.7);
      f.bar(0, roof + 0.84, root, 0.34, 3.68, 0.38, steel);
      f.beam(
        [0, roof + 2.64, root],
        [0, roof + 0.32, side * (overhang - front(s))],
        0.105,
        white,
      );
    }
  for (let i = 0; i < count; i++) section(i);
  function section(i: number) {
    const s = from + pitch * (i + 0.5);
    const f = kit.frame(s);
    const z = -side * front(s);
    const rail = z - side * back;
    const shade = hash(s + 17);
    const banner =
      shade < 0.24 ? print.tifosi : shade < 0.57 ? print.podium : print.italia;
    if (spec.roof) {
      const lip = z + side * overhang;
      const nose = (k: number, h: number): Point => [
        k,
        roof + h,
        lip + side * 0.1,
      ];
      f.bar(0, roof + 0.18, lip + side * 0.08, pitch, 0.52, 0.18, charcoal);
      f.bar(
        0,
        roof + 0.49,
        lip,
        pitch,
        0.14,
        0.25,
        tricolore[Math.floor(i / 2) % 3] ?? scarlet,
      );
      f.bar(0, roof - 0.76, lip + side * 0.1, pitch, 0.16, 0.18, white);
      for (let j = 0; j < 6; j++) {
        const foot = (j: number) =>
          nose((j / 6 - 0.5) * pitch, j % 2 === 0 ? -0.76 : 0);
        f.beam(foot(j), foot(j + 1), 0.096, white);
      }
      if (i % 2 === 1) {
        sign(
          kit,
          f.at(-side * pitch * 0.489, roof - 0.73, lip + side * 0.19),
          f.at(side * pitch * 0.489, roof - 0.73, lip + side * 0.19),
          1.1,
          banner,
        );
      }
      if (i % 2 === 0)
        flag(kit, f, 0, roof + 0.36, lip - side * 0.4, 1.75, shade * 11);
    } else {
      f.bar(0, high + 0.67, rail, 0.087, 1.57, 0.087, steel);
      f.bar(0, high + 1.34, rail, pitch, 0.076, 0.086, steel);
      sign(
        kit,
        f.at((-side * pitch) / 2, high, rail + side * 0.08),
        f.at((side * pitch) / 2, high, rail + side * 0.08),
        1.26,
        banner,
      );
      flag(
        kit,
        f,
        0,
        high,
        rail,
        1.44 + shade * 0.62,
        s,
        shade < 0.25 ? scarlet : undefined,
      );
    }
    spectatorFlags(s, z);
  }
  function spectatorFlags(s: number, z: number) {
    const f = kit.frame(s),
      shade = hash(s + 17);
    const flags = 2 + Number(shade > 0.52);
    for (let j = 0; j < flags; j++) {
      const roll = hash(s * 2 + j);
      const row = Math.floor(roll * rows * 0.94);
      const x = pitch * ((j + 0.07 + 0.55 * hash(s - j)) / flags - 0.5);
      const y = 2.3 + (spec.lift ?? 0) + row * 0.45;
      const size = 0.72 + 0.37 * hash(y + x);
      flag(
        kit,
        f,
        x,
        y,
        z - side * (1.68 + row * 0.8),
        size,
        s + j,
        roll < 0.37 ? scarlet : roll > 0.93 ? green : undefined,
      );
    }
  }
}

export function angledStands(
  kit: MonzaKit,
  lines: StandLine[],
  height: (x: number, z: number) => number,
) {
  const built = emptyStand("damp");
  lineStandParts(lines, built, (st, d) =>
    height(st.x + st.lx * d, st.z + st.lz * d),
  );
  for (const line of lines) {
    const [ax = 0, az = 0] = line.from,
      [bx = 0, bz = 0] = line.to;
    const length = Math.max(1, Math.hypot(bx - ax, bz - az));

    const f = new Frame(
      kit.metal,
      [ax, line.base, az],
      (bx - ax) / length,
      (bz - az) / length,
    );
    const rows = Math.max(
      4,
      Math.min(46, Math.floor((line.depth - 1.4) / 0.8)),
    );
    const deck = 2.3 + rows * 0.45;
    const back = 1.4 + rows * 0.8;
    for (let x = 2; x < length; x += 8.7) {
      flag(
        kit,
        f,
        x,
        line.roof ? deck + 5.19 : deck,
        line.roof ? 0 : back,
        1.8,
        x + ax,
      );
      const row = Math.floor(hash(ax + x) * rows);
      flag(
        kit,
        f,
        x + 0.15,
        2.3 + row * 0.45,
        1.7 + row * 0.8,
        1.07,
        x,
        hash(x) < 0.35 ? scarlet : undefined,
      );
    }
  }
  return [
    built.deck.part("stand concrete", "track stand concrete"),
    built.aisle.part("stand aisles", "track stand aisle"),
    built.skirt.part("stand skirt", "track stand skirt"),
    ...hungBanner(built.banner.part("stand banner", "monza signs")),
    built.roof.part("stand roof", "track stand roof"),
    built.frame.part("stand frame", "track pole steel"),
    built.glow.part("stand lights", "track stand lights"),
    ...structureParts(built),
  ];
}
