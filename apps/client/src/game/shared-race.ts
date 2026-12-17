import type { RacePlan } from "../../../api/src/race-plan.ts";
import type { Driving } from "../../../api/src/race-replay.ts";
import type { RaceMessage, RaceView } from "../../../api/src/race-room.ts";
import type { SharedRace } from "./multiplayer-race.ts";
import { PlayerError } from "./player-error.ts";
import { RaceLine } from "./race-line.ts";
import type { Settings } from "./settings.ts";
import type { SharedBot } from "./shared-qualifying.ts";
import { voiceChat } from "./voice-chat.ts";
import { joinVoice, showVoiceList, type VoiceName } from "./voice-panel.ts";
import type { WeekendPlan } from "./weekend.ts";

export interface SharedSeat {
  race: SharedRace;
  line: RaceLine;
  index: number;
  plan: RacePlan;
  view: RaceView;
  listen(handler: (message: RaceMessage) => void): void;
  listenBytes(handler: (data: ArrayBuffer) => void): void;
}

const lateJoin = 30_000;

const botPace = 0.85;

const refusedText: Record<string, string> = {
  engine: "Your game is out of date. Reload the page to race.",
  replaced: "This race is open in another window.",
};

export function racingView(view: RaceView): boolean {
  return (
    view.grid !== null &&
    (view.phase === "grid" ||
      view.phase === "racing" ||
      view.phase === "finished")
  );
}

function tooLate(view: RaceView): boolean {
  return (
    view.phase === "racing" &&
    view.startAt !== null &&
    view.now - view.startAt > lateJoin
  );
}

function voiceNames(plan: RacePlan): VoiceName[] {
  return plan.humans.map((human) => {
    const entrant = plan.field.entrants[human.index];
    return {
      id: human.id,
      name: entrant?.name ?? "",
      team: entrant?.car ?? "",
      colour: entrant?.colour ?? "#fff",
    };
  });
}

function talk(line: RaceLine, you: string, plan: RacePlan): void {
  joinVoice(
    { you, send: (command) => line.send(command) },
    plan.humans.map((human) => human.id),
  );
  showVoiceList(voiceNames(plan));
}

function voiceHeard(line: RaceLine, message: RaceMessage): boolean {
  if (message.type === "voice") {
    voiceChat().heard(message);
    return true;
  }
  if (message.type === "welcome") talk(line, message.you, message.plan);
  return false;
}

export function joinShared(race: SharedRace): Promise<SharedSeat> {
  const waiting: RaceMessage[] = [];
  let handler: ((message: RaceMessage) => void) | null = null;
  let bytes: ((data: ArrayBuffer) => void) | null = null;
  return new Promise((joined, failed) => {
    let welcome: Extract<RaceMessage, { type: "welcome" }> | null = null;
    let seated = false;
    const refuse = (text: string) => {
      line.close();
      failed(new PlayerError(text));
    };
    const heard = (message: RaceMessage) => {
      if (!seated && message.type === "refused") {
        refuse(refusedText[message.reason] ?? "This race has already ended.");
        return;
      }
      if (handler) handler(message);
      else waiting.push(message);
      if (seated) return;
      if (message.type === "welcome") welcome = message;
      if (!welcome || message.type !== "state") return;
      if (tooLate(message.race)) {
        refuse(
          "This race is already under way, and joining part-way is not possible yet. Your car drives itself to the flag; reload after the race to go back to the lobby.",
        );
        return;
      }
      seated = true;
      joined({
        race,
        line,
        index: welcome.index,
        plan: welcome.plan,
        view: message.race,
        listen: (next) => {
          handler = next;
          for (const queued of waiting.splice(0)) next(queued);
        },
        listenBytes: (next) => {
          bytes = next;
        },
      });
    };
    const line = new RaceLine(race.ticket, {
      message: (message) => {
        if (!voiceHeard(line, message)) heard(message);
      },
      lost: () => undefined,
      bytes: (data) => {
        bytes?.(data);
      },
    });
    line.open();
  });
}

export function useConditions(settings: Settings, plan: RacePlan): void {
  const { conditions } = plan;
  Object.assign(settings, {
    track: plan.track,
    laps: plan.race.laps,
    session: "weekend",
    qualifying: "run",
    rivalLaps: "simulate",
    timeOfDay: conditions.timeOfDay,
    clouds: conditions.clouds,
    rain: conditions.dynamic ? "dynamic" : conditions.rain,
    season: conditions.season,
    buildUp: false,
  });
}

export function localField(field: WeekendPlan, index: number): WeekendPlan {
  const local = (k: number) => (k === 0 ? index : k === index ? 0 : k);
  return {
    entrants: field.entrants.map((_, k) => {
      const entrant = field.entrants[local(k)];
      if (!entrant) throw new Error("the race field has a gap");
      return { ...entrant, player: k === 0 };
    }),
    slots: field.slots.map((_, k) => field.slots[local(k)] ?? k),
  };
}

export function drivingOf(settings: Settings): Driving {
  return {
    assist: settings.assist,
    antiLock: settings.antiLock,
    sequential: settings.transmission === "sequential",
  };
}

export function sharedBot(params: URLSearchParams): SharedBot | null {
  const asked = params.get("bot");
  if (asked === null) return null;
  return {
    speed: Math.max(1, Number(asked) || 1),
    pace: Math.min(1, Number(params.get("botpace")) || botPace),
  };
}
