import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import type { DesertVenue } from "../../apps/client/src/game/desert-layout.ts";
import { monzaParts } from "../../apps/client/src/game/monza-layout.ts";
import { oasisParts } from "../../apps/client/src/game/oasis-layout.ts";
import type { OasisVenue } from "../../apps/client/src/game/oasis-site.ts";
import type { StreetTrack } from "../../apps/client/src/game/street-layout.ts";
import type { Part } from "../../apps/client/src/game/training-layout.ts";
import "../support/oasis-terrain.ts";
import { openCorner, type Point, readTrack } from "../support/open-corner.ts";
import { repoRoot } from "../support/repo.ts";

const read = (id: string, name: string) =>
  readFileSync(path.join(repoRoot, "content/tracks", id, name));

const venueOf = (id: string): unknown =>
  JSON.parse(read(id, "venue.json").toString());

const circuits = [
  {
    id: "monza",
    parts: (track: StreetTrack) =>
      monzaParts(track, null, venueOf("monza") as DesertVenue).parts,
    barrier: "wall concrete",
  },
  {
    id: "pearl-oasis",
    parts: (track: StreetTrack) =>
      oasisParts(track, null, venueOf("pearl-oasis") as OasisVenue).parts,
    barrier: "oasis armco",
  },
];

const treeStride = 8;
const wallThick = 0.7;
const pastKerb = 1.9;
const standing = 0.12;

function* corners({ position, index }: Part): Generator<[Point, number][]> {
  for (let k = 0; k < index.length; k += 3)
    yield [0, 1, 2].map((n) => {
      const at = (index[k + n] ?? 0) * 3;
      return [
        [position[at] ?? 0, position[at + 2] ?? 0],
        position[at + 1] ?? 0,
      ];
    });
}

const cell = 4;

function* cellsUnder(xs: number[], zs: number[]): Generator<string> {
  const at = (v: number) => Math.floor(v / cell);
  for (let i = at(Math.min(...xs)); i <= at(Math.max(...xs)); i++)
    for (let j = at(Math.min(...zs)); j <= at(Math.max(...zs)); j++)
      yield `${String(i)} ${String(j)}`;
}

function heightOn(triangle: [Point, number][], [x, z]: Point): number {
  const [a, b, c] = triangle;
  if (!a || !b || !c) return -Infinity;
  const [ux, uz] = [b[0][0] - a[0][0], b[0][1] - a[0][1]];
  const [vx, vz] = [c[0][0] - a[0][0], c[0][1] - a[0][1]];
  const whole = ux * vz - uz * vx;
  const [dx, dz] = [x - a[0][0], z - a[0][1]];
  const s = (dx * vz - dz * vx) / whole;
  const t = (ux * dz - uz * dx) / whole;
  const within = Math.min(s, t, 1 - s - t) >= -1e-6;
  return within ? a[1] + s * (b[1] - a[1]) + t * (c[1] - a[1]) : -Infinity;
}

function drawnHeights(part: Part, points: Point[]) {
  const cells = new Map<string, number[]>();
  points.forEach(([x, z], i) => {
    for (const key of cellsUnder([x], [z]))
      cells.set(key, [...(cells.get(key) ?? []), i]);
  });
  const heights = points.map(() => -Infinity);
  for (const triangle of corners(part)) {
    const xs = triangle.map(([[x]]) => x);
    const zs = triangle.map(([[, z]]) => z);
    for (const key of cellsUnder(xs, zs))
      for (const n of cells.get(key) ?? [])
        heights[n] = Math.max(
          heights[n] ?? -Infinity,
          heightOn(triangle, points[n] ?? [0, 0]),
        );
  }
  return heights;
}

function* standingIn(corner: ReturnType<typeof openCorner>, part: Part) {
  for (let k = 0; k < part.position.length; k += 3) {
    const [x = 0, y = 0, z = 0] = part.position.slice(k, k + 3);
    if (!corner.inside([x, z]) || corner.toWall([x, z]) < wallThick) continue;
    const { height, past } = corner.ground([x, z]);
    if (past > pastKerb && y > height + standing)
      yield `${part.name} at ${[x, z].map(Math.round).join(", ")}`;
  }
}

describe.each(circuits)(
  "the opened corner at $id",
  ({ id, parts, barrier }) => {
    const track = readTrack(id);
    const corner = openCorner(track);
    const drawn = parts(track);

    test("holds nothing but flat ground between the road and the real barrier", () => {
      const found = drawn.flatMap((part) => [...standingIn(corner, part)]);
      expect(found.slice(0, 5)).toEqual([]);
      const bytes = read(id, "trees.bin");
      const trees = new Float32Array(
        bytes.buffer,
        bytes.byteOffset,
        bytes.length / 4,
      );
      for (let k = 0; k < trees.length; k += treeStride)
        expect(
          corner.inside([trees[k] ?? 0, -(trees[k + 1] ?? 0)]),
          `tree ${String(k / treeStride)}`,
        ).toBe(false);
    });

    test("has one unbroken floor that meets the road's own level", () => {
      const points = corner
        .grid(0.7)
        .filter((p) => corner.ground(p).past > pastKerb);
      const verge = drawn.find((part) => part.name === "verge");
      if (!verge) throw new Error(`${id} has no verge`);
      expect(points.length).toBeGreaterThan(1500);
      drawnHeights(verge, points).forEach((height, i) => {
        const p = points[i] ?? [0, 0];
        const where = p.map((v) => v.toFixed(1)).join(", ");
        expect(height, `ground at ${where}`).toBeGreaterThan(
          corner.ground(p).height - 0.05,
        );
        expect(height, `ground at ${where}`).toBeLessThan(
          corner.ground(p).height + 0.05,
        );
      });
    });

    test("is closed by a barrier along the whole real line", () => {
      const wall = drawn.find((part) => part.name === barrier);
      if (!wall) throw new Error(`${id} has no ${barrier}`);
      const near: Point[] = [];
      for (const triangle of corners(wall)) {
        const [first] = triangle;
        if (!first || corner.toWall(first[0]) > 1.5) continue;
        const spans = triangle.map(([p], i) => {
          const [q] = triangle[(i + 1) % 3] ?? first;
          return Math.hypot(p[0] - q[0], p[1] - q[1]);
        });
        expect(Math.max(...spans), "a stretched wall face").toBeLessThan(3);
        near.push(...triangle.map(([p]) => p));
      }
      corner.wall.slice(1).forEach((b, i) => {
        const a = corner.wall[i] ?? b;
        const size = Math.hypot(b[0] - a[0], b[1] - a[1]);
        for (let run = 0; run <= size; run += 0.5) {
          const [x, z] = [0, 1].map(
            (n) => (a[n] ?? 0) + (((b[n] ?? 0) - (a[n] ?? 0)) * run) / size,
          ) as Point;
          const gap = Math.min(
            ...near.map((p) => Math.hypot(p[0] - x, p[1] - z)),
          );
          expect(
            gap,
            `barrier at ${x.toFixed(1)}, ${z.toFixed(1)}`,
          ).toBeLessThan(1.3);
        }
      });
    });
  },
);
