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
import { SteadyLine } from "./steady-line.ts";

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

const pace = { beat: 3000, answer: 6000, streamAnswer: 6000 };
const nobody: Taken = { teams: [], claimable: [], numbers: [] };

function address(code: string, ticket: string): string {
  const scheme = location.protocol === "https:" ? "wss" : "ws";
  return `${scheme}://${location.host}/api/rooms/${code}/socket?ticket=${encodeURIComponent(ticket)}`;
}

export class LobbyLine {
  private stopped = false;
  private seq = 0;
  private readonly line: SteadyLine;

  constructor(
    private readonly code: string,
    private readonly events: LobbyEvents,
  ) {
    this.line = new SteadyLine(pace, {
      text: (text) => {
        this.heard(text);
      },
      lost: () => {
        events.lost();
      },
      reopen: () => {
        void this.open();
      },
    });
  }

  async open(): Promise<void> {
    const answer = await roomApi.ticket(this.code).catch(() => undefined);
    if (this.stopped) return;
    if (answer === undefined) {
      this.line.later();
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
    this.line.connect(address(this.code, answer.ticket));
  }

  send(command: LobbyCommand): boolean {
    return this.line.send(command);
  }

  close(): void {
    this.stopped = true;
    this.line.close();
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
    this.line.settled();
    if (message.type === "start")
      this.events.start(message.settings, message.drivers, message.race);
    else this.events.lobby(message.room, message.you, message.race);
  }

  private stop(reason: Closing, taken: Taken): void {
    this.close();
    this.events.refused(reason, taken);
  }
}
