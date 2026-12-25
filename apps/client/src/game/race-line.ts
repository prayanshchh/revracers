import type { RaceTicket } from "../../../api/src/lobby.ts";
import type { RaceCommand, RaceMessage } from "../../../api/src/race-room.ts";
import engineBuild from "../../wasm/engine.json";
import { SteadyLine } from "./steady-line.ts";

export interface RaceEvents {
  message(message: RaceMessage): void;
  lost(): void;
  bytes?(data: ArrayBuffer): void;
}

const pace = { beat: 1000, answer: 9000, streamAnswer: 2500 };

export class RaceLine {
  private readonly page = crypto.randomUUID();
  private turn = 0;
  private readonly line: SteadyLine;

  constructor(
    private readonly ticket: RaceTicket,
    events: RaceEvents,
  ) {
    this.line = new SteadyLine(pace, {
      text: (text) => {
        const message = JSON.parse(text) as RaceMessage;
        if (message.type === "refused") this.line.close();
        else this.line.settled();
        events.message(message);
      },
      bytes: (data) => {
        events.bytes?.(data);
      },
      lost: () => {
        events.lost();
      },
      reopen: () => {
        this.open();
      },
    });
  }

  open(): void {
    this.line.connect(this.address());
  }

  send(command: RaceCommand): boolean {
    return this.line.send(command);
  }

  close(): void {
    this.line.close();
  }

  private address(): string {
    const { ticket } = this;
    const scheme = location.protocol === "https:" ? "wss" : "ws";
    const base = ticket.socket ?? `${scheme}://${location.host}`;
    this.turn += 1;
    const query = new URLSearchParams({
      token: ticket.token,
      engine: engineBuild.fingerprint,
      page: this.page,
      turn: String(this.turn),
    });
    return `${base}/api/race/${encodeURIComponent(ticket.id)}/socket?${query.toString()}`;
  }
}
