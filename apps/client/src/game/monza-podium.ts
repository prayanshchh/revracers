import type { Frame, Point } from "./desert-frame.ts";
import {
  charcoal,
  flag,
  type MonzaKit,
  panel,
  print,
  scarlet,
  sign,
  steel,
  tricolore,
  white,
} from "./monza-kit.ts";
import { type Paint, painted } from "./street-pit.ts";
import { markPiece } from "./wall-wear.ts";

const inkPanel = { colour: [0.012, 0.023, 0.047], glow: 0.01 };
const soffitGrey = { colour: [0.115, 0.122, 0.128], glow: 0.006 };
const galvanised = { colour: [0.25, 0.265, 0.27], glow: 0.008 };
const rusted = { colour: [0.2, 0.15, 0.115], glow: 0.006 };
const cement = { colour: [0.36, 0.35, 0.32], glow: 0.01 };
const lens = { colour: [0.86, 0.82, 0.72], glow: 0.7 };

function sheeted(paint: Paint, sheet: number): Paint {
  const roll = Math.sin(sheet * 12.9898 + paint.glow * 71) * 43758.5453;
  const tone = 0.9 + 0.17 * (roll - Math.floor(roll));
  return {
    colour: paint.colour.map((each) => each * tone),
    glow: paint.glow,
  };
}

function soffit(f: Frame, deck: number, centre: number) {
  const spokes = 24;
  const at = (i: number, r: number, h: number): Point => {
    const a = (i * 2 * Math.PI) / spokes;
    return [r * Math.cos(a), deck + h, centre + r * Math.sin(a)];
  };
  for (let i = 0; i < spokes; i++) {
    const metal = i % 7 === 3 ? rusted : galvanised;
    f.beam(at(i, 3.12, -1.6), at(i, 5.16, -0.8), 0.09, metal, 0.13);
    if (i % 2 === 0)
      f.beam(at(i, 0.5, -1.62), at(i, 3.2, -1.62), 0.11, metal, 0.2);
    for (const r of [1.55, 3.16])
      f.beam(at(i, r, -1.6), at(i + 1, r, -1.6), 0.09, galvanised, 0.15);
    f.beam(at(i, 4.2, -1.2), at(i + 1, 4.2, -1.2), 0.07, galvanised);
    if (i % 4 === 1) {
      const [x, h, z] = at(i, 2.35, -1.62);
      f.bar(x, h, z, 0.42, 0.18, 0.42, charcoal);
      f.bar(x, h - 0.1, z, 0.32, 0.03, 0.32, lens);
    }
  }
  f.bar(0, deck - 1.63, centre, 1.25, 0.26, 1.25, galvanised);
  f.beam(
    [0.35, deck - 1.78, centre],
    [0.35, deck - 1.78, centre + 3.2],
    0.3,
    charcoal,
    0.06,
  );
  f.beam(
    [0.62, deck - 1.76, centre + 0.4],
    [2.02, deck - 1.76, centre + 3.1],
    0.05,
    charcoal,
  );
}

function foot(f: Frame, x: number, pier: number) {
  const middle = pier + 0.17;
  f.bar(x, 0.14, middle, 1.25, 0.5, 1.1, cement);
  f.bar(x, 0.42, middle, 1, 0.07, 1, galvanised);
  for (const side of [-1, 1]) {
    f.bar(x + side * 0.4, 0.66, middle, 0.06, 0.45, 0.55, galvanised);
    for (const z of [-0.4, 0.4])
      f.bar(x + side * 0.4, 0.5, middle + z, 0.07, 0.11, 0.07, rusted);
  }
  const pipe = x + Math.sign(x) * 0.42;
  f.beam([pipe, 0.6, middle], [pipe, 7.9, middle], 0.1, galvanised);
  for (const h of [1.9, 4, 6.1])
    f.bar(pipe, h, middle, 0.16, 0.06, 0.18, charcoal);
}

export function podium(kit: MonzaKit, s: number, front: number) {
  const f = kit.frame(s);
  const pier = kit.track.pitLane.pitWall + 0.42;
  const centre = pier - 3.55;
  const radius = 5.4;
  const deck = 8.75;
  const end = front + 3.75;
  const start = centre + 3.3;
  const span = end - start;
  f.bar(0, deck - 0.32, start + span / 2, 4.4, 0.64, span, charcoal);
  for (const side of [-1, 1]) {
    const x = side * 2.08;
    f.bar(x, 4.04, pier, 0.7, 8.3, 0.8, steel);
    f.beam([x, 4.65, pier], [x, deck - 0.58, pier - 3.75], 0.42, white);
    f.beam([x, 4.65, pier], [x, deck - 0.58, pier + 5.3], 0.42, white);
    for (const dy of [-0.78, 0, 1.19]) {
      f.bar(x, deck + dy, start + span / 2, 0.21, 0.15, span, white);
    }
    for (let i = 0; i < 12; i++) {
      const z = start + (i * span) / 12;
      f.bar(x, deck + 0.6, z, 0.1, 1.2, 0.1, white);
      f.beam(
        [x, deck + (i % 2) * 1.2, z],
        [x, deck + 1.2 - (i % 2) * 1.2, z + span / 12],
        0.078,
        steel,
      );
    }
    const fascia = (z: number) => f.at(side * 2.23, deck - 0.72, z);
    sign(
      kit,
      fascia(side < 0 ? start : end),
      fascia(side < 0 ? end : start),
      1.56,
      print.monza,
      0,
      2,
    );
  }
  roundDeck(kit, s, deck, centre, radius);
  soffit(f, deck, centre);
  for (const side of [-1, 1]) foot(f, side * 2.08, pier);
}
function roundDeck(
  kit: MonzaKit,
  s: number,
  deck: number,
  centre: number,
  radius: number,
) {
  const f = kit.frame(s);
  const count = 48;
  const arc = (i: number, r: number, h: number): Point => {
    const a = (i * 2 * Math.PI) / count;
    return [r * Math.cos(a), deck + h, centre + r * Math.sin(a)];
  };
  const rim = (i: number, r: number, h: number) => f.at(...arc(i, r, h));
  const band = (
    r0: number,
    r1: number,
    lo: number,
    hi: number,
    paint: Paint,
  ) => {
    for (let i = 0; i < count; i++) {
      const uv = painted(sheeted(paint, Math.floor(i / 4)));
      const first = kit.metal.count;
      panel(
        kit.metal,
        rim(i + 1, r0, lo),
        rim(i, r0, lo),
        rim(i, r1, hi),
        rim(i + 1, r1, hi),
        [uv, uv, uv, uv],
      );
      markPiece(kit.metal, first);
    }
  };
  band(3.16, 5.15, -1.52, -0.74, soffitGrey);
  band(5.15, radius, -0.74, -0.52, white);
  band(radius, radius, -0.52, 0.06, scarlet);
  band(radius, 5.26, 0.06, 0.18, white);
  for (const h of [-1.52, 0.18]) cap(h);
  function cap(h: number) {
    const finish = painted(h < 0 ? soffitGrey : steel);
    const n = [0, Math.sign(h), 0];
    const first = kit.metal.count;
    kit.metal.vertex(f.at(0, deck + h, centre), n, finish);
    for (let i = 0; i <= count; i++)
      kit.metal.vertex(rim(i, h < 0 ? 3.16 : 5.26, h), n, finish);
    for (let i = 0; i < count; i++) {
      const a = first + 1 + i;
      kit.metal.index.push(first, h < 0 ? a : a + 1, h < 0 ? a + 1 : a);
    }
  }
  for (let i = 0; i < count; i++) {
    const a = arc(i, radius - 0.18, 0.18);
    if (a[2] > centre + 4.55) continue;
    f.bar(a[0], deck + 0.83, a[2], 0.075, 1.38, 0.075, steel);
    for (const h of [0.82, 1.48]) {
      f.beam(arc(i, 5.22, h), arc(i + 1, 5.22, h), 0.09, white);
    }
    sign(
      kit,
      rim(i + 1, 5.32, -0.42),
      rim(i, 5.32, -0.42),
      1.45,
      print.podium,
      -(i + 1) / 12,
      -i / 12,
    );
    f.beam(
      arc(i, 5.33, 1.09),
      arc(i + 1, 5.33, 1.09),
      0.115,
      tricolore[Math.floor(i / 4) % 3] ?? white,
    );
  }
  for (const i of [0, 1, 2])
    flag(kit, f, (i - 1) * 2.1, deck + 0.18, centre + 2.65, 1.84, i * 2);
  f.bar(0, deck + 1.54, centre + 2.99, 7.2, 2.76, 0.24, inkPanel);
  sign(
    kit,
    f.at(3.6, deck + 1.09, centre + 2.84),
    f.at(-3.6, deck + 1.09, centre + 2.84),
    1.23,
    print.race,
  );
}
