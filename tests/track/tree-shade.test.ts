import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import { shadeOrder } from "../../apps/client/src/game/scenery-tree-variety.ts";
import { repoRoot } from "../support/repo.ts";

interface Row {
  x: number;
  z: number;
  wallLeft: number;
  wallRight: number;
}

const stride = 8;
const nearby = 48;
const cell = 50;
const lowSuns = {
  "dune-bay": [
    [258.7, 7.2],
    [77.2, 13.1],
  ],
  "pearl-oasis": [
    [85.4, 7.2],
    [274.6, 13.1],
  ],
} as const;

function treesOf(circuit: string): Float32Array {
  const bytes = readFileSync(
    path.join(repoRoot, "content/tracks", circuit, "trees.bin"),
  );
  return new Float32Array(
    bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
  );
}

function rowsNear(circuit: string): (x: number, z: number) => boolean {
  const { centerline } = JSON.parse(
    readFileSync(
      path.join(repoRoot, "content/tracks", circuit, "track.json"),
      "utf8",
    ),
  ) as { centerline: Row[] };
  const cells = new Map<string, number[]>();
  const key = (x: number, z: number) =>
    `${String(Math.floor(x / cell))}|${String(Math.floor(z / cell))}`;
  centerline.forEach(({ x, z }, i) => {
    for (const dx of [-cell, 0, cell])
      for (const dz of [-cell, 0, cell]) {
        const at = key(x + dx, z + dz);
        cells.set(at, [...(cells.get(at) ?? []), i]);
      }
  });
  return (x, z) => {
    let best = Infinity;
    let within = false;
    for (const i of cells.get(key(x, z)) ?? []) {
      const row = centerline[i];
      const next = centerline[(i + 1) % centerline.length];
      if (!row || !next) continue;
      const gap = Math.hypot(x - row.x, z - row.z);
      if (gap >= best) continue;
      const side =
        (x - row.x) * (next.z - row.z) - (z - row.z) * (next.x - row.x);
      best = gap;
      within =
        Math.abs(side) / Math.hypot(next.x - row.x, next.z - row.z) <
        (side > 0 ? row.wallLeft : row.wallRight);
    }
    return within;
  };
}

describe.each(Object.keys(lowSuns) as (keyof typeof lowSuns)[])(
  "shadows of the far trees at %s",
  (circuit) => {
    const values = treesOf(circuit);
    const { order, held } = shadeOrder(values, stride);
    const at = (index: number, field: number) =>
      values[(order[index] ?? 0) + field] ?? 0;

    test("shadows that can overlap lie in different layers, so no spot is darkened twice", () => {
      const cells = new Map<string, number[]>();
      const shared: string[] = [];
      order.forEach((_, i) => {
        const [x, north] = [at(i, 0), at(i, 1)];
        for (const dx of [-1, 0, 1])
          for (const dn of [-1, 0, 1]) {
            const key = `${String(Math.floor(x / nearby) + dx)}|${String(Math.floor(north / nearby) + dn)}`;
            for (const other of cells.get(key) ?? [])
              if (
                held[i * 4 + 3] === held[other * 4 + 3] &&
                Math.hypot(x - at(other, 0), north - at(other, 1)) < nearby
              )
                shared.push(`${String(i)} ${String(other)}`);
          }
        const own = `${String(Math.floor(x / nearby))}|${String(Math.floor(north / nearby))}`;
        cells.set(own, [...(cells.get(own) ?? []), i]);
      });
      expect(shared).toEqual([]);
    });

    test("no shadow is painted across the walls onto the track when the sun is low", () => {
      const onTrack = rowsNear(circuit);
      const crossing: string[] = [];
      for (const [bearing, elevation] of lowSuns[circuit]) {
        const angle = (bearing * Math.PI) / 180;
        const ahead = [-Math.sin(angle), Math.cos(angle)] as const;
        order.forEach((_, i) => {
          const [dirX = 0, dirZ = 0, room = 0] = held.subarray(
            i * 4,
            i * 4 + 4,
          );
          const reach = at(i, 3) / Math.tan((elevation * Math.PI) / 180);
          for (let s = 1; s < reach; s += 1) {
            const along = s * (ahead[0] * dirX + ahead[1] * dirZ);
            const free =
              Math.abs(room) - (room < 0 ? Math.abs(along) : along) > 0;
            if (
              free &&
              onTrack(at(i, 0) + s * ahead[0], s * ahead[1] - at(i, 1))
            )
              crossing.push(`${String(i)} at ${String(s)} m`);
          }
        });
      }
      expect(crossing).toEqual([]);
    });
  },
);
