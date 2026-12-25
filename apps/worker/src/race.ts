import { DurableObject } from "cloudflare:workers";
import {
  type DriveModule,
  type RaceDrive,
  startDrive,
} from "../../api/src/race-drive.ts";
import type { Launch, RacePlan } from "../../api/src/race-plan.ts";
import type { ReplayModule } from "../../api/src/race-replay.ts";
import { RaceReplay, unpackRaceFiles } from "../../api/src/race-verifier.ts";
import {
  raceLobby,
  type RaceOpen,
  RaceRoom as Room,
  raceSocket,
  type RaceState,
  type Verifier,
} from "../../api/src/race-room.ts";
import raceBuild from "../../api/wasm/race-build.json";
import raceCircuits from "../../api/wasm/race-circuits.js";
import createRaceEngine from "../../api/wasm/race-engine.js";
import raceCode from "../../api/wasm/race-engine.wasm";
import { lobbyOf } from "./lobby.ts";
import {
  acceptSocket,
  SocketPeer,
  socketOnly,
  storedPort,
} from "./room-port.ts";

const stateKey = "race";
const logKey = "log";
const logLines = 200;

async function raceEngine(): Promise<ReplayModule> {
  return createRaceEngine({
    print: () => undefined,
    printErr: () => undefined,
    instantiateWasm: (
      imports: WebAssembly.Imports,
      done: (instance: WebAssembly.Instance) => void,
    ) => {
      void WebAssembly.instantiate(raceCode, imports).then(done);
      return {};
    },
  });
}

function raceFiles(track: string): [string, string][] {
  const packed = raceCircuits[track];
  if (!packed) throw new Error(`no race files for ${track}`);
  return unpackRaceFiles(new Uint8Array(packed));
}

async function keepLine(
  storage: DurableObjectStorage,
  line: string,
): Promise<void> {
  const lines = (await storage.get<string[]>(logKey)) ?? [];
  await storage.put(logKey, [...lines.slice(1 - logLines), line]);
}

async function bootDrive(plan: RacePlan, launch: Launch): Promise<RaceDrive> {
  return startDrive(
    (await raceEngine()) as DriveModule,
    plan,
    launch,
    raceFiles(plan.track),
  );
}

async function bootVerifier(plan: RacePlan): Promise<Verifier> {
  return RaceReplay.boot(await raceEngine(), plan, raceFiles(plan.track));
}

export class RaceRoom extends DurableObject {
  private readonly room: Room;
  private booted: Promise<Verifier> | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.room = new Room({
      ...storedPort<RaceState>(ctx, stateKey),
      fingerprint: raceBuild.fingerprint,
      verifier: (plan) => (this.booted ??= bootVerifier(plan)),
      racer: (plan, launch) => {
        this.booted = null;
        return bootDrive(plan, launch);
      },
      every: (ms, work) => {
        const timer = setInterval(work, ms);
        return () => {
          clearInterval(timer);
        };
      },
      ended: (id) => {
        const { LOBBIES } = env as Partial<Env>;
        if (LOBBIES) void lobbyOf(LOBBIES, raceLobby(id)).finish();
      },
      log: (line) => {
        void keepLine(ctx.storage, line);
      },
    });
  }

  async open(setup: RaceOpen): Promise<void> {
    await this.room.open(setup);
  }

  override async fetch(request: Request): Promise<Response> {
    const asked = raceSocket(request.url);
    if (!asked || request.headers.get("upgrade") !== "websocket")
      return socketOnly();
    return acceptSocket(this.ctx, (peer) => this.room.join(asked, peer));
  }

  override async webSocketMessage(
    socket: WebSocket,
    message: string | ArrayBuffer,
  ): Promise<void> {
    if (typeof message === "string")
      await this.room.message(new SocketPeer(socket), message);
  }

  override async webSocketClose(): Promise<void> {
    await this.room.closed();
  }

  override async webSocketError(): Promise<void> {
    await this.room.closed();
  }

  override async alarm(): Promise<void> {
    await this.room.alarm();
  }
}
