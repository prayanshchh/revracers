import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { Peer, RaceRooms } from "./lobby-room.ts";
import { MemoryPort } from "./memory-port.ts";
import { type DriveModule, type RaceDrive, startDrive } from "./race-drive.ts";
import type { Launch, RacePlan } from "./race-plan.ts";
import type { ReplayModule } from "./race-replay.ts";
import { RaceReplay, unpackRaceFiles } from "./race-verifier.ts";
import {
  raceLobby,
  type RaceOpen,
  RaceRoom,
  type RacePort,
  type RaceSocket,
  type RaceState,
  type RaceTimes,
  raceTimes,
  turnAway,
  type Verifier,
} from "./race-room.ts";

export interface RaceEngine {
  fingerprint: string;
  verifier(plan: RacePlan): Promise<Verifier>;
  racer(plan: RacePlan, launch: Launch): Promise<RaceDrive>;
}

const kept = 3;

export async function nodeRaceModule(directory: string): Promise<ReplayModule> {
  const loaded = (await import(
    pathToFileURL(path.join(directory, "race-engine.js")).href
  )) as { default: (options: object) => Promise<ReplayModule> };
  const bytes = readFileSync(path.join(directory, "race-engine.wasm"));
  return loaded.default({
    print: () => undefined,
    printErr: () => undefined,
    instantiateWasm: (
      imports: WebAssembly.Imports,
      done: (instance: WebAssembly.Instance) => void,
    ) => {
      void WebAssembly.instantiate(bytes, imports).then(({ instance }) => {
        done(instance);
      });
      return {};
    },
  });
}

export function nodeRaceFiles(
  directory: string,
  track: string,
): [string, string][] {
  return unpackRaceFiles(readFileSync(path.join(directory, `${track}.bin`)));
}

export function nodeRaceEngine(directory: string): RaceEngine {
  const listing = path.join(directory, "race-build.json");
  const build = existsSync(listing)
    ? (JSON.parse(readFileSync(listing, "utf8")) as { fingerprint: string })
    : null;
  return {
    fingerprint: build?.fingerprint ?? "",
    verifier: async (plan) => {
      if (!build) throw new Error("the race engine has not been built");
      return RaceReplay.boot(
        await nodeRaceModule(directory),
        plan,
        nodeRaceFiles(directory, plan.track),
      );
    },
    racer: async (plan, launch) => {
      if (!build) throw new Error("the race engine has not been built");
      return startDrive(
        (await nodeRaceModule(directory)) as DriveModule,
        plan,
        launch,
        nodeRaceFiles(directory, plan.track),
      );
    },
  };
}

class MemoryRace extends MemoryPort<RaceState, RaceRoom> implements RacePort {
  readonly room: RaceRoom;
  private booted: Promise<Verifier> | null = null;

  constructor(
    private readonly engine: RaceEngine,
    now: () => number,
    times: RaceTimes,
    readonly log: (line: string) => void,
    readonly ended: (id: string) => void,
  ) {
    super(now);
    this.room = new RaceRoom(this, now, times);
  }

  get fingerprint(): string {
    return this.engine.fingerprint;
  }

  verifier(plan: RacePlan): Promise<Verifier> {
    this.booted ??= this.engine.verifier(plan);
    return this.booted;
  }

  racer(plan: RacePlan, launch: Launch): Promise<RaceDrive> {
    this.booted = null;
    return this.engine.racer(plan, launch);
  }

  every(ms: number, work: () => void): () => void {
    const timer = setInterval(work, ms);
    return () => {
      clearInterval(timer);
    };
  }
}

export class MemoryRaceRooms implements RaceRooms {
  private readonly races = new Map<string, MemoryRace>();
  ended: (lobby: string) => void = () => undefined;

  constructor(
    private readonly engine: () => RaceEngine,
    private readonly now: () => number = Date.now,
    private readonly times: RaceTimes = raceTimes,
    private readonly log: (line: string) => void = () => undefined,
  ) {}

  async open(setup: RaceOpen): Promise<{ socket: string | null }> {
    let race = this.races.get(setup.id);
    if (!race) {
      race = new MemoryRace(
        this.engine(),
        this.now,
        this.times,
        this.log,
        (id) => {
          this.ended(raceLobby(id));
        },
      );
      this.races.set(setup.id, race);
      for (const old of [...this.races.keys()].slice(0, -kept))
        this.races.delete(old);
    }
    await race.run((room) => room.open(setup));
    return { socket: null };
  }

  join(asked: RaceSocket, peer: Peer): Promise<void> {
    const race = this.races.get(asked.id);
    if (!race) {
      turnAway(peer, "gone");
      return Promise.resolve();
    }
    race.sockets.add(peer);
    return race.run((room) => room.join(asked, peer));
  }

  message(id: string, peer: Peer, text: string): Promise<void> {
    const race = this.races.get(id);
    return race
      ? race.run((room) => room.message(peer, text))
      : Promise.resolve();
  }

  closed(id: string, peer: Peer): Promise<void> {
    const race = this.races.get(id);
    if (!race) return Promise.resolve();
    race.sockets.delete(peer);
    return race.run((room) => room.closed());
  }
}

export function remoteRaceRooms(base: string): RaceRooms {
  return {
    open: async (setup) => {
      const answer = await fetch(new URL("/races/open", base), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(setup),
      });
      if (!answer.ok)
        throw new Error(`the race room answered ${String(answer.status)}`);
      return { socket: base.replace(/^http/, "ws") };
    },
  };
}
