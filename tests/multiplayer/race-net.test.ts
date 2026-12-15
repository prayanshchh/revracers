import { describe, expect, test } from "vitest";
import {
  bootRaceEngine,
  type CarSync,
  type DriveModule,
  netFields,
  RaceDrive,
  snapshotTicks,
} from "../../apps/api/src/race-drive.ts";
import { InputLog, inputSize } from "../../apps/api/src/race-inputs.ts";
import { raceLaunch } from "../../apps/api/src/race-plan.ts";
import {
  type NetModule,
  OwnCar,
  readSnapshot,
  RemoteCars,
  type Snapshot,
  type Verdict,
} from "../../apps/client/src/game/race-net.ts";
import {
  type BotModule,
  clientEngine,
  planFor,
  raceBot,
  serverEngine,
  serverFiles,
  trackFiles,
} from "../support/race-room.ts";

const track = "hill-country";
const driving = { assist: true, antiLock: false, sequential: false };
const oneWay = 30;
const lead = oneWay + 5;
const inputEvery = 8;
const raceTicks = 20_000;
const closeFor = 1000;
const syncGap = 75;

type Client = BotModule & DriveModule & NetModule;

interface Mail {
  at: number;
  snapshot?: Snapshot;
  sync?: CarSync;
}

interface Run {
  verdicts: Record<Verdict, number>;
  startErrors: number[];
  startVerdicts: Verdict[];
  ownErrors: number[];
  fieldErrors: number[];
  syncs: number;
}

function gap(a: ArrayLike<number>, b: ArrayLike<number>, car: number) {
  const at = car * netFields;
  return Math.hypot(
    (a[at] ?? 0) - (b[at] ?? 0),
    (a[at + 1] ?? 0) - (b[at + 1] ?? 0),
  );
}

interface Engines {
  server: RaceDrive;
  client: Client;
  cars: number;
  lightsOut: number;
}

async function engines(slot: number): Promise<Engines> {
  const plan = planFor(track, 22);
  const humans = plan.field.entrants.map((_, k) => k);
  const rivals = humans.filter((k) => k !== 0);
  const grid = [...rivals.slice(0, slot), 0, ...rivals.slice(slot)];
  const launch = raceLaunch(plan, grid);
  const cars = plan.field.entrants.length;
  const room = (await serverEngine()) as Client;
  bootRaceEngine(room, plan, launch, serverFiles(track));
  const server = new RaceDrive(room, humans, cars);
  server.drive(0, driving);
  for (const rival of rivals) server.autopilot(rival, true);
  const client = (await clientEngine()) as Client;
  bootRaceEngine(client, plan, launch, trackFiles(track));
  client._sdFieldView(0);
  client._sdCarDriving(0, 1, 0, 0);
  const lightsOut = Math.round((launch.race.countdown * 1000) / 2);
  return { server, client, cars, lightsOut };
}

class Wire {
  readonly run: Run = {
    verdicts: { same: 0, close: 0, off: 0 },
    startVerdicts: [],
    startErrors: [],
    ownErrors: [],
    fieldErrors: [],
    syncs: 0,
  };
  private readonly remote: RemoteCars;
  private readonly own: OwnCar;
  private readonly log = new InputLog();
  private readonly bot: (log: InputLog) => void;
  private readonly input: number;
  private readonly seen: number;
  private readonly toClient: Mail[] = [];
  private readonly toServer: number[] = [];
  private readonly truth = new Map<number, Float32Array>();
  private readonly mine = new Map<number, Float64Array>();
  private asked = false;
  private lastAsk = Number.NEGATIVE_INFINITY;
  private closeSince = -1;

  constructor(private readonly e: Engines) {
    const { client, cars } = e;
    this.remote = new RemoteCars(client, 0, cars);
    this.own = new OwnCar(client, 0, cars);
    this.bot = raceBot(client, track, 0.9);
    this.input = client._malloc(inputSize * 8);
    this.seen = client._malloc(cars * netFields * 8);
  }

  race(ticks: number): Run {
    for (let k = 0; k < lead; k++) this.clientStep();
    for (let now = 0; now < ticks; now++) {
      this.serverStep(now);
      this.deliver(now);
      this.clientStep();
      this.compare();
    }
    return this.run;
  }

  private serverStep(now: number): void {
    while ((this.toServer[0] ?? Infinity) <= now) {
      this.toServer.shift();
      this.toClient.push({ at: now + oneWay, sync: this.e.server.carState(0) });
    }
    if (!this.e.server.step()) return;
    const snapshot = readSnapshot(this.e.server.snapshot());
    this.truth.set(snapshot.tick, snapshot.cars);
    this.toClient.push({ at: now + oneWay, snapshot });
  }

  private deliver(now: number): void {
    while ((this.toClient[0]?.at ?? Infinity) <= now) {
      const mail = this.toClient.shift();
      if (mail?.snapshot) {
        this.remote.heard(mail.snapshot);
        this.judge(mail.snapshot, now);
      }
      if (mail?.sync) {
        this.own.adopt(mail.sync, this.log.tick);
        this.run.syncs += 1;
        this.asked = false;
        this.closeSince = -1;
      }
    }
  }

  private drive(): void {
    const { client } = this.e;
    this.bot(this.log);
    const values = this.log.take();
    const entry = this.log.entries.at(-1);
    if (!values || !entry) return;
    this.own.logged(entry);
    expect(this.e.server.take(0, [entry], [])).toBeNull();
    new Float64Array(client.HEAPF64.buffer, this.input, inputSize).set(values);
    client._sdCarInput(0, this.input);
  }

  private clientStep(): void {
    const { client, cars } = this.e;
    if (this.log.tick % inputEvery === 0) this.drive();
    this.remote.pose(this.log.tick);
    client._sdStep(1);
    this.log.advance(1);
    if (this.log.tick % snapshotTicks !== 0) return;
    this.own.record(this.log.tick);
    client._sdCarsNet(this.seen);
    this.mine.set(
      this.log.tick,
      new Float64Array(
        client.HEAPF64.buffer,
        this.seen,
        cars * netFields,
      ).slice(),
    );
  }

  private judge(snapshot: Snapshot, now: number): void {
    const verdict = this.own.verdict(snapshot, 0);
    if (!verdict) return;
    this.run.verdicts[verdict] += 1;
    if (snapshot.tick < this.e.lightsOut) {
      this.run.startVerdicts.push(verdict);
      this.run.startErrors.push(this.own.error);
    }
    this.run.ownErrors.push(this.own.error);
    if (verdict === "same") this.closeSince = -1;
    else if (this.closeSince < 0) this.closeSince = snapshot.tick;
    const due = verdict === "off" || snapshot.tick - this.closeSince > closeFor;
    if (!due || this.asked || now - this.lastAsk <= syncGap) return;
    this.asked = true;
    this.lastAsk = now;
    this.toServer.push(now + oneWay);
  }

  private compare(): void {
    for (const [tick, field] of this.truth) {
      const ours = this.mine.get(tick);
      if (!ours) continue;
      this.truth.delete(tick);
      this.mine.delete(tick);
      if (tick < this.e.lightsOut) continue;
      for (let car = 1; car < this.e.cars; car++)
        this.run.fieldErrors.push(gap(ours, field, car));
    }
  }
}

function mean(values: number[]): number {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

describe("race netcode over a 120 ms round trip against the room's engine", () => {
  test("a driver starting mid-pack in a 22-driver race keeps their predicted car on the room's car and sees the field where the room has it", async () => {
    const run = new Wire(await engines(10)).race(raceTicks);
    expect(run.startVerdicts.length).toBeGreaterThan(100);
    expect(run.startVerdicts).not.toContain("off");
    expect(Math.max(...run.startErrors)).toBe(0);
    expect(run.verdicts.close + run.verdicts.off).toBeGreaterThan(0);
    expect(run.ownErrors.length).toBeGreaterThan(1000);
    expect(mean(run.ownErrors)).toBeLessThan(0.03);
    expect(Math.max(...run.ownErrors)).toBeLessThan(3);
    expect(run.syncs).toBeGreaterThan(0);
    expect(run.syncs).toBeLessThan(40);
    expect(run.fieldErrors.length).toBeGreaterThan(20_000);
    expect(mean(run.fieldErrors)).toBeLessThan(0.2);
    expect(Math.max(...run.fieldErrors)).toBeLessThan(3);
  }, 300_000);
});
