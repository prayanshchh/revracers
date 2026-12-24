import { Vector2 } from "three";
import {
  grove,
  onHill,
  parasols,
  rise,
  saplings,
  toPaving,
} from "./desert-lookout-hill.ts";

export interface LookoutSpot {
  ring: number[];
  plinth: [number, number, number];
  foot: number[];
  crest: number[];
}

export const levels = {
  deck: 5,
  ceiling: 8.8,
  sill: 10.4,
  head: 13.4,
  roof: 15.75,
  parapet: 16,
  rooms: 20.8,
  canopy: 22.4,
  rim: 23.4,
  screen: 24.4,
};

const plantStride = 8;
const castsShadow = 6;
const openGround = 14;
const bankRows = 118;
const bankNear = 1.6;
const bankFoot = 0.75;
const crestFrom = 4.75;
const crestTo = 0.7;
const crestFall = 1.5;
const rootRoom = 0.5;
const legRoom = 1.8;
const buried = -0.1;
const shrub = 3;
export const bedWide = 3.6;
export const bedArc: [number, number] = [-0.95, -4.1];

export function chance(seed: number): number {
  const value = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return value - Math.floor(value);
}

export function pointsOf(flat: number[]): Vector2[] {
  return Array.from(
    { length: flat.length / 2 },
    (_, i) => new Vector2(flat[i * 2], flat[i * 2 + 1]),
  );
}

export function along(line: Vector2[], count: number): Vector2[] {
  const walked = [0];
  line.forEach((p, i) => {
    const before = line[i - 1];
    if (before) walked.push((walked[i - 1] ?? 0) + p.distanceTo(before));
  });
  const total = walked[line.length - 1] ?? 0;
  let k = 0;
  return Array.from({ length: count }, (_, i) => {
    const goal = (total * i) / (count - 1);
    while (k + 2 < line.length && (walked[k + 1] ?? 0) < goal) k++;
    const from = walked[k] ?? 0;
    const step = Math.max((walked[k + 1] ?? 0) - from, 1e-6);
    const a = line[k] ?? new Vector2();
    return a
      .clone()
      .lerp(line[k + 1] ?? a, Math.min(1, Math.max(0, (goal - from) / step)));
  });
}

export function shrunk(ring: Vector2[], by: number): Vector2[] {
  const count = ring.length;
  const inward = ring.map((a, i) => {
    const b = ring[(i + 1) % count] ?? a;
    const way = b.clone().sub(a).normalize();
    return { way, shift: new Vector2(way.y, -way.x).multiplyScalar(by) };
  });
  return ring.map((p, i) => {
    const before = inward[(i + count - 1) % count];
    const after = inward[i];
    if (!before || !after) return p.clone();
    const turn = before.way.cross(after.way);
    const gap = after.shift.clone().sub(before.shift);
    const reach = Math.abs(turn) < 1e-3 ? 0 : gap.cross(after.way) / turn;
    return p.clone().add(before.shift).addScaledVector(before.way, reach);
  });
}

export interface Bank {
  foot: Vector2[];
  crest: Vector2[];
}

export function bankOf(spot: LookoutSpot): Bank {
  return {
    foot: along(pointsOf(spot.foot), bankRows),
    crest: along(pointsOf(spot.crest), bankRows),
  };
}

export function bankRise(share: number, across: number): number {
  const crest = crestFrom + (crestTo - crestFrom) * share ** crestFall;
  const foot = bankFoot * (1 - share * 0.6);
  const swell = Math.sin(share * 23) * Math.sin(across * 5 + share * 9) * 0.16;
  return foot + (crest - foot) * across ** 0.8 + swell * across;
}

function onBank(bank: Bank, at: Vector2): boolean {
  return bank.foot.some((foot, i) => {
    const run = (bank.crest[i] ?? foot).clone().sub(foot);
    const across = at.clone().sub(foot).dot(run) / run.lengthSq();
    const off = foot.clone().addScaledVector(run, across).distanceTo(at);
    return across >= 0 && across <= 1 && off < bankNear;
  });
}

function rooted(row: Float32Array, { x, y }: Vector2): boolean {
  if (parasols.some(([px, pz]) => Math.hypot(px - x, pz - y) < legRoom))
    return false;
  if (!onHill(x, y)) return true;
  row[2] = (row[2] ?? 0) + rise(x, y);
  row[castsShadow] = 1;
  return toPaving(x, y) > rootRoom;
}

function planted(beds: number[][]): number[] {
  const young = saplings.map(([x, z, size]) => [x, z, size, rise(x, z)]);
  return [...young, ...grove, ...beds].flatMap(
    ([x = 0, z = 0, size = 0, y = 0]) => [
      x,
      -z,
      y + buried,
      size,
      shrub,
      chance(x),
      1,
      0,
    ],
  );
}

function cleared(
  trees: Float32Array,
  spot: LookoutSpot,
  beds: number[][],
): Float32Array {
  const bank = bankOf(spot);
  const [x, z, radius] = spot.plinth;
  const centre = new Vector2(x, z);
  const kept: number[] = [];
  for (let i = 0; i < trees.length; i += plantStride) {
    const row = trees.subarray(i, i + plantStride);
    const at = new Vector2(row[0], -(row[1] ?? 0));
    const inside = at.distanceTo(centre) < radius + openGround;
    if (!inside && !onBank(bank, at) && rooted(row, at)) kept.push(...row);
  }
  kept.push(...planted(beds));
  return new Float32Array(kept);
}

export async function lookoutTrees(
  url: string,
  plan: Promise<{
    landmarks?: { tower?: LookoutSpot; canopies?: { plants: number[][] } };
  }>,
): Promise<Float32Array> {
  const [{ landmarks }, buffer] = await Promise.all([
    plan,
    fetch(url).then((response) => response.arrayBuffer()),
  ]);
  const trees = new Float32Array(buffer);
  return landmarks?.tower
    ? cleared(trees, landmarks.tower, landmarks.canopies?.plants ?? [])
    : trees;
}
