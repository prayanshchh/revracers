import { existsSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { drawnWorld } from "../support/drawn-world.ts";
import { openCorner, type Point, readTrack } from "../support/open-corner.ts";
import { startCircuit, wasm } from "../support/speed-dreams.ts";
import { stewardCar, type Stewarded } from "../support/stewards.ts";

interface CornerEngine extends Stewarded {
  _sdCarPlace: (
    index: number,
    distance: number,
    lateral: number,
    speed: number,
  ) => void;
  _sdCarsDamage: (pointer: number) => number;
  _sdGroundHeight: (x: number, y: number) => number;
  _sdTrackBarrier: (x: number, y: number, pointer: number) => void;
}

const place = 13;
const speedIndex = 45;
const distanceIndex = 53;
const carReach = 0.8;
const noseReach = 4;
const pastKerb = 1.9;

async function opened(id: string, index: number) {
  const m = await startCircuit<CornerEngine>(undefined, id);
  m._sdStep(1000);
  const track = readTrack(id);
  const corner = openCorner(track, index);
  const { memory, physical, drawn, values } = drawnWorld(m, id);
  const car = () => {
    const f = values(m._sdFrame(), 88);
    return {
      at: drawn(f[place] ?? 0, f[place + 1] ?? 0),
      distance: f[distanceIndex] ?? 0,
      speed: f[speedIndex] ?? 0,
    };
  };
  const damage = () =>
    values(memory, m._sdCarsDamage(memory)).reduce((sum, v) => sum + v, 0);
  const wallBeside = (p: Point) => {
    m._sdTrackBarrier(...physical(p), memory);
    const v = values(memory, 8);
    const from = corner.sign > 0 ? 0 : 4;
    return (v[from + 3] ?? -1) < 0 ? Infinity : (v[from] ?? 0);
  };
  const level = (p: Point) => m._sdGroundHeight(...physical(p));
  const { x, y, z } = track.centerline[0] ?? { x: 0, y: 0, z: 0 };
  const lift = level([x, z]) - y;
  const height = (p: Point) => level(p) - lift;
  return { m, corner, car, damage, wallBeside, height };
}

const corners = [
  {
    id: "monza",
    index: 0,
    points: 1500,
    cut: { distance: 893, lateral: -9, gain: 45, for: 1300 },
    turn: { distance: 900, lateral: 12 },
  },
  {
    id: "pearl-oasis",
    index: 0,
    points: 1000,
    turn: { distance: 1500, lateral: 12 },
  },
  {
    id: "pearl-oasis",
    index: 1,
    points: 1000,
    cut: { distance: 4896, lateral: -11, gain: 45, for: 1300 },
    turn: { distance: 4900, lateral: 12 },
  },
  {
    id: "pearl-oasis",
    index: 2,
    points: 1000,
    cut: { distance: 2700, lateral: 12, gain: 45, for: 1300 },
    turn: { distance: 2716, lateral: 12 },
  },
  {
    id: "pearl-oasis",
    index: 3,
    points: 1000,
    cut: { distance: 700, lateral: -13, gain: 45, for: 1300 },
    turn: { distance: 636, lateral: 12 },
  },
  {
    id: "neon-boulevard",
    index: 0,
    points: 1500,
    cut: { distance: 2072, lateral: -8, gain: 45, for: 1150 },
    turn: { distance: 2070, lateral: 10 },
  },
  {
    id: "neon-boulevard",
    index: 1,
    points: 250,
    cut: { distance: 5216, lateral: 9, gain: 25, for: 700 },
    turn: { distance: 5220, lateral: 9 },
  },
  {
    id: "hill-country",
    index: 1,
    points: 1500,
    cut: { distance: 612, lateral: 9, gain: 35, for: 1300 },
    turn: { distance: 660, lateral: 12, steer: 0.5 },
  },
];

describe.runIf(existsSync(wasm)).each(corners)(
  "the opened corner $index at $id",
  ({ id, index, points: least, cut, turn }) => {
    test("is driven on the drawn ground, with no wall before the real barrier", async () => {
      const { corner, wallBeside, height } = await opened(id, index);
      const points = corner
        .grid(0.7)
        .filter((p) => corner.ground(p).past > pastKerb);
      expect(points.length).toBeGreaterThan(least);
      for (const p of points) {
        const where = p.map((v) => v.toFixed(1)).join(", ");
        const step = Math.abs(height(p) - corner.ground(p).height);
        expect(step, `ground at ${where}`).toBeLessThan(0.05);
        if (corner.toWall(p) > 1)
          expect(wallBeside(p), `wall at ${where}`).toBeGreaterThan(0.5);
      }
    }, 60_000);

    test.runIf(cut)(
      "lets a car cut straight across unharmed, and calls it off the track",
      async () => {
        if (!cut) return;
        const { m, car, damage } = await opened(id, index);
        m._sdCarPlace(0, cut.distance, cut.lateral, 20);
        let farthest = 0;
        for (let t = 0; t < cut.for; t++) {
          m._sdInputAnalog(1, 0, 0.2, 0);
          m._sdStep(1);
          farthest = Math.max(farthest, car().distance - cut.distance);
        }
        expect(damage()).toBe(0);
        expect(farthest).toBeGreaterThan(cut.gain);
        expect(car().speed).toBeGreaterThan(10);
        expect(stewardCar(m, 0).offTracks).toBeGreaterThan(0);
      },
      60_000,
    );

    test("stops a car at the real barrier", async () => {
      const { m, corner, car, damage } = await opened(id, index);
      m._sdCarPlace(0, turn.distance, corner.sign * turn.lateral, 8);
      let nearest = Infinity;
      for (let t = 0; t < 12_000 && damage() === 0; t++) {
        m._sdInputAnalog(1, corner.sign * (turn.steer ?? 1), 0.35, 0);
        m._sdStep(1);
        nearest = Math.min(nearest, corner.toWall(car().at));
      }
      expect(damage()).toBeGreaterThan(0);
      expect(corner.inside(car().at)).toBe(true);
      expect(nearest).toBeGreaterThan(carReach);
      expect(nearest).toBeLessThan(noseReach);
    }, 60_000);
  },
);
