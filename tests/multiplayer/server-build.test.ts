import { describe, expect, test } from "vitest";
import { RaceReplay } from "../../apps/api/src/race-verifier.ts";
import { idleInput, inputSlot } from "../../apps/api/src/race-inputs.ts";
import { type CarInputs, stateHash } from "../support/car-input.ts";
import {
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
});
