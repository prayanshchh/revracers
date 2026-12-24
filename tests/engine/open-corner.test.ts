import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import { openCorner, type Point, readTrack } from "../support/open-corner.ts";
import { repoRoot } from "../support/repo.ts";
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

async function opened(id: string) {
  const m = await startCircuit<CornerEngine>(undefined, id);
  m._sdStep(1000);
  const corner = openCorner(readTrack(id));
  const frame = JSON.parse(
    readFileSync(
      path.join(repoRoot, `content/tracks/${id}/sd-frame.json`),
      "utf8",
    ),
  ) as { origin: [number, number, number]; heading: number };
  const memory = m._malloc(64 * 8);
  m._sdTrackLocal2Global(0, 0, memory);
  const start = new Float32Array(m.HEAPF32.buffer, memory, 2).slice();
  const [c, s] = [Math.cos(frame.heading), Math.sin(frame.heading)];
  const physical = ([px, pz]: Point): Point => {
    const [x, y] = [px - frame.origin[0], frame.origin[2] - pz];
    return [(start[0] ?? 0) + c * x + s * y, (start[1] ?? 0) - s * x + c * y];
  };
  const drawn = (px: number, py: number): Point => {
    const [x, y] = [px - (start[0] ?? 0), py - (start[1] ?? 0)];
    return [frame.origin[0] + c * x - s * y, frame.origin[2] - s * x - c * y];
  };
  const values = (pointer: number, count: number) =>
    new Float64Array(m.HEAPF64.buffer, pointer, count);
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
  const rightWall = (p: Point) => {
    m._sdTrackBarrier(...physical(p), memory);
    const v = values(memory, 8);
    return (v[7] ?? -1) < 0 ? Infinity : (v[4] ?? 0);
  };
  const height = (p: Point) => m._sdGroundHeight(...physical(p));
  return { m, corner, car, damage, rightWall, height };
}

const corners = [
  { id: "monza", cut: { distance: 893, lateral: -9 }, turn: 900 },
  { id: "pearl-oasis", cut: { distance: 4896, lateral: -11 }, turn: 4900 },
];

describe.runIf(existsSync(wasm)).each(corners)(
  "the opened corner at $id",
  ({ id, cut, turn }) => {
    test("is driven on the drawn ground, with no wall before the real barrier", async () => {
      const { corner, rightWall, height } = await opened(id);
      const points = corner
        .grid(0.7)
        .filter((p) => corner.ground(p).past > pastKerb);
      expect(points.length).toBeGreaterThan(1500);
      for (const p of points) {
        const where = p.map((v) => v.toFixed(1)).join(", ");
        const step = Math.abs(height(p) - corner.ground(p).height);
        expect(step, `ground at ${where}`).toBeLessThan(0.05);
        if (corner.toWall(p) > 1)
          expect(rightWall(p), `wall at ${where}`).toBeGreaterThan(0.5);
      }
    }, 60_000);

    test("lets a car cut straight across unharmed, and calls it off the track", async () => {
      const { m, car, damage } = await opened(id);
      m._sdCarPlace(0, cut.distance, cut.lateral, 20);
      let farthest = 0;
      for (let t = 0; t < 1300; t++) {
        m._sdInputAnalog(1, 0, 0.2, 0);
        m._sdStep(1);
        farthest = Math.max(farthest, car().distance - cut.distance);
      }
      expect(damage()).toBe(0);
      expect(farthest).toBeGreaterThan(45);
      expect(car().speed).toBeGreaterThan(10);
      expect(stewardCar(m, 0).offTracks).toBeGreaterThan(0);
    }, 60_000);

    test("stops a car at the real barrier", async () => {
      const { m, corner, car, damage } = await opened(id);
      m._sdCarPlace(0, turn, -12, 8);
      let nearest = Infinity;
      for (let t = 0; t < 4000 && damage() === 0; t++) {
        m._sdInputAnalog(1, -1, 0.35, 0);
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
