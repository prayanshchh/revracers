import { describe, expect, test } from "vitest";
import { RaceReplay } from "../../apps/api/src/race-verifier.ts";
import {
  type DriveModule,
  type Service,
  startDrive,
} from "../../apps/api/src/race-drive.ts";
import {
  idleInput,
  InputLog,
  inputSlot,
} from "../../apps/api/src/race-inputs.ts";
import { raceLaunch } from "../../apps/api/src/race-plan.ts";
import { type CarInputs, stateHash } from "../support/car-input.ts";
import {
  botDriver,
  type BotModule,
  botRun,
  circuits,
  clientEngine,
  planFor,
  serverEngine,
  serverFiles,
  trackFiles,
} from "../support/race-room.ts";

const setup = {
  session: 0,
  index: 1,
  compound: 0,
  knocked: 0,
  flag: 0,
  driving: { assist: true, antiLock: false, sequential: false },
};

type RaceModule = BotModule &
  DriveModule & {
    _sdCarPlace(
      index: number,
      distance: number,
      lateral: number,
      speed: number,
    ): void;
  };

interface Stats {
  _sdSessionStats(out: number): void;
}

function runnerHash(m: BotModule, index = setup.index) {
  return stateHash(m as BotModule & CarInputs, index);
}

function contacts(m: BotModule): number {
  const out = m._malloc(7 * 8);
  (m as BotModule & Stats)._sdSessionStats(out);
  return new Float64Array(m.HEAPF64.buffer, out, 1)[0] ?? 0;
}

describe("the race room's server engine", () => {
  test.each(circuits)(
    "replays a driven %s lap to the client's exact lap and sector times",
    async (track) => {
      const plan = planFor(track);
      const client = await clientEngine();
      RaceReplay.boot(client, plan, trackFiles(track)).reset();
      const driven = botRun(client, setup, track);
      expect(driven.lap.lap).toBeGreaterThan(0);

      const server = await serverEngine();
      const room = RaceReplay.boot(server, plan, serverFiles(track));
      const replayed = room.replay(setup, driven.log.entries, driven.log.tick);

      expect(replayed.lap).toBe(driven.lap.lap);
      expect(replayed.sectors).toEqual(driven.lap.sectors);
      expect(runnerHash(server)).toBe(runnerHash(client));
    },
  );

  test("agrees with the client on a driver who hits the cars parked in a full pit lane", async () => {
    const track = "hill-country";
    const plan = planFor(track, 22);
    const client = await clientEngine();
    const server = await serverEngine();
    const live = RaceReplay.boot(client, plan, trackFiles(track));
    const room = RaceReplay.boot(server, plan, serverFiles(track));
    const crash = Array.from({ length: 200 }, (_, k) => {
      const forward = k % 30 < 15;
      const values = idleInput();
      values[inputSlot.analog] = 1;
      values[inputSlot.steer] = forward ? -1 : 1;
      values[inputSlot.throttle] = forward ? 0.7 : 0;
      values[inputSlot.brake] = forward ? 0 : 1;
      return [k * 200, ...values];
    });

    for (const index of [0, 11, 14]) {
      const runner = { ...setup, index };
      live.replay(runner, crash, 40_000);
      room.replay(runner, crash, 40_000);
      expect(contacts(client)).toBeGreaterThan(0);
      expect(contacts(server)).toBe(contacts(client));
      expect(runnerHash(server, index)).toBe(runnerHash(client, index));
    }
  });

  test("keeps a pit stop in a live race identical to the client's", async () => {
    const track = "hill-country";
    const plan = planFor(track);
    const launch = raceLaunch(plan, [0, 1]);
    const client = (await clientEngine()) as RaceModule;
    const server = (await serverEngine()) as RaceModule;
    const live = startDrive(client, plan, launch, trackFiles(track));
    const room = startDrive(server, plan, launch, serverFiles(track));
    const lightsOut = launch.race.countdown * 500 + 500;
    for (const engine of [client, server]) {
      engine._sdStep(lightsOut);
      engine._sdCarPlace(0, 5150, -8, 15);
    }

    const drive = botDriver(client, track, 0.4, false);
    const log = new InputLog();
    const phases = new Set<string>();
    for (let tick = 0; tick < 14_000; tick++) {
      let services: Service[] = [];
      if (tick % 8 === 0) {
        const control = drive(log, tick);
        phases.add(control.phase);
        if (control.serviceNow)
          services = [{ tick, fuel: 30, wing: true, compound: 2 }];
      }
      const entries = log.take() ? log.entries.slice(-1) : [];
      log.advance(1);
      for (const race of [live, room]) {
        race.take(0, entries, services);
        race.step();
      }
      if (tick % 100 === 0)
        expect([tick, runnerHash(server, 0)]).toEqual([
          tick,
          runnerHash(client, 0),
        ]);
    }
    expect([...phases]).toEqual([
      "track",
      "lane",
      "boxing",
      "service",
      "release",
    ]);
  });
});
