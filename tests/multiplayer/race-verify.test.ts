import { describe, expect, test } from "vitest";
import { hashEntries } from "../../apps/api/src/race-inputs.ts";
import {
  LapReader,
  runState,
  type RunSetup,
} from "../../apps/api/src/race-replay.ts";
import { RaceReplay } from "../../apps/api/src/race-verifier.ts";
import {
  type BotModule,
  type BotRun,
  botRun,
  clientEngine,
  planFor,
  serverEngine,
  serverFiles,
  trackFiles,
} from "../support/race-room.ts";
import { type TestPeer, TestRace } from "../support/test-race.ts";

const track = "hill-country";
const driving = { assist: true, antiLock: false, sequential: false };
const batch = 400;
const multiLapWindow = 300_000;

interface FirstLap {
  lap: number;
  sectors: number[];
  tick: number;
  count: number;
}

async function drive(
  client: BotModule,
  start: RaceReplay,
  peer: TestPeer,
  run: number,
): Promise<{ setup: RunSetup; driven: BotRun; first: FirstLap | null }> {
  await peer.say({ type: "go", run, compound: 1, driving });
  const setup = peer.last("go")?.setup;
  if (!setup) throw new Error("the room did not start the run");
  start.reset();
  const reader = new LapReader(client);
  let first: FirstLap | null = null;
  const driven = botRun(client, setup, track, 0.8, (log) => {
    const now = reader.lap(setup.index, log.tick);
    if (!first && now.lap > 0 && now.run === runState.flying)
      first = {
        lap: now.lap,
        sectors: now.sectors,
        tick: log.tick,
        count: log.entries.length,
      };
    return false;
  });
  return { setup, driven, first };
}

async function send(
  peer: TestPeer,
  run: number,
  entries: number[][],
): Promise<void> {
  for (let seq = 0; seq * batch < entries.length; seq++)
    await peer.say({
      type: "inputs",
      run,
      seq,
      entries: entries.slice(seq * batch, (seq + 1) * batch),
    });
}

describe("race room lap checks with the server engine", () => {
  test("keeps an honest driver's best lap, checked after each lap and at the flag, and deletes a lying, an edited and a broken one", async () => {
    const plan = planFor(track, 4);
    const client = await clientEngine();
    const start = RaceReplay.boot(client, plan, trackFiles(track));
    const race = new TestRace(
      async (room) =>
        RaceReplay.boot(await serverEngine(), room, serverFiles(track)),
      { window: multiLapWindow },
    );
    const tokens = await race.open(track, 4);
    const peers: TestPeer[] = [];
    for (const token of Object.values(tokens)) {
      const peer = await race.connect(token);
      await peer.say({ type: "ready" });
      peers.push(peer);
    }
    await race.pass(10_000);
    const [honest, liar, editor, forger] = peers as [
      TestPeer,
      TestPeer,
      TestPeer,
      TestPeer,
    ];

    const fair = await drive(client, start, honest, 1);
    const { log, lap } = fair.driven;
    const first = fair.first;
    if (!first) throw new Error("the bot never finished a timed lap");
    expect(lap.lap).toBeLessThan(first.lap);
    expect(log.tick * 0.002).toBeGreaterThan(fair.setup.flag);
    await send(honest, 1, log.entries);
    const early = log.entries.slice(0, first.count);
    await honest.say({
      type: "lap",
      run: 1,
      lap: first.lap,
      sectors: first.sectors,
      tick: first.tick,
      count: early.length,
      hash: hashEntries(early),
      done: false,
    });
    await race.pass(0);
    expect(race.lines).toEqual([]);
    expect(honest.view().rows.find((row) => row.index === 0)).toMatchObject({
      status: "out",
      lap: first.lap,
    });
    await honest.say({
      type: "lap",
      run: 1,
      lap: lap.lap,
      sectors: lap.sectors,
      tick: log.tick,
      count: log.entries.length,
      hash: log.hash,
      done: true,
    });

    const lying = (await drive(client, start, liar, 2)).driven;
    await send(liar, 2, lying.log.entries);
    await liar.say({
      type: "lap",
      run: 2,
      lap: lying.lap.lap - 0.5,
      sectors: lying.lap.sectors.map((time, k) =>
        k === 0 ? time - 0.5 : time,
      ),
      tick: lying.log.tick,
      count: lying.log.entries.length,
      hash: lying.log.hash,
      done: true,
    });

    const edited = (await drive(client, start, editor, 3)).driven;
    const changed = edited.log.entries.map((entry, k) =>
      k > edited.log.entries.length / 3 && k < edited.log.entries.length / 2
        ? entry.map((value, slot) => (slot === 2 ? value * 0.97 : value))
        : entry,
    );
    await send(editor, 3, changed);
    await editor.say({
      type: "lap",
      run: 3,
      lap: edited.lap.lap,
      sectors: edited.lap.sectors,
      tick: edited.log.tick,
      count: changed.length,
      hash: hashEntries(changed),
      done: true,
    });

    const broken = (await drive(client, start, forger, 4)).driven;
    await send(forger, 4, broken.log.entries);
    await forger.say({
      type: "lap",
      run: 4,
      lap: broken.lap.lap,
      sectors: broken.lap.sectors,
      tick: broken.log.tick,
      count: broken.log.entries.length,
      hash: broken.log.hash ^ 1,
      done: true,
    });

    await race.pass(0);
    const rows = new Map(honest.view().rows.map((row) => [row.index, row]));
    expect(rows.get(0)).toMatchObject({ status: "official", lap: lap.lap });
    expect(rows.get(0)?.sectors).toEqual(lap.sectors);
    for (const index of [1, 2, 3])
      expect(rows.get(index)?.status).toBe("deleted");
    expect(race.lines).toHaveLength(3);
    expect(race.lines.join("\n")).toMatch(
      /driver-1 run 2 deleted: the replay gave/,
    );
    expect(race.lines.join("\n")).toMatch(
      /driver-2 run 3 deleted: the replay (gave|did not finish)/,
    );
    expect(race.lines.join("\n")).toMatch(
      /driver-3 run 4 deleted: the input log does not match the lap/,
    );
  }, 300_000);
});
