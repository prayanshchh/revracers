import {
  type Applicant,
  type Entrant,
  Lobby,
  type LobbyLimits,
  lobbyLimits,
  type LobbyView,
  newTicket,
  type RaceTicket,
  type Refusal,
  roomCode,
  type RoomState,
  type RoomSummary,
  type Taken,
  type TicketAnswer,
} from "./lobby.ts";
import type { RaceSettings } from "./lobby-settings.ts";
import { MemoryPort } from "./memory-port.ts";
import { newToken, type RaceOpen } from "./race-room.ts";
import {
  maxVoiceText,
  relayVoice,
  type VoiceCommand,
  voiceCommand,
  type VoiceMessage,
} from "./voice-relay.ts";

export interface PageLine {
  page: string;
  turn: number;
}

export interface Peer {
  readonly key: object;
  readonly open: boolean;
  readonly driverId: string | null;
  readonly line: PageLine | null;
  identify(driverId: string, line?: PageLine | null): void;
  send(text: string): void;
  sendBytes?(data: ArrayBuffer): void;
  close(code: number, reason: string): void;
}

export interface RoomPort {
  load(): Promise<RoomState | null>;
  save(state: RoomState): Promise<void>;
  erase(): Promise<void>;
  peers(): Peer[];
  wake(at: number | null): Promise<void>;
}

export interface Lobbies {
  create(
    code: string,
    host: Applicant,
    settings: RaceSettings,
  ): Promise<boolean>;
  summary(code: string, viewer: Applicant | null): Promise<RoomSummary | null>;
  ticket(code: string, entrant: Applicant): Promise<TicketAnswer | null>;
}

export interface RaceRooms {
  open(setup: RaceOpen): Promise<{ socket: string | null }>;
}

export type Closing = Refusal | "ticket" | "replaced" | "gone" | "left";

export type LobbyMessage =
  | {
      type: "lobby";
      seq: number;
      you: string;
      room: LobbyView;
      race: RaceTicket | null;
    }
  | {
      type: "start";
      seq: number;
      settings: RaceSettings;
      drivers: Entrant[];
      race: RaceTicket | null;
    }
  | ({ type: "refused"; reason: Closing } & Taken)
  | VoiceMessage;

type Command =
  | { type: "ready"; ready: boolean }
  | { type: "start" }
  | { type: "leave" }
  | { type: "finish" }
  | VoiceCommand;

interface Loaded {
  lobby: Lobby;
  stored: string;
  shown: string | null;
}

const closeCodes: Record<Closing, number> = {
  full: 4003,
  team: 4003,
  number: 4003,
  ticket: 4003,
  replaced: 4001,
  gone: 4004,
  left: 4005,
};

const socketPath = /^\/api\/rooms\/([^/]+)\/socket$/;
const maxCommand = 256;

export function lobbySocketPath(url: string): boolean {
  return socketPath.test(new URL(url, "http://site").pathname);
}

export function lobbySocket(
  url: string,
): { code: string; ticket: string } | null {
  const address = new URL(url, "http://site");
  const code = roomCode(socketPath.exec(address.pathname)?.[1] ?? "");
  const ticket = address.searchParams.get("ticket");
  return code && ticket ? { code, ticket } : null;
}

function roomCommand(
  value: Record<string, unknown>,
  size: number,
): Command | null {
  if (value["type"] === "voice") return voiceCommand(value);
  if (size > maxCommand) return null;
  const type = value["type"];
  const ready = value["ready"];
  if (type === "ready" && typeof ready === "boolean")
    return { type: "ready", ready };
  if (type === "start" || type === "leave" || type === "finish")
    return { type };
  return null;
}

function command(text: string): Command | null {
  if (text.length > maxVoiceText) return null;
  try {
    const value: unknown = JSON.parse(text);
    return typeof value === "object" && value !== null
      ? roomCommand(value as Record<string, unknown>, text.length)
      : null;
  } catch {
    return null;
  }
}

const nobody: Taken = { teams: [], claimable: [], numbers: [] };

function refuse(peer: Peer, reason: Closing, taken: Taken = nobody): void {
  const message: LobbyMessage = { type: "refused", reason, ...taken };
  peer.send(JSON.stringify(message));
  peer.close(closeCodes[reason], reason);
}

export class LobbyRoom {
  private seq: number;

  constructor(
    private readonly port: RoomPort,
    private readonly now: () => number = Date.now,
    private readonly limits: LobbyLimits = lobbyLimits,
    private readonly races: RaceRooms | null = null,
  ) {
    this.seq = now();
  }

  async create(
    code: string,
    host: Applicant,
    settings: RaceSettings,
  ): Promise<boolean> {
    if (await this.load()) return false;
    const lobby = Lobby.open(code, host, settings, this.now, this.limits);
    await this.commit({ lobby, stored: "", shown: null });
    return true;
  }

  async summary(viewer: Applicant | null): Promise<RoomSummary | null> {
    const loaded = await this.load();
    if (!loaded) return null;
    await this.commit(loaded);
    return loaded.lobby.summary(viewer);
  }

  async ticket(entrant: Applicant): Promise<TicketAnswer | null> {
    const loaded = await this.load();
    if (!loaded) return null;
    const answer = loaded.lobby.ticket(entrant, newTicket());
    await this.commit(loaded);
    return answer;
  }

  async join(token: string, peer: Peer): Promise<void> {
    const loaded = await this.load();
    if (!loaded) {
      refuse(peer, "gone");
      return;
    }
    const admitted = loaded.lobby.admit(token);
    if (!("member" in admitted)) {
      const { refused, ...taken } = admitted;
      refuse(peer, refused, "teams" in taken ? taken : undefined);
      await this.commit(loaded);
      return;
    }
    const { id } = admitted.member;
    for (const other of this.port.peers())
      if (other.key !== peer.key && other.driverId === id)
        refuse(other, "replaced");
    peer.identify(id);
    await this.commit({ ...loaded, shown: null });
  }

  async message(peer: Peer, text: string): Promise<void> {
    const id = peer.driverId;
    const asked = command(text);
    if (!id || !asked || !peer.open) return;
    if (asked.type === "voice") {
      relayVoice(this.port.peers(), id, asked);
      return;
    }
    const loaded = await this.load();
    if (!loaded) {
      refuse(peer, "gone");
      return;
    }
    await this.obey(loaded.lobby, id, asked, peer);
    await this.commit(loaded);
  }

  private async obey(
    lobby: Lobby,
    id: string,
    asked: Exclude<Command, VoiceCommand>,
    peer: Peer,
  ): Promise<void> {
    if (asked.type === "ready") lobby.setReady(id, asked.ready);
    if (asked.type === "finish" && id === lobby.state.hostId) lobby.finish();
    if (asked.type === "leave") {
      lobby.leave(id);
      refuse(peer, "left");
    }
    if (asked.type === "start") await this.start(lobby, id);
  }

  private async start(lobby: Lobby, id: string): Promise<void> {
    const drivers = lobby.start(id);
    if (!drivers || !(await this.openRace(lobby, drivers))) return;
    this.broadcast((you) => ({
      type: "start",
      seq: this.seq,
      settings: lobby.state.settings,
      drivers,
      race: lobby.ticketFor(you),
    }));
  }

  private async openRace(lobby: Lobby, drivers: Entrant[]): Promise<boolean> {
    if (!this.races) return true;
    const tokens = Object.fromEntries(
      drivers.map((driver) => [driver.id, newToken()]),
    );
    const id = `${lobby.state.code}-${this.now().toString(36)}`;
    try {
      const opened = await this.races.open({
        id,
        settings: lobby.state.settings,
        drivers,
        tokens,
        host: lobby.state.hostId,
      });
      lobby.state.race = { id, tokens, socket: opened.socket };
      return true;
    } catch {
      lobby.finish();
      return false;
    }
  }

  async closed(peer: Peer): Promise<void> {
    const id = peer.driverId;
    if (!id) return;
    const others = this.port
      .peers()
      .some((other) => other.key !== peer.key && other.driverId === id);
    if (others) return;
    const loaded = await this.load();
    if (!loaded) return;
    loaded.lobby.disconnect(id);
    await this.commit(loaded);
  }

  async alarm(): Promise<void> {
    const loaded = await this.load();
    if (loaded) await this.commit(loaded);
  }

  async finish(): Promise<void> {
    const loaded = await this.load();
    if (!loaded) return;
    loaded.lobby.finish();
    await this.commit(loaded);
  }

  private async load(): Promise<Loaded | null> {
    const state = await this.port.load();
    if (!state) return null;
    const lobby = new Lobby(state, this.now, this.limits);
    const stored = JSON.stringify(state);
    const shown = JSON.stringify(lobby.view());
    lobby.sweep();
    if (!lobby.expired) return { lobby, stored, shown };
    await this.erase();
    return null;
  }

  private async commit({ lobby, stored, shown }: Loaded): Promise<void> {
    if (lobby.expired) {
      await this.erase();
      return;
    }
    if (JSON.stringify(lobby.state) !== stored)
      await this.port.save(lobby.state);
    await this.port.wake(lobby.wakeAt());
    const room = lobby.view();
    if (JSON.stringify(room) === shown) return;
    this.broadcast((you) => ({
      type: "lobby",
      seq: this.seq,
      you,
      room,
      race: lobby.ticketFor(you),
    }));
  }

  private broadcast(message: (you: string) => LobbyMessage): void {
    this.seq += 1;
    for (const peer of this.port.peers()) {
      const you = peer.driverId;
      if (you) peer.send(JSON.stringify(message(you)));
    }
  }

  private async erase(): Promise<void> {
    await this.port.erase();
    for (const peer of this.port.peers()) refuse(peer, "gone");
  }
}

class MemoryRoom extends MemoryPort<RoomState, LobbyRoom> implements RoomPort {
  readonly room: LobbyRoom;

  constructor(now: () => number, limits: LobbyLimits, races: RaceRooms | null) {
    super(now);
    this.room = new LobbyRoom(this, now, limits, races);
  }
}

export class MemoryLobbies implements Lobbies {
  private readonly rooms = new Map<string, MemoryRoom>();

  constructor(
    private readonly now: () => number = Date.now,
    private readonly limits: LobbyLimits = lobbyLimits,
    private readonly races: RaceRooms | null = null,
  ) {}

  create(code: string, host: Applicant, settings: RaceSettings) {
    let known = this.rooms.get(code);
    if (!known) {
      known = new MemoryRoom(this.now, this.limits, this.races);
      this.rooms.set(code, known);
    }
    return known.run((room) => room.create(code, host, settings));
  }

  summary(code: string, viewer: Applicant | null) {
    return this.on(code, (room) => room.summary(viewer), null);
  }

  ticket(code: string, entrant: Applicant) {
    return this.on(code, (room) => room.ticket(entrant), null);
  }

  join(code: string, token: string, peer: Peer): Promise<void> {
    const known = this.rooms.get(code);
    if (!known) {
      refuse(peer, "gone");
      return Promise.resolve();
    }
    known.sockets.add(peer);
    return known.run((room) => room.join(token, peer));
  }

  message(code: string, peer: Peer, text: string): Promise<void> {
    return this.on(code, (room) => room.message(peer, text), undefined);
  }

  closed(code: string, peer: Peer): Promise<void> {
    this.rooms.get(code)?.sockets.delete(peer);
    return this.on(code, (room) => room.closed(peer), undefined);
  }

  finish(code: string): Promise<void> {
    return this.on(code, (room) => room.finish(), undefined);
  }

  private on<T>(
    code: string,
    work: (room: LobbyRoom) => Promise<T>,
    missing: T,
  ): Promise<T> {
    const known = this.rooms.get(code);
    return known ? known.run(work) : Promise.resolve(missing);
  }
}
