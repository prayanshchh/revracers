import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import { laneEdges } from "../../apps/client/src/game/desert-pitlane.ts";
import { monzaParts } from "../../apps/client/src/game/monza-layout.ts";
import { runoffArts } from "../../apps/client/src/game/monza-runoff-paint.ts";
import { cornerRise } from "../../apps/client/src/game/open-corner.ts";
import type { DesertVenue } from "../../apps/client/src/game/desert-layout.ts";
import type { StreetTrack } from "../../apps/client/src/game/street-layout.ts";
import {
  type Part,
  place,
  stationAt,
  stations,
} from "../../apps/client/src/game/training-layout.ts";
import { centrelineFrame } from "../support/centreline.ts";
import { openCorner } from "../support/open-corner.ts";
import { repoRoot } from "../support/repo.ts";

type Band = [number, number, number];

const directory = path.join(repoRoot, "content/tracks/monza");
const read = (name: string): unknown =>
  JSON.parse(readFileSync(path.join(directory, name), "utf8"));
const track = read("track.json") as StreetTrack & {
  gravel: Band[];
  surfaces: {
    kind: string;
    side: string;
    from: number;
    to: number;
    width: number;
  }[];
};
const venue = read("venue.json") as DesertVenue;
const list = stations(track, null);
const { lateralOf } = centrelineFrame(track);

const realAds = [
  { corner: "Variante del Rettifilo inside", from: 890, to: 966, side: -1 },
  { corner: "Parabolica outside", from: 5232, to: 5420, side: 1 },
  { corner: "pit-entry gore", from: 5644, to: 5706, side: -1 },
];

function paintPoints() {
  const part = monzaParts(track, null, venue).parts.find(
    (p) => p.material === "monza runoff paint",
  );
  if (!part) throw new Error("Monza has no run-off paint");
  const points: {
    s: number;
    lateral: number;
    y: number;
    x: number;
    z: number;
  }[] = [];
  for (let i = 0; i < part.position.length; i += 3) {
    const x = part.position[i] ?? 0,
      y = part.position[i + 1] ?? 0,
      z = part.position[i + 2] ?? 0;
    points.push({ ...lateralOf(x, z), x, y, z });
  }
  return points;
}

function pitEntryMarks(lines: Part) {
  const lane = laneEdges(list, track);
  return [...new Set(lines.index)].flatMap((vertex) => {
    const [x = 0, , z = 0] = lines.position.slice(vertex * 3, vertex * 3 + 3);
    const { s, lateral } = lateralOf(x, z);
    const edge = lane(s);
    if (s < 5640 || s > track.pitLane.wallStart || !edge) return [];
    const out = Math.abs(lateral);
    const half = stationAt(list, track.length, s).half;
    return [{ s, past: out - half, short: edge[0] - out }];
  });
}

const gravelNear = (s: number, side: number) =>
  Math.min(
    ...track.gravel
      .filter(([at, a, b]) => Math.abs(at - s) <= 0.6 && (a + b) * side > 0)
      .map(([, a, b]) => Math.min(Math.abs(a), Math.abs(b))),
  );

describe("monza run-off advertising", () => {
  const points = paintPoints();

  test("paint lies only at the three places the real 2026 circuit has run-off ads, on the real side", () => {
    expect(points.length).toBeGreaterThan(500);
    const hits = realAds.map(() => 0);
    for (const p of points) {
      const at = realAds.findIndex(
        (ad) => p.s >= ad.from - 2 && p.s <= ad.to + 2,
      );
      expect(at, `paint at s ${p.s.toFixed(0)}`).toBeGreaterThanOrEqual(0);
      const ad = realAds[at];
      if (!ad) continue;
      hits[at] = (hits[at] ?? 0) + 1;
      expect(Math.sign(p.lateral), `${ad.corner} s ${p.s.toFixed(0)}`).toBe(
        ad.side,
      );
    }
    for (const count of hits) expect(count).toBeGreaterThan(40);
  });

  test("every ad sits off the asphalt and kerbs, short of the walls, gravel and pit lane, flat on the ground", () => {
    const lane = laneEdges(list, track);
    const rise = cornerRise(track.openCorners);
    const corner = openCorner(track);
    for (const p of points) {
      const station = stationAt(list, track.length, p.s);
      const where = `s ${p.s.toFixed(1)} lateral ${p.lateral.toFixed(2)}`;
      const out = Math.abs(p.lateral);
      const side = Math.sign(p.lateral);
      const kerb = track.surfaces.some(
        (k) =>
          k.kind === "kerb" &&
          k.side === (side > 0 ? "left" : "right") &&
          p.s >= k.from - 1 &&
          p.s <= k.to + 1 &&
          out < station.half + k.width + 0.1,
      );
      expect(kerb, `on a kerb at ${where}`).toBe(false);
      expect(out, `on the track at ${where}`).toBeGreaterThan(station.half);
      const wall = side > 0 ? station.wallLeft : station.wallRight;
      if (!corner.inside([p.x, p.z]))
        expect(out, `through the wall at ${where}`).toBeLessThan(wall);
      expect(out, `on gravel at ${where}`).toBeLessThanOrEqual(
        gravelNear(p.s, side) + 0.05,
      );
      const edge = side < 0 ? lane(p.s) : null;
      if (edge)
        expect(out, `on the pit lane at ${where}`).toBeLessThan(edge[0] + 0.2);
      const lift =
        p.y - (place(station, p.lateral, rise(p.s, p.lateral))[1] ?? 0);
      expect(lift, `buried at ${where}`).toBeGreaterThan(0);
      expect(lift, `floating at ${where}`).toBeLessThan(0.06);
    }
  });

  test("the pit-entry gore carries only its ads: no chevrons, and the lettering fills the wedge at every row", () => {
    const { parts } = monzaParts(track, null, venue);
    const lines = parts.find((p) => p.name === "pit lane lines");
    const paint = parts.find((p) => p.material === "monza runoff paint");
    if (!lines || !paint) throw new Error("Monza lost its pit entry paint");
    const marks = pitEntryMarks(lines);
    expect(marks.length).toBeGreaterThan(40);
    for (const { s, past, short } of marks)
      expect(
        past > 0.4 && short > 0.2,
        `lane marking in the gore at s ${s.toFixed(1)}`,
      ).toBe(false);
    const uv = paint.uvs[0] ?? new Float32Array();
    const rows = new Map<number, number[]>();
    points.forEach((p, k) => {
      if (p.s < 5645 || p.s > 5705) return;
      const v = (uv[k * 2 + 1] ?? 0) * runoffArts.length;
      const key = Math.floor(k / 6);
      rows.set(key, [...(rows.get(key) ?? []), v]);
    });
    expect(rows.size).toBeGreaterThan(100);
    for (const row of rows.values())
      expect(Math.max(...row) - Math.min(...row)).toBeCloseTo(1, 3);
  });
});
