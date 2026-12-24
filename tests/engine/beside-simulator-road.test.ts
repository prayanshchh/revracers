import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import {
  dustField,
  dustStride,
} from "../../apps/client/src/game/frame-layout.ts";
import { PitStop } from "../../apps/client/src/game/pitstop.ts";
import { layoutOf } from "../support/pit-drive.ts";
import { repoRoot } from "../support/repo.ts";
import {
  type SpeedDreams,
  startCircuit,
  wasm,
} from "../support/speed-dreams.ts";

interface Placed extends SpeedDreams {
  _sdCarPlace: (
    index: number,
    distance: number,
    lateral: number,
    speed: number,
  ) => void;
  _sdCarsDust: (pointer: number, limit: number) => number;
  _sdAiLine: (sample: number, pointer: number) => void;
  _sdWeatherSet: (rain: number, line: number, off: number) => void;
  _sdWeatherInfo: (pointer: number) => void;
}

interface Track {
  length: number;
  width: number;
  centerline: { width: number }[];
  surfaces: { from: number; to: number }[];
}

const lineSample = 2;
const lineReach = 2.7;
const halfAxle = 0.95;
const clear = 0.3;
const [dryLine, elsewhere] = [0.1, 0.8];

async function started(id: string) {
  const track = JSON.parse(
    readFileSync(
      path.join(repoRoot, `content/tracks/${id}/track.json`),
      "utf8",
    ),
  ) as Track;
  const pit = layoutOf(id);
  const m = await startCircuit<Placed>(undefined, id);
  m._sdStep(1000);
  m._sdWeatherSet(0, dryLine, elsewhere);
  const memory = m._malloc(dustStride * 8);
  const values = () =>
    new Float64Array(m.HEAPF64.buffer, memory, dustStride).slice();
  const lineAt = (distance: number) => {
    m._sdAiLine(Math.round(distance / lineSample), memory);
    return values()[0] ?? 0;
  };
  const place = (distance: number, lateral: number) => {
    m._sdCarPlace(0, distance, lateral, 0);
    m._sdStep(1);
    m._sdWeatherInfo(memory);
    const water = values()[3] ?? -1;
    m._sdCarsDust(memory, 1);
    const dust = values();
    const beyond = [0, 1, 2, 3].map(
      (w) => dust[w * dustField.stride + dustField.side],
    );
    return { water, beyond };
  };
  return { track, pit, lineAt, place };
}

function widest({ length, centerline, surfaces }: Track, exit: number) {
  const step = length / centerline.length;
  const plain = centerline
    .map((row, i) => ({ width: row.width, distance: i * step }))
    .filter(
      ({ distance }) =>
        distance > exit + 100 &&
        distance < length - 600 &&
        surfaces.every(
          ({ from, to }) => distance < from - 20 || distance > to + 20,
        ),
    );
  return plain.reduce((a, b) => (b.width > a.width ? b : a));
}

describe.runIf(existsSync(wasm)).each(["hill-country", "neon-boulevard"])(
  "%s beside the simulator road",
  (id) => {
    test("the widest road is wet away from the racing line and raises run-off dust only past its painted edge", async () => {
      const { track, pit, lineAt, place } = await started(id);
      const { width, distance } = widest(track, pit.exit);
      const line = lineAt(distance);
      let beside = 0;
      for (let at = -width / 2; at <= width / 2; at += 0.25) {
        const { water, beyond } = place(distance, at);
        const outer = Math.abs(at) + halfAxle;
        if (outer < width / 2 - clear)
          expect(beyond, `dust at ${String(at)}`).toEqual([0, 0, 0, 0]);
        if (Math.abs(at - line) < lineReach + halfAxle) continue;
        expect(water, `water at ${String(at)}`).toBeCloseTo(elsewhere, 2);
        if (outer > track.width / 2) beside++;
      }
      expect(beside).toBeGreaterThan(3);
    }, 60_000);
  },
);

describe
  .runIf(existsSync(wasm))
  .each(["hill-country", "neon-boulevard", "dune-bay", "pearl-oasis", "monza"])(
  "%s",
  (id) => {
    test("the pit lane has no dry racing line of its own", async () => {
      const { pit, lineAt, place } = await started(id);
      const lane = new PitStop(pit, false);
      const distance = pit.boxDistance;
      const [from, to] = [pit.fastLane - 2, pit.boxLateral];
      const sign = pit.side ?? 1;
      expect(sign * lineAt(distance)).toBeLessThan(from - lineReach - halfAxle);
      for (let at = from; at <= to; at += 0.25)
        expect(
          place(distance, sign * at - lane.shiftAt(distance)).water,
          `water at ${String(at)}`,
        ).toBeCloseTo(elsewhere, 2);
    }, 60_000);
  },
);
