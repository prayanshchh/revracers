import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import { HeapHistory } from "../../apps/client/src/game/flashback.ts";
import {
  offence,
  penalty,
  stage,
} from "../../apps/client/src/game/stewards.ts";
import { planWeekend } from "../../apps/client/src/game/weekend.ts";
import { drawnWorld } from "../support/drawn-world.ts";
import type { Point } from "../support/open-corner.ts";
import { driveTowards } from "../support/pilot.ts";
import {
  sessionKind,
  startField,
  type Weekend,
} from "../support/race-weekend.ts";
import { repoRoot } from "../support/repo.ts";
import { wasm } from "../support/speed-dreams.ts";
import {
  frameOf,
  type Stewarded,
  stewardMessages,
} from "../support/stewards.ts";

interface Line {
  length: number;
  x: number[];
  z: number[];
  profile: { speed: number[] };
}

interface Step {
  at: Point;
  speed: number;
}

type Racing = Weekend & Stewarded;
type Way = "clean" | "cut" | "wide" | "slow" | "wetClean" | "wetCut";

const track = "pearl-oasis";
const timeIndex = 0;
const place = 13;
const speedIndex = 45;
const distanceIndex = 53;
const takeOver = 300;
const handBack = 1100;
const runOut = 60;
const linkFrom = 600;
const linkTo = 955;
const exitFrom = 760;
const exitTo = 860;
const wideBy = 12;
const longestCorner = 60;
const longestLap = 240;
const decided = 500 * 15;
const historySteps = 10;
const wetTyre = 4;
const linkRoad: Point[] = [
  [3, -349],
  [6, -385],
  [14, -402],
  [32, -409],
  [55, -415.5],
  [80, -423],
  [104, -431],
  [130, -439],
  [160, -447],
  [190, -455],
];

const line = JSON.parse(
  readFileSync(
    path.join(repoRoot, `content/tracks/${track}/racing-line.json`),
    "utf8",
  ),
) as Line;
const spacing = line.length / line.x.length;

function wideAt(metres: number): number {
  const share = (metres - exitFrom) / (exitTo - exitFrom);
  return share > 0 && share < 1 ? Math.sin(Math.PI * share) ** 2 : 0;
}

function pointAt(index: number): Point {
  return [line.x[index] ?? 0, line.z[index] ?? 0];
}

function roadSteps(
  pace: number,
  { from = takeOver, to = handBack + runOut, wide = 0 } = {},
): Step[] {
  const first = Math.floor(from / spacing);
  const count = Math.ceil(to / spacing) - first;
  return Array.from({ length: count }, (_, k): Step => {
    const i = first + k;
    const [x, z] = pointAt(i);
    const [nextX, nextZ] = pointAt(i + 1);
    const size = Math.hypot(nextX - x, nextZ - z);
    const out = (wide * wideAt(i * spacing)) / size;
    return {
      at: [x + (nextZ - z) * out, z - (nextX - x) * out],
      speed: (line.profile.speed[i] ?? 0) * pace,
    };
  });
}

function cutSteps(top: number, braking: number, pace: number): Step[] {
  const approach = roadSteps(1, { to: linkFrom }).map((step, i, all) => ({
    ...step,
    speed: Math.min(
      step.speed,
      Math.sqrt(top ** 2 + 2 * braking * spacing * (all.length - i)),
    ),
  }));
  const link = linkRoad.slice(1).flatMap(([x, z], i) => {
    const [fromX, fromZ] = linkRoad[i] ?? [x, z];
    const count = Math.round(Math.hypot(x - fromX, z - fromZ) / spacing);
    return Array.from({ length: count }, (_, k): Step => {
      const share = k / count;
      return {
        at: [fromX + (x - fromX) * share, fromZ + (z - fromZ) * share],
        speed: top,
      };
    });
  });
  return [...approach, ...link, ...roadSteps(pace, { from: linkTo })];
}

const ways: Record<Way, Step[]> = {
  clean: roadSteps(0.9),
  cut: cutSteps(42, 18, 0.9),
  wide: roadSteps(0.9, { wide: wideBy }),
  slow: roadSteps(0.6),
  wetClean: roadSteps(0.75),
  wetCut: cutSteps(30, 12, 0.75),
};

async function race(rain?: string) {
  const [player] = planWeekend("corvus", 0, null).entrants;
  if (!player) throw new Error("season data has no player");
  const m = (await startField({
    kind: sessionKind.race,
    laps: 8,
    seed: 1,
    wear: 0,
    track,
    plan: { entrants: [player], slots: [0] },
    ...(rain ? { rain, compound: wetTyre } : {}),
  })) as Racing;
  m._sdInputSteerDirect(1);
  const { physical } = drawnWorld(m, track);
  const field = (index: number) => frameOf(m)[index] ?? 0;
  const distance = () => field(distanceIndex);
  let afterStep = () => {};

  function firstCorner(way: Way): number {
    const asked = field(timeIndex);
    while (distance() < takeOver || distance() > handBack) {
      if (field(timeIndex) > asked + longestLap)
        throw new Error("the car never came round again");
      m._sdStep(1);
      afterStep();
    }
    const start = field(timeIndex);
    const road = ways[way].map((step) => ({ ...step, at: physical(step.at) }));
    const gap = (i: number) => {
      const [x, y] = road[i]?.at ?? [Infinity, Infinity];
      return Math.hypot(x - field(place), y - field(place + 1));
    };
    let near = 0;
    m._sdFieldAutopilot(0);
    while (distance() < handBack) {
      if (field(timeIndex) > start + longestCorner)
        throw new Error("the car got stuck");
      while (gap(near + 1) <= gap(near)) near++;
      const speed = Math.abs(field(speedIndex));
      const goal = road[near + Math.round(Math.max(3, speed * 0.25))];
      if (!goal) throw new Error("the car ran past the end of its road");
      driveTowards(m, frameOf(m), goal.at, (road[near]?.speed ?? 0) - speed);
      afterStep();
    }
    m._sdInputAnalog(0, 0, 0, 0);
    m._sdFieldAutopilot(1);
    return field(timeIndex) - start;
  }

  function remember(seconds: number): () => boolean {
    const history = new HeapHistory(() => new Uint8Array(m.HEAPF64.buffer), {
      interval: 2,
      window: 1000,
      sweep: 1,
      nearSweep: 0.1,
      nearPages: 8,
    });
    let steps = 0;
    afterStep = () => {
      if (++steps % historySteps === 0)
        history.tick(steps / 500, historySteps / 500, () => null);
    };
    return () => {
      afterStep = () => {};
      return history.rewind(seconds, steps / 500) !== null;
    };
  }

  function calls() {
    m._sdStep(decided);
    return stewardMessages(m)
      .filter(
        (message) =>
          message.stage === stage.decision ||
          (message.stage === stage.warning &&
            message.penalty !== penalty.lapDeleted),
      )
      .map((message) => [message.lap, message.offence, message.penalty]);
  }

  return { firstCorner, remember, calls };
}

const clean = ["clean", "clean"] as const;

describe.runIf(existsSync(wasm))("the open inside of Turn 1", () => {
  test("costs more than it gains on every lap a driver cuts through it, with or without a clean lap before", async () => {
    const { firstCorner, calls } = await race();
    const cuts = [firstCorner("cut"), firstCorner("cut")];
    const usual = firstCorner("clean");
    cuts.push(firstCorner("cut"), firstCorner("cut"));
    for (const time of cuts) {
      expect(usual - time).toBeGreaterThan(2);
      expect(usual - time).toBeLessThan(5);
    }
    expect(calls()).toEqual(
      [1, 2, 4, 5].map((lap) => [lap, offence.leftTrackTime, penalty.time5]),
    );
  }, 120_000);

  test("costs the same in the rain, where every lap is slower", async () => {
    const { firstCorner, calls } = await race("medium");
    for (const way of ["wetClean", "wetClean", "wetCut", "wetCut"] as const)
      firstCorner(way);
    expect(calls()).toEqual(
      [3, 4].map((lap) => [lap, offence.leftTrackTime, penalty.time5]),
    );
  }, 120_000);

  test("leaves a wide exit that gains nothing at a strike, however often it happens", async () => {
    const { firstCorner, calls } = await race();
    for (const way of [...clean, "wide", "wide", "wide"] as const)
      firstCorner(way);
    expect(calls()).toEqual([
      [3, offence.trackLimits, penalty.warning],
      [4, offence.trackLimits, penalty.warning],
      [5, offence.trackLimits, penalty.blackWhite],
    ]);
  }, 120_000);

  test("leaves a wide exit at a strike when the lap before was a slow one", async () => {
    const { firstCorner, calls } = await race();
    for (const way of [...clean, "slow", "wide"] as const) firstCorner(way);
    expect(calls()).toEqual([[4, offence.trackLimits, penalty.warning]]);
  }, 120_000);

  test("a flashback puts the driver's clean times back", async () => {
    const { firstCorner, remember, calls } = await race();
    for (const way of clean) firstCorner(way);
    const flashback = remember(40);
    for (const way of ["slow", "slow"] as const) firstCorner(way);
    expect(flashback()).toBe(true);
    firstCorner("wide");
    expect(calls()).toEqual([[3, offence.trackLimits, penalty.warning]]);
  }, 120_000);
});
