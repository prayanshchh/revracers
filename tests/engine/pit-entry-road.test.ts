import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import {
  type LanePaintData,
  traced,
} from "../../apps/client/src/game/pit-lane-paint.ts";
import { aiPitPhase } from "../../apps/client/src/game/frame-layout.ts";
import { PitStop, steerCommand } from "../../apps/client/src/game/pitstop.ts";
import { besides } from "../../apps/client/src/game/entry-road-site.ts";
import { offence } from "../../apps/client/src/game/stewards.ts";
import { planWeekend } from "../../apps/client/src/game/weekend.ts";
import { drawnWorld } from "../support/drawn-world.ts";
import {
  drawnGround,
  type EntryWall,
  openGround,
  site,
  toWall,
  wallDepth,
} from "../support/hill-entry.ts";
import type { Point } from "../support/open-corner.ts";
import { layoutOf } from "../support/pit-drive.ts";
import {
  carPoses,
  pitPhasesOf,
  sessionKind,
  startField,
  subset,
  type Weekend,
  withStints,
} from "../support/race-weekend.ts";
import type { RaceSystems } from "../support/race-systems.ts";
import { repoRoot } from "../support/repo.ts";
import { startCircuit, wasm } from "../support/speed-dreams.ts";
import { type Stewarded, stewardMessages } from "../support/stewards.ts";

const track = "neon-boulevard";
const cars = 2;
const calls = 9000;
const carHalf = 1;
const stints = [
  { compound: 1, from: 0 },
  { compound: 2, from: 0.2 },
];

test.runIf(existsSync(wasm))(
  "AI cars follow the painted entry road into the Las Vegas pit lane",
  async () => {
    const { pitLane } = JSON.parse(
      readFileSync(
        path.join(repoRoot, `content/tracks/${track}/track.json`),
        "utf8",
      ),
    ) as { pitLane: LanePaintData & { wallStart: number } };
    const [inner = []] = pitLane.lines ?? [];
    const lane = new PitStop(layoutOf(track), false);
    const plan = subset(planWeekend("corvus", 0, null), cars);
    const race = withStints(
      plan,
      plan.entrants.map(() => stints),
    );
    const m = await startField({
      plan: race,
      track,
      seed: 3,
      laps: 5,
      kind: sessionKind.race,
    });
    const stopped = new Set<number>();
    const gaps: number[] = [];
    for (let call = 0; call < calls && stopped.size < cars; call++) {
      m._sdStep(20);
      const poses = carPoses(m, cars);
      pitPhasesOf(m, cars).forEach((phase, car) => {
        if (phase === aiPitPhase.stopped) stopped.add(car);
        const pose = poses[car];
        if (!pose || phase !== aiPitPhase.lane) return;
        const { distance, toMiddle } = pose;
        if (distance < pitLane.wallStart || distance > pitLane.garageStart)
          return;
        const lateral = toMiddle + lane.shiftAt(distance);
        gaps.push(lateral - traced(inner, distance));
      });
    }
    expect(stopped.size).toBe(cars);
    expect(Math.min(...gaps)).toBeGreaterThan(-carHalf);
  },
  240_000,
);

interface EntryEngine extends Stewarded {
  _sdCarPlace: (
    index: number,
    distance: number,
    lateral: number,
    speed: number,
  ) => void;
  _sdCarDamageSet: (part: number, value: number) => void;
  _sdGroundHeight: (x: number, y: number) => number;
  _sdTrackBarrier: (x: number, y: number, pointer: number) => void;
}

const austin = "hill-country";
const laneSpeed = 80 / 3.6;
const noseAhead = 2.7;
const tailBehind = 1.6;
const damageParts = 8;
const squash = 0.15;
const shift = new PitStop(layoutOf(austin), false);

async function entryWorld() {
  const m = await startCircuit<EntryEngine>(undefined, austin);
  m._sdStep(1000);
  m._sdInputSteerDirect(1);
  const { memory, physical, drawn, values } = drawnWorld(m, austin);
  const car = () => {
    const f = values(m._sdFrame(), 88);
    const [x, y] = [f[13] ?? 0, f[14] ?? 0];
    const heading = Math.atan2(f[2] ?? 0, f[1] ?? 1);
    const [cos, sin] = [Math.cos(heading), Math.sin(heading)];
    return {
      x,
      y,
      heading,
      speed: Math.abs(f[45] ?? 0),
      distance: f[53] ?? 0,
      corners: [noseAhead, -tailBehind].flatMap((ahead) =>
        [carHalf, -carHalf].map((left) =>
          drawn(x + ahead * cos - left * sin, y + ahead * sin + left * cos),
        ),
      ),
    };
  };
  const steerTo = (aim: Point, steps: number, each: () => void) => {
    for (let step = 0; step < steps; step++) {
      const command = steerCommand(car(), physical(aim), laneSpeed);
      m._sdInputAnalog(1, command.steer, command.throttle, command.brake);
      m._sdStep(1);
      each();
    }
  };
  const placeAt = (s: number, lateral: number) => {
    for (let part = 0; part < damageParts; part++) m._sdCarDamageSet(part, 0);
    m._sdCarPlace(0, s, lateral - shift.shiftAt(s), laneSpeed);
    m._sdStep(1);
  };
  const barrier = (p: Point) => {
    m._sdTrackBarrier(...physical(p), memory);
    const v = values(memory, 8);
    return Math.min(
      (v[3] ?? -1) < 0 ? Infinity : (v[0] ?? 0),
      (v[7] ?? -1) < 0 ? Infinity : (v[4] ?? 0),
    );
  };
  const height = (p: Point) => m._sdGroundHeight(...physical(p));
  const trackPoint = (s: number, lateral: number): Point => {
    m._sdTrackLocal2Global(s, lateral, memory);
    const [x = 0, y = 0] = new Float32Array(m.HEAPF32.buffer, memory, 2);
    return [x, y];
  };
  return { m, car, steerTo, placeAt, barrier, height, trackPoint };
}

const onRoad = (run: number, offset: number): [number, number] => {
  const row = site.rowAt(run, "run");
  return [row.s, row.lateral + offset];
};
const pastRoad = (run: number, offset: number): Point =>
  besides(site.rowAt(run, "run"), offset);
const [noseX = 0, noseZ = 0] = site.road.nose;

interface Ram {
  from: [number, number];
  at: Point;
}

const rams: Record<EntryWall, Ram[]> = {
  outer: [2, 30, 70, 110, 140].map((run) => ({
    from: onRoad(run, 0),
    at: pastRoad(run + 18, 9),
  })),
  lane: [62, 90, 130, 160].map((run) => ({
    from: onRoad(run, 1),
    at: pastRoad(run + 18, -7),
  })),
  nose: [18, 28, 34].map((run) => ({
    from: onRoad(run, -1),
    at: [noseX, noseZ],
  })),
  track: [5366, 5376, 5390].map((s) => ({
    from: [s, 2],
    at: besides(site.station(s + 20), 14),
  })),
};

describe.runIf(existsSync(wasm))("Austin's pit entry road", () => {
  test("is driven on the ground that is drawn, with no wall that is not drawn", async () => {
    const { barrier, height } = await entryWorld();
    const points = openGround();
    const { x, z, y } = site.station(5200);
    const sea = height([x, z]) - y;
    expect(points.length).toBeGreaterThan(2000);
    drawnGround(points).forEach((level, i) => {
      const p = points[i] ?? [0, 0];
      const where = p.map((v) => v.toFixed(1)).join(", ");
      const step = Math.abs(level + sea - height(p));
      expect(step, `ground at ${where}`).toBeLessThan(0.04);
      expect(barrier(p), `wall at ${where}`).toBeGreaterThan(
        Math.min(2, toWall(p)) - 0.4,
      );
    });
  }, 120_000);

  test("leaves every place on the track beside it where it was", async () => {
    const { trackPoint } = await entryWorld();
    const { from, to } = site.corner;
    for (const { s, half } of site.list) {
      if (s < from || s > to) continue;
      const [x, y] = trackPoint(s, 0);
      const [leftX, leftY] = trackPoint(s, 1);
      for (let l = 1; l < half - 0.3; l += 0.5) {
        const [atX, atY] = trackPoint(s, l);
        const [ownX, ownY] = [x + (leftX - x) * l, y + (leftY - y) * l];
        const where = `${s.toFixed(0)}, ${l.toFixed(1)}`;
        expect(Math.hypot(atX - ownX, atY - ownY), where).toBeLessThan(0.05);
      }
    }
  }, 60_000);

  test.each(Object.keys(rams) as EntryWall[])(
    "a car steered into the %s wall at 80 km/h is stopped at its drawn face",
    async (wall) => {
      const { car, steerTo, placeAt } = await entryWorld();
      for (const { from, at } of rams[wall]) {
        placeAt(...from);
        let deepest = -Infinity;
        steerTo(at, 1200, () => {
          for (const corner of car().corners)
            deepest = Math.max(deepest, wallDepth(wall, corner));
        });
        const where = `from ${from.map((v) => v.toFixed(0)).join(", ")}`;
        expect(deepest, where).toBeGreaterThan(-0.15);
        expect(deepest, where).toBeLessThan(squash);
      }
    },
    120_000,
  );

  const limitsOf = (m: EntryEngine) =>
    stewardMessages(m).filter(
      (message) => message.offence === offence.trackLimits,
    );

  test("cutting the last corner across the painted island is a track limits offence", async () => {
    const { m, car, steerTo, placeAt } = await entryWorld();
    placeAt(5262, 4);
    const back = site.station(5380);
    let widest = 0;
    steerTo([back.x, back.z], 1500, () => {
      const [x = 0, z = 0] = car().corners[1] ?? [];
      const { s, lateral } = site.lap(x, z);
      widest = Math.max(widest, lateral - site.station(s).half);
    });
    expect(widest).toBeGreaterThan(3);
    expect(limitsOf(m).length).toBe(1);
  }, 60_000);

  test("driving down the entry road into the pit lane is not a track limits offence", async () => {
    const { m, car, steerTo, placeAt } = await entryWorld();
    placeAt(5235, 5);
    const lookAhead = 14;
    const stepsPerMetre = Math.round(500 / laneSpeed);
    for (let run = 0; run < 175; run++)
      steerTo(pastRoad(run + lookAhead, 0), stepsPerMetre, () => undefined);
    expect(car().distance).toBeGreaterThan(layoutOf(austin).wallStart);
    expect(limitsOf(m)).toEqual([]);
  }, 60_000);

  test.each([0, 1, 2, 3])(
    "an AI car with a broken front wing and tyre %i flat slows down enough to make the entry road",
    async (wheel) => {
      const m = (await startField({
        plan: subset(planWeekend("corvus", 0, null), 1),
        track: austin,
        seed: 3,
        laps: 6,
        kind: sessionKind.race,
        autopilot: true,
      })) as Weekend & RaceSystems;
      const drive = (done: () => boolean) => {
        for (let call = 0; call < 10_000 && !done(); call++) m._sdStep(20);
      };
      const at = () => carPoses(m, 1)[0]?.distance ?? 0;
      const phase = () => pitPhasesOf(m, 1)[0];
      drive(() => at() > 2500 && at() < 3000);
      m._sdTyreDamage(wheel, 1, 0);
      for (const wing of [0, 1]) m._sdCarDamageSet(wing, 1);
      drive(() => phase() === aiPitPhase.approach);
      drive(() => phase() !== aiPitPhase.approach);
      expect(phase()).toBeGreaterThanOrEqual(aiPitPhase.lane);
    },
    60_000,
  );
});
