import cutting from "../../../../content/tracks/monza/cutting.json";
import { Vector3 } from "three";
import { Builder, type Station } from "./training-layout.ts";

export type Height = (x: number, z: number) => number;

interface Spot {
  s: number;
  side: number;
  far: number;
  beyond: number;
}

const first = cutting.rise[0]?.[0] ?? 0;
const last = cutting.rise.at(-1)?.[0] ?? 0;
const [levelFrom = 0, levelTo = 1] = cutting.level;
const columns = [
  1.1, 1.6, 2.2, 2.9, 3.7, 4.6, 5.7, 7, 8.6, 10.6, 13.4, 17.5, 22.5, 29, 37,
];
const sink = { deep: 1, from: 20, to: 30 };

function smooth(from: number, to: number, value: number) {
  const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
}

function riseAt(s: number) {
  const after = cutting.rise.findIndex(([at = 0]) => at >= s);
  const [s1 = 0, h1 = 0] = cutting.rise[after] ?? [];
  const [s0 = 0, h0 = 0] = cutting.rise[after - 1] ?? [];
  return after < 1 ? 0 : h0 + ((h1 - h0) * (s - s0)) / (s1 - s0);
}

function toeAt(s: number, side: number) {
  let toe = cutting.toe;
  for (const bay of cutting.bays)
    if (bay.side === side)
      toe += bay.deep * smooth(bay.half + 2.2, bay.half, Math.abs(s - bay.at));
  return toe;
}

function bankLift({ s, side, far, beyond }: Spot) {
  const rise = riseAt(s);
  if (rise <= 0) return 0;
  const climb = beyond - toeAt(s, side);
  const slope = Math.sin(
    (Math.min(1, Math.max(0, climb / cutting.run)) * Math.PI) / 2,
  );
  const share = Math.min(1, Math.max(0, climb / (cutting.run * 1.8)));
  const uneven =
    Math.sin(s / 4.7 + side) + Math.sin(s / 11.3 + climb / 3.1 - side);
  const full = Math.min(1, rise / 1.5);
  return (
    (rise * slope + cutting.bed * full) * smooth(levelTo, levelFrom, far) +
    cutting.rough * full * uneven * Math.sin(share * Math.PI)
  );
}

function reachOf(values: number[]): [number, number] {
  return [Math.min(...values) - levelTo, Math.max(...values) + levelTo];
}

function outside([low, high]: [number, number], value: number) {
  return value < low || value > high;
}

function nearest(run: Station[], x: number, z: number) {
  let best: Station | null = null,
    gap = levelTo * levelTo;
  for (const station of run) {
    const square = (station.x - x) ** 2 + (station.z - z) ** 2;
    if (square < gap) [best, gap] = [station, square];
  }
  return best ? { station: best, far: Math.sqrt(gap) } : null;
}

export function cuttingLand(list: Station[]) {
  const run = list.filter(({ s }) => s >= first && s <= last);
  const across = reachOf(run.map((station) => station.x)),
    deep = reachOf(run.map((station) => station.z));
  const spot = (x: number, z: number): Spot | null => {
    if (outside(across, x) || outside(deep, z)) return null;
    const near = nearest(run, x, z);
    if (!near) return null;
    const { station, far } = near;
    const dx = x - station.x,
      dz = z - station.z;
    const lateral = dx * station.lx + dz * station.lz;
    const side = lateral > 0 ? 1 : -1;
    const wall = side > 0 ? station.wallLeft : station.wallRight;
    return {
      s: station.s - dx * station.lz + dz * station.lx,
      side,
      far,
      beyond: Math.abs(lateral) - wall,
    };
  };
  const lift: Height = (x, z) => {
    const at = spot(x, z);
    return at ? bankLift(at) : 0;
  };
  const coarse: Height = (x, z) => {
    const at = spot(x, z);
    if (!at) return 0;
    const clear = smooth(sink.from, sink.to, at.far);
    const deep = sink.deep * Math.min(1, riseAt(at.s) / 1.5);
    return bankLift(at) * clear - deep * (1 - clear);
  };
  return { run, lift, coarse };
}

function leaning(height: Height, x: number, z: number) {
  const reach = 0.4;
  return new Vector3(
    height(x - reach, z) - height(x + reach, z),
    2 * reach,
    height(x, z - reach) - height(x, z + reach),
  )
    .normalize()
    .toArray();
}

export function cuttingBanks(run: Station[], height: Height) {
  const mesh = new Builder(1);
  const rows = run.filter((_, i) => i % 2 === 0);
  for (const side of [1, -1]) {
    const start = mesh.count;
    for (const station of rows) {
      const wall = side > 0 ? station.wallLeft : station.wallRight;
      columns.forEach((column, i) => {
        const lateral = side * (wall + column);
        const x = station.x + station.lx * lateral,
          z = station.z + station.lz * lateral;
        const proud = i === columns.length - 1 ? -0.6 : 0.04;
        mesh.vertex([x, height(x, z) + proud, z], leaning(height, x, z), [
          [x, z],
        ]);
      });
    }
    mesh.grid(rows.length, columns.length, start, side < 0);
  }
  return mesh.part("cutting banks", "monza meadow");
}
