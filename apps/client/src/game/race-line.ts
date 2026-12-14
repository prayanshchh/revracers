import type { RaceTicket } from "../../../api/src/lobby.ts";
import type { RaceCommand, RaceMessage } from "../../../api/src/race-room.ts";
import engineBuild from "../../wasm/engine.json";
import { backoff, beatingSocket } from "./lobby-line.ts";

export interface RaceEvents {
  message(message: RaceMessage): void;
  lost(): void;
  bytes?(data: ArrayBuffer): void;
}

const firstRetry = 1000;
const appCodes = 4000;

function address(ticket: RaceTicket): string {
  const scheme = location.protocol === "https:" ? "wss" : "ws";
  const base = ticket.socket ?? `${scheme}://${location.host}`;
  const query = new URLSearchParams({
    token: ticket.token,
    engine: engineBuild.fingerprint,
  });
  return `${base}/api/race/${encodeURIComponent(ticket.id)}/socket?${query.toString()}`;
}

export class RaceLine {
  private socket: WebSocket | null = null;
  private stopped = false;
  private retry = firstRetry;
  private retryTimer = 0;

  constructor(
    private readonly ticket: RaceTicket,
    private readonly events: RaceEvents,
  ) {}

  open(): void {
    const socket = beatingSocket(
      address(this.ticket),
      (text) => {
        this.retry = firstRetry;
        this.events.message(JSON.parse(text) as RaceMessage);
      },
      (event) => {
        if (this.socket !== socket || this.stopped) return;
        this.socket = null;
        if (event.code >= appCodes) return;
        this.events.lost();
        window.clearTimeout(this.retryTimer);
        this.retryTimer = window.setTimeout(() => {
          this.open();
        }, this.retry);
        this.retry = backoff(this.retry);
      },
      (data) => {
        this.events.bytes?.(data);
      },
    );
    this.socket = socket;
  }

  send(command: RaceCommand): boolean {
    if (this.socket?.readyState !== WebSocket.OPEN) return false;
    this.socket.send(JSON.stringify(command));
    return true;
  }

  close(): void {
    this.stopped = true;
    window.clearTimeout(this.retryTimer);
    this.socket?.close();
  }
}
