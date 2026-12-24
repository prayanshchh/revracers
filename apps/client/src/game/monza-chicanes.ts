import { Frame } from "./desert-frame.ts";
import {
  type MonzaKit,
  white,
  scarlet,
  charcoal,
  sign,
  print,
} from "./monza-kit.ts";
import type { Runoff } from "./monza-park.ts";
import { type Station } from "./training-layout.ts";

const stripTurns = [1, 2, 4, 5];
const orange = { colour: [0.92, 0.115, 0.004], glow: 0.08 };

function apexStrip(kit: MonzaKit, turn: { distance: number; side: string }) {
  const kerb = kit.track.surfaces.find(
    ({ kind, side, from, to }) =>
      kind === "kerb" &&
      side === turn.side &&
      turn.distance > from &&
      turn.distance < to,
  );
  if (!kerb) return;
  const side = turn.side === "left" ? 1 : -1;
  const count = Math.round((kerb.to - kerb.from - 1) / 0.45);
  for (let i = 0; i <= count; i++) {
    const s = kerb.from + 0.5 + ((kerb.to - kerb.from - 1) * i) / count;
    const swell = Math.sin((Math.PI * (i + 0.5)) / (count + 1));
    const wide = 0.12 + 0.68 * Math.sqrt(swell);
    const out = kit.at(s).half + kerb.width + 0.04 + wide / 2;
    kit.frame(s).bar(0, 0.012, -side * out, 0.47, 0.05, wide, orange);
  }
}

function foamGate(
  kit: MonzaKit,
  f: Frame,
  across: number,
  h: number,
  count: number,
  phase: number,
) {
  const step = 0.81;
  for (let i = 0; i < count; i++) {
    const z = across + (i - (count - 1) / 2) * step;
    const paint = (i + phase) % 2 ? scarlet : white;
    f.bar(0, h + 0.4, z, 0.72, 0.88, step - 0.018, paint);
    f.bar(0, h + 0.86, z, 0.62, 0.06, step - 0.065, paint);
    f.bar(0, h + 0.045, z, 0.77, 0.087, step, charcoal);
  }
  const half = (count * step) / 2;
  const a = f.at(-0.37, h + 0.21, across - half);
  const b = f.at(-0.37, h + 0.21, across + half);
  const dir = phase % 2;
  sign(kit, a, b, 0.45, print.chevrons, dir, 1 - dir);
}

function approachProjection(p: Station, x: number, z: number) {
  const dx = x - p.x,
    dz = z - p.z;
  return { along: -dx * p.lz + dz * p.lx, across: -dx * p.lx - dz * p.lz };
}

function escapeStrip(
  approach: Station,
  row: Station,
  runoff: number,
): [number, number] {
  let near = Infinity,
    far = -Infinity;
  for (let l = row.half + runoff; l < row.wallLeft - 0.65; l += 0.2) {
    const p = approachProjection(
      approach,
      row.x + l * row.lx,
      row.z + l * row.lz,
    );
    if (p.along < 42 || p.along > 92 || Math.abs(p.across) > 7.8) continue;
    near = Math.min(near, l);
    far = l;
  }
  return [near, far];
}

export function escapePaving(kit: MonzaKit) {
  const first = kit.track.turns?.find((t) => t.number === 1);
  const bands = (kit.track as Runoff).sealed ?? [];
  if (!first) return bands;
  const approach = kit.at(first.distance - 60);
  const extra: [number, number, number][] = [];
  for (const row of kit.list) {
    if (Math.abs(row.s - first.distance) > 23) continue;
    const s = Math.round(row.s);
    const patch = bands.find(([at, a]) => at === s && a > 0);
    const [near, far] = escapeStrip(approach, row, kit.track.runoff);
    if (far > near)
      extra.push([
        s,
        patch ? Math.min(near, patch[1]) : near,
        patch ? Math.max(far, patch[2]) : far,
      ]);
  }
  const replaced = new Set(extra.map(([s]) => s));
  return [...bands.filter(([s, a]) => a < 0 || !replaced.has(s)), ...extra];
}

function escapeRows(
  kit: MonzaKit,
  first: number,
  paving: ReturnType<typeof escapePaving>,
) {
  const approach = kit.at(first - 60);

  const rows = new Map<number, { left: number; right: number; y: number }>();
  for (const [s, a, b] of paving) {
    if (s < first - 18 || s > first + 60 || a < 0) continue;
    const row = kit.at(s);
    const min = Math.max(a + 0.4, row.half + 2.4);
    const max = Math.min(b - 0.4, row.wallLeft - 1.1);
    for (let l = min; l <= max; l += 0.25) {
      const x = row.x + l * row.lx,
        z = row.z + l * row.lz;
      const p = approachProjection(approach, x, z);
      if (Math.abs(p.across) > 7.2) continue;
      const k = Math.round(p.along);
      const span = rows.get(k) ?? {
        left: Infinity,
        right: -Infinity,
        y: row.y,
      };
      span.left = Math.min(span.left, p.across);
      span.right = Math.max(span.right, p.across);
      rows.set(k, span);
    }
  }
  return { approach, rows };
}
function rettifilo(
  kit: MonzaKit,
  first: number,
  paving: ReturnType<typeof escapePaving>,
) {
  const { approach, rows } = escapeRows(kit, first, paving);
  let gates = 0,
    next = 63;
  for (const [k, span] of [...rows].sort(([a], [b]) => a - b)) {
    const room = span.right - span.left;
    if (k < next || room < 8) continue;
    const count = Math.min(8, Math.floor((room - 3.8) / 0.81));
    const centre =
      gates % 2 === 0 ? span.right - count * 0.405 : span.left + count * 0.405;
    const f = new Frame(
      kit.metal,
      [approach.x - approach.lz * k, span.y, approach.z + approach.lx * k],
      -approach.lz,
      approach.lx,
    );
    foamGate(kit, f, centre, 0, count, gates);
    next = k + 8;
    if (++gates === 4) break;
  }
}

export function chicanes(
  kit: MonzaKit,
  paving: ReturnType<typeof escapePaving>,
) {
  const turns = kit.track.turns ?? [];
  const first = turns.find((t) => t.number === 1);
  if (first) rettifilo(kit, first.distance, paving);
  for (const t of turns) if (stripTurns.includes(t.number)) apexStrip(kit, t);
}
