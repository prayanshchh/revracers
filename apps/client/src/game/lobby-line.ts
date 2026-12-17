import type {
  Entrant,
  LobbyView,
  RaceTicket,
  Taken,
} from "../../../api/src/lobby.ts";
import type { Closing, LobbyMessage } from "../../../api/src/lobby-room.ts";
import type { RaceSettings } from "../../../api/src/lobby-settings.ts";
import type {
  VoiceCommand,
  VoiceMessage,
} from "../../../api/src/voice-relay.ts";
import { roomApi } from "./api.ts";

export interface LobbyEvents {
  lobby(view: LobbyView, you: string, race: RaceTicket | null): void;
  start(
    settings: RaceSettings,
    drivers: Entrant[],
    race: RaceTicket | null,
  ): void;
  refused(reason: Closing, taken: Taken): void;
  lost(): void;
  voice(message: VoiceMessage): void;
}

export type LobbyCommand =
  | { type: "ready"; ready: boolean }
  | { type: "start" }
  | { type: "leave" }
  | { type: "finish" }
  | VoiceCommand;

const ping = "ping";
const pong = "pong";
const heartbeat = 30_000;
const firstRetry = 1000;
const lastRetry = 30_000;
const appCodes = 4000;
const nobody: Taken = { teams: [], claimable: [], numbers: [] };

export function beatingSocket(
  url: string,
  heard: (text: string) => void,
  closed: (event: CloseEvent) => void,
  bytes?: (data: ArrayBuffer) => void,
): WebSocket {
  const socket = new WebSocket(url);
  socket.binaryType = "arraybuffer";
  let answered = true;
  const beat = window.setInterval(() => {
    if (!answered) socket.close();
    else socket.send(ping);
    answered = false;
  }, heartbeat);
  socket.addEventListener("message", (event: MessageEvent<unknown>) => {
    answered = true;
    if (event.data instanceof ArrayBuffer) bytes?.(event.data);
    else if (event.data !== pong) heard(String(event.data));
  });
  socket.addEventListener("close", (event) => {
    window.clearInterval(beat);
    closed(event);
  });
  return socket;
}

export function backoff(retry: number): number {
  return Math.min(retry * 2, lastRetry);
}

function address(code: string, ticket: string): string {
  const scheme = location.protocol === "https:" ? "wss" : "ws";
  return `${scheme}://${location.host}/api/rooms/${code}/socket?ticket=${encodeURIComponent(ticket)}`;
}

export class LobbyLine {
  private socket: WebSocket | null = null;
  private stopped = false;
  private retry = firstRetry;
  private seq = 0;
  private retryTimer = 0;

  constructor(
    private readonly code: string,
    private readonly events: LobbyEvents,
  ) {}

  async open(): Promise<void> {
    const answer = await roomApi.ticket(this.code).catch(() => undefined);
    if (this.stopped) return;
    if (answer === undefined) {
      this.again();
      return;
    }
    if (answer === null) {
      this.stop("gone", nobody);
      return;
    }
    if ("refused" in answer) {
      const { refused, ...taken } = answer;
      this.stop(refused, taken);
      return;
    }
    this.listen(answer.ticket);
  }

  send(command: LobbyCommand): boolean {
    if (this.socket?.readyState !== WebSocket.OPEN) return false;
    this.socket.send(JSON.stringify(command));
    return true;
  }

  close(): void {
    this.stopped = true;
    window.clearTimeout(this.retryTimer);
    this.socket?.close();
  }

  private listen(ticket: string): void {
    const socket = beatingSocket(
      address(this.code, ticket),
      (text) => {
        this.heard(text);
      },
      (event) => {
        if (this.socket !== socket || this.stopped) return;
        this.socket = null;
        if (event.code < appCodes) {
          this.events.lost();
          this.again();
        }
      },
    );
    this.socket = socket;
  }

  private heard(text: string): void {
    if (this.stopped) return;
    const message = JSON.parse(text) as LobbyMessage;
    if (message.type === "refused") {
      const { reason, teams, claimable, numbers } = message;
      if (reason === "ticket") void this.open();
      else this.stop(reason, { teams, claimable, numbers });
      return;
    }
    if (message.type === "voice") {
      this.events.voice(message);
      return;
    }
    if (message.seq < this.seq) return;
    this.seq = message.seq;
    this.retry = firstRetry;
    if (message.type === "start")
      this.events.start(message.settings, message.drivers, message.race);
    else this.events.lobby(message.room, message.you, message.race);
  }

  private stop(reason: Closing, taken: Taken): void {
    this.stopped = true;
    this.events.refused(reason, taken);
  }

  private again(): void {
    window.clearTimeout(this.retryTimer);
    this.retryTimer = window.setTimeout(() => {
      void this.open();
    }, this.retry);
    this.retry = backoff(this.retry);
  }
}
