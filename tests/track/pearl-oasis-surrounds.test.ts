import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import type { StreetTrack } from "../../apps/client/src/game/street-layout.ts";
import { centrelineFrame } from "../support/centreline.ts";
import { repoRoot } from "../support/repo.ts";

const directory = path.join(repoRoot, "content/tracks/pearl-oasis");
const read = (name: string): unknown =>
  JSON.parse(readFileSync(path.join(directory, name), "utf8"));
const track = read("track.json") as StreetTrack;
const venue = read("venue.json") as {
  buildings: { ring: number[] }[];
  raceways: { line: number[]; width: number }[];
  lawns: { ring: number[] }[];
  support: { yards: { ring: number[] }[]; boxes: number[][] };
};
const { frameAt, lateralOf } = centrelineFrame(track);

function pairs(flat: number[]): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i + 1 < flat.length; i += 2)
    out.push([flat[i] ?? 0, flat[i + 1] ?? 0]);
  return out;
}

function beyondWall(x: number, z: number): number {
  const { s, lateral } = lateralOf(x, z);
  const station = frameAt(s).point;
  return (
    Math.abs(lateral) - (lateral > 0 ? station.wallLeft : station.wallRight)
  );
}

function inside(ring: [number, number][], x: number, z: number): boolean {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, az] = ring[i] ?? [0, 0];
    const [bx, bz] = ring[j] ?? [0, 0];
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax)
      hit = !hit;
  }
  return hit;
}

describe("pearl oasis surroundings", () => {
  test("buildings and the other circuits' asphalt stay behind the walls of the current lap", () => {
    expect(venue.buildings.length).toBeGreaterThan(100);
    for (const building of venue.buildings)
      for (const [x, z] of pairs(building.ring))
        expect(
          beyondWall(x, z),
          `building at ${String(x)}, ${String(z)}`,
        ).toBeGreaterThan(5);
    expect(venue.raceways.length).toBeGreaterThan(5);
    for (const way of venue.raceways)
      for (const [x, z] of pairs(way.line))
        expect(
          beyondWall(x, z),
          `raceway at ${String(x)}, ${String(z)}`,
        ).toBeGreaterThan(2);
  });

  test("support yards, their props and lawns stay behind the walls", () => {
    expect(venue.support.yards.length).toBeGreaterThan(3);
    const points = [
      ...venue.support.yards.flatMap((yard) => pairs(yard.ring)),
      ...venue.lawns.flatMap((lawn) => pairs(lawn.ring)),
      ...venue.support.boxes.map(
        ([x = 0, z = 0]) => [x, z] as [number, number],
      ),
    ];
    for (const [x, z] of points)
      expect(
        beyondWall(x, z),
        `support at ${String(x)}, ${String(z)}`,
      ).toBeGreaterThan(2);
  });

  test("no tree grows inside a building", () => {
    const bytes = readFileSync(path.join(directory, "trees.bin"));
    const values = new Float32Array(
      bytes.buffer,
      bytes.byteOffset,
      bytes.byteLength / 4,
    );
    const rings = venue.buildings.map((b) => pairs(b.ring));
    const boxes = rings.map((ring) => {
      const xs = ring.map((p) => p[0]);
      const zs = ring.map((p) => p[1]);
      return [
        Math.min(...xs),
        Math.max(...xs),
        Math.min(...zs),
        Math.max(...zs),
      ];
    });
    let planted = 0;
    for (let i = 0; i < values.length; i += 8) {
      const x = values[i] ?? 0;
      const z = -(values[i + 1] ?? 0);
      planted++;
      rings.forEach((ring, k) => {
        const [x0 = 0, x1 = 0, z0 = 0, z1 = 0] = boxes[k] ?? [];
        if (x < x0 || x > x1 || z < z0 || z > z1) return;
        expect(inside(ring, x, z), `tree at ${String(x)}, ${String(z)}`).toBe(
          false,
        );
      });
    }
    expect(planted).toBeGreaterThan(3000);
  });
});
