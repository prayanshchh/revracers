import { describe, expect, test, vi } from "vitest";
import {
  type DriveModule,
  netFields,
  startDrive,
} from "../../apps/api/src/race-drive.ts";
import {
  hashEntries,
  idleInput,
  type InputEntry,
} from "../../apps/api/src/race-inputs.ts";
import { type LapResult, runState } from "../../apps/api/src/race-replay.ts";
import { raceTimes, type Verifier } from "../../apps/api/src/race-room.ts";
import { readSnapshot } from "../../apps/client/src/game/race-net.ts";
import { serverEngine, serverFiles } from "../support/race-room.ts";
import { type TestPeer, TestRace } from "../support/test-race.ts";

const field = 22;
const flyingTick = 60_000;
const doneTick = 110_000;
const driving = { assist: true, antiLock: false, sequential: false };
const human = (index: number) => `driver-${String(index)}`;

function sectorsOf(lap: number): number[] {
  return lap > 0 ? [lap * 0.3, lap * 0.4, lap * 0.3, 0] : [];
}

interface Script {
  ai: (session: number, index: number) => number;
  human: Map<string, number>;
  masks: number[];
}

function scripted(script: Script): Verifier {
  return {
    simulate: (session, knocked) => {
      script.masks.push(knocked);
      return Array.from({ length: field }, (_, index): LapResult => {
        const out = index < 31 && ((knocked >> index) & 1) === 1;
        const lap = out ? 0 : script.ai(session, index);
        return { lap, sectors: sectorsOf(lap), run: runState.done, tick: 0 };
      });
    },
    replay: (setup, entries, until) => {
      const run =
        until >= doneTick
          ? runState.done
          : until >= flyingTick
            ? runState.flying
            : runState.outLap;
      const lap =
        run === runState.done && entries.length > 0
          ? (script.human.get(
              `${String(setup.session)}:${String(setup.index)}`,
            ) ?? 0)
          : 0;
      return { lap, sectors: sectorsOf(lap), run, tick: until };
    },
  };
}

function log(last: number): InputEntry[] {
  return [
    [0, ...idleInput()],
    [last, ...idleInput().map((value, slot) => (slot === 2 ? 1 : value))],
  ];
}

async function start(race: TestRace, humans: number): Promise<TestPeer[]> {
  const tokens = await race.open("hill-country", humans);
  const peers: TestPeer[] = [];
  for (let k = 0; k < humans; k++) {
    const peer = await race.connect(tokens[human(k)] ?? "");
    peers.push(peer);
    await peer.say({ type: "ready" });
  }
  await race.pass(10_000);
  expect(peers[0]?.view().phase).toBe("session");
  return peers;
}

let runs = 0;

async function go(peer: TestPeer): Promise<number> {
  runs += 1;
  await peer.say({ type: "go", run: runs, compound: 1, driving });
  return runs;
}

async function timedLap(peer: TestPeer, lap: number): Promise<void> {
  const run = await go(peer);
  expect(peer.last("go")).toMatchObject({ run, ok: true });
  const entries = log(doneTick);
  await peer.say({ type: "inputs", run, seq: 0, entries });
  await peer.say({
    type: "lap",
    run,
    lap,
    sectors: sectorsOf(lap),
    tick: doneTick,
    count: entries.length,
    hash: hashEntries(entries),
  });
}

async function session(
  race: TestRace,
  peers: TestPeer[],
  script: Script,
  laps: [number, number][],
): Promise<void> {
  const number = peers[0]?.view().session ?? 0;
  for (const [index, lap] of laps) {
    script.human.set(`${String(number)}:${String(index)}`, lap);
    const peer = peers[index];
    if (peer) await timedLap(peer, lap);
  }
  await race.pass(0);
}

describe("race room qualifying", () => {
  test("knocks out the slowest six of humans and AI together, ties going to the earlier joiner", async () => {
    const script: Script = {
      ai: (session, index) =>
        session === 0 ? 90 + index * 0.1 : 90 + ((index * 7) % 13) * 0.1,
      human: new Map(),
      masks: [],
    };
    const race = new TestRace(() => scripted(script));
    const peers = await start(race, 4);
    const [p0, p1, , p3] = peers as [TestPeer, TestPeer, TestPeer, TestPeer];
    await session(race, peers, script, [
      [0, 91.65],
      [1, 91.65],
      [2, 89],
      [3, 89.5],
    ]);
    const first = p1.view();
    expect(first.phase).toBe("results");
    const order = first.order ?? [];
    expect(order.indexOf(0)).toBe(15);
    expect(order.indexOf(1)).toBe(16);
    expect(first.knocked).toEqual([1, 17, 18, 19, 20, 21]);
    await race.pass(20_000);
    expect(p0.view()).toMatchObject({ phase: "session", session: 1 });
    expect(script.masks[1]).toBe(
      [1, 17, 18, 19, 20, 21].reduce((mask, index) => mask | (1 << index), 0),
    );
    await go(p1);
    expect(p1.last("go")).toMatchObject({
      ok: false,
      reason: "knocked out",
    });
    expect(p1.view().rows.map((row) => row.index)).not.toContain(1);
    await session(race, peers, script, [
      [0, 89.9],
      [2, 89.95],
      [3, 95],
    ]);
    const second = p3.view();
    expect(second.order?.slice(0, 2)).toEqual([0, 2]);
    expect(second.knocked).toContain(3);
    expect(second.knocked).toHaveLength(6);
    await race.pass(20_000);
    await session(race, peers, script, [
      [0, 89.5],
      [2, 88],
    ]);
    const grid = p1.view().grid ?? [];
    expect(p1.view().phase).toBe("grid");
    expect([...grid].sort((a, b) => a - b)).toEqual(
      Array.from({ length: field }, (_, k) => k),
    );
    expect(grid.slice(0, 2)).toEqual([2, 0]);
    expect(grid.indexOf(3)).toBe(15);
    expect(grid.slice(16)).toEqual([1, 17, 18, 19, 20, 21]);
  });

  test("puts humans without a time last in join order and lets a dropped driver back out only before the timed lap", async () => {
    const script: Script = {
      ai: (_, index) => 92 + index * 0.05,
      human: new Map([["0:2", 90]]),
      masks: [],
    };
    const race = new TestRace(() => scripted(script));
    const tokens = await race.open("hill-country", 3);
    const peers = await start(race, 3);
    const [first, second, third] = peers as [TestPeer, TestPeer, TestPeer];

    const early = await go(third);
    await third.say({
      type: "inputs",
      run: early,
      seq: 0,
      entries: log(flyingTick - 500),
    });
    await race.leave(third);
    const back = await race.connect(tokens[human(2)] ?? "");
    await timedLap(back, 90);

    const late = await go(first);
    await first.say({
      type: "inputs",
      run: late,
      seq: 0,
      entries: log(flyingTick + 500),
    });
    await race.leave(first);
    const again = await race.connect(tokens[human(0)] ?? "");
    await go(again);
    expect(again.last("go")).toMatchObject({
      ok: false,
      reason: "the timed lap had started",
    });

    await race.pass(0);
    expect(back.view().rows.find((row) => row.index === 2)).toMatchObject({
      status: "official",
      lap: 90,
    });
    await go(back);
    expect(back.last("go")?.reason).toBe("already ran in this session");
    await race.leave(second);
    await race.pass(400_000);
    const returned = await race.connect(tokens[human(1)] ?? "");
    await go(returned);
    expect(returned.last("go")?.reason).toBe("the session is not open");
    const order = returned.view().order ?? [];
    expect(order[0]).toBe(2);
    expect(order.slice(-2)).toEqual([0, 1]);
    expect(returned.view().knocked).toEqual(expect.arrayContaining([0, 1]));
  });
});

function noQualifying(): Verifier {
  throw new Error("this race skips qualifying");
}

function speedOf(peer: TestPeer, index: number): number {
  const sent = peer.lastSnapshot;
  if (!sent) return Number.NaN;
  const { cars } = readSnapshot(sent);
  const at = index * netFields;
  return Math.hypot(cars[at + 6] ?? 0, cars[at + 7] ?? 0);
}

async function runRace(race: TestRace, pinging: TestPeer, startAt: number) {
  const lookAt = 18_000;
  const speeds = { quiet: Number.NaN, pinging: Number.NaN };
  for (let k = 0; k < 6000 && race.pumping; k++) {
    race.clock += 100;
    race.pump();
    const elapsed = race.clock - startAt;
    if (k % 2 === 0)
      await pinging.say({
        type: "ping",
        at: k,
        tick: Math.max(0, Math.floor(elapsed / 2)),
      });
    if (elapsed === lookAt) {
      speeds.quiet = speedOf(pinging, 0);
      speeds.pinging = speedOf(pinging, 1);
    }
  }
  return speeds;
}

describe("race room race", () => {
  test("starts once every human is on the grid, hands a silent driver to the autopilot, and ends the race after the flag even with a parked human", async () => {
    const track = "hill-country";
    const module = (await serverEngine()) as unknown as DriveModule;
    const race = new TestRace(noQualifying, {}, (plan, launch) =>
      startDrive(module, plan, launch, serverFiles(track)),
    );
    const tokens = await race.open(track, 2, { qualifying: "skip", laps: 1 });
    const quiet = await race.connect(tokens[human(0)] ?? "");
    const pinging = await race.connect(tokens[human(1)] ?? "");
    expect(quiet.view().phase).toBe("grid");
    expect(quiet.view().grid?.slice(-2)).toEqual([0, 1]);

    await quiet.say({ type: "ready", driving });
    expect(quiet.view().phase).toBe("grid");
    await pinging.say({ type: "ready", driving });
    const racing = pinging.view();
    expect(racing.phase).toBe("racing");
    const startAt = racing.startAt ?? 0;
    expect(startAt).toBe(race.clock + raceTimes.startLead);

    const restarted = new TestRace(noQualifying);
    const saved = race.saved;
    if (!saved) throw new Error("the race was not saved");
    await restarted.save(saved);
    await restarted.room.alarm();
    expect(restarted.saved).toMatchObject({
      phase: "finished",
      ended: "the race server restarted",
    });
    expect(restarted.endings).toEqual(["race-test"]);

    const speeds = await runRace(race, pinging, startAt);
    expect(speeds.quiet).toBeGreaterThan(20);
    expect(speeds.pinging).toBeLessThan(0.5);
    expect(pinging.last("pong")).toMatchObject({ start: startAt });
    await vi.waitFor(() => {
      expect(quiet.view().phase).toBe("finished");
    });
    const results = quiet.view().results ?? [];
    expect(results).toHaveLength(22);
    const parked = results.find((row) => row.index === 1);
    expect(parked).toMatchObject({
      finished: false,
      retired: true,
      position: 22,
    });
    expect(results.filter((row) => row.finished)).toHaveLength(21);
    expect(results.map((row) => row.position).sort((a, b) => a - b)).toEqual(
      Array.from({ length: 22 }, (_, k) => k + 1),
    );
    expect(race.endings).toEqual(["race-test"]);
    expect(quiet.snapshots).toBeGreaterThan(1000);
  }, 300_000);
});
