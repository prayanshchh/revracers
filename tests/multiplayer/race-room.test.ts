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
import { runState } from "../../apps/api/src/race-replay.ts";
import { raceTimes, type Verifier } from "../../apps/api/src/race-room.ts";
import { readSnapshot } from "../../apps/client/src/game/race-net.ts";
import { planFor, serverEngine, serverFiles } from "../support/race-room.ts";
import { type TestPeer, TestRace } from "../support/test-race.ts";

const flyingTick = 60_000;
const doneTick = 110_000;
const driving = { assist: true, antiLock: false, sequential: false };
const human = (index: number) => `driver-${String(index)}`;
const plan = {
  window: planFor("hill-country").window * 1000,
  overtime: planFor("hill-country").overtime * 1000,
};

function sectorsOf(lap: number): number[] {
  return lap > 0 ? [lap * 0.3, lap * 0.4, lap * 0.3, 0] : [];
}

interface Mark {
  tick: number;
  lap: number;
  done: boolean;
}

type Script = Map<string, Mark[]>;

function scripted(script: Script): Verifier {
  return {
    replay: (setup, entries, until) => {
      const marks = script.get(
        `${String(setup.session)}:${String(setup.index)}`,
      );
      const mark = marks?.findLast((each) => each.tick <= until);
      const run = mark
        ? mark.done
          ? runState.done
          : runState.flying
        : until >= flyingTick
          ? runState.flying
          : runState.outLap;
      const lap = mark && entries.length > 0 ? mark.lap : 0;
      return { lap, sectors: sectorsOf(lap), run, tick: until };
    },
  };
}

function log(from: number, last: number): InputEntry[] {
  return [
    [from, ...idleInput()],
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

async function claim(
  peer: TestPeer,
  run: number,
  entries: InputEntry[],
  mark: Mark,
): Promise<void> {
  await peer.say({
    type: "lap",
    run,
    lap: mark.lap,
    sectors: sectorsOf(mark.lap),
    tick: mark.tick,
    count: entries.length,
    hash: hashEntries(entries),
    done: mark.done,
  });
}

async function timedLap(
  peer: TestPeer,
  script: Script,
  lap: number,
): Promise<void> {
  const mark = { tick: doneTick, lap, done: true };
  script.set(`${String(peer.view().session)}:${String(peerIndex(peer))}`, [
    mark,
  ]);
  const run = await go(peer);
  expect(peer.last("go")).toMatchObject({ run, ok: true });
  const entries = log(0, doneTick);
  await peer.say({ type: "inputs", run, seq: 0, entries });
  await claim(peer, run, entries, mark);
}

function peerIndex(peer: TestPeer): number {
  return Number((peer.driverId ?? "").replace("driver-", ""));
}

async function lapEveryone(peers: TestPeer[], script: Script): Promise<void> {
  const out = peers[0]?.view().eliminated ?? [];
  for (const peer of peers)
    if (!out.includes(peerIndex(peer)))
      await timedLap(peer, script, 90 + peerIndex(peer) * 0.1);
}

describe("race room qualifying", () => {
  test.each([
    [3, [[]]],
    [10, [[]]],
    [11, [[10], []]],
    [16, [[10, 11, 12, 13, 14, 15], []]],
    [17, [[16], [10, 11, 12, 13, 14, 15], []]],
    [22, [[16, 17, 18, 19, 20, 21], [10, 11, 12, 13, 14, 15], []]],
  ])(
    "holds as many sessions as %i drivers need and knocks out the slowest down to 16 and then 10",
    async (count, knockouts) => {
      const script: Script = new Map();
      const race = new TestRace(() => scripted(script));
      const peers = await start(race, count);
      for (const [session, knocked] of knockouts.entries()) {
        const first = peers[0];
        expect(first?.view()).toMatchObject({ phase: "session", session });
        await lapEveryone(peers, script);
        await race.pass(0);
        expect(first?.view().knocked).toEqual(knocked);
        if (session < knockouts.length - 1) await race.pass(20_000);
      }
      const view = peers[0]?.view();
      expect(view?.phase).toBe("grid");
      expect(view?.grid).toEqual(Array.from({ length: count }, (_, k) => k));
    },
  );

  test("times every lap until the flag, keeps the best one, and waits for a lap that started before the flag", async () => {
    const script: Script = new Map([
      [
        "0:0",
        [
          { tick: doneTick, lap: 92, done: false },
          { tick: 160_000, lap: 91, done: true },
        ],
      ],
      ["0:1", [{ tick: doneTick, lap: 93, done: false }]],
    ]);
    const race = new TestRace(() => scripted(script));
    const [fast, late, idle] = (await start(race, 3)) as [
      TestPeer,
      TestPeer,
      TestPeer,
    ];
    const opened = race.clock;

    const run = await go(fast);
    expect(fast.last("go")?.setup?.flag).toBe(plan.window / 1000);
    await fast.say({ type: "flying", run });
    const firstLap = log(0, doneTick);
    await fast.say({ type: "inputs", run, seq: 0, entries: firstLap });
    await claim(fast, run, firstLap, { tick: doneTick, lap: 92, done: false });
    const onwards = log(doneTick + 10, 160_000);
    await fast.say({ type: "inputs", run, seq: 1, entries: onwards });
    await race.pass(0);
    expect(idle.view().rows.find((row) => row.index === 0)).toMatchObject({
      status: "flying",
      lap: 92,
    });
    await claim(fast, run, [...firstLap, ...onwards], {
      tick: 160_000,
      lap: 91,
      done: true,
    });
    await go(fast);
    expect(fast.last("go")?.reason).toBe("already ran in this session");

    const lateRun = await go(late);
    await late.say({ type: "flying", run: lateRun });
    const lateLap = log(0, doneTick);
    await late.say({ type: "inputs", run: lateRun, seq: 0, entries: lateLap });
    await claim(late, lateRun, lateLap, {
      tick: doneTick,
      lap: 93,
      done: false,
    });

    await race.pass(opened + plan.window + 1000 - race.clock);
    expect(idle.view()).toMatchObject({ phase: "session", order: null });
    await go(idle);
    expect(idle.last("go")?.reason).toBe("the session is not open");

    await race.pass(plan.overtime);
    const done = idle.view();
    expect(done.phase).toBe("grid");
    expect(done.grid).toEqual([0, 1, 2]);
    expect(done.laps).toEqual({ 0: 91, 1: 93 });
  });

  test("puts drivers without a time last in join order and lets a dropped driver back out only before the timed lap", async () => {
    const script: Script = new Map();
    const race = new TestRace(() => scripted(script));
    const tokens = await race.open("hill-country", 3);
    const peers = await start(race, 3);
    const [first, second, third] = peers as [TestPeer, TestPeer, TestPeer];

    const early = await go(third);
    await third.say({
      type: "inputs",
      run: early,
      seq: 0,
      entries: log(0, flyingTick - 500),
    });
    await race.leave(third);
    const back = await race.connect(tokens[human(2)] ?? "");
    await timedLap(back, script, 90);

    const late = await go(first);
    await first.say({
      type: "inputs",
      run: late,
      seq: 0,
      entries: log(0, flyingTick + 500),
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
    await race.pass(plan.window + plan.overtime);
    const returned = await race.connect(tokens[human(1)] ?? "");
    await go(returned);
    expect(returned.last("go")?.reason).toBe("the session is not open");
    expect(returned.view().grid).toEqual([2, 0, 1]);
  });
});

describe("race room lines", () => {
  test("the room stays awake while a run's inputs are only in its memory, and sleeps before the first run and after the session", async () => {
    const script: Script = new Map();
    const race = new TestRace(() => scripted(script));
    const [first, second] = (await start(race, 2)) as [TestPeer, TestPeer];
    expect(race.pumping).toBe(false);
    await go(second);
    await race.leave(first);
    await race.leave(second);
    expect(race.pumping).toBe(true);
    await race.pass(plan.window + plan.overtime);
    expect(race.saved?.phase).toBe("grid");
    expect(race.pumping).toBe(false);
  });

  test("a driver whose line comes back keeps the lap they already had, and neither the old line nor a slower attempt from the same page can speak for them again", async () => {
    const script: Script = new Map();
    const race = new TestRace(() => scripted(script));
    const tokens = await race.open("hill-country", 2);
    const token = tokens[human(0)] ?? "";
    const [old] = (await start(race, 2)) as [TestPeer, TestPeer];
    const lap = { tick: doneTick, lap: 90, done: false };
    script.set("0:0", [lap]);
    const run = await go(old);
    const entries = log(0, doneTick);
    await old.say({ type: "inputs", run, seq: 0, entries });
    race.clock += doneTick * 2;
    await claim(old, run, entries, lap);
    await race.pass(60_000);

    const back = await race.connect(token, { page: "one", turn: 3 });
    expect(old.closed).toBe(true);
    await claim(back, run, entries, lap);
    await race.pass(0);
    expect(back.last("state")?.mine).toMatchObject({ outcome: "verified" });

    await old.say({ type: "inputs", run, seq: 5, entries: [] });
    expect(old.heard.filter(({ type }) => type === "ack")).toHaveLength(1);
    const slower = await race.connect(token, { page: "one", turn: 2 });
    expect(slower.closed).toBe(true);
    expect(back.closed).toBe(false);
    const other = await race.connect(token, { page: "two", turn: 1 });
    expect(back.closed).toBe(true);
    expect(other.view().connected).toEqual([0, 1]);
  });
});

describe("race room restarts", () => {
  test("only the host can restart qualifying, which wipes every time, brings knocked-out drivers back and opens the first session again once everyone has reloaded", async () => {
    const script: Script = new Map();
    const race = new TestRace(() => scripted(script));
    const peers = await start(race, 11);
    const [host, guest] = peers as [TestPeer, TestPeer];
    await lapEveryone(peers, script);
    await race.pass(0);
    expect(host.view().knocked).toEqual([10]);
    await race.pass(20_000);
    expect(host.view()).toMatchObject({ phase: "session", session: 1 });

    await guest.say({ type: "restart", what: "qualifying" });
    expect(host.view()).toMatchObject({ phase: "session", restarts: 0 });
    await host.say({ type: "restart", what: "race" });
    expect(host.view()).toMatchObject({ phase: "session", restarts: 0 });

    await host.say({ type: "restart", what: "qualifying" });
    expect(guest.view()).toMatchObject({
      phase: "loading",
      session: 0,
      restarts: 1,
      restarted: "qualifying",
      eliminated: [],
      grid: null,
    });
    for (const peer of peers.slice(0, -1)) await peer.say({ type: "ready" });
    expect(guest.view().phase).toBe("loading");
    await peers.at(-1)?.say({ type: "ready" });
    await race.pass(10_000);
    const fresh = guest.view();
    expect(fresh).toMatchObject({ phase: "session", session: 0 });
    expect(fresh.rows).toHaveLength(11);
    expect(fresh.rows.every((row) => row.status === "garage")).toBe(true);
    const knocked = peers[10] as TestPeer;
    const run = await go(knocked);
    expect(knocked.last("go")).toMatchObject({ run, ok: true });
  });

  test("only the host can restart a race under way, which sends everyone back to the same grid and starts again once they are all there", async () => {
    const track = "hill-country";
    const module = (await serverEngine()) as unknown as DriveModule;
    const race = new TestRace(noLaps, {}, (plan, launch) =>
      startDrive(module, plan, launch, serverFiles(track)),
    );
    const tokens = await race.open(track, 2, { laps: 1 });
    const host = await race.connect(tokens[human(0)] ?? "");
    const guest = await race.connect(tokens[human(1)] ?? "");
    await host.say({ type: "ready" });
    await guest.say({ type: "ready" });
    await race.pass(10_000);
    await race.pass(plan.window);
    const grid = host.view().grid;
    await host.say({ type: "ready", driving });
    await guest.say({ type: "ready", driving });
    expect(host.view().phase).toBe("racing");
    for (let k = 0; k < 50; k++) {
      race.clock += 100;
      race.pump();
    }

    await guest.say({ type: "restart", what: "race" });
    await host.say({ type: "restart", what: "qualifying" });
    expect(guest.view()).toMatchObject({ phase: "racing", restarts: 0 });

    await host.say({ type: "restart", what: "race" });
    expect(guest.view()).toMatchObject({
      phase: "grid",
      grid,
      startAt: null,
      restarts: 1,
      restarted: "race",
    });
    expect(race.pumping).toBe(false);
    await host.say({ type: "ready", driving });
    expect(guest.view().phase).toBe("grid");
    await guest.say({ type: "ready", driving });
    const again = guest.view();
    expect(again.phase).toBe("racing");
    expect(again.startAt).toBe(race.clock + raceTimes.startLead);
    expect(race.pumping).toBe(true);
    expect(race.endings).toEqual([]);
  }, 300_000);
});

function noLaps(): Verifier {
  throw new Error("nobody drives a qualifying lap in this race");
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
    const race = new TestRace(noLaps, {}, (plan, launch) =>
      startDrive(module, plan, launch, serverFiles(track)),
    );
    const tokens = await race.open(track, 2, { laps: 1 });
    const quiet = await race.connect(tokens[human(0)] ?? "");
    const pinging = await race.connect(tokens[human(1)] ?? "");
    await quiet.say({ type: "ready" });
    await pinging.say({ type: "ready" });
    await race.pass(10_000);
    await race.pass(plan.window);
    expect(quiet.view().phase).toBe("grid");
    expect(quiet.view().grid).toEqual([0, 1]);

    await quiet.say({ type: "ready", driving });
    expect(quiet.view().phase).toBe("grid");
    await pinging.say({ type: "ready", driving });
    const racing = pinging.view();
    expect(racing.phase).toBe("racing");
    const startAt = racing.startAt ?? 0;
    expect(startAt).toBe(race.clock + raceTimes.startLead);

    const restarted = new TestRace(noLaps);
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
    expect(speeds.quiet).toBeGreaterThan(10);
    expect(speeds.pinging).toBeLessThan(0.5);
    expect(pinging.last("pong")).toMatchObject({ start: startAt });
    await vi.waitFor(() => {
      expect(quiet.view().phase).toBe("finished");
    });
    const results = quiet.view().results ?? [];
    expect(results).toHaveLength(2);
    expect(results.find((row) => row.index === 1)).toMatchObject({
      finished: false,
      retired: true,
      position: 2,
    });
    expect(results.find((row) => row.index === 0)).toMatchObject({
      finished: true,
      position: 1,
    });
    expect(race.endings).toEqual(["race-test"]);
    expect(quiet.snapshots).toBeGreaterThan(1000);
  }, 300_000);
});
