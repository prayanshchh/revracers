import { existsSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { offence } from "../../apps/client/src/game/stewards.ts";
import { driveStop, layoutOf } from "../support/pit-drive.ts";
import type { RaceSystems } from "../support/race-systems.ts";
import { startCircuit, wasm } from "../support/speed-dreams.ts";
import {
  frameOf,
  type Stewarded,
  stewardMessages,
} from "../support/stewards.ts";

const distanceIndex = 53;
const pastExit = 300;
const beforeFirstTurn = 150;

describe.runIf(existsSync(wasm)).each([
  {
    track: "hill-country",
    speeds: { crawl: { from: 600, to: 760, speed: 12 } },
    reach: pastExit,
  },
  { track: "neon-boulevard", speeds: { exitSpeed: 14 }, reach: pastExit },
  { track: "dune-bay", speeds: {}, reach: pastExit },
  { track: "pearl-oasis", speeds: {}, reach: beforeFirstTurn },
  { track: "monza", speeds: { chicaneSpeed: 13 }, reach: pastExit },
])("$track pit exit", ({ track, speeds, reach }) => {
  test("driving out of the pit lane onto the track is not a track-limits offence", async () => {
    const pit = layoutOf(track);
    const ahead = (from: number, to: number) =>
      (((to - from) % pit.length) + pit.length) % pit.length;
    const m = await startCircuit<RaceSystems & Stewarded>(undefined, track);
    const lap = driveStop(m, {
      track,
      driveOn: 24000,
      ...speeds,
    });
    expect([...lap.phases]).toContain("release");
    const reached = frameOf(m)[distanceIndex] ?? 0;
    expect(ahead(pit.exit, reached)).toBeGreaterThan(50);
    expect(ahead(pit.exit, reached)).toBeLessThan(pit.length / 2);
    const atExit = stewardMessages(m).filter(
      (message) =>
        message.offence === offence.trackLimits &&
        ahead(pit.wallStart, message.distance) <
          ahead(pit.wallStart, pit.exit) + reach,
    );
    expect(atExit).toEqual([]);
  }, 180_000);
});
