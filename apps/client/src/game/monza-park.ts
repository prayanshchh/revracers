import {
  Builder,
  type Part,
  type Station,
  up,
  place,
  closedRows,
  wrap,
} from "./training-layout.ts";
import { type MonzaKit } from "./monza-kit.ts";
import { cornerRise, groundEdge } from "./open-corner.ts";
import { cuttingBanks, cuttingLand } from "./monza-cutting.ts";

type Band = [number, number, number];
export interface Runoff {
  sealed?: Band[];
  gravel?: Band[];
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

export function verges({ list, track }: MonzaKit, paving: Band[]) {
  const spans: Runoff = track as Runoff;
  const mesh = new Builder(3);
  const rows = closedRows(list, track.length);
  const edge = groundEdge(track, 1.4);
  const rise = cornerRise(track.openCorners);
  for (const side of [-1, 1]) {
    const gravel = bounds(spans.gravel ?? [], side);
    const sealed = bounds(paving, side);
    const kerbs = track.surfaces.filter(
      (k) => k.kind === "kerb" && k.side === (side > 0 ? "left" : "right"),
    );
    const start = mesh.count;
    for (const station of rows) {
      const key = Math.round(station.s) % track.length;
      const band = (pairs: Map<number, [number, number]>): [number, number] => {
        const active = pairs.get(key);
        if (active) return active;
        const neighbor = pairs.get(key + 1) ?? pairs.get(key - 1);
        const mid = neighbor ? (neighbor[0] + neighbor[1]) * 0.5 : 0;
        return [mid, mid - 0.03];
      };
      const stone = band(gravel),
        paved = band(sealed);
      let apron = 0;
      for (const k of kerbs) {
        const run = wrap(station.s - k.from + 3, track.length);
        const end = wrap(k.to - k.from, track.length) + 6;
        if (run <= end)
          apron = Math.max(
            apron,
            k.width * Math.min(1, run / 4, (end - run) / 4),
          );
      }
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
          [distance - station.half, inside ? -1 : apron],
          [stone[0] - station.half, stone[1] - station.half],
          [paved[0] - station.half, paved[1] - station.half],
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
