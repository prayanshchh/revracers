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

describe.runIf(existsSync(wasm)).each([
  { track: "neon-boulevard", chicaneSpeed: undefined },
  { track: "dune-bay", chicaneSpeed: undefined },
  { track: "monza", chicaneSpeed: 13 },
])("$track pit exit", ({ track, chicaneSpeed }) => {
  test("driving out of the pit lane onto the track is not a track-limits offence", async () => {
    const pit = layoutOf(track);
    const ahead = (from: number, to: number) =>
      (((to - from) % pit.length) + pit.length) % pit.length;
    const m = await startCircuit<RaceSystems & Stewarded>(undefined, track);
    const lap = driveStop(m, {
      track,
      driveOn: 24000,
      ...(chicaneSpeed ? { chicaneSpeed } : {}),
    });
    expect([...lap.phases]).toContain("release");
    const reached = frameOf(m)[distanceIndex] ?? 0;
    expect(ahead(pit.exit, reached)).toBeGreaterThan(50);
    expect(ahead(pit.exit, reached)).toBeLessThan(pit.length / 2);
    const atExit = stewardMessages(m).filter(
      (message) =>
        message.offence === offence.trackLimits &&
        ahead(pit.wallStart, message.distance) <
          ahead(pit.wallStart, pit.exit) + pastExit,
    );
    expect(atExit).toEqual([]);
  }, 180_000);
});
