import type { Point } from "./desert-frame.ts";
import { Builder } from "./training-layout.ts";
import type { Height } from "./monza-cutting.ts";
import {
  abutment,
  bare,
  deck,
  deckLine,
  deckRise,
  shoulders,
  stone,
  washed,
} from "./monza-crossing.ts";
import {
  type MonzaKit,
  sign,
  print,
  steel,
  charcoal,
  white,
} from "./monza-kit.ts";

const lanes = 7;
const bay = 2.5;
const inset = 0.16;
const chamfer = 0.09;
const depth = 1.1;
const spill = 1.01;

type Span = [number, number];

class Crossing {
  readonly frame;
  readonly left: number;
  readonly right: number;

  constructor(
    readonly kit: MonzaKit,
    s: number,
  ) {
    const st = kit.at(s);
    this.frame = kit.frame(s);
    this.left = -abutment(st, -1);
    this.right = abutment(st, 1);
  }

  local(z: number, d: number, h: number): Point {
    return [deckLine(z) - d, deckRise(d) + h, z];
  }

  at(z: number, d: number, h: number): Point {
    return this.frame.at(...this.local(z, d, h));
  }

  ground(z: number, d: number, h: number): Point {
    return this.frame.at(deckLine(z) - d, h, z);
  }

  quad(a: Point, b: Point, c: Point, d: Point, finish = bare) {
    stone(this.kit.stone, a, b, c, d, finish);
  }

  bays(): Span[] {
    const from = this.left - deck.reach,
      to = this.right + deck.reach;
    const count = Math.ceil((to - from) / bay);
    const step = (to - from) / count;
    return Array.from({ length: count }, (_, i) => [
      from + i * step,
      from + (i + 1) * step,
    ]);
  }
}

function past(site: Crossing, z: number) {
  return Math.abs(z) - Math.abs(z < 0 ? site.left : site.right) - deck.wing;
}

function buried(site: Crossing, z: number, next: number) {
  return Math.min(past(site, z), past(site, next)) > -0.1;
}

function slab(site: Crossing, [z, next]: Span) {
  for (let j = 0; j < lanes; j++) {
    const a = (j * deck.width) / lanes,
      b = ((j + 1) * deck.width) / lanes;
    site.quad(
      site.at(z, a, 0),
      site.at(z, b, 0),
      site.at(next, b, 0),
      site.at(next, a, 0),
    );
    site.quad(
      site.at(next, a, -deck.slab),
      site.at(next, b, -deck.slab),
      site.at(z, b, -deck.slab),
      site.at(z, a, -deck.slab),
    );
  }
  for (const d of [0, deck.width]) {
    const [l, r] = d === 0 ? [next, z] : [z, next];
    const skirt = buried(site, z, next) ? 0.1 : deck.beam;
    site.quad(
      site.at(l, d, -skirt),
      site.at(r, d, -skirt),
      site.at(r, d, 0.16),
      site.at(l, d, 0.16),
    );
    const inner = d === 0 ? 0.32 : deck.width - 0.32;
    site.quad(
      site.at(l, d, 0.16),
      site.at(r, d, 0.16),
      site.at(r, inner, 0.16),
      site.at(l, inner, 0.16),
    );
    site.quad(
      site.at(l, inner, 0.16),
      site.at(r, inner, 0.16),
      site.at(r, inner, 0),
      site.at(l, inner, 0),
    );
  }
}

function beams(site: Crossing) {
  const from = site.left - 0.4,
    to = site.right + 0.4;
  const count = 7;
  for (let k = 0; k <= count; k++) {
    const middle = 0.21 + (k * (deck.width - 0.42)) / count;
    const a = middle - 0.21,
      b = middle + 0.21;
    const low = -deck.beam;
    for (let i = 0; i < 6; i++) {
      const z = from + (i * (to - from)) / 6,
        next = from + ((i + 1) * (to - from)) / 6;
      site.quad(
        site.at(next, a, low),
        site.at(next, b, low),
        site.at(z, b, low),
        site.at(z, a, low),
      );
      site.quad(
        site.at(z, b, low),
        site.at(next, b, low),
        site.at(next, b, -deck.slab),
        site.at(z, b, -deck.slab),
      );
      site.quad(
        site.at(next, a, low),
        site.at(z, a, low),
        site.at(z, a, -deck.slab),
        site.at(next, a, -deck.slab),
      );
    }
  }
}

function innerWall(site: Crossing, z: number, turn: (points: Point[]) => void) {
  const start = inset + chamfer,
    end = deck.width - inset - chamfer;
  for (let j = 0; j < lanes; j++) {
    const a = start + ((end - start) * j) / lanes,
      b = start + ((end - start) * (j + 1)) / lanes;
    turn([
      site.ground(z, a, -depth),
      site.ground(z, b, -depth),
      site.at(z, b, -deck.slab),
      site.at(z, a, -deck.slab),
    ]);
  }
}

function faceWall(
  site: Crossing,
  z: number,
  d: number,
  turn: (points: Point[]) => void,
) {
  const out = Math.sign(z);
  const steps = 5;
  const near = z + out * chamfer,
    far = z + out * deck.wing;
  for (let i = 0; i < steps; i++) {
    const a = near + ((far - near) * i) / steps,
      b = near + ((far - near) * (i + 1)) / steps;
    turn([
      site.ground(a, d, -depth),
      site.ground(b, d, -depth),
      site.at(b, d, -0.2),
      site.at(a, d, -0.2),
    ]);
  }
  const corner = d < deck.width / 2 ? d + chamfer : d - chamfer;
  turn([
    site.ground(z, corner, -depth),
    site.ground(near, d, -depth),
    site.at(near, d, -deck.slab),
    site.at(z, corner, -deck.slab),
  ]);
}

function walls(site: Crossing) {
  const turned =
    (flip: boolean) =>
    ([a, b, c, d]: Point[]) => {
      if (!a || !b || !c || !d) return;
      if (flip) site.quad(b, a, d, c, washed);
      else site.quad(a, b, c, d, washed);
    };
  for (const z of [site.left, site.right]) {
    const right = z > 0;
    innerWall(site, z, turned(!right));
    faceWall(site, z, inset, turned(right));
    faceWall(site, z, deck.width - inset, turned(!right));
  }
}

function rails(site: Crossing) {
  const f = site.frame;
  site.bays().forEach(([z, next], i) => {
    const sag = 0.018 * Math.sin(i * 2.7);
    const top = site.local(z, deck.width - 0.16, 0.5);
    f.bar(top[0], top[1], top[2], 0.1, 1.02, 0.11, steel);
    for (const h of [0.52, 0.86])
      f.beam(
        site.local(z, deck.width - 0.27, h + sag),
        site.local(next, deck.width - 0.27, h - sag),
        0.05,
        white,
        0.21,
      );
    const low = site.local(z, 0.14, 0.66);
    f.bar(low[0], low[1], low[2], 0.065, 1.05, 0.065, white);
    for (const h of [0.5, 0.84, 1.18])
      f.beam(site.local(z, 0.14, h), site.local(next, 0.14, h), 0.05, white);
  });
}

function services(site: Crossing) {
  const f = site.frame;
  for (const [z, d] of [
    [site.left - 0.62, deck.width - inset + 0.07],
    [site.right + 0.75, inset - 0.07],
  ] as const) {
    const top = site.local(z, d, -deck.beam);
    f.beam([top[0], -0.3, z], top, 0.11, steel);
    for (const h of [1.1, 2.7, 4.2])
      f.bar(top[0], h, z, 0.16, 0.05, 0.17, charcoal);
  }
  const wall = site.right - 0.05;
  f.beam(
    [deckLine(wall) - inset, 4.05, wall],
    [deckLine(wall) - deck.width + inset, 4.12, wall],
    0.07,
    steel,
  );
}

function boards(site: Crossing) {
  const f = site.frame;
  const left = site.left - 1.9,
    right = site.right + 1.9;
  const middle = (left + right) / 2;
  const width = right - left;
  const face = deckLine(0) - deck.width - 0.42;
  const low = 4.95,
    high = 9.36;
  f.bar(face, (low + high) / 2, middle, 0.16, high - low, width, charcoal);
  for (let i = 0; i <= 6; i++)
    f.bar(
      face + 0.16,
      (low + high) / 2,
      left + 0.2 + (i * (width - 0.4)) / 6,
      0.16,
      high - low - 0.2,
      0.08,
      steel,
    );
  const half = 6.4;
  sign(
    site.kit,
    f.at(face - 0.1, low + 0.42, middle - half),
    f.at(face - 0.1, low + 0.42, middle + half),
    3.4,
    print.red,
    0.05,
    0.95,
  );
  const back = deckLine(0) + 0.3;
  const base = 4.9,
    tall = 2.05;
  f.bar(back, base + tall / 2, middle, 0.14, tall + 0.08, width, charcoal);
  sign(
    site.kit,
    f.at(back + 0.09, base, right - 0.05),
    f.at(back + 0.09, base, left + 0.05),
    tall,
    print.serraglio,
  );
}

function banks(site: Crossing, height: Height) {
  const soil = new Builder(1);
  const row = (z: number) => {
    const drop = Math.max(0, -past(site, z)) * spill;
    const lip = drop > 0 ? 0.3 : 0;
    return {
      high: site.at(z, deck.width - lip, -drop),
      low: site.at(z, lip, -drop),
      spread: 1,
    };
  };
  const step = 0.75;
  const count = Math.round((deck.reach - 0.25) / step);
  for (const edge of [site.left, site.right])
    for (let i = 0; i < count; i++) {
      const out = Math.sign(edge);
      const z = edge + out * (0.25 + i * step);
      shoulders(soil, row(z), row(z + out * step), height);
    }
  return soil.part("crossing earth", "monza meadow");
}

export function sopraelevata(kit: MonzaKit, s: number, height: Height) {
  const site = new Crossing(kit, s);
  for (const span of site.bays()) slab(site, span);
  beams(site);
  walls(site);
  rails(site);
  services(site);
  boards(site);
  return banks(site, height);
}
