import { plus, roll, type Vec, vec } from "./barrier-kit.ts";
import { place, type Station, stationAt, wrap } from "./training-layout.ts";

export interface Hit {
  s: number;
  side: number;
  away: number;
  at: Vec;
  along: Vec;
  seed: number;
}

interface Corner {
  from: number;
  to: number;
  turn: number;
  bend: number;
}

const step = 6;
const reach = 12;
const tight = 1 / 260;
const joined = 18;
const slightest = 0.35;
const hardest = 0.9;
const most = 11;
const farthest = 72;
const unlikely = 90;
const apart = 70;
const kinked = 1.6;
const seeds = 200;
export const smearCell = 64;
const half = smearCell / 2;
const closeBy = 9;
const offWall = 1.3;

function bendAt(list: Station[], length: number, s: number): number {
  const [a, b, c] = [-reach, 0, reach].map((d) =>
    stationAt(list, length, wrap(s + d, length)),
  );
  if (!a || !b || !c) return 0;
  const ax = b.x - a.x;
  const az = b.z - a.z;
  const cx = c.x - b.x;
  const cz = c.z - b.z;
  const bend = Math.acos(
    Math.min(
      1,
      (ax * cx + az * cz) / (Math.hypot(ax, az) * Math.hypot(cx, cz)),
    ),
  );
  return (Math.sign((cx - ax) * b.lx + (cz - az) * b.lz) * bend) / reach;
}

function cornersOf(list: Station[], length: number): Corner[] {
  const corners: Corner[] = [];
  for (let s = 0; s < length; s += step) {
    const bend = bendAt(list, length, s);
    if (Math.abs(bend) < tight) continue;
    const last = corners[corners.length - 1];
    if (last && last.turn === Math.sign(bend) && s - last.to < joined) {
      last.to = s;
      last.bend += Math.abs(bend) * step;
    } else
      corners.push({
        from: s,
        to: s,
        turn: Math.sign(bend),
        bend: Math.abs(bend) * step,
      });
  }
  return corners.filter(({ bend }) => bend > slightest);
}

function touch(
  list: Station[],
  length: number,
  s: number,
  side: number,
): Hit | null {
  const wallAt = (d: number) => {
    const station = stationAt(list, length, wrap(s + d, length));
    const lateral = side > 0 ? station.wallLeft : station.wallRight;
    return { lateral, foot: vec(place(station, side * lateral, 0)) };
  };
  const [before, at, after] = [wallAt(-2), wallAt(0), wallAt(2)];
  if (at.lateral > farthest) return null;
  if (Math.abs(after.lateral - before.lateral) > kinked) return null;
  const run = plus(after.foot, before.foot, -1);
  const size = Math.hypot(run[0], run[2]);
  if (size < 1) return null;
  const mark = Math.round(at.foot[0] * 3 + at.foot[2] * 5);
  return {
    s: wrap(s, length),
    side,
    away: at.lateral,
    at: at.foot,
    along: [run[0] / size, 0, run[2] / size],
    seed: 1 + Math.floor(roll(mark, 41) * (seeds - 1)),
  };
}

export function wallHits(list: Station[]): Hit[] {
  const laps = list.length / Math.max(1, list.length - 1);
  const length = Math.max(1, (list[list.length - 1]?.s ?? 0) * laps);
  const likely = cornersOf(list, length).flatMap((corner) => {
    const { from, to, turn, bend } = corner;
    const salt = Math.round(from);
    const exit = to + 14 + 52 * roll(salt, 42);
    const wide = from + 26 * roll(salt, 43);
    const places = bend > hardest ? [exit, wide] : [exit];
    return places.flatMap((s, i) => {
      const hit = touch(list, length, s, -turn);
      return hit
        ? [{ hit, chance: roll(salt, 44 + i) - i * 0.25 - hit.away / unlikely }]
        : [];
    });
  });
  const kept: Hit[] = [];
  for (const { hit } of likely.sort((a, b) => b.chance - a.chance)) {
    const clear = kept.every(
      ({ s, seed }) =>
        seed !== hit.seed &&
        Math.min(wrap(s - hit.s, length), wrap(hit.s - s, length)) > apart,
    );
    if (clear && kept.length < most) kept.push(hit);
  }
  return kept.sort((a, b) => a.s - b.s);
}

export function smearOver(hits: Hit[], ends: [Vec, Vec]): (p: Vec) => number {
  const middle = plus(ends[0], plus(ends[1], ends[0], -1), 0.5);
  const forward = (hit: Hit, p: Vec) =>
    (p[0] - hit.at[0]) * hit.along[0] + (p[2] - hit.at[2]) * hit.along[2];
  const hit = hits.find((each) => {
    const aside =
      (middle[0] - each.at[0]) * each.along[2] -
      (middle[2] - each.at[2]) * each.along[0];
    return (
      Math.abs(forward(each, middle)) < closeBy && Math.abs(aside) < offWall
    );
  });
  if (!hit) return () => 0;
  return (p) =>
    hit.seed * smearCell +
    half +
    Math.min(half - 1, Math.max(1 - half, forward(hit, p)));
}
