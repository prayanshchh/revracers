import type { Entrant } from "./lobby.ts";
import type { Peer } from "./lobby-room.ts";
import type { RaceSettings } from "./lobby-settings.ts";
import type { RaceDrive, Standing } from "./race-drive.ts";
import type { LiveMessage } from "./race-live.ts";
import { hashEntries, type InputEntry, wellFormed } from "./race-inputs.ts";
import {
  type LiveCommand,
  liveCommand,
  LiveRace,
  type LiveTimes,
  liveTimes,
} from "./race-live.ts";
import {
  backOfGrid,
  type Launch,
  planRace,
  type RacePlan,
  raceLaunch,
} from "./race-plan.ts";
import {
  type Driving,
  knockedMask,
  type LapResult,
  type RunSetup,
  runState,
} from "./race-replay.ts";
import {
  classify,
  finalGrid,
  knockedOut,
  sessionCount,
} from "./race-standings.ts";

export interface RaceOpen {
  id: string;
  settings: RaceSettings;
  drivers: Entrant[];
  tokens: Record<string, string>;
}

export interface Verifier {
  simulate(session: number, knocked: number): LapResult[];
  replay(setup: RunSetup, entries: InputEntry[], until: number): LapResult;
}

export interface RacePort {
  readonly fingerprint: string;
  load(): Promise<RaceState | null>;
  save(state: RaceState): Promise<void>;
  erase(): Promise<void>;
  peers(): Peer[];
  wake(at: number | null): Promise<void>;
  verifier(plan: RacePlan): Promise<Verifier>;
  racer(plan: RacePlan, launch: Launch): Promise<RaceDrive>;
  every(ms: number, work: () => void): () => void;
  ended(id: string): void;
  log(line: string): void;
}

export interface RaceTimes {
  loadWait: number;
  countdown: number;
  results: number;
  slack: number;
  keep: number;
  window: number | null;
  startLead: number;
  pumpEvery: number;
  watch: number;
  live: LiveTimes;
}

export const raceTimes: RaceTimes = {
  loadWait: 150_000,
  countdown: 10_000,
  results: 20_000,
  slack: 20_000,
  keep: 600_000,
  window: null,
  startLead: 4000,
  pumpEvery: 4,
  watch: 60_000,
  live: liveTimes,
};

type RacePhase =
  | "loading"
  | "countdown"
  | "session"
  | "results"
  | "grid"
  | "racing"
  | "finished";

type Outcome = "running" | "claimed" | "verified" | "deleted" | "abandoned";

interface Claim {
  lap: number;
  sectors: number[];
  tick: number;
  count: number;
  hash: number;
  at: number;
}

export interface RunRecord {
  driver: string;
  run: number;
  setup: RunSetup;
  startedAt: number;
  claim: Claim | null;
  outcome: Outcome;
  official: { lap: number; sectors: number[] } | null;
  reason: string | null;
}

interface AiLap {
  index: number;
  lap: number;
  sectors: number[];
  revealAt: number;
}

interface SessionState {
  number: number;
  opensAt: number;
  closesAt: number;
  ai: AiLap[];
  runs: RunRecord[];
  order: number[] | null;
  knocked: number[];
}

export interface RaceState {
  id: string;
  plan: RacePlan;
  tokens: Record<string, string>;
  phase: RacePhase;
  session: number;
  createdAt: number;
  until: number | null;
  ready: string[];
  eliminated: number[];
  sessions: SessionState[];
  queue: string[];
  grid: number[] | null;
  starters: Record<string, Driving>;
  startAt: number | null;
  results: Standing[] | null;
  ended: string | null;
}

type RowStatus =
  "garage" | "out" | "flying" | "checking" | "official" | "deleted" | "none";

export interface TowerRow {
  index: number;
  human: boolean;
  lap: number | null;
  sectors: (number | null)[];
  status: RowStatus;
  revealAt: number | null;
}

export interface RaceView {
  phase: RacePhase;
  session: number;
  now: number;
  until: number | null;
  opensAt: number | null;
  closesAt: number | null;
  eliminated: number[];
  rows: TowerRow[];
  order: number[] | null;
  knocked: number[];
  grid: number[] | null;
  laps: Record<number, number>;
  connected: number[];
  startAt: number | null;
  results: Standing[] | null;
  ended: string | null;
}

export interface YourRun {
  run: number;
  outcome: Outcome;
  setup: RunSetup;
  reason: string | null;
}

export type RaceMessage =
  | {
      type: "welcome";
      you: string;
      index: number;
      plan: RacePlan;
    }
  | { type: "state"; race: RaceView; mine: YourRun | null }
  | {
      type: "go";
      run: number;
      ok: boolean;
      setup: RunSetup | null;
      reason: string | null;
    }
  | { type: "ack"; run: number; seq: number }
  | { type: "refused"; reason: string }
  | LiveMessage;

export type RaceCommand =
  | { type: "ready"; driving?: Driving }
  | LiveCommand
  | { type: "go"; run: number; compound: number; driving: Driving }
  | { type: "inputs"; run: number; seq: number; entries: InputEntry[] }
  | { type: "sector"; run: number; sector: number; time: number }
  | { type: "flying"; run: number }
  | {
      type: "lap";
      run: number;
      lap: number;
      sectors: number[];
      tick: number;
      count: number;
      hash: number;
    };

interface Live {
  run: number;
  entries: InputEntry[];
  seq: number;
  hash: number;
  lastTick: number;
  sectors: (number | null)[];
  flying: boolean;
  broken: string | null;
}

const maxCommand = 400_000;
const maxSectors = 4;
const compounds = 5;
const stepSeconds = 0.002;
const revealFrom = 0.35;
const revealSpan = 0.55;
const refusedCode = 4003;

const socketPath = /^\/api\/race\/([A-Za-z0-9-]{1,64})\/socket$/;

export interface RaceSocket {
  id: string;
  token: string;
  engine: string;
}

export function raceSocketPath(url: string): boolean {
  return socketPath.test(new URL(url, "http://site").pathname);
}

export function raceSocket(url: string): RaceSocket | null {
  const address = new URL(url, "http://site");
  const id = socketPath.exec(address.pathname)?.[1];
  const token = address.searchParams.get("token");
  const engine = address.searchParams.get("engine") ?? "";
  return id && token ? { id, token, engine } : null;
}

function finite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function numbers(value: unknown, most: number): value is number[] {
  return Array.isArray(value) && value.length <= most && value.every(finite);
}

function drivingOf(value: unknown): Driving | null {
  if (typeof value !== "object" || value === null) return null;
  const { assist, antiLock, sequential } = value as Record<string, unknown>;
  return typeof assist === "boolean" &&
    typeof antiLock === "boolean" &&
    typeof sequential === "boolean"
    ? { assist, antiLock, sequential }
    : null;
}

type Fields = Record<string, unknown>;

const runCommands = new Map<
  unknown,
  (value: Fields, run: number) => RaceCommand | null
>([
  [
    "go",
    (value, run) => {
      const driving = drivingOf(value["driving"]);
      const compound = value["compound"];
      return driving && Number.isInteger(compound)
        ? { type: "go", run, compound: compound as number, driving }
        : null;
    },
  ],
  [
    "inputs",
    (value, run) => {
      const { seq, entries } = value;
      return Number.isInteger(seq) && Array.isArray(entries)
        ? {
            type: "inputs",
            run,
            seq: seq as number,
            entries: entries as InputEntry[],
          }
        : null;
    },
  ],
  [
    "sector",
    (value, run) => {
      const { sector, time } = value;
      return Number.isInteger(sector) && finite(time)
        ? { type: "sector", run, sector: sector as number, time }
        : null;
    },
  ],
  ["flying", (_, run) => ({ type: "flying", run })],
  ["lap", lapCommand],
]);

function lapCommand(value: Fields, run: number): RaceCommand | null {
  const { lap, sectors, tick, count, hash } = value;
  return finite(lap) &&
    numbers(sectors, maxSectors) &&
    Number.isInteger(tick) &&
    Number.isInteger(count) &&
    Number.isInteger(hash)
    ? {
        type: "lap",
        run,
        lap,
        sectors,
        tick: tick as number,
        count: count as number,
        hash: hash as number,
      }
    : null;
}

function fields(text: string): Fields | null {
  if (text.length > maxCommand) return null;
  try {
    const value: unknown = JSON.parse(text);
    return typeof value === "object" && value !== null
      ? (value as Fields)
      : null;
  } catch {
    return null;
  }
}

function parse(text: string): RaceCommand | null {
  const value = fields(text);
  if (!value) return null;
  const live = liveCommand(value);
  if (live) return live;
  if (value["type"] === "ready") {
    const driving = drivingOf(value["driving"]);
    return driving ? { type: "ready", driving } : { type: "ready" };
  }
  const read = runCommands.get(value["type"]);
  const run = value["run"];
  return read && Number.isInteger(run) ? read(value, run as number) : null;
}

function sameNumbers(a: number[], b: number[]): boolean {
  return a.length === b.length && a.every((value, k) => value === b[k]);
}

function seededOrder(count: number, seed: number): number[] {
  const order = Array.from({ length: count }, (_, k) => k);
  let state = seed >>> 0 || 1;
  for (let k = count - 1; k > 0; k--) {
    state = Math.imul(state ^ (state >>> 15), 0x2c1b3c6d) >>> 0;
    state = (state + 0x6d2b79f5) >>> 0;
    const pick = state % (k + 1);
    [order[k], order[pick]] = [order[pick] ?? 0, order[k] ?? 0];
  }
  return order;
}

type RunRow = Pick<TowerRow, "lap" | "sectors" | "status">;

function verifiedRow(record: RunRecord): RunRow {
  const lap = record.official?.lap ?? 0;
  return lap > 0
    ? { lap, sectors: record.official?.sectors ?? [], status: "official" }
    : { lap: null, sectors: [], status: "deleted" };
}

function claimedRow(record: RunRecord): RunRow {
  return {
    lap: record.claim?.lap ?? null,
    sectors: record.claim?.sectors ?? [],
    status: "checking",
  };
}

function sessionFields(
  session: SessionState | undefined,
): Pick<RaceView, "opensAt" | "closesAt" | "order" | "knocked"> {
  return session
    ? {
        opensAt: session.opensAt,
        closesAt: session.closesAt,
        order: session.order,
        knocked: session.knocked,
      }
    : { opensAt: null, closesAt: null, order: null, knocked: [] };
}

export function turnAway(peer: Peer, reason: string): void {
  const message: RaceMessage = { type: "refused", reason };
  peer.send(JSON.stringify(message));
  peer.close(refusedCode, reason);
}

export function newToken(): string {
  const bytes = new Uint8Array(18);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_");
}

const racePhases = new Set<RacePhase>(["racing", "finished"]);

function ready(
  state: RaceState,
  driver: string,
  driving: Driving | undefined,
): boolean {
  if (driving && state.phase === "grid") {
    if (state.starters[driver]) return false;
    state.starters[driver] = driving;
    return true;
  }
  if (state.ready.includes(driver)) return false;
  state.ready.push(driver);
  return true;
}

export function raceLobby(id: string): string {
  const cut = id.lastIndexOf("-");
  return cut > 0 ? id.slice(0, cut) : id;
}

export class RaceRoom {
  private readonly live = new Map<string, Live>();
  private race: LiveRace | null = null;
  private stopPump: (() => void) | null = null;
  private starting = false;

  constructor(
    private readonly port: RacePort,
    private readonly now: () => number = Date.now,
    private readonly times: RaceTimes = raceTimes,
  ) {}

  async open(setup: RaceOpen): Promise<RacePlan> {
    const known = await this.port.load();
    if (known) return known.plan;
    const created = this.now();
    const plan = planRace(
      setup.settings,
      setup.drivers,
      created % 2_147_483_647,
      new Date(created),
    );
    const tokens = Object.fromEntries(
      Object.entries(setup.tokens).map(([driver, token]) => [token, driver]),
    );
    const qualifying = plan.race.qualifying;
    const state: RaceState = {
      id: setup.id,
      plan,
      tokens,
      phase: qualifying ? "loading" : "grid",
      session: 0,
      createdAt: created,
      until: created + this.times.loadWait,
      ready: [],
      eliminated: [],
      sessions: [],
      queue: [],
      grid: qualifying ? null : backOfGrid(plan),
      starters: {},
      startAt: null,
      results: null,
      ended: null,
    };
    await this.port.save(state);
    await this.port.wake(state.until);
    return plan;
  }

  async join(asked: RaceSocket, peer: Peer): Promise<void> {
    const state = await this.port.load();
    const driver = state?.tokens[asked.token];
    if (!state || !driver) {
      turnAway(peer, state ? "ticket" : "gone");
      return;
    }
    if (asked.engine !== this.port.fingerprint) {
      turnAway(peer, "engine");
      return;
    }
    for (const other of this.port.peers())
      if (other.key !== peer.key && other.driverId === driver)
        turnAway(other, "replaced");
    peer.identify(driver);
    const index = this.indexOf(state, driver);
    this.send(peer, { type: "welcome", you: driver, index, plan: state.plan });
    this.send(peer, this.stateFor(state, driver));
  }

  async message(peer: Peer, text: string): Promise<void> {
    const driver = peer.driverId;
    const asked = parse(text);
    if (!driver || !asked) return;
    if (
      asked.type === "drive" ||
      asked.type === "ping" ||
      asked.type === "sync"
    ) {
      this.race?.heard(peer, driver, asked, this.now());
      return;
    }
    const state = await this.port.load();
    if (!state) {
      turnAway(peer, "gone");
      return;
    }
    const changed = await this.handle(state, driver, asked, peer);
    await this.advance(state, changed);
  }

  async closed(): Promise<void> {
    const state = await this.port.load();
    if (state) this.broadcast(state);
  }

  async alarm(): Promise<void> {
    const state = await this.port.load();
    if (!state) return;
    if (state.phase === "finished" && this.now() >= (state.until ?? 0)) {
      await this.port.erase();
      for (const peer of this.port.peers()) turnAway(peer, "gone");
      return;
    }
    if (state.phase === "racing" && !this.race) {
      await this.finish(state, null, "the race server restarted");
      return;
    }
    const checked = await this.verifyNext(state);
    await this.advance(state, checked);
  }

  private async handle(
    state: RaceState,
    driver: string,
    asked: RaceCommand,
    peer: Peer,
  ): Promise<boolean> {
    if (asked.type === "ready") return ready(state, driver, asked.driving);
    if (!("run" in asked)) return false;
    if (asked.type === "go") return this.go(state, driver, asked, peer);
    const record = this.current(state, driver);
    const live = this.live.get(driver);
    if (record?.run !== asked.run || live?.run !== asked.run) return false;
    if (asked.type === "inputs") {
      this.take(live, asked);
      this.send(peer, { type: "ack", run: live.run, seq: live.seq });
      return false;
    }
    return (
      record.outcome === "running" && this.during(state, record, live, asked)
    );
  }

  private during(
    state: RaceState,
    record: RunRecord,
    live: Live,
    asked: Extract<RaceCommand, { type: "sector" | "flying" | "lap" }>,
  ): boolean {
    if (asked.type === "lap") {
      record.claim = {
        lap: asked.lap,
        sectors: asked.sectors,
        tick: asked.tick,
        count: asked.count,
        hash: asked.hash,
        at: this.now(),
      };
      record.outcome = "claimed";
      state.queue.push(record.driver);
      return true;
    }
    if (asked.type === "flying") live.flying = true;
    else if (asked.sector >= 0 && asked.sector < maxSectors)
      live.sectors[asked.sector] = asked.time;
    else return false;
    this.broadcast(state);
    return false;
  }

  private take(
    live: Live,
    batch: { seq: number; entries: InputEntry[] },
  ): void {
    if (live.broken || batch.seq < live.seq) return;
    if (batch.seq > live.seq) {
      live.broken = `input batch ${String(live.seq)} never arrived`;
      return;
    }
    if (!wellFormed(batch.entries, live.lastTick)) {
      live.broken = "input batch was malformed";
      return;
    }
    for (const entry of batch.entries) live.entries.push(entry);
    live.hash = hashEntries(batch.entries, live.hash);
    live.lastTick = batch.entries.at(-1)?.[0] ?? live.lastTick;
    live.seq += 1;
  }

  private async go(
    state: RaceState,
    driver: string,
    asked: { run: number; compound: number; driving: Driving },
    peer: Peer,
  ): Promise<boolean> {
    const reason = await this.goRefusal(state, driver, asked);
    if (reason) {
      this.send(peer, {
        type: "go",
        run: asked.run,
        ok: false,
        setup: null,
        reason,
      });
      return false;
    }
    const session = this.session(state);
    const old = this.current(state, driver);
    if (old?.outcome === "running") {
      old.outcome = "abandoned";
      old.reason = "left before the timed lap";
    }
    const setup: RunSetup = {
      session: state.session,
      index: this.indexOf(state, driver),
      compound: asked.compound,
      knocked: knockedMask(state.eliminated),
      driving: asked.driving,
    };
    session?.runs.push({
      driver,
      run: asked.run,
      setup,
      startedAt: this.now(),
      claim: null,
      outcome: "running",
      official: null,
      reason: null,
    });
    this.live.set(driver, {
      run: asked.run,
      entries: [],
      seq: 0,
      hash: hashEntries([]),
      lastTick: 0,
      sectors: new Array<number | null>(maxSectors).fill(null),
      flying: false,
      broken: null,
    });
    this.send(peer, {
      type: "go",
      run: asked.run,
      ok: true,
      setup,
      reason: null,
    });
    return true;
  }

  private closedTo(
    state: RaceState,
    driver: string,
    compound: number,
  ): string | null {
    const session = this.session(state);
    if (state.phase !== "session" || !session || this.now() >= session.closesAt)
      return "the session is not open";
    if (state.eliminated.includes(this.indexOf(state, driver)))
      return "knocked out";
    return compound < 0 || compound >= compounds ? "unknown tyre" : null;
  }

  private async goRefusal(
    state: RaceState,
    driver: string,
    asked: { run: number; compound: number },
  ): Promise<string | null> {
    const closed = this.closedTo(state, driver, asked.compound);
    if (closed) return closed;
    const old = this.current(state, driver);
    if (!old) return null;
    if (old.run === asked.run) return "run already started";
    if (old.outcome !== "running") return "already ran in this session";
    return (await this.startedTimedLap(state, old))
      ? "the timed lap had started"
      : null;
  }

  private async startedTimedLap(
    state: RaceState,
    record: RunRecord,
  ): Promise<boolean> {
    const live = this.live.get(record.driver);
    if (!live || live.run !== record.run) return false;
    if (live.flying) return true;
    if (live.entries.length === 0) return false;
    const verifier = await this.port.verifier(state.plan);
    const reached = verifier.replay(record.setup, live.entries, live.lastTick);
    return reached.run >= runState.flying;
  }

  private async verifyNext(state: RaceState): Promise<boolean> {
    const driver = state.queue.shift();
    if (driver === undefined) return false;
    const record = this.current(state, driver);
    if (!record?.claim || record.outcome !== "claimed") return true;
    const reason = await this.check(state, record, record.claim);
    if (reason) {
      record.outcome = "deleted";
      record.reason = reason;
      this.port.log(
        `race ${state.id} session ${String(state.session + 1)} ${driver} run ${String(record.run)} deleted: ${reason}`,
      );
    } else {
      record.outcome = "verified";
    }
    return true;
  }

  private async check(
    state: RaceState,
    record: RunRecord,
    claim: Claim,
  ): Promise<string | null> {
    const live = this.live.get(record.driver);
    if (!live || live.run !== record.run) return "the input log was lost";
    if (live.broken) return live.broken;
    if (live.entries.length !== claim.count || live.hash !== claim.hash)
      return "the input log does not match the lap";
    const driven = claim.tick * stepSeconds * 1000;
    if (claim.at - record.startedAt > driven + this.times.slack)
      return "the run took longer than its laps";
    const verifier = await this.port.verifier(state.plan);
    const result = verifier.replay(record.setup, live.entries, claim.tick);
    record.official = { lap: result.lap, sectors: result.sectors };
    if (result.run !== runState.done)
      return "the replay did not finish the lap";
    if (result.lap !== claim.lap || !sameNumbers(result.sectors, claim.sectors))
      return `the replay gave ${result.lap.toFixed(3)} s, not ${claim.lap.toFixed(3)} s`;
    return null;
  }

  private async advance(state: RaceState, changed: boolean): Promise<void> {
    let moved = changed;
    for (let guard = 0; guard < 8; guard++) {
      const stepped = await this.step(state);
      if (!stepped) break;
      moved = true;
    }
    if (moved) {
      await this.port.save(state);
      this.broadcast(state);
    }
    await this.port.wake(this.wakeAt(state));
  }

  private async step(state: RaceState): Promise<boolean> {
    const now = this.now();
    const due = now >= (state.until ?? 0);
    if (state.phase === "loading") {
      if (state.ready.length < state.plan.humans.length && !due) return false;
      state.phase = "countdown";
      state.until = now + this.times.countdown;
      return true;
    }
    if (state.phase === "session") return this.closeSession(state, now);
    if (state.phase === "grid") return this.startRace(state, due);
    if (racePhases.has(state.phase) || !due) return false;
    if (state.phase === "results") state.session += 1;
    await this.openSession(state, now);
    return true;
  }

  private async openSession(state: RaceState, now: number): Promise<void> {
    const window = this.times.window ?? state.plan.window * 1000;
    const verifier = await this.port.verifier(state.plan);
    const laps = verifier
      .simulate(state.session, knockedMask(state.eliminated))
      .map((lap, index) => ({ ...lap, index }));
    const humans = new Set(state.plan.humans.map((human) => human.index));
    const rivals = laps.filter(
      (lap) => !humans.has(lap.index) && !state.eliminated.includes(lap.index),
    );
    const shuffled = seededOrder(
      rivals.length,
      state.createdAt + state.session,
    );
    state.sessions[state.session] = {
      number: state.session,
      opensAt: now,
      closesAt: now + window,
      ai: rivals.map((lap, k) => ({
        index: lap.index,
        lap: lap.lap,
        sectors: lap.sectors,
        revealAt:
          now +
          window *
            (revealFrom +
              (revealSpan * (shuffled[k] ?? 0)) /
                Math.max(1, rivals.length - 1)),
      })),
      runs: [],
      order: null,
      knocked: [],
    };
    state.phase = "session";
    state.until = now + window;
  }

  private closeSession(state: RaceState, now: number): boolean {
    const session = this.session(state);
    if (!session) return false;
    const open = now < session.closesAt;
    const alive = state.plan.humans.filter(
      (human) => !state.eliminated.includes(human.index),
    );
    const settled = alive.every((human) => {
      const record = this.current(state, human.id);
      if (record?.outcome === "verified" || record?.outcome === "deleted")
        return true;
      if (record?.outcome === "claimed") return false;
      return !open;
    });
    if (!settled) return false;
    for (const record of session.runs)
      if (record.outcome === "running") {
        record.outcome = "abandoned";
        record.reason = "no lap before the session closed";
      }
    const order = classify(this.timedRows(state, session));
    session.order = order;
    session.knocked = knockedOut(order, state.session);
    state.eliminated.push(...session.knocked);
    if (state.session + 1 >= sessionCount) {
      state.phase = "grid";
      state.until = now + this.times.loadWait;
      state.grid = finalGrid(state.sessions.map((each) => each.order ?? []));
    } else {
      state.phase = "results";
      state.until = now + this.times.results;
    }
    return true;
  }

  private timedRows(state: RaceState, session: SessionState) {
    const out = new Set(state.eliminated);
    const rows = session.ai
      .filter((lap) => !out.has(lap.index))
      .map((lap) => ({ index: lap.index, lap: lap.lap > 0 ? lap.lap : null }));
    for (const human of state.plan.humans) {
      if (out.has(human.index)) continue;
      const record = this.current(state, human.id);
      const lap =
        record?.outcome === "verified" ? (record.official?.lap ?? 0) : 0;
      rows.push({ index: human.index, lap: lap > 0 ? lap : null });
    }
    return rows;
  }

  private wakeAt(state: RaceState): number | null {
    if (state.queue.length > 0) return this.now();
    if (state.phase === "racing") return this.now() + this.times.watch;
    return state.until;
  }

  private async startRace(state: RaceState, due: boolean): Promise<boolean> {
    const grid = state.grid;
    const humans = state.plan.humans;
    const everyone = humans.every((human) => state.starters[human.id]);
    if (!grid || (!everyone && !due) || this.race || this.starting)
      return false;
    this.starting = true;
    const drive = await this.port
      .racer(state.plan, raceLaunch(state.plan, grid))
      .finally(() => {
        this.starting = false;
      });
    const startAt = this.now() + this.times.startLead;
    for (const human of humans) {
      const driving = state.starters[human.id];
      if (driving) drive.drive(human.index, driving);
    }
    this.race = new LiveRace(
      drive,
      startAt,
      humans.map((human) => ({
        ...human,
        ready: state.starters[human.id] !== undefined,
      })),
      this.port,
      this.times.live,
    );
    state.phase = "racing";
    state.startAt = startAt;
    state.until = null;
    this.stopPump = this.port.every(this.times.pumpEvery, () => {
      this.pump();
    });
    return true;
  }

  private pump(): void {
    const race = this.race;
    if (!race) return;
    const now = this.now();
    race.pump(now);
    const results = race.check(now);
    if (!results) return;
    this.stopRace();
    void this.port.load().then(async (state) => {
      if (state) await this.finish(state, results, null);
    });
  }

  private stopRace(): void {
    this.stopPump?.();
    this.stopPump = null;
    this.race = null;
  }

  private async finish(
    state: RaceState,
    results: Standing[] | null,
    ended: string | null,
  ): Promise<void> {
    this.stopRace();
    state.phase = "finished";
    state.results = results;
    state.ended = ended;
    state.until = this.now() + this.times.keep;
    await this.port.save(state);
    this.broadcast(state);
    await this.port.wake(state.until);
    this.port.ended(state.id);
  }

  private session(state: RaceState): SessionState | undefined {
    return state.sessions[state.session];
  }

  private current(state: RaceState, driver: string): RunRecord | undefined {
    return this.session(state)?.runs.findLast(
      (record) => record.driver === driver,
    );
  }

  private indexOf(state: RaceState, driver: string): number {
    return state.plan.humans.find((human) => human.id === driver)?.index ?? -1;
  }

  private rowFor(
    session: SessionState,
    index: number,
    driver: string,
  ): TowerRow {
    const record = session.runs.findLast((run) => run.driver === driver);
    const base = { index, human: true, revealAt: null };
    if (!record)
      return {
        ...base,
        lap: null,
        sectors: [],
        status: session.order ? "none" : "garage",
      };
    return { ...base, ...this.runRow(record) };
  }

  private runRow(record: RunRecord): RunRow {
    if (record.outcome === "verified") return verifiedRow(record);
    if (record.outcome === "claimed") return claimedRow(record);
    const live = this.live.get(record.driver);
    if (record.outcome === "running" && live?.run === record.run)
      return {
        lap: null,
        sectors: live.sectors,
        status: live.flying ? "flying" : "out",
      };
    return {
      lap: null,
      sectors: [],
      status: record.outcome === "deleted" ? "deleted" : "none",
    };
  }

  private rows(
    state: RaceState,
    session: SessionState,
    out: Set<number>,
  ): TowerRow[] {
    const rows: TowerRow[] = session.ai
      .filter((lap) => !out.has(lap.index))
      .map((lap) => ({
        index: lap.index,
        human: false,
        lap: lap.lap > 0 ? lap.lap : null,
        sectors: lap.sectors,
        status: lap.lap > 0 ? "official" : "none",
        revealAt: session.order ? null : lap.revealAt,
      }));
    for (const human of state.plan.humans)
      if (!out.has(human.index))
        rows.push(this.rowFor(session, human.index, human.id));
    return rows;
  }

  private view(state: RaceState): RaceView {
    const session = this.session(state);
    const out = new Set(
      session?.order
        ? state.eliminated.filter((index) => !session.knocked.includes(index))
        : state.eliminated,
    );
    const peers = new Set(this.port.peers().map((peer) => peer.driverId));
    return {
      phase: state.phase,
      session: state.session,
      now: this.now(),
      until: state.until,
      ...sessionFields(session),
      eliminated: [...out],
      rows: session ? this.rows(state, session, out) : [],
      grid: state.grid,
      laps: state.grid ? this.classifiedLaps(state) : {},
      connected: state.plan.humans
        .filter((human) => peers.has(human.id))
        .map((human) => human.index),
      startAt: this.race?.startAt ?? state.startAt,
      results: state.results,
      ended: state.ended,
    };
  }

  private classifiedLaps(state: RaceState): Record<number, number> {
    const laps: Record<number, number> = {};
    for (const session of state.sessions) {
      for (const lap of session.ai) if (lap.lap > 0) laps[lap.index] = lap.lap;
      for (const human of state.plan.humans) {
        const record = session.runs.findLast((run) => run.driver === human.id);
        const lap = record?.outcome === "verified" ? record.official?.lap : 0;
        if (lap) laps[human.index] = lap;
      }
    }
    return laps;
  }

  private stateFor(state: RaceState, driver: string): RaceMessage {
    const record = this.current(state, driver);
    return {
      type: "state",
      race: this.view(state),
      mine: record
        ? {
            run: record.run,
            outcome: record.outcome,
            setup: record.setup,
            reason: record.reason,
          }
        : null,
    };
  }

  private broadcast(state: RaceState): void {
    for (const peer of this.port.peers()) {
      const driver = peer.driverId;
      if (driver) this.send(peer, this.stateFor(state, driver));
    }
  }

  private send(peer: Peer, message: RaceMessage): void {
    peer.send(JSON.stringify(message));
  }
}
