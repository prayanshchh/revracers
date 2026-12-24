import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import type { DesertVenue } from "../../apps/client/src/game/desert-layout.ts";
import { monzaParts } from "../../apps/client/src/game/monza-layout.ts";
import { oasisParts } from "../../apps/client/src/game/oasis-layout.ts";
import type { OasisVenue } from "../../apps/client/src/game/oasis-site.ts";
import {
  streetParts,
  type StreetTrack,
} from "../../apps/client/src/game/street-layout.ts";
import type { Venue } from "../../apps/client/src/game/street-venue.ts";
import type { Part } from "../../apps/client/src/game/training-layout.ts";
import "../support/oasis-terrain.ts";
import { openCorner, type Point, readTrack } from "../support/open-corner.ts";
import { corners, drawnHeights } from "../support/part-ground.ts";
import { repoRoot } from "../support/repo.ts";

const read = (id: string, name: string) =>
  readFileSync(path.join(repoRoot, "content/tracks", id, name));

const jsonOf = (id: string, name: string): unknown =>
  JSON.parse(read(id, name).toString());

const venueOf = (id: string) => jsonOf(id, "venue.json");

const neonVenue = () =>
  (jsonOf("neon-boulevard", "city.json") as { venue: Venue }).venue;

const circuits = [
  {
    id: "monza",
    parts: (track: StreetTrack) =>
      monzaParts(track, null, venueOf("monza") as DesertVenue).parts,
    barrier: "wall concrete",
    floor: "verge",
    points: [1500],
    real: [],
  },
  {
    id: "pearl-oasis",
    parts: (track: StreetTrack) =>
      oasisParts(track, null, venueOf("pearl-oasis") as OasisVenue).parts,
    barrier: "oasis armco",
    floor: "verge",
    points: [],
    real: ["oasis distance boards", "oasis apex posts"],
  },
  {
    id: "neon-boulevard",
    parts: (track: StreetTrack) =>
      streetParts(track, null, [], neonVenue()).parts,
    barrier: "wall concrete",
    floor: "runoff",
    points: [1500, 250],
    real: ["track props"],
  },
];

const opened = circuits.flatMap(({ points, ...circuit }) =>
  (readTrack(circuit.id).openCorners ?? []).map((_, index) => ({
    ...circuit,
    index,
    least: points[index] ?? 1000,
  })),
);

const treeStride = 8;
const wallThick = 0.7;
const pastKerb = 1.9;
const standing = 0.12;
const overhead = 3;

function* standingIn(corner: ReturnType<typeof openCorner>, part: Part) {
  for (let k = 0; k < part.position.length; k += 3) {
    const [x = 0, y = 0, z = 0] = part.position.slice(k, k + 3);
    if (!corner.inside([x, z]) || corner.toWall([x, z]) < wallThick) continue;
    const { height, past } = corner.ground([x, z]);
    const up = y - height;
    if (past > pastKerb && up > standing && up < overhead)
      yield `${part.name} at ${[x, z].map(Math.round).join(", ")}`;
  }
}

describe.each(opened)(
  "the opened corner $index at $id",
  ({ id, index, parts, barrier, floor, least, real }) => {
    const track = readTrack(id);
    const corner = openCorner(track, index);
    const drawn = parts(track);

    test("holds nothing but flat ground between the road and the real barrier", () => {
      const found = drawn
        .filter(({ name }) => !real.includes(name))
        .flatMap((part) => [...standingIn(corner, part)]);
      expect(found.slice(0, 5)).toEqual([]);
      if (id === "neon-boulevard") return;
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
        .filter((p) => corner.ground(p).past > pastKerb)
        .filter((p) => corner.toWall(p) > wallThick);
      const verge = drawn.find((part) => part.name === floor);
      if (!verge) throw new Error(`${id} has no ${floor}`);
      expect(points.length).toBeGreaterThan(least);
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
