import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import {
  longestStop,
  missedTurnIn,
  planStop,
  stopSeconds,
} from "../../apps/client/src/game/pit-service.ts";
import {
  gradeTurnIn,
  PitStop,
  pitReport,
  type PitControl,
  type PitPhase,
} from "../../apps/client/src/game/pitstop.ts";
import teams from "../../content/cars/teams.json";
import { planWeekend } from "../../apps/client/src/game/weekend.ts";
import { aiPitPhase } from "../../apps/client/src/game/frame-layout.ts";
import {
  driveStop,
  launchClearance,
  layout,
  layoutOf,
} from "../support/pit-drive.ts";
import {
  busyPitStop,
  damagedArrival,
  lateCall,
  wetRush,
} from "../support/busy-pit.ts";
import { repoRoot } from "../support/repo.ts";
import {
  carPoses,
  pitPhasesOf,
  sessionKind,
  startField,
  statsOf,
  subset,
  withStints,
} from "../support/race-weekend.ts";
import type { RaceSystems } from "../support/race-systems.ts";
import {
  type SpeedDreams,
  startCircuit,
  wasm,
} from "../support/speed-dreams.ts";
import { steerCommand } from "../../apps/client/src/game/pitstop.ts";

interface Placed extends SpeedDreams {
  _sdCarPlace: (
    index: number,
    distance: number,
    lateral: number,
    speed: number,
  ) => void;
  _sdCarsDamage: (pointer: number) => number;
}

async function scrapePitWall() {
  const m = await startCircuit<Placed>();
  m._sdStep(1000);
  m._sdInputSteerDirect(1);
  const parts = m._malloc(64 * 8);
  const damage = () => {
    const count = m._sdCarsDamage(parts);
    return new Float64Array(m.HEAPF64.buffer, parts, count).reduce(
      (sum, part) => sum + part,
      0,
    );
  };
  const out = m._malloc(12);
  const point = (d: number, l: number) => {
    m._sdTrackLocal2Global(d, l, out);
    return Array.from(new Float32Array(m.HEAPF32.buffer, out, 3));
  };
  const lane = layout.fastLane - layout.shift;
  m._sdCarPlace(0, wrap(layout.wallStart + 80), lane, 22);
  m._sdStep(1);
  const before = damage();
  let reached = 0;
  for (let step = 0; step < 1500; step++) {
    const f = new Float64Array(m.HEAPF64.buffer, m._sdFrame(), 88);
    const at = (k: number) => f[k] ?? 0;
    const car = {
      x: at(13),
      y: at(14),
      heading: Math.atan2(at(2), at(1)),
      speed: Math.abs(at(45)),
    };
    reached = Math.max(reached, lane - at(54));
    const aim = point(at(53) + 12, layout.pitWall - layout.shift - 6);
    const command = steerCommand(car, aim, 22);
    m._sdInputAnalog(1, command.steer, command.throttle, command.brake);
    m._sdStep(1);
  }
  const { pitWall, pitWallDeck } = pitGround("hill-country");
  const room = layout.fastLane - carHalf - pitWall - pitWallDeck;
  return { added: damage() - before, short: room - reached };
}

const circuits = [
  "hill-country",
  "neon-boulevard",
  "dune-bay",
  "pearl-oasis",
  "monza",
];
const stoppers = 4;
const garageMargin = 60;
const carHalf = 1;
const driving = new Set<number>([aiPitPhase.lane, aiPitPhase.exit]);

interface PitGround {
  garageStart: number;
  garageEnd: number;
  pitWall: number;
  pitWallDeck: number;
}

function pitGround(track: string): PitGround {
  const { pitLane } = JSON.parse(
    readFileSync(
      path.join(repoRoot, `content/tracks/${track}/track.json`),
      "utf8",
    ),
  ) as { pitLane: PitGround };
  return pitLane;
}

async function cruisingLane(track: string) {
  const pit = layoutOf(track);
  const ground = pitGround(track);
  const ahead = (from: number, to: number) =>
    (((to - from) % pit.length) + pit.length) % pit.length;
  const span = ahead(ground.garageStart, ground.garageEnd);
  const plan = subset(planWeekend("corvus", 0, null), stoppers);
  const m = await startField({
    kind: sessionKind.race,
    laps: 5,
    seed: 3,
    track,
    plan: withStints(
      plan,
      plan.entrants.map(() => [
        { compound: 1, from: 0 },
        { compound: 2, from: 0.2 },
      ]),
    ),
  });
  const lane = new PitStop(pit, false);
  const laterals: number[] = [];
  const stopped = new Set<number>();
  const cleared = new Set<number>();
  for (let call = 0; call < 9000 && cleared.size < stoppers; call++) {
    m._sdStep(20);
    const phases = pitPhasesOf(m, stoppers);
    const poses = carPoses(m, stoppers);
    phases.forEach((phase, car) => {
      if (phase === aiPitPhase.stopped) stopped.add(car);
      if (phase === aiPitPhase.none && stopped.has(car)) cleared.add(car);
      const pose = poses[car];
      if (!pose || !driving.has(phase)) return;
      const along = ahead(ground.garageStart, pose.distance);
      if (along < garageMargin || along > span - garageMargin) return;
      laterals.push(
        (pit.side ?? 1) * (pose.toMiddle + lane.shiftAt(pose.distance)),
      );
    });
  }
  laterals.sort((a, b) => a - b);
  return {
    offLane: (laterals[laterals.length >> 1] ?? 0) - pit.fastLane,
    room: (laterals[0] ?? 0) - carHalf - ground.pitWall - ground.pitWallDeck,
    cleared: cleared.size,
    scrapes: statsOf(m).pitWalls,
  };
}

const laneSpeed = 80 / 3.6;
const halfLength = 2.66;
const wallThin = 0.4;
const runUp = 25;

interface StandGround extends PitGround {
  deckStart: number;
  deckEnd: number;
  deckRamp: number;
  boxLateral: number;
  fastLane: number;
}

interface Approach {
  from: number;
  lateral: number;
  aim: number;
  speed: number;
}

const approaches = {
  "the fast lane": (pit) => ({
    from: pit.garageStart + garageMargin,
    lateral: pit.fastLane,
    aim: 0,
    speed: laneSpeed,
  }),
  "a pit box": (pit) => ({
    from: pit.garageStart + garageMargin,
    lateral: pit.boxLateral,
    aim: 0,
    speed: laneSpeed,
  }),
  "the pit entry": (pit) => ({
    from: pit.deckStart - runUp,
    lateral: pit.pitWall + pit.pitWallDeck / 2,
    aim: pit.pitWall + pit.pitWallDeck / 2,
    speed: laneSpeed,
  }),
  "the pit exit, backwards": (pit) => ({
    from: pit.deckEnd + runUp,
    lateral: pit.pitWall + pit.pitWallDeck / 2,
    aim: pit.pitWall + pit.pitWallDeck / 2,
    speed: -laneSpeed,
  }),
} satisfies Record<string, (pit: StandGround) => Approach>;

function platformEdge(pit: StandGround, length: number) {
  const ahead = (from: number, to: number) =>
    (((to - from) % length) + length) % length;
  return (s: number) => {
    const into = ahead(pit.deckStart, s);
    const left = ahead(s, pit.deckEnd);
    if (into > ahead(pit.deckStart, pit.deckEnd)) return null;
    const t = Math.min(1, into / pit.deckRamp, left / pit.deckRamp);
    const depth = (pit.pitWallDeck - wallThin) * t * t * (3 - 2 * t);
    return pit.pitWall + wallThin + depth;
  };
}

async function driveAtStands(from: keyof typeof approaches, rest = false) {
  const track = "pearl-oasis";
  const pit = layoutOf(track);
  const ground = pitGround(track) as StandGround;
  const plan = approaches[from](ground);
  const side = pit.side ?? 1;
  const m = await startCircuit<Placed>(undefined, track);
  m._sdStep(1000);
  m._sdInputSteerDirect(1);
  const lane = new PitStop(pit, false);
  const out = m._malloc(12);
  const edge = platformEdge(ground, pit.length);
  const point = (s: number, lateral: number) => {
    m._sdTrackLocal2Global(s, lateral, out);
    return Array.from(new Float32Array(m.HEAPF32.buffer, out, 3));
  };
  const read = () => {
    const f = new Float64Array(m.HEAPF64.buffer, m._sdFrame(), 88);
    const at = (k: number) => f[k] ?? 0;
    const distance = at(53);
    const [x = 0, y = 0] = point(distance + 1, at(54));
    const heading = Math.atan2(at(2), at(1));
    const turn = heading - Math.atan2(y - at(14), x - at(13));
    return {
      x: at(13),
      y: at(14),
      heading,
      speed: Math.abs(at(45)),
      distance,
      turn: side * Math.atan2(Math.sin(turn), Math.cos(turn)),
      lateral: side * (at(54) + lane.shiftAt(distance)),
    };
  };
  const room = (car: ReturnType<typeof read>) =>
    Math.min(
      ...[-halfLength, halfLength].flatMap((ahead) =>
        [-carHalf, carHalf].map((beside) => {
          const s =
            car.distance +
            ahead * Math.cos(car.turn) -
            beside * Math.sin(car.turn);
          const lateral =
            car.lateral +
            ahead * Math.sin(car.turn) +
            beside * Math.cos(car.turn);
          return lateral - (edge(s) ?? -Infinity);
        }),
      ),
    );
  const engineLateral = (s: number, lateral: number) =>
    side * lateral - lane.shiftAt(s);
  m._sdCarPlace(
    0,
    plan.from,
    engineLateral(plan.from, plan.lateral),
    plan.speed,
  );
  m._sdStep(1);
  const seen = { closest: Infinity, steepest: 0, stopped: false };
  const drive = (steps: number, speed: number) => {
    for (let step = 0; step < steps; step++) {
      const car = read();
      seen.closest = Math.min(seen.closest, room(car));
      seen.steepest = Math.max(seen.steepest, Math.abs(car.turn));
      seen.stopped ||= speed === 0 && car.speed < 0.2;
      const s = car.distance + 4;
      const command = steerCommand(
        car,
        point(s, engineLateral(s, plan.aim)),
        speed,
      );
      if (plan.speed < 0) m._sdInputAnalog(1, 0, 0, 0);
      else m._sdInputAnalog(1, command.steer, command.throttle, command.brake);
      m._sdStep(1);
    }
  };
  drive(1200, laneSpeed);
  if (rest) {
    drive(1000, 0);
    drive(3000, laneSpeed);
  }
  return seen;
}

const luck = [0, 0.5, 1];

function seeded(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

const cloudbursts: [string, number[], number][] = [
  ["hill-country", [2, 3, 9, 12], 170],
  ["dune-bay", [1, 2, 3, 4], 170],
];
const downpourLead = 250;
const soakedEntry = 10;
const soaked = 0.7;

describe("turn-in timing", () => {
  test("grades a press by how far it was from the optimal moment", () => {
    expect(gradeTurnIn(0.05)).toBe("optimal");
    expect(gradeTurnIn(-0.2)).toBe("good");
    expect(gradeTurnIn(0.8)).toBe("early");
    expect(gradeTurnIn(-0.8)).toBe("late");
  });

  test("a perfect turn-in gets a sub two second stop and an optimal one stays near two", () => {
    expect(stopSeconds(0, false, 0.5)).toBeLessThan(2);
    for (const l of luck) {
      expect(stopSeconds(0, false, l)).toBeLessThanOrEqual(2);
      expect(stopSeconds(0.05, false, l)).toBeGreaterThan(1.8);
      expect(stopSeconds(0.1, false, l)).toBeLessThan(2.3);
    }
  });

  test("a worse turn-in never makes the stop shorter", () => {
    let previous = 0;
    for (let error = 0; error <= 3; error += 0.05) {
      const time = stopSeconds(error, false, 0.5);
      expect(time).toBeGreaterThanOrEqual(previous);
      expect(stopSeconds(-error, false, 0.5)).toBe(time);
      previous = time;
    }
  });

  test("a missed turn-in costs a slow stop but not a ten second one", () => {
    for (const l of luck) {
      const missed = stopSeconds(missedTurnIn, false, l);
      expect(missed).toBeGreaterThan(3.5);
      expect(missed).toBeLessThan(7);
    }
  });

  test("a front wing change adds the time a real nose change takes and stays under the cap", () => {
    const optimal = stopSeconds(0.05, true, 0.5);
    expect(optimal).toBeGreaterThan(7);
    expect(optimal).toBeLessThan(8.2);
    for (const l of luck)
      expect(stopSeconds(5, true, l)).toBeLessThanOrEqual(longestStop);
  });

  test("the crew plan finishes exactly when the stop clock says it does", () => {
    const random = seeded(7);
    for (const error of [0, 0.05, 0.2, 0.5, missedTurnIn, 2])
      for (const frontWing of [false, true])
        for (const hold of [0, 5]) {
          const plan = planStop({
            timingError: error,
            frontWing,
            hold,
            service: true,
            random,
          });
          const work = plan.duration - hold;
          expect(work).toBeGreaterThan(1.8);
          expect(work).toBeLessThanOrEqual(longestStop + 1e-9);
          expect(plan.release).toBeLessThan(plan.duration);
          for (const corner of plan.corners) {
            expect(corner.gunOn).toBeGreaterThanOrEqual(hold);
            expect(corner.nutOff).toBeGreaterThan(corner.gunOn);
            expect(corner.tyreOff).toBeGreaterThan(corner.nutOff);
            expect(corner.tyreOn).toBeGreaterThan(corner.tyreOff);
            expect(corner.nutOn).toBeGreaterThan(corner.tyreOn);
            expect(plan.frontDown).toBeGreaterThan(corner.done);
            expect(plan.rearUp).toBeLessThan(corner.nutOff);
          }
          if (plan.wing) expect(plan.frontDown).toBeGreaterThan(plan.wing.done);
        }
  });
});

interface LanePoint {
  distance: number;
  lateral: number;
  speed: number;
}

function wrap(distance: number): number {
  return ((distance % layout.length) + layout.length) % layout.length;
}

function ride(points: LanePoint[]): { phase: PitPhase; limit: number }[] {
  const pit = new PitStop(layout, true, () => 0.5);
  const seen: { phase: PitPhase; limit: number }[] = [];
  let now = 0;
  for (const point of points) {
    now += 1 / 120;
    const distance = wrap(point.distance);
    const control = pit.update(
      {
        distance,
        toMiddle: point.lateral - pit.shiftAt(distance),
        speed: point.speed,
        laneClear: true,
      },
      now,
      false,
    );
    seen.push({ phase: control.phase, limit: control.limit });
  }
  return seen;
}

function route(
  from: number,
  to: number,
  speed: number,
  lateral: (distance: number) => number,
): LanePoint[] {
  const step = (Math.sign(to - from) * Math.max(speed, 0.5)) / 120;
  const count = Math.ceil((to - from) / step);
  return Array.from({ length: count }, (_, k) => {
    const distance = from + step * k;
    return { distance, lateral: lateral(distance), speed };
  });
}

describe("pit lane entry", () => {
  test("driving into the pit lane the wrong way from the exit never starts a stop", () => {
    const exit =
      layout.exit + (layout.exit < layout.boxDistance ? layout.length : 0);
    const backwards = route(
      exit + 20,
      layout.boxDistance,
      15,
      () => layout.fastLane,
    );
    const parked = Array.from({ length: 600 }, () => ({
      distance: layout.boxDistance,
      lateral: layout.boxLateral,
      speed: 0,
    }));
    const seen = ride([...backwards, ...parked]);
    expect(seen.every((s) => s.phase === "track" && s.limit === 0)).toBe(true);
  });

  test("swerving back onto the track at the pit entry cancels the stop", () => {
    const entry = layout.entry;
    const swerve = (distance: number) => {
      const into = distance - (entry - 20);
      if (into < 0) return 2;
      if (into < 40) return 2 + into * 0.2;
      return Math.max(2, 10 - (into - 40) * 0.5);
    };
    const box = layout.boxDistance + layout.length;
    const seen = ride(route(entry - 60, box + 60, 25, swerve));
    expect(seen.some((s) => s.phase === "lane")).toBe(true);
    const back = seen.findIndex(
      (s, k) => k > 0 && s.phase === "track" && seen[k - 1]?.phase === "lane",
    );
    expect(back).toBeGreaterThan(0);
    const after = seen.slice(back);
    expect(after.every((s) => s.phase === "track" && s.limit === 0)).toBe(true);
  });
});

interface Rolling {
  distance: number;
  lateral: number;
  speed: number;
}

const tick = 1 / 120;

function roll(car: Rolling, control: PitControl): void {
  const wanted = control.hold
    ? 0
    : (control.drive?.speed ?? Math.min(control.limit || 22, 22));
  const change = Math.max(-12 * tick, Math.min(8 * tick, wanted - car.speed));
  car.speed = Math.max(0, car.speed + change);
  if (control.drive)
    car.lateral +=
      (control.drive.lateral - car.lateral) *
      Math.min(1, (car.speed * tick) / control.drive.lookahead);
  car.distance = wrap(car.distance + car.speed * tick);
}

function shareBox(heldFor: number) {
  const pit = new PitStop(layout, true, () => 0.5);
  const car = { distance: wrap(layout.entry + 20), lateral: 14.5, speed: 20 };
  const seen: { now: number; control: PitControl; car: Rolling }[] = [];
  let restedAt: number | null = null;
  for (let now = tick; now < 60; now += tick) {
    const taken = restedAt === null || now < restedAt + heldFor;
    const control = pit.update(
      {
        distance: car.distance,
        toMiddle: car.lateral - pit.shiftAt(car.distance),
        speed: car.speed,
        laneClear: true,
        boxTaken: taken,
      },
      now,
      false,
    );
    if (restedAt === null && control.queued && car.speed < 0.05) restedAt = now;
    seen.push({ now, control, car: { ...car } });
    roll(car, control);
  }
  return { seen, restedAt: restedAt ?? Infinity };
}

describe("sharing the team box", () => {
  test("waits behind a teammate in the box, then moves up and gets its stop", () => {
    const heldFor = 4;
    const { seen, restedAt } = shareBox(heldFor);
    const toBox = (car: Rolling) => {
      const gap = wrap(layout.boxDistance - car.distance);
      return gap > layout.length / 2 ? gap - layout.length : gap;
    };
    const waiting = seen.filter(
      (s) => s.now > restedAt && s.now < restedAt + heldFor,
    );
    expect(waiting.length).toBeGreaterThan(heldFor * 100);
    for (const { control, car } of waiting) {
      expect(control.phase).toBe("boxing");
      expect(control.queued).toBe(true);
      expect(control.hold).toBe(true);
      expect(pitReport(control)[0]).toBe(3);
      expect(car.speed).toBeLessThan(0.05);
      expect(toBox(car)).toBeGreaterThan(7.5);
      expect(toBox(car)).toBeLessThan(10.5);
    }
    expect(
      seen.some(
        (s) => s.now < restedAt + heldFor && s.control.phase === "service",
      ),
    ).toBe(false);
    const service = seen.find((s) => s.control.phase === "service");
    expect(service).toBeDefined();
    if (!service) return;
    expect(Math.abs(toBox(service.car))).toBeLessThan(1.6);
    expect(service.control.queued).toBe(false);
    const [phase, left] = pitReport(service.control);
    expect(phase).toBe(4);
    expect(left).toBeCloseTo(service.control.plan?.duration ?? -1, 1);
    expect(seen.some((s) => s.control.phase === "release")).toBe(true);
  });
});

describe.skipIf(!existsSync(wasm))("pit stop in the engine", () => {
  test("parks in the box, services the car and rejoins the fast lane", async () => {
    const lap = driveStop(await startCircuit<RaceSystems>());
    expect([...lap.phases]).toEqual(
      expect.arrayContaining(["lane", "boxing", "service", "release"]),
    );
    expect(lap.finished).toBe(true);
    expect(
      Math.min(lap.parkedAlong, layout.length - lap.parkedAlong),
    ).toBeLessThan(1.6);
    expect(Math.abs(lap.parkedLateral - layout.boxLateral)).toBeLessThan(1);
    expect(lap.fuelAfter).toBeGreaterThan(lap.fuelBefore);
    expect(lap.fuelAfter).toBeGreaterThan(lap.startFuel - 0.5);
    expect(lap.fastestInLane).toBeLessThan(84);
    expect(lap.wingAfter).toBe(lap.wingBefore);
  }, 120_000);

  test("comes into the box straight and leaves without swinging its rear wheels through its own crew or its nose through the next box", async () => {
    const lap = driveStop(await startCircuit<RaceSystems>());
    const clear = launchClearance(lap);
    expect(lap.arrivalDrift).toBeLessThan(0.15);
    expect(clear.rearSwing).toBeLessThan(0.2);
    expect(clear.pastJackMan).toBeGreaterThan(0.6);
    expect(clear.pastCrew).toBeGreaterThan(2.3);
    expect(clear.pastCar).toBeGreaterThan(2.3);
  }, 120_000);

  test("in a rain rush the player leaves the box the moment the stop ends, the field waits, and teammates share one box", async () => {
    const stop = await busyPitStop(3);
    expect(stop.aiInLane).toBeGreaterThanOrEqual(12);
    expect(stop.serviced).toBe(true);
    expect(stop.rejoined).toBe(true);
    expect(stop.held).toBeLessThan(0.5);
    expect(stop.playerContacts).toBe(0);
    expect(stop.playerTouches).toBe(0);
    expect(stop.passedRelease).toBe(0);
    expect(stop.scrapes).toBe(0);
    expect(stop.aiTouches).toBe(0);
    expect(stop.stacked).toBeGreaterThanOrEqual(1);
  }, 240_000);

  test("comes off the racing line at full speed into Austin's pit entry, stops and leaves without touching a wall", async () => {
    const stop = await busyPitStop(3, true);
    expect(stop.arrivalSpeed).toBeGreaterThan(50);
    expect(stop.serviced).toBe(true);
    expect(stop.rejoined).toBe(true);
    expect(stop.scrapes).toBe(0);
  }, 240_000);

  test.each(circuits)(
    "on %s a player on slicks in a cloudburst is slowed before the box, stops in it and does not slide towards the garages",
    async (track) => {
      const pit = layoutOf(track);
      const m = await startCircuit<RaceSystems>(undefined, track);
      const lap = driveStop(m, {
        track,
        downpour: { from: pit.entry - downpourLead, water: soaked },
        crawl: {
          from: pit.entry - downpourLead,
          to: pit.wallStart,
          speed: soakedEntry,
        },
      });
      expect(lap.finished).toBe(true);
      expect(lap.deepest).toBeLessThan(0.5);
      expect(lap.arrivalDrift).toBeLessThan(0.5);
      expect(
        Math.min(lap.parkedAlong, pit.length - lap.parkedAlong),
      ).toBeLessThan(1.6);
    },
    120_000,
  );

  test("when the whole field dives in on slicks the moment it pours, no stop takes more than two minutes", async () => {
    const rush = await wetRush(2);
    expect(rush.stops).toBeGreaterThanOrEqual(20);
    expect(rush.longest).toBeLessThan(120);
  }, 300_000);

  test.each(cloudbursts)(
    "on %s, over four starts in a cloudburst, the field gets into its boxes on slicks without hitting the pit walls or stopping beside its box",
    async (track, seeds, seconds) => {
      const rushes: Awaited<ReturnType<typeof wetRush>>[] = [];
      for (const seed of seeds)
        rushes.push(await wetRush(seed, seconds, track));
      const total = (value: (rush: (typeof rushes)[number]) => number) =>
        rushes.reduce((sum, rush) => sum + value(rush), 0);
      expect(total((rush) => rush.parked)).toBeGreaterThan(50);
      expect(total((rush) => rush.touches)).toBeLessThan(3);
      expect(total((rush) => rush.beside)).toBeLessThan(5);
    },
    300_000,
  );

  test("a car called in too late to slow down for Austin's entry road stays out and stops a lap later", async () => {
    for (const at of [5185, 5205])
      expect(await lateCall(at)).toEqual({
        gaveUp: 0,
        waited: 1,
        serviced: true,
      });
  }, 120_000);

  test("in the dry a car with a puncture gets to its box at most 3 s later than one with only a broken wing, and touches no wall", async () => {
    const sound = await damagedArrival("neon-boulevard", false);
    const flat = await damagedArrival("neon-boulevard", true);
    expect(sound.seconds).toBeGreaterThan(0);
    expect(flat.seconds).toBeGreaterThan(sound.seconds);
    expect(flat.seconds).toBeLessThan(sound.seconds + 3);
    expect(flat.scrapes).toBe(0);
  }, 120_000);

  test.each(circuits)(
    "on %s the cars that stop drive past the garages on the painted fast lane, touch no wall and all get out again",
    async (track) => {
      const { offLane, room, cleared, scrapes } = await cruisingLane(track);
      expect(cleared).toBe(stoppers);
      expect(scrapes).toBe(0);
      expect(Math.abs(offLane)).toBeLessThan(0.3);
      expect(room).toBeGreaterThan(0.6);
    },
    240_000,
  );

  test.each(Object.keys(approaches) as (keyof typeof approaches)[])(
    "a car driven at 80 km/h from %s into the pit wall stands is stopped at the edge of their platform",
    async (from) => {
      const { closest, steepest } = await driveAtStands(from);
      if (from === "a pit box") expect(steepest).toBeGreaterThan(0.7);
      expect(closest).toBeLessThan(0.1);
      expect(closest).toBeGreaterThan(-0.4);
    },
    120_000,
  );

  test("a car that has stopped against the pit wall stands cannot push its way in", async () => {
    const { closest, stopped } = await driveAtStands("a pit box", true);
    expect(closest).toBeGreaterThan(-0.4);
    expect(stopped).toBe(true);
  }, 120_000);

  test("hitting the pit wall inside the pit lane does no damage", async () => {
    const { added, short } = await scrapePitWall();
    expect(short).toBeLessThan(0.5);
    expect(added).toBe(0);
  }, 120_000);

  test("asking for a new front wing makes the stop longer and fits it", async () => {
    const plain = driveStop(await startCircuit<RaceSystems>());
    const withWing = driveStop(await startCircuit<RaceSystems>(), {
      replaceWing: true,
    });
    expect(withWing.stopTime).toBeGreaterThan(plain.stopTime + 4.5);
    expect(withWing.stopTime).toBeLessThanOrEqual(longestStop);
    expect(withWing.wingAfter).toBe(0);
    expect(withWing.floorAfter).toBeGreaterThan(0.4);
  }, 240_000);

  test("both cars of a team stop in that team's one box, in the middle of its own garage", async () => {
    const m = await startField({ kind: sessionKind.race, laps: 1, seed: 3 });
    const pit = (
      JSON.parse(
        readFileSync(
          path.join(repoRoot, "content/tracks/hill-country/track.json"),
          "utf8",
        ),
      ) as { pitLane: { garageStart: number; garageEnd: number } }
    ).pitLane;
    const span =
      (((pit.garageEnd - pit.garageStart) % layout.length) + layout.length) %
      layout.length;
    const count = Math.floor(span / 14);
    const first = Math.floor((count - teams.length * 2) / 2);
    for (const [garage, team] of teams.entries()) {
      const player = planWeekend(team.id, 10, null).entrants[0];
      expect(player?.garage).toBe(garage);
      const centre =
        pit.garageStart + ((first + garage * 2 + 1) * span) / count;
      for (const seat of [0, 1]) {
        m._sdFieldPlayer(garage, seat, 0);
        const box = m._sdFieldPlayerBox();
        const gap = Math.abs(((box - centre) % layout.length) % layout.length);
        expect(Math.min(gap, layout.length - gap)).toBeLessThan(0.5);
      }
    }
  }, 120_000);
});
