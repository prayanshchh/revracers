import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import { monzaParts } from "../../apps/client/src/game/monza-layout.ts";
import { parkField } from "../../apps/client/src/game/monza-park.ts";
import type { Tent } from "../../apps/client/src/game/monza-tents.ts";
import type { StreetTrack } from "../../apps/client/src/game/street-layout.ts";
import {
  type Part,
  stations,
} from "../../apps/client/src/game/training-layout.ts";
import { centrelineFrame } from "../support/centreline.ts";
import { repoRoot } from "../support/repo.ts";

type Venue = Parameters<typeof monzaParts>[2] & { marquees: Tent[] };

const directory = path.join(repoRoot, "content/tracks/monza");
const read = (name: string): unknown =>
  JSON.parse(readFileSync(path.join(directory, name), "utf8"));
const track = read("track.json") as StreetTrack;
const venue = read("venue.json") as Venue;
const { height } = parkField(stations(track, null));
const { lateralOf } = centrelineFrame(track);
const trees = new Float32Array(
  readFileSync(path.join(directory, "trees.bin")).buffer.slice(0),
);
const nameOf = ({ kind, from }: Tent) => `${kind} at ${from.join(", ")}`;

function plotOf({ from, to, deep, skew = 0 }: Tent) {
  const long = Math.hypot(to[0] - from[0], to[1] - from[1]);
  const dx = (to[0] - from[0]) / long;
  const dz = (to[1] - from[1]) / long;
  const at = (u: number, v: number) => {
    const x = long * u + skew * v;
    const z = deep * v;
    return { x: from[0] + dx * x - dz * z, z: from[1] + dz * x + dx * z };
  };
  const holds = (x: number, z: number, room: number) => {
    const across = (x - from[0]) * -dz + (z - from[1]) * dx;
    const along =
      (x - from[0]) * dx + (z - from[1]) * dz - (skew * across) / deep;
    return Math.min(along, long - along, across, deep - across) > -room;
  };
  const spots = Array.from({ length: 49 }, (_, i) =>
    at((i % 7) / 6, Math.floor(i / 7) / 6),
  );
  return { holds, spots };
}

function inside(parts: Part[], tent: Tent, room: number) {
  const { holds } = plotOf(tent);
  const heights: number[] = [];
  const names = new Set<string>();
  for (const { name, position, index } of parts)
    for (const k of index) {
      const [x = 0, y = 0, z = 0] = position.subarray(3 * k, 3 * k + 3);
      if (!holds(x, z, room)) continue;
      heights.push(y);
      names.add(name);
    }
  heights.sort((a, b) => a - b);
  return { names, low: heights[0] ?? NaN, high: heights.at(-1) ?? NaN };
}

describe("Monza's tents", () => {
  const { parts } = monzaParts(track, null, venue);
  const named = (name: RegExp) => parts.filter((part) => name.test(part.name));

  test("every tent of the venue is drawn at its full height and stands on the park's ground", () => {
    const cloth = named(/^marquee cloth$/);
    const frames = named(/^paddock detailing$/);
    expect(venue.marquees.length).toBeGreaterThan(5);
    expect(venue.tents, "rows in a list Monza does not draw").toEqual([]);
    for (const tent of venue.marquees) {
      const ground = plotOf(tent).spots.map(({ x, z }) => height(x, z));
      const eave = tent.kind === "membrane" ? 0 : tent.eave;
      const top = Math.max(...ground) + eave + tent.rise;
      const roof = inside(cloth, tent, 0.3);
      const frame = inside(frames, tent, 0.3);
      expect(Math.abs(roof.high - top), nameOf(tent)).toBeLessThan(0.3);
      expect(frame.low, nameOf(tent)).toBeLessThan(Math.min(...ground) + 0.05);
      expect(frame.low, nameOf(tent)).toBeGreaterThan(
        Math.min(...ground) - 1.5,
      );
    }
  });

  test("tents keep clear of the walls, trees, stands, buildings, roads, lamps and parked cars", () => {
    const flat =
      /^(terrain|verge|lot surface|service roads|gravel|pit apron|monza|Brianza)/;
    const others = monzaParts(track, null, {
      ...venue,
      marquees: [],
    }).parts.filter((part) => !flat.test(part.name));
    const roads = named(/^service roads$/);
    for (const tent of venue.marquees) {
      const { holds, spots } = plotOf(tent);
      const taken = inside(others, tent, 0.6).names;
      expect([...taken], nameOf(tent)).toEqual([]);
      expect([...inside(roads, tent, 0).names], nameOf(tent)).toEqual([]);
      for (const { x, z } of spots) {
        const { s, lateral } = lateralOf(x, z);
        const near =
          track.centerline[
            Math.round((s / track.length) * track.centerline.length) %
              track.centerline.length
          ];
        const wall = lateral > 0 ? near?.wallLeft : near?.wallRight;
        expect(Math.abs(lateral) - (wall ?? 0), nameOf(tent)).toBeGreaterThan(
          2.5,
        );
      }
      for (let i = 0; i < trees.length; i += 8)
        expect(
          holds(trees[i] ?? 0, -(trees[i + 1] ?? 0), 1),
          `tree in ${nameOf(tent)}`,
        ).toBe(false);
    }
  });

  test("the hornbeam row between the back straight and the village still stands", () => {
    const [ax, az, bx, bz] = [-417.4, 395.9, -434.8, 563.7];
    const long = Math.hypot(bx - ax, bz - az);
    let standing = 0;
    for (let i = 0; i < trees.length; i += 8) {
      const x = (trees[i] ?? 0) - ax;
      const z = -(trees[i + 1] ?? 0) - az;
      const along = (x * (bx - ax) + z * (bz - az)) / long;
      const across = Math.abs(x * (bz - az) - z * (bx - ax)) / long;
      if (along > -1 && along < long + 1 && across < 1.5) standing += 1;
    }
    expect(standing).toBeGreaterThan(20);
  });
});
