import type { PageLine, Peer } from "../../apps/api/src/lobby-room.ts";
import type { RaceSettings } from "../../apps/api/src/lobby-settings.ts";
import type { RaceDrive } from "../../apps/api/src/race-drive.ts";
import type { Launch, RacePlan } from "../../apps/api/src/race-plan.ts";
import {
  type RaceCommand,
  type RaceMessage,
  RaceRoom,
  type RacePort,
  type RaceState,
  type RaceTimes,
  raceTimes,
  type RaceView,
  type Verifier,
} from "../../apps/api/src/race-room.ts";
import { lobbyDrivers, raceSettings } from "./race-room.ts";

export class TestPeer implements Peer {
  driverId: string | null = null;
  line: PageLine | null = null;
  readonly heard: RaceMessage[] = [];
  snapshots = 0;
  lastSnapshot: ArrayBuffer | null = null;
  closed = false;

  constructor(private readonly race: TestRace) {}

  get key(): object {
    return this;
  }

  get open(): boolean {
    return !this.closed;
  }

  identify(driverId: string, line: PageLine | null = null): void {
    this.driverId = driverId;
    this.line = line;
  }

  send(text: string): void {
    this.heard.push(JSON.parse(text) as RaceMessage);
  }

  sendBytes(data: ArrayBuffer): void {
    this.snapshots += 1;
    this.lastSnapshot = data;
  }

  close(): void {
    this.closed = true;
    this.race.drop(this);
  }

  say(command: RaceCommand): Promise<void> {
    return this.race.room.message(this, JSON.stringify(command));
  }

  last<T extends RaceMessage["type"]>(
    type: T,
  ): Extract<RaceMessage, { type: T }> | undefined {
    return this.heard.findLast(
      (message): message is Extract<RaceMessage, { type: T }> =>
        message.type === type,
    );
  }

  view(): RaceView {
    const state = this.last("state");
    if (!state) throw new Error("no race state heard");
    return state.race;
  }
}

export class TestRace implements RacePort {
  readonly fingerprint = "test-engine";
  readonly room: RaceRoom;
  readonly lines: string[] = [];
  clock = 1_800_000_000_000;
  wakeAt: number | null = null;
  private state: RaceState | null = null;
  readonly endings: string[] = [];
  private readonly connected: TestPeer[] = [];
  private readonly pumps = new Set<() => void>();
  private booted: Verifier | null = null;

  constructor(
    private readonly boot: (plan: RacePlan) => Verifier | Promise<Verifier>,
    times: Partial<RaceTimes> = {},
    private readonly drive: (
      plan: RacePlan,
      launch: Launch,
    ) => RaceDrive | Promise<RaceDrive> = () => {
      throw new Error("this test has no race engine");
    },
  ) {
    this.room = new RaceRoom(this, () => this.clock, {
      ...raceTimes,
      ...times,
    });
  }

  load(): Promise<RaceState | null> {
    return Promise.resolve(this.state && structuredClone(this.state));
  }

  save(state: RaceState): Promise<void> {
    this.state = structuredClone(state);
    return Promise.resolve();
  }

  erase(): Promise<void> {
    this.state = null;
    return Promise.resolve();
  }

  peers(): Peer[] {
    return [...this.connected];
  }

  drop(peer: TestPeer): void {
    const at = this.connected.indexOf(peer);
    if (at >= 0) this.connected.splice(at, 1);
  }

  wake(at: number | null): Promise<void> {
    this.wakeAt = at;
    return Promise.resolve();
  }

  async verifier(plan: RacePlan): Promise<Verifier> {
    this.booted ??= await this.boot(plan);
    return this.booted;
  }

  async racer(plan: RacePlan, launch: Launch): Promise<RaceDrive> {
    return this.drive(plan, launch);
  }

  every(_ms: number, work: () => void): () => void {
    this.pumps.add(work);
    return () => {
      this.pumps.delete(work);
    };
  }

  ended(id: string): void {
    this.endings.push(id);
  }

  pump(): void {
    for (const work of [...this.pumps]) work();
  }

  get pumping(): boolean {
    return this.pumps.size > 0;
  }

  log(line: string): void {
    this.lines.push(line);
  }

  get saved(): RaceState | null {
    return this.state;
  }

  async open(
    track: string,
    humans: number,
    settings: Partial<RaceSettings> = {},
  ): Promise<Record<string, string>> {
    const drivers = lobbyDrivers(humans);
    const tokens = Object.fromEntries(
      drivers.map((driver) => [driver.id, `token-${driver.id}`]),
    );
    await this.room.open({
      id: "race-test",
      settings: { ...raceSettings(track), ...settings },
      drivers,
      tokens,
      host: drivers[0]?.id ?? null,
    });
    return tokens;
  }

  async connect(
    token: string,
    line: PageLine | null = null,
  ): Promise<TestPeer> {
    const peer = new TestPeer(this);
    this.connected.push(peer);
    await this.room.join(
      { id: "race-test", token, engine: this.fingerprint, line },
      peer,
    );
    return peer;
  }

  async leave(peer: TestPeer): Promise<void> {
    this.drop(peer);
    await this.room.closed();
  }

  async pass(ms: number): Promise<void> {
    this.clock += ms;
    for (let k = 0; k < 200; k++) {
      const at = this.wakeAt;
      if (at === null || at > this.clock) return;
      this.wakeAt = null;
      await this.room.alarm();
    }
  }
}
