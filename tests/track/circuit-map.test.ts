import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import { repoRoot } from "../support/repo.ts";
import { type TrainingTrack } from "../../apps/client/src/game/training-layout.ts";

interface Turn {
  number: number;
  distance: number;
  side: string;
}

interface CourseMap {
  track: { length: number };
  sectors: number[];
  turns: Turn[];
  straights: [number, number][];
  speedTrap: number;
}

function content(id: string, file: string): unknown {
  return JSON.parse(
    readFileSync(path.join(repoRoot, "content/tracks", id, file), "utf8"),
  );
}

const vegas = "neon-boulevard";
const austin = "hill-country";

describe.each([
  { id: vegas, count: 17, corner: 14, lead: 140 },
  { id: austin, count: 20, corner: 12, lead: 180 },
  { id: "pearl-oasis", count: 15, corner: 1, lead: 196.5 },
  { id: "monza", count: 11, corner: 1, lead: 190 },
])("$id timing map", ({ id, count, corner, lead }) => {
  const map = content(id, "circuit-map.json") as CourseMap;
  const track = content(id, "track.json") as TrainingTrack & {
    sectors: number[];
  };

  test("each turn has its own place on the drivable lap", () => {
    expect(map.track.length).toBe(track.length);
    expect(map.sectors).toEqual(track.sectors);
    expect(map.turns).toHaveLength(count);
    let previous = 0;
    for (const [i, turn] of map.turns.entries()) {
      expect(turn.number).toBe(i + 1);
      expect(turn.distance).toBeGreaterThan(previous);
      expect(turn.distance).toBeLessThan(track.length);
      previous = turn.distance;
    }
  });

  test("the speed trap sits on the approach to the braking zone", () => {
    expect(map.speedTrap + lead).toBeCloseTo(
      map.turns[corner - 1]?.distance ?? 0,
      1,
    );
  });
});

test("the Strip ends with a left-right-left and an inside kerb at the first two apexes", () => {
  const track = content(vegas, "track.json") as TrainingTrack & {
    turns: Turn[];
  };
  const map = content(vegas, "circuit-map.json") as CourseMap;
  expect(map.turns).toEqual(track.turns);
  const chicane = track.turns.slice(13, 16);
  expect(chicane.map((turn) => turn.side)).toEqual(["left", "right", "left"]);
  const kerbed = chicane.map(({ side, distance }) =>
    track.surfaces.some(
      (s) =>
        s.kind === "kerb" &&
        s.side === side &&
        s.from <= distance &&
        distance <= s.to,
    ),
  );
  expect(kerbed).toEqual([true, true, false]);
  expect(map.sectors[0]).toBeCloseTo((map.turns[4]?.distance ?? 0) + 90, 1);
  expect(map.sectors[1]).toBeCloseTo((map.turns[11]?.distance ?? 0) + 140, 1);
});

test("Austin turns the right way at every corner", () => {
  const { turns } = content(austin, "circuit-map.json") as CourseMap;
  const lefts = turns.filter((turn) => turn.side === "left");
  expect(lefts.map((turn) => turn.number)).toEqual([
    1, 3, 5, 7, 9, 10, 11, 12, 15, 19, 20,
  ]);
});

test("Austin's straights and speed trap sit on the long straights", () => {
  const map = content(austin, "circuit-map.json") as CourseMap;
  const turn = (n: number) => map.turns[n - 1]?.distance ?? 0;
  const [main = [0, 0], back = [0, 0]] = map.straights;
  expect(back[0]).toBeGreaterThan(turn(11));
  expect(back[1]).toBeLessThan(turn(12));
  expect(main[0]).toBeGreaterThan(turn(20));
  expect(main[1]).toBeLessThan(turn(1));
  expect(map.speedTrap).toBeGreaterThan(back[0]);
  expect(map.speedTrap).toBeLessThan(back[1]);
});
