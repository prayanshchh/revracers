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

  test("the pit-exit band fills the gap from the pit wall end, reading toward the pit wall", () => {
    const strip = part("pit exit band");
    const site = oasisSite(track, null, venue);
    const pit = track.pitLane.side === "right" ? -1 : 1;
    const uv = strip.uvs[0];
    if (!uv) throw new Error("band has no texture coordinates");
    const along = Array.from({ length: strip.position.length / 3 }, (_, i) => {
      const { s, lateral } = lateralOf(
        strip.position[i * 3] ?? 0,
        strip.position[i * 3 + 2] ?? 0,
      );
      const lane = site.edges(s)?.[0] ?? 0;
      return { s, lateral, half: site.at(s).half, lane, u: uv[i * 2] ?? 0 };
    });
    for (const { s, lateral, half, lane } of along) {
      const where = `band corner at s ${s.toFixed(0)} lateral ${lateral.toFixed(2)}`;
      expect(Math.sign(lateral), where).toBe(pit);
      expect(Math.abs(lateral), where).toBeGreaterThan(half - 0.6);
      expect(Math.abs(lateral), where).toBeLessThan(Math.max(half, lane) + 0.6);
    }
    const first = Math.min(...along.map((corner) => corner.s));
    expect(Math.abs(first - track.pitLane.wallEnd)).toBeLessThan(3);
    along.sort((a, b) => a.s - b.s);
    const [start, end] = [along[0], along.at(-1)];
    expect((end?.u ?? 0) - (start?.u ?? 0)).toBeLessThan(-1);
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
          station.width / 2 + 0.5,
        );
      }
    }
  });
});
