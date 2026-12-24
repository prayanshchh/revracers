import type { Point } from "./desert-frame.ts";
import type { Height } from "./monza-cutting.ts";
import { painted } from "./street-pit.ts";
import { type MonzaKit, panel, steel, charcoal, white } from "./monza-kit.ts";
import {
  abutment,
  bare,
  deck,
  deckLine,
  deckRise,
  shoulders,
} from "./monza-crossing.ts";
import { Builder, type Station } from "./training-layout.ts";
import { Vector2 } from "three";

export interface OvalSection {
  line: number[];
  width: number;
  banked: boolean;
  bank?: number;
}

function ends(path: number[], i: number) {
  return new Vector2(path[i], path[i + 1]);
}

function crossSection(
  st: Station,
  section: OvalSection,
  index: number,
  height: Height,
) {
  const path = section.line;
  const centre = ends(path, index);
  const left = ends(path, Math.min(path.length - 2, index + 2))
    .sub(ends(path, Math.max(0, index - 2)))
    .normalize()
    .rotateAround(new Vector2(), -Math.PI / 2);
  const offset = centre.clone().sub(new Vector2(st.x, st.z));
  const along = -offset.x * st.lz + offset.y * st.lx;
  const across = -offset.x * st.lx - offset.y * st.lz;
  const covered = abutment(st, across) + deck.reach - 3;
  if (Math.abs(across) < covered && Math.abs(along) < 60) return null;
  const merge = Math.max(0, Math.min(1, (154 - offset.length()) / 55));
  const lifted = merge * merge * (3 - 2 * merge);
  const width = section.width;
  const foot = height(centre.x, centre.y) + 0.08;
  const bank = section.banked
    ? Math.tan(((section.bank ?? 38) * Math.PI) / 180)
    : 0;
  const at = (t: number): Point => {
    const p = centre.clone().addScaledVector(left, (t - 0.5) * width);
    const d = deck.width * t;
    const x = deckLine(across) - d;
    const h = foot + bank * width * t * (0.22 + 0.39 * t);
    const high = st.y + deckRise(d) - 0.03;
    return [
      p.x + (st.x - st.lz * x - st.lx * across - p.x) * lifted,
      h + (high - h) * lifted,
      p.y + (st.z + st.lx * x - st.lz * across - p.y) * lifted,
    ];
  };
  const spread = Math.min(1, merge * 2.5);
  return { at, bank, base: foot, spread };
}

function railing(kit: MonzaKit, a: Point, b: Point, tip: Point) {
  const iron = painted(steel),
    rail = painted(white),
    dark = painted(charcoal);
  const lift = (p: Point, y: number): Point => [p[0], p[1] + y, p[2]];
  const strip = (
    p: Point,
    q: Point,
    low: number,
    high: number,
    paint = iron,
  ) => {
    const finish = [paint, paint, paint, paint];
    panel(
      kit.metal,
      lift(p, low),
      lift(q, low),
      lift(q, high),
      lift(p, high),
      finish,
    );
  };
  for (const [p, q] of [
    [a, b],
    [b, a],
  ] as const) {
    strip(p, q, 0, 0.22, dark);
    strip(p, q, 0.42, 0.63, rail);
    strip(p, q, 0.76, 0.97, rail);
  }
  strip(tip, a, 0, 0.94);
  strip(a, tip, 0, 0.94);
}

export function anello(
  kit: MonzaKit,
  s: number,
  sections: OvalSection[],
  height: Height,
) {
  const st = kit.at(s);
  const berm = new Builder(1);
  const uv = [[bare, 0]];
  const plain = [uv, uv, uv, uv];
  for (const section of sections) {
    let prev = null;
    for (let i = 0; i < section.line.length; i += 2) {
      const current = crossSection(st, section, i, height);
      if (current && prev) {
        const steps = section.banked ? 4 : 1;
        for (let k = 0; k < steps; k++) {
          const a = k / steps,
            b = (k + 1) / steps;
          panel(
            kit.stone,
            prev.at(a),
            current.at(a),
            current.at(b),
            prev.at(b),
            plain,
          );
        }
        if (section.banked) {
          const a = prev.at(1),
            b = current.at(1);
          const toe = (p: Point, base: number): Point => [p[0], base - 1, p[2]];
          if (prev.spread > 0 || current.spread > 0) {
            const row = ({ at, spread }: typeof current) => ({
              high: at(1),
              low: at(0),
              spread,
            });
            shoulders(berm, row(prev), row(current), height);
          } else {
            panel(berm, a, b, toe(b, current.base), toe(a, prev.base), plain);
          }
          railing(kit, prev.at(0.976), current.at(0.976), prev.at(0.955));
        }
      }
      prev = current;
    }
  }
  return berm.part("banked earth", "monza meadow");
}
