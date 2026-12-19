import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import { oasisParts } from "../../apps/client/src/game/oasis-layout.ts";
import type { OasisVenue } from "../../apps/client/src/game/oasis-site.ts";
import type { StreetTrack } from "../../apps/client/src/game/street-layout.ts";
import { centrelineFrame } from "../support/centreline.ts";
import { repoRoot } from "../support/repo.ts";

const directory = path.join(repoRoot, "content/tracks/pearl-oasis");
const read = (name: string): unknown =>
  JSON.parse(readFileSync(path.join(directory, name), "utf8"));
const track = read("track.json") as StreetTrack;
const plan = read("barriers.json") as {
  pitWall: string;
  startBanner: string;
  boards: { design: string }[];
  cushions: { design: string }[];
  bridges: { banner: string }[];
};
const atlas = read("textures/boards/boards.json") as { rows: string[] };
const { frameAt, lateralOf } = centrelineFrame(track);

describe("pearl oasis barriers", () => {
  test("every board, cushion and banner the plan names is drawn in the circuit's own atlas", () => {
    const named = [
      plan.pitWall,
      plan.startBanner,
      ...plan.boards.map((board) => board.design),
      ...plan.cushions.map((cushion) => cushion.design),
      ...plan.bridges.map((bridge) => bridge.banner),
    ].filter((name) => name !== "none");
    expect(named.length).toBeGreaterThan(30);
    expect(named.filter((name) => !atlas.rows.includes(name))).toEqual([]);
  });

  test("barriers, boards, signs and bridge legs stay off the racing surface below the bridge banners", () => {
    const venue = read("venue.json") as OasisVenue;
    const { parts } = oasisParts(track, null, venue);
    const ours = parts.filter((part) => part.name.startsWith("oasis "));
    expect(ours.length).toBeGreaterThan(6);
    const intruding: string[] = [];
    for (const part of ours)
      for (let i = 0; i < part.position.length; i += 3 * 7) {
        if ((part.position[i + 1] ?? 0) > 5.5) continue;
        const { s, lateral } = lateralOf(
          part.position[i] ?? 0,
          part.position[i + 2] ?? 0,
        );
        if (Math.abs(lateral) < frameAt(s).point.width / 2 + 0.5)
          intruding.push(`${part.name} at s ${s.toFixed(0)}`);
      }
    expect(intruding.slice(0, 5)).toEqual([]);
  });
});
