import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import { kerbRuns } from "../../apps/client/src/game/kerb-ends.ts";
import { monzaParts } from "../../apps/client/src/game/monza-layout.ts";
import { paintedLines } from "../../apps/client/src/game/monza-pit-lane.ts";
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
  { corner: "Parabolica outside", from: 5230, to: 5318, side: 1 },
  { corner: "pit-entry gore", from: 5644, to: 5706, side: -1 },
];

type Ground = "gravel" | "grass" | "asphalt" | "green";

const behindKerbs: [side: number, from: number, to: number, Ground][] = [
  [-1, 926, 945, "green"],
  [1, 966, 982, "green"],
  [-1, 996, 1086, "gravel"],
  [-1, 1089, 1103, "grass"],
  [-1, 1319, 1535, "grass"],
  [1, 2143, 2156, "green"],
  [-1, 2185, 2196, "green"],
  [1, 2204, 2283, "gravel"],
  [-1, 2498, 2593, "grass"],
  [1, 2621, 2735, "gravel"],
  [-1, 2869, 2893, "green"],
  [-1, 2900, 2906, "grass"],
  [1, 2903, 3014, "gravel"],
  [1, 3249, 3357, "grass"],
  [1, 3949, 3965, "green"],
  [-1, 3979, 4116, "grass"],
  [1, 4122, 4160, "gravel"],
  [-1, 4178, 4244, "gravel"],
  [-1, 4247, 4279, "asphalt"],
  [-1, 5117, 5250, "grass"],
  [1, 5455, 5548, "gravel"],
];

const slopeKinds: Record<string, Ground> = {
  "1 0": "gravel",
  "0 0": "grass",
  "-1 0": "asphalt",
  "-1 1": "green",
};

function groundRows(verge: Part) {
  const across = 4;
  const count = verge.position.length / 3 / across;
  return Array.from({ length: count }, (_, row) => {
    const at = row * across;
    const [x = 0, , z = 0] = verge.position.slice(at * 3, at * 3 + 3);
    const band = (set: number) => {
      const [near = 1, far = 0] = (verge.uvs[set] ?? []).slice(
        at * 2,
        at * 2 + 2,
      );
      return (out: number) => near <= out && out <= far;
    };
    const [stone, sealed, paint] = [band(1), band(2), band(3)];
    const ground = (out: number): Ground => {
      if (stone(out)) return "gravel";
      if (!sealed(out)) return "grass";
      return paint(out) ? "green" : "asphalt";
    };
    return { ...lateralOf(x, z), ground };
  });
}

function slopeGround(kerbs: Part[]) {
  const runs = kerbRuns(track);
  expect(kerbs).toHaveLength(runs.length);
  return kerbs.flatMap((kerb, k) => {
    const [, shape, , , behind] = kerb.uvs;
    if (!shape || !behind) throw new Error("the kerb knows no ground");
    const side = runs[k]?.side === "left" ? 1 : -1;
    return Array.from({ length: shape.length / 2 }, (_, v) => {
      const kind = `${String(behind[v * 2])} ${String(behind[v * 2 + 1])}`;
      return {
        side,
        s: shape[v * 2 + 1] ?? 0,
        ground: slopeKinds[kind] ?? kind,
      };
    });
  });
}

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
  const { inner } = paintedLines(track);
  return [...new Set(lines.index)].flatMap((vertex) => {
    const [x = 0, , z = 0] = lines.position.slice(vertex * 3, vertex * 3 + 3);
    const { s, lateral } = lateralOf(x, z);
    const line = inner(s);
    if (s < 5640 || s > track.pitLane.wallStart || !line) return [];
    const out = Math.abs(lateral);
    const half = stationAt(list, track.length, s).half;
    return [{ s, past: out - half, short: line - out }];
  });
}

const gravelNear = (s: number, side: number) =>
  Math.min(
    ...track.gravel
      .filter(([at, a, b]) => Math.abs(at - s) <= 0.6 && (a + b) * side > 0)
      .map(([, a, b]) => Math.min(Math.abs(a), Math.abs(b))),
  );

describe("the ground right behind Monza's kerbs", () => {
  const { parts } = monzaParts(track, null, venue);
  const verge = parts.find((part) => part.name === "verge");
  if (!verge) throw new Error("Monza has no verge");
  const rows = groundRows(verge);

  test("gravel, grass, asphalt or green paint starts at the kerb's edge exactly where the real circuit has it", () => {
    const wrong: string[] = [];
    let checked = 0;
    for (const [side, from, to, real] of behindKerbs)
      for (const { s, lateral, ground } of rows) {
        if (s < from || s > to || lateral * side < 0) continue;
        const kerb = track.surfaces.find(
          (k) =>
            k.kind === "kerb" &&
            k.side === (side > 0 ? "left" : "right") &&
            s >= k.from &&
            s <= k.to,
        );
        if (!kerb) throw new Error(`no kerb at s ${s.toFixed(0)}`);
        checked++;
        for (const beyond of [0.05, 0.4]) {
          const ours = ground(kerb.width + beyond);
          if (ours !== real)
            wrong.push(`s ${s.toFixed(0)} is ${ours}, not ${real}`);
        }
      }
    expect(checked).toBeGreaterThan(1000);
    expect(wrong).toEqual([]);
  });

  test("the kerb's outer slope takes the colour of that ground", () => {
    const slopes = slopeGround(parts.filter((part) => part.name === "kerbs"));
    const wrong: string[] = [];
    for (const [side, from, to, real] of behindKerbs) {
      const near = slopes.filter(
        (slope) => slope.side === side && slope.s > from && slope.s < to,
      );
      expect(near.length, `kerb from s ${from.toFixed(0)}`).toBeGreaterThan(20);
      for (const { s, ground } of near)
        if (ground !== real) wrong.push(`s ${s.toFixed(1)} is ${ground}`);
    }
    expect([...new Set(wrong)].slice(0, 10)).toEqual([]);
  });

  test("the grass strip between the Ascari exit kerb and its gravel is two to three metres wide", () => {
    const strip = rows
      .filter(({ s, lateral }) => lateral < 0 && s > 3985 && s < 4058)
      .map(({ ground }) =>
        [2, 3.2].map((beyond) => ground(1.5 + beyond)).join(" "),
      );
    expect(strip.length).toBeGreaterThan(50);
    expect(new Set(strip)).toEqual(new Set(["grass gravel"]));
  });

  test("a narrow green strip runs along the white line up to the last exit kerb, with gravel right behind it", () => {
    const strip = rows
      .filter(({ s, lateral }) => lateral > 0 && s > 5322 && s < 5451)
      .map(({ ground }) => [0.4, 1, 2.2].map(ground).join(" "));
    expect(strip.length).toBeGreaterThan(60);
    expect(new Set(strip)).toEqual(new Set(["green green gravel"]));
  });
});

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
    const { inner } = paintedLines(track);
    const { pitWall, wallStart } = track.pitLane;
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
      if (side < 0) {
        const line = p.s > 5600 ? inner(p.s) : null;
        expect(out, `on the pit lane at ${where}`).toBeLessThan(
          line ?? Infinity,
        );
        if (p.s > wallStart)
          expect(out, `under the pit wall at ${where}`).toBeLessThan(pitWall);
      }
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
        past > 0.4 && short > 0.3,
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
