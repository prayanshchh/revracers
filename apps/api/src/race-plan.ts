import {
  difficultyScale,
  planSharedField,
  type WeekendPlan,
} from "../../client/src/game/weekend.ts";
import {
  sessionSeconds,
  weatherPlan,
} from "../../client/src/game/weather-plan.ts";
import { seeded } from "../../client/src/game/random.ts";
import {
  type EngineLaunch,
  type RaceSystems,
  sessionKinds,
} from "./engine-start.ts";
import type { Entrant } from "./lobby.ts";
import type { RaceSettings } from "./lobby-settings.ts";

export interface QuickRace {
  laps: number;
  timeOfDay: string;
  clouds: string;
  rain: string;
  season: string;
}

interface Conditions extends QuickRace {
  dynamic: boolean;
}

export interface RacePlan {
  track: string;
  launch: Omit<EngineLaunch, "now">;
  conditions: Conditions;
  field: WeekendPlan;
  humans: { id: string; index: number }[];
  window: number;
}

const circuits: Record<string, { length: number; utcHours: number }> = {
  "hill-country": { length: 5528, utcHours: -6 },
  "neon-boulevard": { length: 6210, utcHours: -8 },
  "dune-bay": { length: 5428, utcHours: 3 },
};

const namedHours: [string, number][] = [
  ["night", 0],
  ["dawn", 6.22],
  ["morning", 10],
  ["noon", 12],
  ["afternoon", 15],
  ["dusk", 17.78],
];
const cloudChoices = [
  "no cloud",
  "few clouds",
  "scarce clouds",
  "many clouds",
  "full cover",
];
const rainChoices = ["none", "little", "medium", "heavy"];
const physicsCar = "revracer-26";
const fuelLaps = 10;
const fieldReference = 97.5;
const quickCountdown = 2;
const quickInterval = 0.4;
const standardSafetyCar = 2;
const referenceSpeed = 56.7;
const outLapShare = 1.6;
const windowMargin = 90;

function nearestSlot(hour: number): string {
  let best = namedHours[0]?.[0] ?? "noon";
  let gap = Infinity;
  for (const [name, at] of namedHours) {
    const apart = Math.abs(hour - at);
    const around = Math.min(apart, 24 - apart);
    if (around < gap) {
      gap = around;
      best = name;
    }
  }
  return best;
}

function pickFrom(list: string[], random: () => number): string {
  return list[Math.floor(random() * list.length)] ?? list[0] ?? "";
}

function resolveConditions(
  settings: RaceSettings,
  now: Date,
  random: () => number,
): Conditions {
  const offset = circuits[settings.track]?.utcHours ?? 0;
  const utc = now.getUTCHours() + now.getUTCMinutes() / 60;
  const local = (((utc + offset) % 24) + 24) % 24;
  const timeOfDay =
    settings.timeOfDay === "now"
      ? nearestSlot(local)
      : settings.timeOfDay === "random"
        ? pickFrom(
            namedHours.map(([name]) => name),
            random,
          )
        : settings.timeOfDay;
  const clouds =
    settings.clouds === "random"
      ? pickFrom(cloudChoices, random)
      : settings.clouds;
  const rain =
    settings.rain === "random"
      ? pickFrom(rainChoices, random)
      : settings.rain === "dynamic"
        ? "none"
        : settings.rain;
  return {
    laps: fuelLaps,
    timeOfDay,
    clouds,
    rain,
    season: settings.season,
    dynamic: settings.rain === "dynamic",
  };
}

function racerName(driver: Entrant): { name: string; code: string } {
  const last = driver.lastName.trim() || driver.firstName.trim() || "Driver";
  const first = driver.firstName.trim();
  return {
    name: `${first ? `${first.charAt(0)} ` : ""}${last.toUpperCase()}`,
    code: last
      .replace(/[^A-Za-z]/g, "")
      .slice(0, 3)
      .toUpperCase()
      .padEnd(3, "X"),
  };
}

function sessionWindow(track: string): number {
  const length = circuits[track]?.length ?? 5500;
  const lap = length / referenceSpeed;
  return Math.round(lap * (1 + outLapShare) + windowMargin);
}

export function planRace(
  settings: RaceSettings,
  drivers: Entrant[],
  seed: number,
  now: Date,
): RacePlan {
  const random = seeded(seed);
  const conditions = resolveConditions(settings, now, random);
  const field = planSharedField(
    drivers.map((driver) => ({ ...racerName(driver), team: driver.team })),
  );
  const length = circuits[settings.track]?.length ?? 5500;
  const race: RaceSystems = {
    weather: conditions.dynamic
      ? weatherPlan(
          settings.weatherSeed,
          sessionSeconds("qualifying", settings.laps, length),
        )
      : null,
    compound: -1,
    wearScale: 1,
    isRace: false,
    ersMode: 1,
    fuelMix: 1,
    ersAssist: false,
    straightAssist: true,
    countdown: quickCountdown,
    lightInterval: quickInterval,
    rules: {
      safetyCar: standardSafetyCar,
      redFlags: true,
      rollingStart: false,
      interventions: false,
    },
  };
  return {
    track: settings.track,
    launch: {
      category: "circuit",
      track: settings.track,
      car: physicsCar,
      assist: true,
      antiLock: false,
      race,
      session: {
        kind: sessionKinds.qualifying,
        laps: settings.laps,
        difficulty: difficultyScale(settings.difficulty),
        seed: Math.floor(random() * 1_000_000) + 1,
        reference: fieldReference,
        field,
        humans: drivers.map((_, index) => index),
      },
    },
    conditions,
    field,
    humans: drivers.map((driver, index) => ({ id: driver.id, index })),
    window: sessionWindow(settings.track),
  };
}

function setAttribute(section: string, name: string, value: string): string {
  const pattern = new RegExp(
    `(<att(?:str|num) name="${name}"[^>]*?val=")[^"]*(")`,
  );
  if (!pattern.test(section))
    throw new Error(`quickrace.xml has no ${name} attribute`);
  return section.replace(pattern, `$1${value}$2`);
}

function quickRaceXml(stock: string, race: QuickRace): string {
  const start = stock.indexOf('<section name="Quick Race">');
  const end = stock.indexOf("<section", start + 1);
  if (start < 0 || end < 0) throw new Error("quickrace.xml has no Quick Race");
  let section = stock.slice(start, end);
  section = setAttribute(section, "laps", String(race.laps));
  section = setAttribute(section, "time of day", race.timeOfDay);
  section = setAttribute(section, "clouds", race.clouds);
  section = setAttribute(section, "rain", race.rain);
  section = setAttribute(section, "season", race.season);
  section = setAttribute(section, "weather", "config");
  return stock.slice(0, start) + section + stock.slice(end);
}

const quickRacePath = "/sd/local/config/raceman/quickrace.xml";

export interface TextFs {
  readFile(path: string, options: { encoding: "utf8" }): string;
  writeFile(path: string, data: string): void;
}

export function writeQuickRace(fs: TextFs, race: QuickRace): void {
  fs.writeFile(
    quickRacePath,
    quickRaceXml(fs.readFile(quickRacePath, { encoding: "utf8" }), race),
  );
}
