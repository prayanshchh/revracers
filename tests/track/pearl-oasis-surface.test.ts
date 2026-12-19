import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import { oasisParts } from "../../apps/client/src/game/oasis-layout.ts";
import type {
  OasisTrack,
  OasisVenue,
} from "../../apps/client/src/game/oasis-site.ts";
import { centrelineFrame } from "../support/centreline.ts";
import { repoRoot } from "../support/repo.ts";

const directory = path.join(repoRoot, "content/tracks/pearl-oasis");
const read = (name: string): unknown =>
  JSON.parse(readFileSync(path.join(directory, name), "utf8"));
const track = read("track.json") as OasisTrack;
const venue = read("venue.json") as OasisVenue;
const { frameAt, lateralOf } = centrelineFrame(track);
const { parts } = oasisParts(track, null, venue);
const part = (name: string) => {
  const found = parts.find((candidate) => candidate.name === name);
  if (!found) throw new Error(`missing ${name}`);
  return found;
};

function groundSpans() {
  const strip = part("verge").uvs[1];
  if (!strip) throw new Error("verge has no strip coordinates");
  const reach = new Map<string, number>();
  const near = new Map<string, number>();
  for (let i = 0; i < strip.length; i += 2) {
    const across = strip[i] ?? 0;
    const side = across > 0 ? "L" : "R";
    const key = `${String(Math.round(strip[i + 1] ?? 0))}${side}`;
    reach.set(key, Math.max(reach.get(key) ?? 0, Math.abs(across)));
    near.set(key, Math.min(near.get(key) ?? Infinity, Math.abs(across)));
  }
  return { near, reach };
}

describe("Pearl Oasis run-off surface", () => {
  test("the painted run-off pads lie between the kerbs and the walls", () => {
    const pads = part("runoff pads");
    expect(pads.position.length).toBeGreaterThan(0);
    for (let i = 0; i < pads.position.length; i += 3) {
      const { s, lateral } = lateralOf(
        pads.position[i] ?? 0,
        pads.position[i + 2] ?? 0,
      );
      const station = frameAt(s).point;
      const wall = lateral > 0 ? station.wallLeft : station.wallRight;
      const where = `pad corner at s ${s.toFixed(0)}`;
      expect(Math.abs(lateral), where).toBeGreaterThan(station.width / 2 + 2);
      expect(Math.abs(lateral), where).toBeLessThan(wall - 0.5);
    }
  });

  test("the run-off ground runs from the road edge to beyond every wall", () => {
    const { near, reach } = groundSpans();
    for (let s = 0; s < track.length; s += 37) {
      const station = frameAt(s).point;
      for (const [side, wall] of [
        ["L", station.wallLeft],
        ["R", station.wallRight],
      ] as const) {
        const key = `${String(Math.round(s / 2) * 2)}${side}`;
        const where = `s ${String(s)} ${side}`;
        expect(reach.get(key) ?? 0, where).toBeGreaterThan(wall);
        expect(near.get(key) ?? Infinity, where).toBeLessThan(
          station.width / 2 + 0.5,
        );
      }
    }
  });
});
