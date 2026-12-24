import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import {
  lanePaintParts,
  traced,
} from "../../apps/client/src/game/pit-lane-paint.ts";
import {
  type PitTrack,
  teamBoxes,
} from "../../apps/client/src/game/pit-layout.ts";
import {
  standLength,
  wallPlatform,
} from "../../apps/client/src/game/pit-wall-stand.ts";
import { stations, wrap } from "../../apps/client/src/game/training-layout.ts";
import { centrelineFrame } from "../support/centreline.ts";
import { repoRoot } from "../support/repo.ts";

const halfCar = 1;
const spare = 0.7;

function circuit(id: string) {
  const file = path.join(repoRoot, "content/tracks", id, "track.json");
  const track = JSON.parse(readFileSync(file, "utf8")) as PitTrack;
  const pit = track.pitLane;
  const sign = pit.side === "right" ? -1 : 1;
  const { frameAt, lateralOf } = centrelineFrame(track);
  const route = pit.centerline.map(({ x, z }) => {
    const { s, lateral } = lateralOf(x, z);
    const { point } = frameAt(s);
    return {
      s,
      lateral: lateral * sign,
      half: point.width / 2,
      wall: sign > 0 ? point.wallLeft : point.wallRight,
    };
  });
  return { track, pit, sign, path: route, lateralOf };
}

describe.each(["neon-boulevard", "dune-bay"])("%s pit lane", (id) => {
  const { track, pit, sign, path: lane, lateralOf } = circuit(id);
  const { length } = track;
  const deckEdge = pit.pitWall + (pit.pitWallDeck ?? 0);
  const within = (s: number, from: number, to: number) =>
    wrap(s - from, length) <= wrap(to - from, length);

  test("a car in the middle of the fast lane passes the stands with room to spare", () => {
    expect(pit.fastLane - halfCar - deckEdge).toBeGreaterThanOrEqual(spare);
  });

  test("every team's stand is on the full depth of the solid platform", () => {
    const platform = wallPlatform(pit);
    if (!platform) throw new Error("no platform");
    const from = platform.from + platform.ramp;
    const span = wrap(platform.to - platform.from, length) - 2 * platform.ramp;
    for (const { s } of teamBoxes(track)) {
      const start = wrap(s - standLength / 2 - from, length);
      expect(start + standLength).toBeLessThanOrEqual(span);
    }
  });

  test("cars drive between the painted lines from the entry to the merge", () => {
    for (const { s, lateral } of lane)
      for (const line of pit.lines ?? []) {
        const from = line[0]?.[0] ?? 0;
        const to = line.at(-1)?.[0] ?? 0;
        const along = from + wrap(s - from, length);
        const beside = within(s, pit.entry + 40, pit.exit - 10);
        if (along > to || !beside) continue;
        expect(
          Math.abs(lateral - traced(line, along)),
          `line at s ${s.toFixed(0)}`,
        ).toBeGreaterThan(halfCar);
      }
  });

  test("cars stay between the track edge and the outer wall until they merge", () => {
    for (const { s, lateral, half, wall } of lane) {
      expect(lateral, `outer wall at s ${s.toFixed(0)}`).toBeLessThan(
        wall - halfCar,
      );
      if (within(s, pit.wallStart, pit.exit - 25))
        expect(lateral, `track edge at s ${s.toFixed(0)}`).toBeGreaterThan(
          half + halfCar,
        );
    }
  });

  test("no lane paint is hidden under the platform", () => {
    const parts = lanePaintParts(
      stations(track, null),
      length,
      { ...pit, gores: [] },
      { line: "line", floor: "floor", gore: "gore" },
    );
    for (const { name, position } of parts)
      for (let i = 0; i < position.length; i += 3) {
        const { s, lateral } = lateralOf(
          position[i] ?? 0,
          position[i + 2] ?? 0,
        );
        if (!within(s, pit.wallStart + 8, wrap(pit.wallEnd - 8, length)))
          continue;
        expect(lateral * sign, `${name} at s ${s.toFixed(0)}`).toBeGreaterThan(
          deckEdge,
        );
      }
  });
});

test("the Vegas pit exit goes round the outside of the Turn 1 kerb and joins after the corner", () => {
  const { track, pit, path: lane } = circuit("neon-boulevard");
  const kerb = track.surfaces.find(
    ({ kind, side, from }) => kind === "kerb" && side === "left" && from > 280,
  );
  if (!kerb) throw new Error("no kerb");
  expect(pit.rejoin).toBeGreaterThan(kerb.to + 30);
  const beside = lane.filter(({ s }) => s >= kerb.from && s <= kerb.to);
  expect(beside.length).toBeGreaterThan(10);
  for (const { s, lateral, half } of beside)
    expect(lateral, `kerb at s ${s.toFixed(0)}`).toBeGreaterThan(
      half + kerb.width + 1,
    );
});
