import { execFileSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { repoRoot } from "../support/repo.ts";
import { startCircuit, wasm } from "../support/speed-dreams.ts";
import { stewardCar, type Stewarded } from "../support/stewards.ts";

interface EdgeEngine extends Stewarded {
  _sdCarPlace: (
    index: number,
    distance: number,
    lateral: number,
    speed: number,
  ) => void;
  _sdCarsGravel: (pointer: number, limit: number) => number;
  _sdWeatherSet: (rain: number, line: number, off: number) => void;
  _sdWeatherInfo: (pointer: number) => void;
}

interface Line {
  x: number[];
  z: number[];
}

interface Row {
  x: number;
  z: number;
  width: number;
  wallLeft: number;
  wallRight: number;
  left?: number;
  right?: number;
}

interface Variant {
  length: number;
  centerline: Row[];
  surfaces: { from: number; to: number }[];
  gravel: [number, number, number][];
  sealed: [number, number, number][];
}

const folder = "content/tracks/hill-country";
const files = [
  "track.json",
  "circuit-map.json",
  "racing-line.json",
  "ai-line.json",
];
const [first, last] = [3230, 3370];
const narrow = 3;
const wide = 12;
const kerb = 1;
const middle = 3300;
const paintedFrom = middle + 6;
const paintedTo = middle + 50;
const painted = 8;
const halfAxle = 0.8;
const clear = 0.25;
const oldEdge = 7;
const extra = 9.5;
const speedIndex = 45;
const [asphalt, kerbs, grass] = [0, 1, 2];
const root = mkdtempSync(path.join(tmpdir(), "road-edge-"));

function shaped(distance: number, from: number, to: number): number {
  const reach = Math.min(distance - first, last - distance) / 30;
  return from + (to - from) * Math.min(1, Math.max(0, reach));
}

function writeLine(directory: string, { length, centerline }: Variant) {
  const file = path.join(directory, "ai-line.json");
  const line = JSON.parse(readFileSync(file, "utf8")) as Line;
  centerline.forEach((row, i) => {
    const d = (i * length) / centerline.length;
    const [before, after] = [centerline[i - 1], centerline[i + 1]];
    if (d < first || d > last || !before || !after) return;
    const [dx, dz] = [after.x - before.x, after.z - before.z];
    const right = shaped(d, 0, extra) / Math.hypot(dx, dz);
    line.x[i] = row.x - dz * right;
    line.z[i] = row.z + dx * right;
  });
  writeFileSync(file, JSON.stringify(line));
}

function writeVariant() {
  const directory = path.join(root, folder);
  mkdirSync(directory, { recursive: true });
  mkdirSync(path.join(root, "apps/client/wasm"), { recursive: true });
  for (const file of files)
    cpSync(path.join(repoRoot, folder, file), path.join(directory, file));
  const file = path.join(directory, "track.json");
  const track = JSON.parse(readFileSync(file, "utf8")) as Variant;
  const within = (d: number) => d >= first && d <= last;
  track.centerline.forEach((row, i) => {
    const d = (i * track.length) / track.centerline.length;
    if (!within(d)) return;
    row.left = shaped(d, row.width / 2, narrow);
    row.right = shaped(d, row.width / 2, wide);
    row.wallLeft = row.wallRight = 30;
  });
  track.surfaces = track.surfaces.filter(
    ({ from, to }) => to < first || from > last,
  );
  for (const side of ["left", "right"])
    track.surfaces.push({
      kind: "kerb",
      side,
      from: middle - 40,
      to: middle + 40,
      width: kerb,
    } as Variant["surfaces"][number]);
  track.gravel = track.gravel.filter(([d]) => !within(d));
  track.sealed = track.sealed.filter(([d]) => !within(d));
  for (let d = paintedFrom - 0.5; d < paintedTo; d++)
    track.sealed.push([d, -wide - painted, -wide]);
  writeFileSync(file, JSON.stringify(track));
  writeLine(directory, track);
  execFileSync("node", ["tools/sd-track.mjs", directory], { cwd: repoRoot });
  const target = path.join(root, "apps/client/wasm/hill-country-ai.txt");
  const script = `import { writeTrackData } from "./tools/ai/track-data.mjs"; writeTrackData(${JSON.stringify(root)}, "hill-country", ${JSON.stringify(target)});`;
  execFileSync("node", ["--input-type=module", "-e", script], {
    cwd: repoRoot,
  });
}

async function started(files = root) {
  const m = await startCircuit<EdgeEngine>(undefined, "hill-country", files);
  m._sdStep(1000);
  const memory = m._malloc(64 * 8);
  const values = (count: number) =>
    new Float64Array(m.HEAPF64.buffer, memory, count);
  const wheels = () => {
    m._sdCarsGravel(memory, 1);
    const all = [...values(8)];
    return [0, 1, 2, 3].map((i) => all[i * 2] ?? -1);
  };
  const height = (lateral: number) => {
    m._sdTrackLocal2Global(middle, lateral, memory);
    return new Float32Array(m.HEAPF32.buffer, memory, 3)[2] ?? 0;
  };
  const water = () => {
    m._sdWeatherInfo(memory);
    return values(4)[3] ?? -1;
  };
  const speed = () =>
    new Float64Array(m.HEAPF64.buffer, m._sdFrame(), 88)[speedIndex] ?? 0;
  const place = (lateral: number, pace: number, distance = middle) => {
    m._sdCarPlace(0, distance, lateral, pace);
    m._sdStep(4);
  };
  const coasted = (lateral: number, from = middle - 25) => {
    place(lateral, 40, from);
    m._sdInputAnalog(1, 0, 0, 0);
    m._sdStep(500);
    return 40 - speed();
  };
  return { m, wheels, height, water, place, coasted };
}

function groundAt(lateral: number): number | null {
  const edge = lateral > 0 ? narrow : wide;
  const beyond = Math.abs(lateral) - edge;
  if ([0, kerb].some((at) => Math.abs(beyond - at) < clear)) return null;
  if (beyond < 0) return asphalt;
  return beyond < kerb ? kerbs : grass;
}

describe.runIf(existsSync(wasm))(
  "a road with its own left and right edge",
  () => {
    beforeAll(writeVariant, 60_000);
    afterAll(() => {
      rmSync(root, { recursive: true, force: true });
    });

    test("is asphalt up to each white line, then kerb, then grass, wherever the 14 m physics road ends", async () => {
      const { wheels, place } = await started();
      const seen = new Set<number>();
      for (let lateral = -15; lateral <= 9; lateral += 0.25) {
        const left = groundAt(lateral + halfAxle);
        const right = groundAt(lateral - halfAxle);
        if (left === null || right === null) continue;
        place(lateral, 0);
        expect(wheels(), `car at ${String(lateral)}`).toEqual([
          right,
          left,
          right,
          left,
        ]);
        seen.add(left).add(right);
      }
      expect(seen).toEqual(new Set([asphalt, kerbs, grass]));
    }, 60_000);

    test("rises only at its kerbs and has no step at the edge of the physics road", async () => {
      const { height } = await started();
      const flat = (height(1) - height(-1)) / 2;
      const rise = (lateral: number) =>
        height(lateral) - height(0) - flat * lateral;
      const kerbTop = (sign: number, edge: number) =>
        Math.max(
          ...Array.from({ length: 9 }, (_, k) =>
            rise(sign * (edge + 0.5 + k * 0.05)),
          ),
        );
      for (let lateral = -wide; lateral <= narrow; lateral += 0.1)
        expect(
          Math.abs(rise(lateral)),
          `road at ${lateral.toFixed(1)}`,
        ).toBeLessThan(0.002);
      for (const lateral of [narrow + kerb + 0.2, oldEdge, oldEdge + 0.2])
        expect(
          Math.abs(rise(lateral)),
          `grass at ${lateral.toFixed(1)}`,
        ).toBeLessThan(0.002);
      expect(kerbTop(1, narrow)).toBeGreaterThan(0.008);
      expect(kerbTop(-1, wide)).toBeGreaterThan(0.008);
    }, 60_000);

    test("rolls as freely on the extra road as on the middle, and on the grass inside as on any other grass", async () => {
      const { coasted } = await started();
      coasted(0);
      const road = coasted(0);
      const verge = coasted(oldEdge + 3);
      expect(verge).toBeGreaterThan(1.05 * road);
      expect(Math.abs(coasted(-extra) - road)).toBeLessThan(0.01 * road);
      expect(Math.abs(coasted(5.5) - verge)).toBeLessThan(0.02 * road);
    }, 60_000);

    test("rolls as freely on the painted ground behind its kerb, and slower where the paint ends", async () => {
      const { coasted } = await started();
      const beyond = (metres: number) => coasted(-wide - metres, paintedFrom);
      beyond(-3);
      const road = beyond(-3);
      for (const metres of [2.5, painted - 1.5])
        expect(Math.abs(beyond(metres) - road)).toBeLessThan(0.01 * road);
      expect(beyond(painted + 2)).toBeGreaterThan(1.05 * road);
    }, 60_000);

    test("dries where the racing line runs, also beyond the physics road", async () => {
      const { m, water, place } = await started();
      m._sdWeatherSet(0, 0.1, 0.8);
      place(-extra, 0);
      expect(water()).toBeCloseTo(0.1, 2);
      place(0, 0);
      expect(water()).toBeCloseTo(0.8, 2);
    }, 60_000);

    test("is what the stewards go by", async () => {
      const count = async (lateral: number) => {
        const { m, place } = await started();
        for (let k = 0; k < 40; k++) {
          place(lateral, 30, middle - 30 + k);
          m._sdStep(20);
        }
        return stewardCar(m, 0).offTracks;
      };
      expect(await count(-10)).toBe(0);
      expect(await count(6)).toBeGreaterThan(0);
    }, 60_000);
  },
);

describe.runIf(existsSync(wasm))("the painted field outside Turn 12", () => {
  test("rolls like the road as far out as the red stripe, and slower on the ground behind it", async () => {
    const { coasted } = await started(repoRoot);
    const from = 3785;
    coasted(0, from);
    const road = coasted(0, from);
    for (const lateral of [-14, -20, -26])
      expect(Math.abs(coasted(lateral, from) - road)).toBeLessThan(0.02 * road);
    expect(coasted(-32, from)).toBeGreaterThan(1.1 * road);
  }, 60_000);
});
