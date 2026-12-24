import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import type { DesertVenue } from "../../apps/client/src/game/desert-layout.ts";
import { noiseTexels } from "../../apps/client/src/game/ground-noise.ts";
import {
  trafficOf,
  type UseField,
  useField,
  useReach,
  useStep,
} from "../../apps/client/src/game/ground-use.ts";
import { kerbSpan } from "../../apps/client/src/game/kerb-tracks.ts";
import { monzaParts } from "../../apps/client/src/game/monza-layout.ts";
import type { StreetTrack } from "../../apps/client/src/game/street-layout.ts";
import {
  type LinePath,
  stations,
} from "../../apps/client/src/game/training-layout.ts";
import { repoRoot } from "../support/repo.ts";

function content(id: string, name: string): unknown {
  return JSON.parse(
    readFileSync(path.join(repoRoot, "content/tracks", id, name), "utf8"),
  );
}

const channel = { stand: 0, wall: 1, road: 2, line: 3 };

function reading(
  { data, left, near, columns }: UseField,
  kind: keyof typeof channel,
  x: number,
  z: number,
) {
  const at =
    Math.round((z - near) / useStep) * columns +
    Math.round((x - left) / useStep);
  const share = (data[at * 4 + channel[kind]] ?? 0) / 255;
  return kind === "stand" || kind === "road"
    ? (share - 0.5) * 2 * useReach
    : share * useReach;
}

describe("ground use", () => {
  const track = content("monza", "track.json") as StreetTrack;
  const line = content("monza", "racing-line.json") as LinePath;
  const venue = content("monza", "venue.json") as DesertVenue;
  const list = stations(track, line);
  const { parts } = monzaParts(track, line, venue);
  const field = useField(trafficOf(parts, list, venue.roads ?? [], line));

  test("the map covers the circuit, not the horizon", () => {
    expect(field.data.length).toBeLessThan(16e6);
    for (const { x, z } of list) {
      expect(x).toBeGreaterThan(field.left + useReach);
      expect(z).toBeGreaterThan(field.near + useReach);
      expect(x).toBeLessThan(field.left + field.columns * useStep - useReach);
      expect(z).toBeLessThan(field.near + field.rows * useStep - useReach);
    }
  });

  test("ground under a stand reads as covered and the road does not", () => {
    const deck = parts.find(({ name }) => name === "stand concrete");
    if (!deck) throw new Error("monza has no stands");
    let covered = 0;
    const count = deck.index.length / 3;
    for (let k = 0; k < count; k++) {
      const corners = [0, 1, 2].map((j) => (deck.index[k * 3 + j] ?? 0) * 3);
      const mean = (axis: number) =>
        corners.reduce((sum, v) => sum + (deck.position[v + axis] ?? 0), 0) / 3;
      if (reading(field, "stand", mean(0), mean(2)) < useStep) covered++;
    }
    expect(covered / count).toBeGreaterThan(0.98);
    for (const { x, z } of list)
      expect(reading(field, "stand", x, z)).toBeGreaterThan(0);
  });

  const lineDistance = (x: number, z: number) =>
    line.x.reduce(
      (nearest, at, i) =>
        Math.min(nearest, Math.hypot(x - at, z - (line.z[i] ?? 0))),
      useReach,
    );

  const kerbSpots = (made: typeof parts): [number, number][] => {
    const kerb = made.find(({ name }) => name === "kerbs");
    if (!kerb) throw new Error("no kerb part");
    return Array.from({ length: kerb.position.length / 3 }, (_, k) => [
      kerb.position[k * 3] ?? 0,
      kerb.position[k * 3 + 2] ?? 0,
    ]);
  };

  test("wear on a kerb that moves is worked out where it lands", () => {
    const from = track.surfaces.find((span) => span.kind === "kerb");
    if (!from) throw new Error("monza has no kerbs");
    const moved: StreetTrack = {
      ...track,
      surfaces: track.surfaces.map((span) =>
        span === from
          ? { ...span, from: span.from + 40, to: span.to + 40 }
          : span,
      ),
    };
    const built = monzaParts(moved, line, venue).parts;
    const again = useField(trafficOf(built, list, venue.roads ?? [], line));
    expect(Buffer.compare(again.data, field.data)).toBe(0);
    const spans = (made: typeof parts) =>
      made.flatMap(({ name, kerb }) => (name === "kerbs" ? [kerb] : []));
    expect(kerbSpan(spans(built)[0]).from).toBeCloseTo(
      kerbSpan(spans(parts)[0]).from + 40,
      0,
    );
    expect(kerbSpan(spans(built)[1])).toEqual(kerbSpan(spans(parts)[1]));
    const before = new Set(kerbSpots(parts).map(String));
    const landed = kerbSpots(built).filter((at) => !before.has(String(at)));
    for (const [x, z] of landed)
      expect(
        Math.abs(reading(again, "line", x, z) - lineDistance(x, z)),
      ).toBeLessThan(useStep);
    expect(landed.length).toBeGreaterThan(50);
  });

  test("kerb wear follows the racing line", () => {
    for (let i = 0; i < line.x.length; i += 7)
      expect(
        reading(field, "line", line.x[i] ?? 0, line.z[i] ?? 0),
      ).toBeLessThan(useStep);
  });
});

test("the ground noise repeats without a seam", () => {
  const texels = noiseTexels();
  const size = Math.sqrt(texels.length / 4);
  const at = (x: number, y: number, c: number) =>
    texels[((y % size) * size + (x % size)) * 4 + c] ?? 0;
  const step = (x: number, c: number) => {
    let sum = 0;
    for (let y = 0; y < size; y++)
      sum += Math.abs(at(x, y, c) - at(x + 1, y, c));
    return sum / size;
  };
  for (let c = 0; c < 4; c++) {
    const inside = Array.from({ length: size - 1 }, (_, x) => step(x, c));
    expect(step(size - 1, c)).toBeLessThanOrEqual(Math.max(...inside) * 1.1);
  }
});
