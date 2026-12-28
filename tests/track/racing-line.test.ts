import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import {
  cornerMask,
  cues,
  emptyPlan,
  layTiles,
  planCues,
  type Cue,
  type SpeedProfile,
} from "../../apps/client/src/game/racing-line.ts";
import { Pilot } from "../support/pilot.ts";
import { playerLine } from "../support/player-line.ts";
import { type RaceSystems, startRace } from "../support/race-systems.ts";
import { type Stewarded, stewardCar } from "../support/stewards.ts";
import { readRepoFile, repoRoot } from "../support/repo.ts";
import { wasm } from "../support/speed-dreams.ts";

interface Point {
  x: number;
  z: number;
  width: number;
}

const directory = path.join(repoRoot, "content/tracks/hill-country");
const track = JSON.parse(
  readFileSync(path.join(directory, "track.json"), "utf8"),
) as { length: number; centerline: Point[] };
const line = playerLine("hill-country");
const n = line.x.length;
const step = line.length / n;
const kerbWidth = 1.2;

const rookie: SpeedProfile = line.profile;
const value = (values: number[], i: number) => values[((i % n) + n) % n] ?? 0;

function bends(points: { x: number; z: number }[]): number[] {
  const reach = 3;
  const at = (i: number) =>
    points[(i + points.length) % points.length] ?? { x: 0, z: 0 };
  return points.map((b, i) => {
    const [a, c] = [at(i - reach), at(i + reach)];
    const cross = (b.x - a.x) * (c.z - b.z) - (b.z - a.z) * (c.x - b.x);
    const sides =
      Math.hypot(b.x - a.x, b.z - a.z) *
      Math.hypot(c.x - b.x, c.z - b.z) *
      Math.hypot(c.x - a.x, c.z - a.z);
    return (2 * Math.abs(cross)) / sides;
  });
}

function firstBrake(plan: Cue[], from: number): number {
  for (let k = 0; k < n; k++)
    if (plan[(from + k) % n]?.kind === "brake") return k * step;
  return Infinity;
}

const turnOne = (() => {
  let slowest = 0;
  for (let i = 0; i < Math.round(900 / step); i++)
    if (value(rookie.speed, i) < value(rookie.speed, slowest)) slowest = i;
  return slowest;
})();
const approach = Math.round(250 / step);

describe("Hill Country racing line data", () => {
  test("follows track.json and stays on the asphalt or kerb", () => {
    expect(n).toBe(track.centerline.length);
    expect(line.length).toBe(track.length);
    track.centerline.forEach((c, i) => {
      const off = Math.hypot(value(line.x, i) - c.x, value(line.z, i) - c.z);
      expect(off).toBeLessThan(c.width / 2 + kerbWidth - 0.9);
    });
  });

  test("is a smooth closed loop", () => {
    const heading = (i: number) =>
      Math.atan2(
        value(line.z, i + 1) - value(line.z, i),
        value(line.x, i + 1) - value(line.x, i),
      );
    for (let i = 0; i < n; i++) {
      const turn = heading(i) - heading(i - 1);
      expect(Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn)))).toBeLessThan(
        0.2,
      );
      const gap = Math.hypot(
        value(line.x, i + 1) - value(line.x, i),
        value(line.z, i + 1) - value(line.z, i),
      );
      expect(gap).toBeGreaterThan(step * 0.4);
      expect(gap).toBeLessThan(step * 1.6);
    }
  });

  test("has a physically plausible speed profile", () => {
    const p = line.profile;
    expect(p.speed).toHaveLength(n);
    expect(p.braking).toHaveLength(n);
    for (let i = 0; i < n; i++) {
      const v = value(p.speed, i);
      expect(v).toBeGreaterThan(10);
      expect(v).toBeLessThan(100);
      expect(v).toBeLessThanOrEqual(value(p.braking, i) + 1e-6);
      const decel =
        (value(p.braking, i) ** 2 - value(p.braking, i + 1) ** 2) / (2 * step);
      expect(decel).toBeLessThan(60);
    }
    const lap = p.speed.reduce(
      (sum, v, i) =>
        sum +
        Math.hypot(
          value(line.x, i + 1) - value(line.x, i),
          value(line.z, i + 1) - value(line.z, i),
        ) /
          v,
      0,
    );
    expect(Math.abs(lap - p.lapTime)).toBeLessThan(0.05);
  });
});

const everyTrack = readdirSync(path.join(repoRoot, "content/tracks")).filter(
  (id) =>
    existsSync(path.join(repoRoot, "content/tracks", id, "racing-line.json")),
);

describe.each(everyTrack)("the line drawn on %s", (id) => {
  const drawn = playerLine(id);

  test("never turns more sharply than the middle of the road does nearby", () => {
    const road = (
      JSON.parse(readRepoFile(`content/tracks/${id}/track.json`)) as {
        centerline: Point[];
      }
    ).centerline;
    const spacing = drawn.length / drawn.x.length;
    const nearby = Math.round(30 / spacing);
    const slowCorner = 1 / 40;
    const own = bends(drawn.x.map((x, i) => ({ x, z: drawn.z[i] ?? 0 })));
    const middle = bends(road);
    own.forEach((bend, i) => {
      if (bend < slowCorner) return;
      const sharpest = Math.max(
        ...Array.from(
          { length: 2 * nearby + 1 },
          (_, k) =>
            middle[(i + k - nearby + middle.length) % middle.length] ?? 0,
        ),
      );
      expect(bend, `at ${String(Math.round(i * spacing))} m`).toBeLessThan(
        sharpest,
      );
    });
  });

  test.runIf(existsSync(wasm)).each([1, 1.05])(
    "is held inside the track limits all lap at %s times the target speeds",
    async (scale) => {
      const m = (await startRace({ fuel: 20, track: id })) as RaceSystems &
        Stewarded;
      m._sdStep(1000);
      const pilot = new Pilot(m, scale, drawn, id);
      const wide: number[] = [];
      pilot.driveUntil(() => {
        if (pilot.lapsDone() === 1 && pilot.offLine() > 3)
          wide.push(Math.round(pilot.distance()));
        return pilot.lapsDone() >= 2;
      });
      expect(pilot.lapsDone()).toBe(2);
      expect(wide).toEqual([]);
      expect(stewardCar(m, 0).offTracks).toBe(0);
    },
  );
});

describe("dynamic racing line cues", () => {
  const before = turnOne - approach;
  const ideal = value(rookie.speed, before);

  test("tells a car on the ideal pace to brake before turn one and to accelerate out of it", () => {
    const plan = cues(rookie, line.length, before * step, ideal);
    const brake = firstBrake(plan, before);
    expect(brake).toBeGreaterThan(20);
    expect(brake).toBeLessThan(approach * step);
    expect(plan[before]?.kind).toBe("accelerate");
    expect(plan[(turnOne + Math.round(60 / step)) % n]?.kind).toBe(
      "accelerate",
    );
  });

  test("moves the braking point earlier for a faster car and later for a slower one", () => {
    const at = (speed: number) =>
      firstBrake(cues(rookie, line.length, before * step, speed), before);
    expect(at(ideal + 8)).toBeLessThan(at(ideal) - 10);
    expect(at(ideal - 8)).toBeGreaterThan(at(ideal) + 10);
  });

  test("demands braking at once when the car is already too fast for the corner", () => {
    const close = turnOne - Math.round(30 / step);
    const plan = cues(rookie, line.length, close * step, 80);
    expect(plan[close]?.kind).toBe("brake");
  });

  test("warns with lift tiles before every braking zone", () => {
    const plan = cues(rookie, line.length, 0, value(rookie.speed, 0));
    let zones = 0;
    for (let i = 1; i < n; i++) {
      if (plan[i]?.kind !== "brake" || plan[i - 1]?.kind === "brake") continue;
      zones++;
      expect(plan[i - 1]?.kind).toBe("lift");
    }
    expect(zones).toBeGreaterThanOrEqual(8);
  });

  test("reads ahead across the start line", () => {
    const end = n - Math.round(40 / step);
    const plan = cues(
      rookie,
      line.length,
      end * step,
      value(rookie.speed, end),
    );
    const lapStart = cues(rookie, line.length, 0, value(rookie.speed, 0));
    const across = firstBrake(plan, end) - (n - end) * step;
    expect(Math.abs(across - firstBrake(lapStart, 0))).toBeLessThan(1.5 * step);
  });
});

describe("racing line cue planning", () => {
  const reach = 900;
  const shownAhead = 750;

  test("a reused plan matches a fresh full-lap plan across the shown distance", () => {
    const plan = emptyPlan(n);
    for (let distance = 0; distance < line.length; distance += 37) {
      const speed = value(rookie.speed, Math.floor(distance / step)) * 1.3;
      planCues(plan, rookie, line.length, distance, speed, reach);
      const fresh = cues(rookie, line.length, distance, speed);
      const start = Math.floor(distance / step);
      for (let k = 0; k < Math.floor(shownAhead / step); k++) {
        const i = (start + k) % n;
        expect(plan[i]).toEqual(fresh[i]);
      }
    }
  });
});

describe("racing line tiles", () => {
  const corners = cornerMask(line, rookie);
  const tiles = layTiles(line, corners);

  test("span the whole lap without gaps", () => {
    expect(tiles[0]?.distance).toBe(0);
    for (let i = 1; i < tiles.length; i++) {
      const gap = (tiles[i]?.distance ?? 0) - (tiles[i - 1]?.distance ?? 0);
      expect(gap).toBeGreaterThan(0);
      expect(gap).toBeLessThanOrEqual(6.5);
    }
    expect(line.length - (tiles.at(-1)?.distance ?? 0)).toBeLessThan(8);
  });

  test("cover every braking zone in corners-only mode but leave the straights bare", () => {
    const plan = cues(rookie, line.length, 0, value(rookie.speed, 0));
    plan.forEach((cue, i) => {
      if (cue.kind !== "accelerate") expect(corners[i]).toBe(true);
    });
    const covered = corners.filter(Boolean).length / n;
    expect(covered).toBeGreaterThan(0.3);
    expect(covered).toBeLessThan(0.8);
  });
});
