import { copyFileSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, test } from "vitest";
import { apronSponsors } from "../../apps/client/src/game/oasis-aprons.ts";
import { stations } from "../../apps/client/src/game/training-layout.ts";
import { boardRow, wrapV } from "../../apps/client/src/game/trackside-plan.ts";
import { oasisParts } from "../../apps/client/src/game/oasis-layout.ts";
import type { OasisVenue } from "../../apps/client/src/game/oasis-site.ts";
import type { StreetTrack } from "../../apps/client/src/game/street-layout.ts";
import { tracks } from "../../apps/client/src/game/settings.ts";
import { centrelineFrame } from "../support/centreline.ts";
import { floating } from "../support/floating.ts";
import { repoRoot, run } from "../support/repo.ts";

const directory = path.join(repoRoot, "content/tracks/pearl-oasis");
const read = (name: string): unknown =>
  JSON.parse(readFileSync(path.join(directory, name), "utf8"));
const track = read("track.json") as StreetTrack & {
  sealed: [number, number, number][];
  turns: { distance: number }[];
};
const points = track.centerline;
const pitSide = (track.pitLane as unknown as { side: "left" | "right" }).side;
const pitSign = pitSide === "left" ? 1 : -1;

interface Line {
  length: number;
  x: number[];
  z: number[];
}

const { step, frameAt, lateralOf } = centrelineFrame(track);

function kerbWidth(side: "left" | "right", s: number): number {
  let width = 0;
  for (const surface of track.surfaces as {
    kind: string;
    side: string;
    from: number;
    to: number;
    width: number;
  }[]) {
    if (surface.kind !== "kerb" || surface.side !== side) continue;
    const inside =
      surface.from <= surface.to
        ? s >= surface.from && s <= surface.to
        : s >= surface.from || s <= surface.to;
    if (inside) width = Math.max(width, surface.width);
  }
  return width;
}

describe("pearl oasis circuit", () => {
  const scratch = mkdtempSync(path.join(tmpdir(), "pearl-oasis-"));
  afterAll(() => {
    rmSync(scratch, { recursive: true, force: true });
  });

  test("pearl-oasis.xml and sd-frame.json are generated from the current track.json", () => {
    for (const file of ["track.json", "circuit-map.json"])
      copyFileSync(path.join(directory, file), path.join(scratch, file));
    const result = run("node", ["tools/sd-track.mjs", scratch]);
    expect(result.code, result.output).toBe(0);
    for (const file of ["pearl-oasis.xml", "sd-frame.json"])
      expect(readFileSync(path.join(scratch, file), "utf8")).toBe(
        readFileSync(path.join(directory, file), "utf8"),
      );
  });

  test("the lap is the real 5.412 km and the menu shows the same length", () => {
    expect(track.length).toBe(5412);
    const listed = tracks.find((t) => t.id === "pearl-oasis");
    expect(listed?.length).toBe(Math.round(track.length));
  });

  test("the pit wall stands between the track and the pit lane, on the pit side only", () => {
    const xml = readFileSync(path.join(directory, "pearl-oasis.xml"), "utf8");
    const segments = xml
      .split("\n")
      .filter((line) => line.startsWith('<section name="s'));
    const walled = (side: string) =>
      segments.filter((line) =>
        new RegExp(`name="${side} Border">(?:(?!</section>).)*val="wall"`).test(
          line,
        ),
      ).length;
    const span =
      ((track.pitLane.wallEnd - track.pitLane.wallStart + track.length) %
        track.length) /
      step;
    expect(walled(pitSide === "left" ? "Left" : "Right")).toBeGreaterThan(
      span * 0.95,
    );
    expect(walled(pitSide === "left" ? "Right" : "Left")).toBe(0);
  });

  test("the pit lane runs beside the track edge, inside the garages' wall", () => {
    const lane = (
      track.pitLane as unknown as { centerline: { x: number; z: number }[] }
    ).centerline;
    expect(lane.length).toBeGreaterThan(20);
    for (const p of lane.filter((_, i) => i % 5 === 0)) {
      const { s, lateral } = lateralOf(p.x, p.z);
      const station = frameAt(s).point;
      const wall = pitSign > 0 ? station.wallLeft : station.wallRight;
      expect(lateral * pitSign).toBeGreaterThan(station.width / 2 + 1);
      expect(lateral * pitSign).toBeLessThan(wall);
    }
  });

  test("a car in the pit lane clears both ends of the pit wall", () => {
    const pit = track.pitLane as unknown as {
      centerline: { x: number; z: number }[];
      wallStart: number;
      wallEnd: number;
      pitWall: number;
    };
    const wallAndHalfCar = 1.4;
    const room = 1;
    for (const end of [pit.wallStart, pit.wallEnd]) {
      const passing = pit.centerline
        .map((p) => lateralOf(p.x, p.z))
        .filter(({ s }) => Math.abs(s - end) <= step);
      expect(passing.length).toBeGreaterThan(0);
      for (const { lateral } of passing)
        expect(lateral * pitSign).toBeGreaterThan(
          pit.pitWall + wallAndHalfCar + room,
        );
    }
  });

  test("no wall cuts across another stretch of the lap", () => {
    const apart = 120;
    const kerb = 1.5;
    const crossed: string[] = [];
    points.forEach((c, i) => {
      const { lx, lz } = frameAt(i * step);
      for (const reach of [c.wallLeft, -c.wallRight]) {
        const x = c.x + lx * reach;
        const z = c.z + lz * reach;
        const hit = points.findIndex((other, j) => {
          const along = Math.abs(j - i) * step;
          return (
            Math.min(along, track.length - along) >= apart &&
            Math.hypot(x - other.x, z - other.z) <= other.width / 2 + kerb
          );
        });
        if (hit >= 0)
          crossed.push(
            `wall at s ${(i * step).toFixed(0)} reaches the lap at s ${(hit * step).toFixed(0)}`,
          );
      }
    });
    expect(crossed).toEqual([]);
  });

  test.each(["ai-line.json", "racing-line.json"])(
    "%s follows the current track.json and stays on the asphalt or the kerbs",
    (file) => {
      const line = read(file) as Line;
      expect(line.length).toBe(track.length);
      expect(line.x).toHaveLength(points.length);
      expect(line.z).toHaveLength(points.length);
      points.forEach((c, i) => {
        const { lx, lz } = frameAt(i * step);
        const lateral =
          ((line.x[i] ?? 0) - c.x) * lx + ((line.z[i] ?? 0) - c.z) * lz;
        const side = lateral > 0 ? "left" : "right";
        const wall = lateral > 0 ? c.wallLeft : c.wallRight;
        const reach = Math.min(c.width / 2 + kerbWidth(side, i * step), wall);
        expect(
          Math.abs(lateral),
          `${file} at s ${(i * step).toFixed(0)}`,
        ).toBeLessThan(reach);
      });
    },
  );

  test("the racing line's speed profile laps in a believable time for the circuit", () => {
    const { profile } = read("racing-line.json") as {
      profile: { lapTime: number; speed: number[] };
    };
    expect(profile.speed).toHaveLength(points.length);
    expect(profile.lapTime).toBeGreaterThan(80);
    expect(profile.lapTime).toBeLessThan(105);
    expect(Math.min(...profile.speed) * 3.6).toBeLessThan(110);
    expect(Math.max(...profile.speed) * 3.6).toBeGreaterThan(290);
  });

  test("nothing built around the circuit hangs in the air, and the pit lane and its barriers stay off the racing surface", () => {
    const venue = read("venue.json") as OasisVenue;
    const { parts } = oasisParts(track, null, venue);
    expect(parts.length).toBeGreaterThan(20);
    expect(floating(parts, () => 0)).toEqual([]);
    const pit = parts.filter((part) =>
      /^(pit lane|pit cushions red|pit cushions white|pit bollards)$/.test(
        part.name,
      ),
    );
    expect(pit.length).toBeGreaterThan(0);
    for (const part of pit)
      for (let i = 0; i < part.position.length; i += 3 * 5) {
        const { s, lateral } = lateralOf(
          part.position[i] ?? 0,
          part.position[i + 2] ?? 0,
        );
        expect(
          lateral * pitSign,
          `${part.name} at s ${s.toFixed(0)}`,
        ).toBeGreaterThan(frameAt(s).point.width / 2);
      }
  });

  test("the runoff graphics use Pearl Oasis boards and stay on sealed pavement outside the kerbs", () => {
    const panel = apronSponsors(stations(track, null), track);
    const texture = panel.uvs[0];
    if (!texture) throw new Error("missing sponsor texture coordinates");
    const rows = new Set(texture.filter((_, i) => i % 4 === 1));
    for (const name of ["oasis tag", "oasis prix"]) {
      const row = boardRow(name);
      expect(row).toBeGreaterThan(0);
      expect(rows.has(Math.fround(wrapV(row, 0)))).toBe(true);
    }
    const spans = new Map(
      track.sealed.map(([s, low, high]) => [
        Math.sign(high) * s,
        [low, high] as const,
      ]),
    );
    for (let i = 0; i < panel.position.length; i += 3) {
      const { s, lateral } = lateralOf(
        panel.position[i] ?? 0,
        panel.position[i + 2] ?? 0,
      );
      const paved = spans.get(Math.sign(lateral) * s);
      if (!paved) throw new Error(`no sealed runoff at ${String(s)} m`);
      expect(lateral).toBeGreaterThan(paved[0]);
      expect(lateral).toBeLessThan(paved[1]);
      expect(Math.abs(lateral)).toBeGreaterThan(
        frameAt(s).point.width / 2 + 1.5,
      );
    }
  });

  test("every tree and shrub grows outside the walls", () => {
    const bytes = readFileSync(path.join(directory, "trees.bin"));
    const values = new Float32Array(
      bytes.buffer,
      bytes.byteOffset,
      bytes.byteLength / 4,
    );
    const stride = 8;
    expect(values.length / stride).toBeGreaterThan(100);
    for (let i = 0; i < values.length; i += stride) {
      const { s, lateral } = lateralOf(values[i] ?? 0, -(values[i + 1] ?? 0));
      const station = frameAt(s).point;
      const wall = lateral > 0 ? station.wallLeft : station.wallRight;
      expect(Math.abs(lateral), `tree at s ${s.toFixed(0)}`).toBeGreaterThan(
        wall,
      );
    }
  });
});
