import { type Body, checkInteger, Invalid } from "./validate.ts";

const options = {
  track: ["hill-country", "neon-boulevard", "dune-bay"],
  session: ["weekend", "race", "qualifying", "practice"],
  qualifying: ["run", "skip"],
  rivalLaps: ["simulate", "watch"],
  compound: ["soft", "medium", "hard", "inter", "wet"],
  tyreWear: ["off", "real", "raceLength"],
  startType: ["standing", "rolling"],
  timeOfDay: [
    "dawn",
    "morning",
    "noon",
    "afternoon",
    "dusk",
    "night",
    "now",
    "from track",
    "random",
  ],
  clouds: [
    "no cloud",
    "few clouds",
    "scarce clouds",
    "many clouds",
    "full cover",
    "random",
  ],
  rain: ["none", "little", "medium", "heavy", "dynamic", "random"],
  season: ["now", "from track", "spring", "summer", "autumn", "winter"],
} as const;

type Options = typeof options;
type Picked = { [K in keyof Options]: Options[K][number] };

export interface RaceSettings extends Picked {
  laps: number;
  difficulty: number;
  weatherSeed: number;
  buildUp: boolean;
}

function pick<K extends keyof Options>(
  body: Body,
  field: K,
): Options[K][number] {
  const value = body[field];
  const allowed: readonly unknown[] = options[field];
  if (!allowed.includes(value))
    throw new Invalid(`${field} is not a race setting.`, field);
  return value as Options[K][number];
}

function picked(body: Body): Picked {
  const fields = Object.keys(options) as (keyof Options)[];
  return Object.fromEntries(
    fields.map((field) => [field, pick(body, field)]),
  ) as Picked;
}

export function checkRaceSettings(body: Body): RaceSettings {
  const buildUp = body["buildUp"];
  if (typeof buildUp !== "boolean")
    throw new Invalid("buildUp must be true or false.", "buildUp");
  return {
    ...picked(body),
    laps: checkInteger(body["laps"], "laps", 1, 100),
    difficulty: checkInteger(body["difficulty"], "difficulty", 40, 110),
    weatherSeed: checkInteger(body["weatherSeed"], "weatherSeed", 0, 2 ** 31),
    buildUp,
  };
}
