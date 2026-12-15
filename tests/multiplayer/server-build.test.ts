import { describe, expect, test } from "vitest";
import { RaceReplay } from "../../apps/api/src/race-verifier.ts";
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

function runnerHash(m: BotModule) {
  return stateHash(m as BotModule & CarInputs, setup.index);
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
});
