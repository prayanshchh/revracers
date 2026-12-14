import type { RacePlan } from "../../../api/src/race-plan.ts";
import type { Driving } from "../../../api/src/race-replay.ts";
import type { RaceMessage } from "../../../api/src/race-room.ts";
import type { SharedRace } from "./multiplayer-race.ts";
import { PlayerError } from "./player-error.ts";
import { RaceLine } from "./race-line.ts";
import type { Settings } from "./settings.ts";
import type { SharedBot } from "./shared-qualifying.ts";
import type { WeekendPlan } from "./weekend.ts";

export interface SharedSeat {
  race: SharedRace;
  line: RaceLine;
  index: number;
  plan: RacePlan;
  listen(handler: (message: RaceMessage) => void): void;
}

const botPace = 0.85;

const refusedText: Record<string, string> = {
  engine: "Your game is out of date. Reload the page to race.",
  replaced: "This race is open in another window.",
};

export function joinShared(race: SharedRace): Promise<SharedSeat> {
  const waiting: RaceMessage[] = [];
  let handler: ((message: RaceMessage) => void) | null = null;
  return new Promise((joined, failed) => {
    let welcomed = false;
    const line = new RaceLine(race.ticket, {
      message: (message) => {
        if (!welcomed && message.type === "refused") {
          line.close();
          failed(
            new PlayerError(
              refusedText[message.reason] ?? "This race has already ended.",
            ),
          );
          return;
        }
        if (handler) handler(message);
        else waiting.push(message);
        if (welcomed || message.type !== "welcome") return;
        welcomed = true;
        joined({
          race,
          line,
          index: message.index,
          plan: message.plan,
          listen: (next) => {
            handler = next;
            for (const queued of waiting.splice(0)) next(queued);
          },
        });
      },
      lost: () => undefined,
    });
    line.open();
  });
}

export function useConditions(settings: Settings, plan: RacePlan): void {
  const { conditions } = plan;
  Object.assign(settings, {
    track: plan.track,
    session: "weekend",
    qualifying: "run",
    rivalLaps: "simulate",
    laps: conditions.laps,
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

export function gridIds(
  grid: number[],
  plan: RacePlan,
  codes: (index: number) => string,
): string[] {
  return grid.map(
    (index) =>
      plan.humans.find((human) => human.index === index)?.id ?? codes(index),
  );
}
