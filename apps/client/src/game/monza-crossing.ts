import { Vector3 } from "three";
import type { Point } from "./desert-frame.ts";
import type { Builder, Part, Station } from "./training-layout.ts";
import { type MonzaKit, panel } from "./monza-kit.ts";
import type { Height } from "./monza-cutting.ts";

export const deck = {
  width: 11,
  low: 5.95,
  slab: 0.45,
  beam: 0.95,
  clear: 0.55,
  wing: 9.5,
  reach: 15,
};
export const bare = 0;
export const washed = 1;

export function deckRise(d: number) {
  return deck.low + 0.1 * d + 0.02 * d * d;
}

export function deckLine(z: number) {
  return (z * z) / 635 - 0.019 * z + deck.width / 2;
}

export function abutment(st: Station, z: number) {
  return (z < 0 ? st.wallLeft : st.wallRight) + deck.clear;
}

export function stone(
  mesh: Builder,
  a: Point,
  b: Point,
  c: Point,
  d: Point,
  finish = bare,
) {
  const uv = [[finish, 0]];
  panel(mesh, a, b, c, d, [uv, uv, uv, uv]);
}

export interface Shoulder {
  high: Point;
  low: Point;
  spread: number;
}

function toe(from: Point, away: Point, spread: number, height: Height): Point {
  const x = from[0] - away[0],
    z = from[2] - away[2];
  const across = Math.hypot(x, z) || 1;
  const drop = Math.max(0, from[1] - height(from[0], from[2]));
  const run = spread * (0.3 + 1.55 * drop);
  const px = from[0] + (x / across) * run,
    pz = from[2] + (z / across) * run;
  return [px, Math.min(from[1], height(px, pz)) - 0.45, pz];
}

export function shoulders(
  soil: Builder,
  a: Shoulder,
  b: Shoulder,
  height: Height,
) {
  for (const [near, far] of [
    ["high", "low"],
    ["low", "high"],
  ] as const) {
    const lip = ({ [near]: p }: Shoulder): Point => [p[0], p[1] - 0.12, p[2]];
    const foot = (row: Shoulder) =>
      toe(row[near], row[far], row.spread, height);
    const top = [lip(a), lip(b)] as const;
    const base = [foot(a), foot(b)] as const;
    const away = new Vector3(...a[near]).sub(new Vector3(...a[far])).setY(1);
    const run = new Vector3(...top[1]).sub(new Vector3(...top[0]));
    const fall = new Vector3(...base[0]).sub(new Vector3(...top[0]));
    if (run.cross(fall).dot(away) > 0)
      stone(soil, top[0], top[1], base[1], base[0]);
    else stone(soil, top[1], top[0], base[0], base[1]);
  }
}

export function clearUnderDeck(kit: MonzaKit, s: number, parts: Part[]) {
  const st = kit.at(s);
  const under = (x = 0, z = 0) => {
    const dx = x - st.x,
      dz = z - st.z;
    const along = dz * st.lx - dx * st.lz;
    const across = Math.abs(dx * st.lx + dz * st.lz);
    return Math.abs(along) < deck.width / 2 + 0.6 && across < 22;
  };
  for (const part of parts) {
    if (!/^(debris fence|fence steel)$/.test(part.name)) continue;
    const { index, position } = part;
    const hidden = (i = 0) => under(position[3 * i], position[3 * i + 2]);
    const gone = (i: number) =>
      hidden(index[i]) && hidden(index[i + 1]) && hidden(index[i + 2]);
    part.index = index.filter((_, i) => !gone(i - (i % 3)));
  }
  return parts;
}
