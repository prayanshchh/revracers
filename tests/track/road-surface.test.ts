import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import { crossLines } from "../../apps/client/src/game/cross-lines.ts";
import type { DesertVenue } from "../../apps/client/src/game/desert-layout.ts";
import {
  guardRows,
  layerRows,
  roadSheet,
  sheetRow,
  usableRows,
} from "../../apps/client/src/game/road-history.ts";
import { roadPlans } from "../../apps/client/src/game/road-plans.ts";
import type { StreetTrack } from "../../apps/client/src/game/street-layout.ts";
import { stations } from "../../apps/client/src/game/training-layout.ts";
import { centrelineFrame } from "../support/centreline.ts";
import { repoRoot } from "../support/repo.ts";

const count = 300;
const line = 2;

function circle(circuit: string, length: number, speed: number[] | null) {
  const look = roadPlans[circuit];
  if (!look) throw new Error("no road plan");
  const radius = length / (2 * Math.PI);
  const list = Array.from({ length: count }, (_, i) => {
    const turn = (i / count) * 2 * Math.PI;
    return {
      s: (i / count) * length,
      x: radius * Math.cos(turn),
      z: radius * Math.sin(turn),
      half: 6,
      line,
    };
  });
  return roadSheet({ length, list, speed, grid: [] }, look, {
    columns: 64,
    step: 0.3,
    reach: 7,
  });
}

describe("road surface", () => {
  const sheet = circle("neon-boulevard", 1500, null);
  const wide = sheet.columns * 4;
  const stored = (row: number) =>
    Buffer.from(sheet.data.buffer, row * wide, wide).toString("hex");

  test("the surface runs on without a line where one piece of its map ends, also at the start of the lap", () => {
    expect(sheet.layers).toBeGreaterThan(2);
    for (let layer = 0; layer < sheet.layers; layer++) {
      const first = layer * layerRows + guardRows;
      const rows = Math.min(usableRows, sheet.rows - layer * usableRows);
      const before = (layer * usableRows - 1 + sheet.rows) % sheet.rows;
      const after = (layer * usableRows + rows) % sheet.rows;
      expect(stored(first - 1), `before piece ${String(layer)}`).toBe(
        stored(sheetRow(before)),
      );
      expect(stored(first + rows), `after piece ${String(layer)}`).toBe(
        stored(sheetRow(after)),
      );
    }
  });

  test("tyre rubber lies along the racing line", () => {
    const rubber = new Float64Array(sheet.columns);
    for (let row = 0; row < sheet.rows; row++)
      for (let column = 0; column < sheet.columns; column++)
        rubber[column] =
          (rubber[column] ?? 0) +
          (sheet.data[sheetRow(row) * wide + column * 4 + 1] ?? 0);
    const total = rubber.reduce((sum, value) => sum + value, 0);
    const middle = rubber.reduce(
      (sum, value, column) =>
        sum + value * (((column + 0.5) * 14) / sheet.columns - 7),
      0,
    );
    expect(middle / total).toBeGreaterThan(line - 0.6);
    expect(middle / total).toBeLessThan(line + 0.6);
  });

  test("on Bahrain's straights the rubber gets darker well before the cars brake", () => {
    const stretch = 1500;
    const zones = [0, 1, 2, 3].map((zone) => zone * stretch + 1000);
    const length = zones.length * stretch;
    const speed = Array.from({ length: count }, (_, i) => {
      const past = (((i / count) * length) % stretch) - 1000;
      if (past < 0) return 70;
      return past < 60 ? 70 - past / 1.5 : Math.min(70, 30 + (past - 60) / 10);
    });
    const straight = circle("pearl-oasis", length, speed);
    const column = Math.floor(((line + 7) / 14) * straight.columns);
    const rubber = (before: number, metres: number) => {
      const rows = zones.flatMap((zone) =>
        Array.from({ length: metres }, (_, k) =>
          Math.floor((zone - before + k) / straight.step),
        ),
      );
      const at = (row: number) =>
        straight.data[(sheetRow(row) * straight.columns + column) * 4 + 1] ?? 0;
      return rows.reduce((sum, row) => sum + at(row), 0) / rows.length;
    };
    expect(rubber(90, 50)).toBeGreaterThan(1.4 * rubber(900, 600));
  });

  test("Qatar's yellow line crosses the road from edge to edge and ends further on at the left", () => {
    const directory = path.join(repoRoot, "content/tracks/dune-bay");
    const read = (name: string): unknown =>
      JSON.parse(readFileSync(path.join(directory, name), "utf8"));
    const track = read("track.json") as StreetTrack;
    const venue = read("venue.json") as DesertVenue;
    const { frameAt, lateralOf } = centrelineFrame(track);
    const { position } = crossLines(
      stations(track, null),
      track.length,
      venue.crossLines,
    );
    const spots = Array.from({ length: position.length / 3 }, (_, i) =>
      lateralOf(position[i * 3] ?? 0, position[i * 3 + 2] ?? 0),
    ).sort((a, b) => a.lateral - b.lateral);
    const [right] = spots;
    const left = spots.at(-1);
    if (!left || !right) throw new Error("no yellow line");
    const half = frameAt(left.s).point.width / 2;
    expect(left.lateral).toBeCloseTo(half, 1);
    expect(right.lateral).toBeCloseTo(-half, 1);
    expect(left.s).toBeGreaterThan(right.s + 2);
  });
});
