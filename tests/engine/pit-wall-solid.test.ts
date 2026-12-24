import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import {
  type PitTrack,
  teamBoxes,
} from "../../apps/client/src/game/pit-layout.ts";
import { PitStop, steerCommand } from "../../apps/client/src/game/pitstop.ts";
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
}

const laneSpeed = 80 / 3.6;
const nose = 2.7;
const tail = 1.6;
const halfWidth = 0.95;
const squash = 0.25;
const steps = 1500;

async function pushIntoStand(track: string, from: number, lookahead: number) {
  const file = path.join(repoRoot, `content/tracks/${track}/track.json`);
  const data = JSON.parse(readFileSync(file, "utf8")) as PitTrack;
  const { pitWall, pitWallDeck = 0 } = data.pitLane;
  const pit = layoutOf(track);
  const sign = pit.side ?? 1;
  const lane = new PitStop(pit, false);
  const m = await startCircuit<Placed>(undefined, track);
  m._sdStep(1000);
  m._sdInputSteerDirect(1);
  const out = m._malloc(12);
  const point = (d: number, lateral: number) => {
    m._sdTrackLocal2Global(d, sign * lateral - lane.shiftAt(d), out);
    const [x = 0, y = 0] = new Float32Array(m.HEAPF32.buffer, out, 2);
    return [x, y] as const;
  };
  const stand = teamBoxes(data)[5]?.s ?? 0;
  const start = stand - 24;
  m._sdCarPlace(0, start, sign * from - lane.shiftAt(start), laneSpeed);
  m._sdStep(1);
  let deepest = Infinity;
  let touched = false;
  for (let step = 0; step < steps; step++) {
    const f = new Float64Array(m.HEAPF64.buffer, m._sdFrame(), 88);
    const at = (k: number) => f[k] ?? 0;
    const [x, y] = [at(13), at(14)];
    const heading = Math.atan2(at(2), at(1));
    const [ox, oy] = point(at(53), 0);
    const [ux, uy] = point(at(53), 1);
    for (const along of [nose, -tail])
      for (const across of [halfWidth, -halfWidth]) {
        const cx = x + along * Math.cos(heading) - across * Math.sin(heading);
        const cy = y + along * Math.sin(heading) + across * Math.cos(heading);
        const lateral = (cx - ox) * (ux - ox) + (cy - oy) * (uy - oy);
        deepest = Math.min(deepest, lateral);
      }
    touched ||= deepest < pitWall + pitWallDeck + 0.1;
    const command = steerCommand(
      { x, y, heading, speed: Math.abs(at(45)) },
      [...point(at(53) + lookahead, pitWall)],
      laneSpeed,
    );
    m._sdInputAnalog(1, command.steer, command.throttle, command.brake);
    m._sdStep(1);
  }
  return { touched, inside: pitWall + pitWallDeck - deepest };
}

describe
  .runIf(existsSync(wasm))
  .each(["hill-country", "neon-boulevard", "dune-bay", "pearl-oasis", "monza"])(
  "%s pit wall",
  (track) => {
    const { fastLane, boxLateral } = layoutOf(track);

    test.each([
      { way: "along the lane", from: fastLane, lookahead: 30 },
      { way: "at an angle", from: boxLateral, lookahead: 8 },
    ])(
      "a car steered into a stand $way at 80 km/h is stopped at its drawn edge",
      async ({ from, lookahead }) => {
        const { touched, inside } = await pushIntoStand(track, from, lookahead);
        expect(touched).toBe(true);
        expect(inside).toBeLessThan(squash);
      },
      120_000,
    );
  },
);
