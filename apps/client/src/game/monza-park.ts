import {
  Builder,
  type Part,
  type Station,
  up,
  type TrainingTrack,
  kerbParts,
  place,
  closedRows,
  stationAt,
  wrap,
} from "./training-layout.ts";
import { type KerbRun, kerbRuns } from "./kerb-ends.ts";
import { type MonzaKit } from "./monza-kit.ts";
import { cornerRise, groundEdge } from "./open-corner.ts";
import { cuttingBanks, cuttingLand } from "./monza-cutting.ts";

type Band = [number, number, number];

const shutBand = 0.6;
const justBehind = 0.1;

export interface Runoff {
  sealed?: Band[];
  gravel?: Band[];
  painted?: Band[];
}

function bounds(spans: Band[], side: number) {
  const pairs = new Map<number, [number, number]>();
  for (const [s, a, b] of spans) {
    if ((a + b) * side <= 0) continue;
    pairs.set(s, [
      Math.min(Math.abs(a), Math.abs(b)),
      Math.max(Math.abs(a), Math.abs(b)),
    ]);
  }
  return pairs;
}

function bandAt(
  pairs: Map<number, [number, number]>,
  key: number,
): [number, number] {
  const active = pairs.get(key);
  if (active) return active;
  const [near, far] = pairs.get(key + 1) ?? pairs.get(key - 1) ?? [0, 0];
  const mid = (near + far) / 2;
  return [mid + shutBand, mid - shutBand];
}

function groundBehind(list: Station[], track: TrainingTrack, run: KerbRun) {
  const spans = track as Runoff;
  const side = run.side === "left" ? 1 : -1;
  const [stone, paved, paint] = [
    bounds(spans.gravel ?? [], side),
    bounds(spans.sealed ?? [], side),
    bounds(spans.painted ?? [], side),
  ];
  const known = new Map<number, [number, number]>();
  const look = (key: number): [number, number] => {
    const at = stationAt(list, track.length, key).half + run.width + justBehind;
    const on = (pairs: Map<number, [number, number]>) => {
      const [near, far] = pairs.get(key) ?? [1, 0];
      return near <= at && at <= far;
    };
    if (on(stone)) return [1, 0];
    return [on(paved) ? -1 : 0, on(paint) ? 1 : 0];
  };
  return (s: number) => {
    const key = Math.round(wrap(s, track.length)) % track.length;
    const ground = known.get(key) ?? look(key);
    known.set(key, ground);
    return ground;
  };
}

export function backedKerbs(list: Station[], track: TrainingTrack): Part[] {
  const runs = kerbRuns(track);
  return kerbParts(list, track).map((part, k) => {
    const run = runs[k];
    const shape = part.uvs[1];
    if (!run || !shape) return part;
    const ground = groundBehind(list, track, run);
    const behind = new Float32Array(shape.length);
    for (let v = 0; v < shape.length; v += 2)
      behind.set(ground(shape[v + 1] ?? 0), v);
    return { ...part, uvs: [...part.uvs, behind] };
  });
}

export function verges({ list, track }: MonzaKit, paving: Band[]) {
  const spans: Runoff = track as Runoff;
  const mesh = new Builder(4);
  const rows = closedRows(list, track.length);
  const edge = groundEdge(track, 1.4);
  const rise = cornerRise(track.openCorners);
  for (const side of [-1, 1]) {
    const gravel = bounds(spans.gravel ?? [], side);
    const sealed = bounds(paving, side);
    const painted = bounds(spans.painted ?? [], side);
    const start = mesh.count;
    for (const station of rows) {
      const key = Math.round(station.s) % track.length;
      const bands = [gravel, sealed, painted].map((pairs) =>
        bandAt(pairs, key),
      );
      const pit = track.pitLane;
      const inside =
        side < 0 &&
        wrap(station.s - pit.wallStart + 8, track.length) <
          wrap(pit.wallEnd - pit.wallStart, track.length) + 16;
      const begin = station.half + track.runoff;
      const end = Math.max(begin + 0.1, edge(station, side));
      for (const t of [0, 0.23, 0.55, 1]) {
        const distance = begin + t * (end - begin);
        const lift = rise(station.s, side * distance) - 0.003;
        mesh.vertex(place(station, side * distance, lift), up, [
          [distance - station.half, inside ? 1 : 0],
          ...bands.map(([near, far]): [number, number] => [
            near - station.half,
            far - station.half,
          ]),
        ]);
      }
    }
    mesh.grid(rows.length, 4, start, side < 0);
  }
  return mesh.part("verge", "monza grass");
}

function distantGround(
  mesh: Builder,
  nx: number,
  nz: number,
  cx: number,
  cz: number,
) {
  const edges = [
    Array.from({ length: nx }, (_, i) => i),
    Array.from({ length: nz }, (_, i) => i * nx + nx - 1),
    Array.from({ length: nx }, (_, i) => nz * nx - i - 1),
    Array.from({ length: nz }, (_, i) => (nz - 1 - i) * nx),
  ];
  const steps = 22;
  for (const edge of edges) {
    const first = mesh.count;
    for (const i of edge) {
      const x = mesh.position[i * 3] ?? 0,
        y = mesh.position[i * 3 + 1] ?? 0,
        z = mesh.position[i * 3 + 2] ?? 0;
      const distance = Math.hypot(x - cx, z - cz);
      for (let j = 0; j <= steps; j++) {
        const run = j === steps ? 26000 : 54 * j + 9 * j * j;
        const px = x + ((x - cx) * run) / distance,
          pz = z + ((z - cz) * run) / distance;
        const north = Math.max(0, (cz - pz) / (run + distance));
        const relief =
          Math.min(1, run / 650) * (13 + north * Math.min(260, run * 0.074));
        const ridge =
          0.65 +
          0.23 * Math.sin(px / 293 + pz / 431) +
          0.17 * Math.cos(px / 161 - pz / 233) +
          0.11 * Math.sin(px / 66 + pz / 71);
        const height = y / (1 + run / 200) + relief * ridge;
        mesh.vertex([px, height, pz], up, [[px, pz]]);
      }
    }
    mesh.grid(edge.length, steps + 1, first);
  }
}

export function parkField(list: Station[]) {
  const x = list.map((p) => p.x),
    z = list.map((p) => p.z);
  const step = 12;
  const left = Math.min(...x) - 300,
    near = Math.min(...z) - 300;
  const nx = Math.ceil((Math.max(...x) + 300 - left) / step) + 1;
  const nz = Math.ceil((Math.max(...z) + 300 - near) / step) + 1;
  const samples = list.filter((_, i) => i % 12 === 0);
  const land = cuttingLand(list);
  const mesh = new Builder(1);
  const heights = new Float32Array(nx * nz);
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      const px = left + i * step,
        pz = near + j * step;
      let sum = 0,
        total = 0,
        nearest = Infinity;
      for (const p of samples) {
        const sq = (p.x - px) ** 2 + (p.z - pz) ** 2;
        const w = 1 / (sq + 130) ** 2;
        sum += w * p.y;
        total += w;
        nearest = Math.min(nearest, sq);
      }
      const distance = Math.sqrt(nearest);
      const relief = Math.min(1, Math.max(0, (distance - 42) / 125));
      const h =
        sum / total +
        relief * (1.85 * Math.cos(px / 59) + 2.7 * Math.sin(pz / 72));
      const ground = h - 0.22 - 0.35 * Math.max(0, 1 - distance / 36);
      heights[j * nx + i] = ground;
      const shaped = ground + land.coarse(px, pz);
      mesh.vertex([px, shaped, pz], up, [[px, pz]]);
    }
  mesh.grid(nz, nx, 0);
  distantGround(
    mesh,
    nx,
    nz,
    left + ((nx - 1) * step) / 2,
    near + ((nz - 1) * step) / 2,
  );
  const plain = (x: number, z: number) => {
    const i = Math.min(nx - 1.001, Math.max(0, (x - left) / step));
    const j = Math.min(nz - 1.001, Math.max(0, (z - near) / step));
    const k = Math.floor(j) * nx + Math.floor(i);
    const a = i % 1,
      b = j % 1;
    const row = (n: number) =>
      (heights[n] ?? 0) * (1 - a) + (heights[n + 1] ?? 0) * a;
    return row(k) * (1 - b) + row(k + nx) * b;
  };
  const height = (x: number, z: number) => plain(x, z) + land.lift(x, z);
  const grounded = (parts: Part[]) => {
    for (const { position } of parts) {
      for (let k = 0; k < position.length; k += 3) {
        position[k + 1] =
          (position[k + 1] ?? 0) +
          height(position[k] ?? 0, position[k + 2] ?? 0);
      }
    }
    return parts;
  };
  return {
    terrain: mesh.part("terrain", "monza meadow"),
    banks: cuttingBanks(land.run, height),
    grounded,
    height,
  };
}
