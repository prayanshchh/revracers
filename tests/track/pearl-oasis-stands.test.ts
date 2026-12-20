import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import { oasisParts } from "../../apps/client/src/game/oasis-layout.ts";
import type { OasisVenue } from "../../apps/client/src/game/oasis-site.ts";
import { oasisSeats } from "../../apps/client/src/game/oasis-stands.ts";
import type { StreetTrack } from "../../apps/client/src/game/street-layout.ts";
import { centrelineFrame } from "../support/centreline.ts";
import { repoRoot } from "../support/repo.ts";

const directory = path.join(repoRoot, "content/tracks/pearl-oasis");
const read = (name: string): unknown =>
  JSON.parse(readFileSync(path.join(directory, name), "utf8"));
const track = read("track.json") as StreetTrack;
const { parts } = oasisParts(track, null, read("venue.json") as OasisVenue);
const { frameAt, lateralOf } = centrelineFrame(track);
const part = (name: string) => {
  const found = parts.find((p) => p.name === name);
  if (!found) throw new Error(`missing ${name}`);
  return found;
};

describe("Pearl Oasis stands and tower", () => {
  test("the grandstands, their seats and the tower stand on the ground well clear of the racing surface", () => {
    const intruders: string[] = [];
    for (const name of ["grandstands", "grandstand seats", "tower"]) {
      const { position } = part(name);
      for (let i = 0; i < position.length; i += 3 * 97) {
        const x = position[i] ?? 0;
        const z = position[i + 2] ?? 0;
        if ((position[i + 1] ?? 0) > 6) continue;
        const { s, lateral } = lateralOf(x, z);
        const { point } = frameAt(s);
        if (Math.abs(lateral) < point.width / 2 + 8)
          intruders.push(
            `${name} at s ${s.toFixed(0)} lateral ${lateral.toFixed(1)}`,
          );
      }
    }
    expect(intruders.slice(0, 5)).toEqual([]);
  });

  test("every spectator sits on a built seat", () => {
    const seats = part("grandstand seats").position;
    const cells = new Map<string, number[][]>();
    const key = (x: number, z: number) =>
      `${String(Math.floor(x))},${String(Math.floor(z))}`;
    const points: number[][] = [];
    for (let i = 0; i < seats.length; i += 3)
      points.push(Array.from(seats.slice(i, i + 3)));
    for (const p of points) {
      const k = key(p[0] ?? 0, p[2] ?? 0);
      cells.set(k, [...(cells.get(k) ?? []), p]);
    }
    const nearest = ([x = 0, y = 0, z = 0]: number[]) =>
      Math.min(
        ...[-1, 0, 1].flatMap((dx) =>
          [-1, 0, 1].flatMap((dz) =>
            (cells.get(key(x + dx, z + dz)) ?? []).map(
              ([a = 0, b = 0, c = 0]) =>
                Math.hypot(a - x, (b - y) * 0.5, c - z),
            ),
          ),
        ),
      );
    const spots = oasisSeats();
    expect(spots.length / 3).toBeGreaterThan(20000);
    const lost: number[][] = [];
    for (let i = 0; i < spots.length; i += 3) {
      const spot = spots.slice(i, i + 3);
      if (nearest(spot) > 0.5) lost.push(spot);
    }
    expect(lost.slice(0, 5)).toEqual([]);
  });
});
