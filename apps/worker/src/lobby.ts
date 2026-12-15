import { DurableObject } from "cloudflare:workers";
import {
  type Applicant,
  lobbyLimits,
  type RoomState,
} from "../../api/src/lobby.ts";
import {
  type Lobbies,
  LobbyRoom,
  lobbySocket,
  lobbySocketPath,
} from "../../api/src/lobby-room.ts";
import type { RaceSettings } from "../../api/src/lobby-settings.ts";
import { raceDirectory } from "./race-door.ts";
import {
  acceptSocket,
  SocketPeer,
  socketOnly,
  storedPort,
} from "./room-port.ts";

const stateKey = "room";

export class RaceLobby extends DurableObject {
  private readonly room: LobbyRoom;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    const races = (env as Partial<Env>).RACE_ROOMS;
    this.room = new LobbyRoom(
      storedPort<RoomState>(ctx, stateKey),
      Date.now,
      lobbyLimits,
      races ? raceDirectory(races) : null,
    );
  }

  create(code: string, host: Applicant, settings: RaceSettings) {
    return this.room.create(code, host, settings);
  }

  summary(viewer: Applicant | null) {
    return this.room.summary(viewer);
  }

  ticket(entrant: Applicant) {
    return this.room.ticket(entrant);
  }

  finish() {
    return this.room.finish();
  }

  override async fetch(request: Request): Promise<Response> {
    const asked = lobbySocket(request.url);
    if (!asked || request.headers.get("upgrade") !== "websocket")
      return socketOnly();
    return acceptSocket(this.ctx, (peer) => this.room.join(asked.ticket, peer));
  }

  override async webSocketMessage(
    socket: WebSocket,
    message: string | ArrayBuffer,
  ): Promise<void> {
    if (typeof message === "string")
      await this.room.message(new SocketPeer(socket), message);
  }

  override async webSocketClose(socket: WebSocket): Promise<void> {
    await this.room.closed(new SocketPeer(socket));
  }

  override async webSocketError(socket: WebSocket): Promise<void> {
    await this.room.closed(new SocketPeer(socket));
  }

  override async alarm(): Promise<void> {
    await this.room.alarm();
  }
}

export function lobbyOf(
  lobbies: DurableObjectNamespace<RaceLobby>,
  code: string,
) {
  return lobbies.get(lobbies.idFromName(code));
}

export function lobbyDirectory(
  lobbies: DurableObjectNamespace<RaceLobby>,
): Lobbies {
  return {
    create: (code, host, settings) =>
      lobbyOf(lobbies, code).create(code, host, settings),
    summary: async (code, viewer) => lobbyOf(lobbies, code).summary(viewer),
    ticket: async (code, entrant) => lobbyOf(lobbies, code).ticket(entrant),
  };
}

export function lobbyDoor(
  request: Request,
  lobbies: DurableObjectNamespace<RaceLobby>,
): Promise<Response> | null {
  if (!lobbySocketPath(request.url)) return null;
  const asked = lobbySocket(request.url);
  if (!asked || request.headers.get("upgrade") !== "websocket")
    return Promise.resolve(socketOnly());
  return lobbyOf(lobbies, asked.code).fetch(request);
}
