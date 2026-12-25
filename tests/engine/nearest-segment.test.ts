import { existsSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { seeded } from "../../apps/client/src/game/random.ts";
import {
  type SpeedDreams,
  startCircuit,
  wasm,
} from "../support/speed-dreams.ts";

interface Segments extends SpeedDreams {
  _sdSegmentMiddles: (out: number) => number;
  _sdSegmentAt: (x: number, y: number) => number;
}

type Point = [number, number];

const room = 20_000;
const anywhere = 20_000;
const outside = 500;

function middlesOf(m: Segments): Point[] {
  const out = m._malloc(room * 16);
  const count = m._sdSegmentMiddles(out);
  const values = new Float64Array(m.HEAPF64.buffer, out, count * 2);
  return Array.from({ length: count }, (_, i) => [
    values[i * 2] ?? 0,
    values[i * 2 + 1] ?? 0,
  ]);
}

function fullScan(middles: Point[], [x, y]: Point): number {
  let best = 0;
  let bestGap = Infinity;
  middles.forEach(([mx, my], i) => {
    const gap = Math.hypot(mx - x, my - y);
    if (gap >= bestGap) return;
    bestGap = gap;
    best = i;
  });
  return best;
}

function halfwayPoints(middles: Point[]): Point[] {
  return middles.map(([x, y], i) => {
    const [nx, ny] = middles[(i + 1) % middles.length] ?? [x, y];
    return [(x + nx) / 2, (y + ny) / 2];
  });
}

function randomPoints(middles: Point[], random: () => number): Point[] {
  const across = (axis: 0 | 1) => {
    const values = middles.map((middle) => middle[axis]);
    const from = Math.min(...values) - outside;
    const size = Math.max(...values) + outside - from;
    return () => from + random() * size;
  };
  const x = across(0);
  const y = across(1);
  return Array.from({ length: anywhere }, () => [x(), y()]);
}

describe.runIf(existsSync(wasm))("the nearest piece of track", () => {
  test.each([
    "hill-country",
    "neon-boulevard",
    "dune-bay",
    "pearl-oasis",
    "monza",
    "training-ground",
  ])(
    "is the one a full scan of %s finds, on ties and far outside too",
    async (track) => {
      const m = await startCircuit<Segments>(undefined, track);
      const middles = middlesOf(m);
      const points = [
        ...halfwayPoints(middles),
        ...randomPoints(middles, seeded(7)),
      ];
      const wrong = points.filter(
        ([x, y]) => m._sdSegmentAt(x, y) !== fullScan(middles, [x, y]),
      );
      expect(middles.length).toBeGreaterThan(100);
      expect(wrong).toEqual([]);
    },
    60_000,
  );
});
