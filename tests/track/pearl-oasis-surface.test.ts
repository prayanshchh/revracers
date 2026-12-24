import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import {
  letterFrame,
  padOutline,
  pads,
  padUv,
} from "../../apps/client/src/game/oasis-aprons.ts";
import { oasisParts } from "../../apps/client/src/game/oasis-layout.ts";
import {
  oasisSite,
  type OasisTrack,
  type OasisVenue,
} from "../../apps/client/src/game/oasis-site.ts";
import { groundKinds } from "../../apps/client/src/game/oasis-pit-road.ts";
import {
  edgeAt,
  roadEdge,
  stations,
} from "../../apps/client/src/game/training-layout.ts";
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

const { road } = read("pit-lane.json") as { road: { edges: number[][] } };

function exitLane(s: number): [number, number] {
  const rows = road.edges.filter(([at = 0]) => at < track.length / 2);
  const next = rows.findIndex(([at = 0]) => at > s);
  const [s1 = 0, a1 = 0, b1 = 0] = rows[Math.max(next, 0)] ?? [];
  const [s0 = 0, a0 = a1, b0 = b1] = rows[next - 1] ?? [];
  const t = next > 0 ? (s - s0) / (s1 - s0) : 0;
  return [a0 + (a1 - a0) * t, b0 + (b1 - b0) * t];
}

function paint(name: string, channel: number, from: number, to: number) {
  const { position, uvs } = part(name);
  const uv = uvs[channel];
  if (!uv) throw new Error(`${name} has no texture coordinates`);
  const pit = track.pitLane.side === "right" ? -1 : 1;
  return Array.from({ length: position.length / 3 }, (_, i) => {
    const at = lateralOf(position[i * 3] ?? 0, position[i * 3 + 2] ?? 0);
    return { s: at.s, lateral: at.lateral * pit, u: uv[i * 2] ?? 0 };
  }).filter(({ s }) => s >= from && s <= to);
}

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

const surveyedLine = {
  1: [
    [0.6, -482.3],
    [6.7, -495.4],
    [21.9, -497.5],
  ],
  4: [
    [771.1, -360.5],
    [789.9, -353.7],
    [790.4, -335.3],
    [785.9, -317.1],
    [757.5, -341.0],
    [759.5, -333.3],
    [758.8, -317.5],
    [750.6, -301.2],
  ],
  10: [
    [230.3, -317.9],
    [212.2, -322.7],
    [204.7, -312.7],
  ],
};

describe("Pearl Oasis road edges", () => {
  const list = stations(track, null);
  const painted = [1, -1].flatMap((sign) =>
    Array.from({ length: track.length * 4 }, (_, k) =>
      edgeAt(
        list,
        track.length,
        k / 4,
        (station) => sign * roadEdge(station, sign),
      ),
    ),
  );

  test.each(Object.entries(surveyedLine))(
    "the white line at Turn %s runs where the survey photo shows it",
    (_, points) => {
      for (const [x = 0, z = 0] of points) {
        const gap = Math.min(
          ...painted.map((at) => Math.hypot(at.x - x, at.z - z)),
        );
        expect(gap, `at ${String(x)}, ${String(z)}`).toBeLessThan(1);
      }
    },
  );
});

describe("Pearl Oasis run-off surface", () => {
  test("the T14 logo pads sit either side of the apex, off the track and kerbs", () => {
    const pads = part("runoff pads");
    const apex = (track.turns ?? []).find((turn) => turn.number === 14);
    if (!apex) throw new Error("no turn 14");
    const sides = { inside: 0, outside: 0 };
    const insideSign = apex.side === "right" ? -1 : 1;
    for (let i = 0; i < pads.position.length; i += 3) {
      const { s, lateral } = lateralOf(
        pads.position[i] ?? 0,
        pads.position[i + 2] ?? 0,
      );
      const station = frameAt(s).point;
      const side = lateral > 0 ? "left" : "right";
      const kerb = Math.max(
        0,
        ...track.surfaces
          .filter(
            (span) =>
              span.kind === "kerb" &&
              span.side === side &&
              s >= span.from - 1 &&
              s <= span.to + 1,
          )
          .map((span) => span.width),
      );
      const wall = Math.max(
        ...[-25, -12, 0, 12, 25].map((step) => {
          const near = frameAt(s + step).point;
          return lateral > 0 ? near.wallLeft : near.wallRight;
        }),
      );
      const where = `pad corner at s ${s.toFixed(0)} lateral ${lateral.toFixed(1)}`;
      expect(Math.abs(s - apex.distance), where).toBeLessThan(45);
      expect(Math.abs(lateral), where).toBeGreaterThan(
        station.width / 2 + kerb,
      );
      expect(Math.abs(lateral), where).toBeLessThan(wall - 0.5);
      sides[Math.sign(lateral) === insideSign ? "inside" : "outside"]++;
    }
    expect(sides.inside).toBeGreaterThan(100);
    expect(sides.outside).toBeGreaterThan(100);
  });

  test("the T14 pad letters stand with their tops toward the inside of the bend", () => {
    const apex = (track.turns ?? []).find((turn) => turn.number === 14);
    if (!apex) throw new Error("no turn 14");
    const site = oasisSite(track, null, venue);
    const station = site.at(apex.distance);
    const inside = apex.side === "right" ? -1 : 1;
    for (const pad of pads) {
      const frame = letterFrame(site, pad);
      const lean = frame.tops[0] * station.lx + frame.tops[1] * station.lz;
      expect(lean * inside).toBeGreaterThan(0.9);
      for (const [near, far] of padOutline(site, pad))
        for (const point of [near, far]) {
          const [u, v] = padUv(frame, pad, point);
          expect(u).toBeGreaterThanOrEqual(0);
          expect(u).toBeLessThanOrEqual(1);
          expect(v).toBeGreaterThanOrEqual(0);
          expect(v).toBeLessThanOrEqual(1);
        }
    }
  });

  test("no wall, fence or marshal post stands on the T14 lettering", () => {
    const site = oasisSite(track, null, venue);
    const solid = ["oasis armco", "oasis fence steel", "oasis boards"]
      .concat("oasis distance boards", "oasis broadcast and safety")
      .map(part);
    for (const pad of pads) {
      const frame = letterFrame(site, pad);
      const [length = 1, height = 1] = pad.box;
      const [, , tall = 1] = pad.letters;
      const over = solid.flatMap(({ name, position }) =>
        Array.from({ length: position.length / 3 }, (_, i) => {
          const [x = 0, , z = 0] = position.slice(i * 3, i * 3 + 3);
          const [u, v] = padUv(frame, pad, [x, z]);
          return { name, across: (u - 0.5) * length, up: (v - 0.5) * height };
        }).filter(({ up }) => Math.abs(up) <= tall / 2),
      );
      for (const word of pad.words)
        expect(
          over.filter(
            ({ across }) => Math.abs(across - word.at) <= word.length / 2,
          ),
          word.text,
        ).toEqual([]);
    }
  });

  test("the pit lane's painted strip runs on past the pit wall between the exit lane and the guard rail, reading toward the wall", () => {
    const { wallEnd } = track.pitLane;
    const corners = paint("pit strip", 0, wallEnd - 20, wallEnd + 80);
    corners.sort((a, b) => a.s - b.s);
    const [first, last] = [corners[0], corners.at(-1)];
    expect(first?.s).toBeLessThan(wallEnd - 18);
    expect(last?.s).toBeGreaterThan(wallEnd + 35);
    expect(last?.u).toBeLessThan((first?.u ?? 0) - 1.5);
    for (const { s, lateral } of corners) {
      const where = `strip corner at s ${s.toFixed(0)}`;
      const [, outer] = exitLane(s);
      expect(lateral, where).toBeGreaterThan(outer - 0.1);
      expect(lateral, where).toBeLessThan(frameAt(s).point.wallRight - 0.5);
      const inner = Math.min(
        ...corners
          .filter((other) => Math.abs(other.s - s) < 0.4)
          .map((other) => other.lateral),
      );
      expect(inner, where).toBeLessThan(outer + 0.1);
    }
  });

  test("the red and white wedge at the pit exit closes between the track edge and the exit lane", () => {
    const { wallEnd } = track.pitLane;
    const red = paint("pit lane", 1, wallEnd, wallEnd + 150).filter(
      ({ u }) => u === groundKinds.red,
    );
    for (const { s, lateral } of red) {
      const where = `red corner at s ${s.toFixed(0)}`;
      expect(lateral, where).toBeGreaterThan(frameAt(s).point.width / 2);
      expect(lateral, where).toBeLessThan(exitLane(s)[0]);
    }
    const spread = (from: number) => {
      const across = red
        .filter(({ s }) => s >= from && s < from + 3)
        .map(({ lateral }) => lateral);
      return Math.max(...across) - Math.min(...across);
    };
    expect(spread(wallEnd + 2)).toBeGreaterThan(5);
    expect(spread(wallEnd + 74)).toBeLessThan(1);
    expect(Math.max(...red.map(({ s }) => s))).toBeLessThan(wallEnd + 82);
  });

  test("the run-off ground runs from the road edge to beyond every wall", () => {
    const { near, reach } = groundSpans();
    for (let s = 0; s < track.length; s += 37) {
      const station = frameAt(s).point;
      for (const [side, wall] of [
        ["L", station.wallLeft],
        ["R", station.wallRight],
      ] as const) {
        const key = `${String(Math.floor(s / 2) * 2)}${side}`;
        const where = `s ${String(s)} ${side}`;
        expect(reach.get(key) ?? 0, where).toBeGreaterThan(wall);
        expect(near.get(key) ?? Infinity, where).toBeLessThan(
          (station[side === "L" ? "left" : "right"] ?? station.width / 2) + 0.5,
        );
      }
    }
  });
});
