import { lapFuelFor, raceFuelLaps } from "./energy.ts";
import { ParamDoc, type ParamFs } from "./params.ts";
import { teams } from "./teams.ts";
import { defaultTeam } from "./car-files.ts";
import { raceLapOptions, type Stage } from "./weekend.ts";

const physicsCar = "revracer-26";

export const tracks = [
  {
    id: "hill-country",
    label: "Austin Circuit",
    detail: "Texas · 5.48 km",
    category: "circuit",
    length: 5528,
    hour: 14.8,
    difficulty: "Medium",
  },
  {
    id: "neon-boulevard",
    label: "Las Vegas Circuit",
    detail: "Nevada · 6.20 km · Night",
    category: "circuit",
    length: 6210,
    hour: 22,
    difficulty: "Hard",
  },
  {
    id: "dune-bay",
    label: "Qatar Circuit",
    detail: "Lusail · 5.43 km · Night",
    category: "circuit",
    length: 5428,
    hour: 20,
    difficulty: "Medium",
  },
  {
    id: "pearl-oasis",
    label: "Bahrain Circuit",
    detail: "Sakhir · 5.41 km · Night",
    category: "circuit",
    length: 5412,
    hour: 20,
    difficulty: "Medium",
  },
  {
    id: "monza",
    label: "Monza Circuit",
    detail: "Italy · 5.79 km",
    category: "circuit",
    length: 5793,
    hour: 15,
    difficulty: "Medium",
  },
] as const;

export const tutorialTrack = {
  id: "training-ground",
  label: "Training Ground",
  detail: "Driving School · 3.43 km",
  category: "circuit",
  length: 3432,
} as const;

export type Track = (typeof tracks)[number];

type TrackChoice = Track | typeof tutorialTrack;

export function trackName(track: Track): string {
  return track.label.replace(/ Circuit$/, "");
}

export const cars = teams.map((team) => ({
  id: team.id,
  label: team.name,
  detail: "2026 regulations",
  car: physicsCar,
}));

export const choices = {
  tyreWear: [
    { id: "off", label: "Off" },
    { id: "real", label: "Real Life" },
    { id: "raceLength", label: "Race Length" },
  ],
  session: [
    { id: "practice", label: "Practice" },
    { id: "qualifying", label: "Qualifying" },
    { id: "race", label: "Race" },
    { id: "weekend", label: "Race Weekend" },
  ],
  qualifying: [
    { id: "run", label: "Q1 Q2 Q3" },
    { id: "skip", label: "Skip - Start Last" },
  ],
  rivalLaps: [
    { id: "simulate", label: "Simulate - Drive Only Yours" },
    { id: "watch", label: "Watch On Track" },
  ],
  timeOfDay: [
    { id: "dawn", label: "Dawn" },
    { id: "morning", label: "Morning" },
    { id: "noon", label: "Noon" },
    { id: "afternoon", label: "Afternoon" },
    { id: "dusk", label: "Dusk" },
    { id: "night", label: "Night" },
    { id: "now", label: "Now" },
    { id: "from track", label: "Circuit" },
    { id: "random", label: "Random" },
  ],
  clouds: [
    { id: "no cloud", label: "Clear" },
    { id: "few clouds", label: "Few" },
    { id: "scarce clouds", label: "Scarce" },
    { id: "many clouds", label: "Many" },
    { id: "full cover", label: "Overcast" },
    { id: "random", label: "Random" },
  ],
  rain: [
    { id: "none", label: "Dry" },
    { id: "little", label: "Light" },
    { id: "medium", label: "Medium" },
    { id: "heavy", label: "Heavy" },
    { id: "dynamic", label: "Dynamic" },
    { id: "random", label: "Random" },
  ],
  season: [
    { id: "now", label: "Now" },
    { id: "from track", label: "Circuit" },
    { id: "spring", label: "Spring" },
    { id: "summer", label: "Summer" },
    { id: "autumn", label: "Autumn" },
    { id: "winter", label: "Winter" },
  ],
  pitExperience: [
    { id: "immersive", label: "Immersive" },
    { id: "broadcast", label: "Broadcast" },
  ],
  racingLine: [
    { id: "full", label: "Full" },
    { id: "corners", label: "Corners Only" },
    { id: "off", label: "Off" },
  ],
  transmission: [
    { id: "auto", label: "Automatic" },
    { id: "sequential", label: "Sequential (E up · Q down)" },
  ],
  safetyCar: [
    { id: "off", label: "Off" },
    { id: "reduced", label: "Reduced" },
    { id: "standard", label: "Standard" },
    { id: "increased", label: "Increased" },
  ],
  engineer: [
    { id: "full", label: "Full" },
    { id: "reduced", label: "Key Calls Only" },
    { id: "off", label: "Off" },
  ],
  startType: [
    { id: "standing", label: "Standing" },
    { id: "rolling", label: "Rolling (Safety Car)" },
  ],
} as const;

type ChoiceId<K extends keyof typeof choices> =
  (typeof choices)[K][number]["id"];

export const weatherPresets = [
  { id: "clear", label: "Clear", clouds: "no cloud", rain: "none" },
  {
    id: "light cloud",
    label: "Light Cloud",
    clouds: "scarce clouds",
    rain: "none",
  },
  { id: "overcast", label: "Overcast", clouds: "full cover", rain: "none" },
  {
    id: "light rain",
    label: "Light Rain",
    clouds: "full cover",
    rain: "little",
  },
  {
    id: "heavy rain",
    label: "Heavy Rain",
    clouds: "full cover",
    rain: "medium",
  },
  { id: "storm", label: "Storm", clouds: "full cover", rain: "heavy" },
  { id: "dynamic", label: "Dynamic", clouds: "many clouds", rain: "dynamic" },
  { id: "random", label: "Random", clouds: "random", rain: "random" },
] as const satisfies readonly {
  id: string;
  label: string;
  clouds: ChoiceId<"clouds">;
  rain: ChoiceId<"rain">;
}[];

type WeatherPreset = (typeof weatherPresets)[number];

const dryWeather: Record<string, WeatherPreset["id"]> = {
  "no cloud": "clear",
  "full cover": "overcast",
  random: "random",
};

export function weatherOf(settings: {
  clouds: string;
  rain: string;
}): WeatherPreset {
  const id =
    settings.rain === "none"
      ? (dryWeather[settings.clouds] ?? "light cloud")
      : (weatherPresets.find((p) => p.rain === settings.rain)?.id ?? "clear");
  return weatherPresets.find((p) => p.id === id) ?? weatherPresets[0];
}

export function applyWeather(settings: Settings, id: string): void {
  const preset = weatherPresets.find((p) => p.id === id);
  if (!preset) return;
  settings.clouds = preset.clouds;
  settings.rain = preset.rain;
}

export interface Settings {
  track: string;
  car: string;
  session: ChoiceId<"session">;
  buildUp: boolean;
  musicVolume: number;
  engineer: ChoiceId<"engineer">;
  engineerVoice: boolean;
  engineerVolume: number;
  cameraMovement: number;
  laps: number;
  difficulty: number;
  startSlot: number;
  qualifying: ChoiceId<"qualifying">;
  rivalLaps: ChoiceId<"rivalLaps">;
  fuel: number;
  compound: string;
  tyreWear: ChoiceId<"tyreWear">;
  ersMode: number;
  fuelMix: number;
  ersAssist: boolean;
  straightAssist: boolean;
  timeOfDay: ChoiceId<"timeOfDay">;
  clouds: ChoiceId<"clouds">;
  rain: ChoiceId<"rain">;
  weatherSeed: number;
  season: ChoiceId<"season">;
  transmission: ChoiceId<"transmission">;
  racingLine: ChoiceId<"racingLine">;
  autoReverse: boolean;
  assist: boolean;
  antiLock: boolean;
  pitExperience: ChoiceId<"pitExperience">;
  safetyCar: ChoiceId<"safetyCar">;
  redFlags: boolean;
  startType: ChoiceId<"startType">;
  abs: boolean;
  tc: boolean;
  steerSensitivity: number;
  steerSpeedSensitivity: number;
  steerDeadZone: number;
  setup: Record<string, Record<string, number>>;
  nearbyBlur: boolean;
  hud: Record<HudPart, boolean>;
}

export function sessionSummary(s: Settings): string {
  if (s.session === "race") return `Race - ${String(s.laps)} Laps`;
  if (s.session === "qualifying") return "Qualifying - Q1 Q2 Q3";
  if (s.session === "weekend")
    return s.qualifying === "skip"
      ? `Race From The Back - ${String(s.laps)} Laps`
      : `Qualifying + Race - ${String(s.laps)} Laps`;
  return "Practice";
}

export const hudParts = {
  delta: "Delta Time",
  sectors: "Sector Times",
  map: "Track Map",
  proximity: "Proximity Arrows",
  lights: "Start Lights",
  fuel: "Battery & Fuel",
  tyres: "Tyres (MFD)",
  inputs: "Pedal Inputs",
  gaps: "Gaps Ahead & Behind",
  radio: "Team Radio Subtitles",
  help: "Button Prompts",
} as const;

export type HudPart = keyof typeof hudParts;

const practiceFuelLaps = 10;

export const defaults: Settings = {
  track: "hill-country",
  car: defaultTeam,
  session: "weekend",
  buildUp: true,
  musicVolume: 70,
  engineer: "full",
  engineerVoice: true,
  engineerVolume: 80,
  cameraMovement: 100,
  laps: 10,
  difficulty: 40,
  startSlot: 10,
  qualifying: "skip",
  rivalLaps: "simulate",
  fuel: 0,
  compound: "medium",
  tyreWear: "real",
  ersMode: 1,
  fuelMix: 1,
  ersAssist: false,
  straightAssist: true,
  timeOfDay: "from track",
  clouds: "no cloud",
  rain: "none",
  weatherSeed: 1,
  season: "now",
  transmission: "auto",
  racingLine: "full",
  autoReverse: true,
  assist: true,
  antiLock: false,
  pitExperience: "immersive",
  safetyCar: "standard",
  redFlags: true,
  startType: "standing",
  abs: true,
  tc: true,
  steerSensitivity: 0.6,
  steerSpeedSensitivity: 0.7,
  steerDeadZone: 0,
  setup: {},
  nearbyBlur: true,
  hud: {
    delta: true,
    sectors: true,
    map: true,
    proximity: true,
    lights: true,
    fuel: true,
    tyres: true,
    inputs: true,
    gaps: true,
    radio: true,
    help: true,
  },
};

const storageKey = "revracers.settings";
const settingsVersion = 3;

type Stored = Partial<Settings> & { version?: number };

function withoutTransmission(setup: Settings["setup"]): Settings["setup"] {
  const dropped = new Set(
    setupSpecs.filter((s) => s.group === "Transmission").map((s) => s.id),
  );
  return Object.fromEntries(
    Object.entries(setup).map(([car, values]) => [
      car,
      Object.fromEntries(
        Object.entries(values).filter(([id]) => !dropped.has(id)),
      ),
    ]),
  );
}

function storedSettings(): Partial<Settings> {
  try {
    const { version = 1, ...stored } = JSON.parse(
      localStorage.getItem(storageKey) ?? "{}",
    ) as Stored;
    if (version < 2) delete stored.qualifying;
    if (version < 3 && stored.setup)
      stored.setup = withoutTransmission(stored.setup);
    return stored;
  } catch {
    return {};
  }
}

export function loadSettings(params: URLSearchParams): Settings {
  const stored = storedSettings();
  const settings: Settings = {
    ...defaults,
    ...stored,
    hud: { ...defaults.hud, ...stored.hud },
    setup: { ...stored.setup },
  };
  applyUrl(settings, params);
  pickTrack(settings, params);
  if (!cars.some((c) => c.id === settings.car)) settings.car = defaults.car;
  const options = raceLapOptions();
  if (!options.includes(settings.laps))
    settings.laps =
      options.find((laps) => laps >= settings.laps) ?? defaults.laps;
  validChoices(settings);
  return settings;
}

function validChoices(settings: Settings): void {
  if (!choices.tyreWear.some((c) => c.id === settings.tyreWear))
    settings.tyreWear = defaults.tyreWear;
  if (!choices.qualifying.some((c) => c.id === settings.qualifying))
    settings.qualifying = defaults.qualifying;
  if (!choices.rivalLaps.some((c) => c.id === settings.rivalLaps))
    settings.rivalLaps = defaults.rivalLaps;
  if (!choices.safetyCar.some((c) => c.id === settings.safetyCar))
    settings.safetyCar = defaults.safetyCar;
  if (!choices.startType.some((c) => c.id === settings.startType))
    settings.startType = defaults.startType;
  if (!choices.engineer.some((c) => c.id === settings.engineer))
    settings.engineer = defaults.engineer;
}

function pickTrack(settings: Settings, params: URLSearchParams): void {
  if (!tracks.some((t) => t.id === settings.track))
    settings.track = defaults.track;
  if (params.get("track") === tutorialTrack.id)
    Object.assign(settings, {
      track: tutorialTrack.id,
      session: "practice",
      buildUp: false,
      clouds: "no cloud",
    });
}

function applyUrl(settings: Settings, params: URLSearchParams): void {
  const track = params.get("track");
  if (track && tracks.some((t) => t.id === track)) settings.track = track;
  const team = params.get("team");
  if (team && cars.some((c) => c.id === team)) settings.car = team;
}

export function stageOf(
  settings: Settings,
  weekendStage: Stage | null,
): Stage | null {
  if (settings.session === "practice") return null;
  if (settings.session === "weekend")
    return (
      weekendStage ?? (settings.qualifying === "skip" ? "race" : "qualifying")
    );
  return settings.session;
}

export function autoFuelLaps(settings: Settings, stage: Stage | null): number {
  return stage === "race" ? raceFuelLaps(settings.laps) : practiceFuelLaps + 1;
}

function startFuel(settings: Settings, stage: Stage | null): number {
  return settings.fuel > 0
    ? settings.fuel
    : autoFuelLaps(settings, stage) * lapFuel(settings);
}

export function lapFuel(settings: Settings): number {
  return lapFuelFor(trackOf(settings).length);
}

export function saveSettings(settings: Settings): void {
  localStorage.setItem(
    storageKey,
    JSON.stringify({ ...settings, version: settingsVersion }),
  );
}

export function carOf(settings: Settings): (typeof cars)[number] {
  const car = cars.find((c) => c.id === settings.car) ?? cars[0];
  if (!car) throw new Error("no teams defined");
  return car;
}

export function trackOf(settings: Settings): TrackChoice {
  if (settings.track === tutorialTrack.id) return tutorialTrack;
  return tracks.find((t) => t.id === settings.track) ?? tracks[0];
}

interface SetupSpec {
  id: string;
  group: string;
  label: string;
  sections: string[];
  name: string;
  signs?: number[];
  step: number;
  range?: [number, number];
  scale?: number;
  unit?: string;
}

const corners = (axle: "Front" | "Rear", part: string) => [
  `${axle} Right ${part}`,
  `${axle} Left ${part}`,
];

interface AxlePart {
  key: string;
  group: string;
  label: string;
  part: "Wheel" | "Suspension" | "Anti-Roll Bar" | "Heave Spring";
  name: string;
  step: number;
  unit?: string;
  toe?: boolean;
}

const axleParts: AxlePart[] = [
  {
    key: "camber",
    group: "Suspension Geometry",
    label: "Camber",
    part: "Wheel",
    name: "camber",
    step: 0.1,
    unit: "deg",
  },
  {
    key: "toe",
    group: "Suspension Geometry",
    label: "Toe",
    part: "Wheel",
    name: "toe",
    step: 0.05,
    toe: true,
  },
  {
    key: "spring",
    group: "Suspension",
    label: "Suspension",
    part: "Suspension",
    name: "spring",
    step: 1,
  },
  {
    key: "arb",
    group: "Suspension",
    label: "Anti-Roll Bar",
    part: "Anti-Roll Bar",
    name: "spring",
    step: 0.5,
  },
  {
    key: "heave",
    group: "Suspension",
    label: "Heave Spring",
    part: "Heave Spring",
    name: "spring",
    step: 5,
  },
  {
    key: "height",
    group: "Suspension",
    label: "Ride Height",
    part: "Wheel",
    name: "ride height",
    step: 1,
  },
  {
    key: "packers",
    group: "Suspension",
    label: "Packers",
    part: "Suspension",
    name: "packers",
    step: 0.5,
  },
  {
    key: "slow-bump",
    group: "Suspension",
    label: "Slow Bump",
    part: "Suspension",
    name: "slow bump",
    step: 0.25,
  },
  {
    key: "slow-rebound",
    group: "Suspension",
    label: "Slow Rebound",
    part: "Suspension",
    name: "slow rebound",
    step: 0.25,
  },
  {
    key: "fast-bump",
    group: "Suspension",
    label: "Fast Bump",
    part: "Suspension",
    name: "fast bump",
    step: 0.25,
  },
  {
    key: "fast-rebound",
    group: "Suspension",
    label: "Fast Rebound",
    part: "Suspension",
    name: "fast rebound",
    step: 0.25,
  },
  {
    key: "pressure",
    group: "Tyres",
    label: "Tyre Pressure",
    part: "Wheel",
    name: "pressure",
    step: 0.5,
  },
];

const axleSpecs: SetupSpec[] = axleParts.flatMap((part) =>
  (["Front", "Rear"] as const).map((axle) => {
    const key = axle.toLowerCase();
    const single =
      part.part === "Anti-Roll Bar" || part.part === "Heave Spring";
    return {
      id: `${key}-${part.key}`,
      group: part.group,
      label: `${axle} ${part.label}`,
      sections: single ? [`${axle} ${part.part}`] : corners(axle, part.part),
      name: part.name,
      step: part.step,
      ...(part.unit ? { unit: part.unit } : {}),
      ...(part.toe ? { signs: axle === "Front" ? [1, -1] : [1, 1] } : {}),
    };
  }),
);

const setupSpecs: SetupSpec[] = [
  {
    id: "front-wing",
    group: "Aerodynamics",
    label: "Front Wing Aero",
    sections: ["Front Wing"],
    name: "angle",
    step: 0.5,
  },
  {
    id: "rear-wing",
    group: "Aerodynamics",
    label: "Rear Wing Aero",
    sections: ["Rear Wing"],
    name: "angle",
    step: 0.5,
  },
  {
    id: "final-drive",
    group: "Transmission",
    label: "Final Drive",
    sections: ["Rear Differential"],
    name: "ratio",
    step: 0.01,
    range: [2.5, 5.5],
  },
  ...[1, 2, 3, 4, 5, 6, 7].map((gear) => ({
    id: `gear-${String(gear)}`,
    group: "Transmission",
    label: `Gear ${String(gear)}`,
    sections: [`Gearbox/gears/${String(gear)}`],
    name: "ratio",
    step: 0.01,
    range: [0.5, 5] as [number, number],
  })),
  ...axleSpecs,
  {
    id: "brake-pressure",
    group: "Brakes",
    label: "Brake Pressure",
    sections: ["Brake System"],
    name: "max pressure",
    step: 500,
    range: [10000, 60000],
  },
  {
    id: "brake-bias",
    group: "Brakes",
    label: "Front Brake Bias",
    sections: ["Brake System"],
    name: "front-rear brake repartition",
    step: 0.005,
    scale: 100,
    unit: "%",
  },
  {
    id: "steer-lock",
    group: "Suspension Geometry",
    label: "Steering Lock",
    sections: ["Steer"],
    name: "steer lock",
    step: 0.5,
  },
  {
    id: "steer-speed",
    group: "Suspension Geometry",
    label: "Max Steering Speed",
    sections: ["Steer"],
    name: "max steer speed",
    step: 5,
    range: [60, 360],
  },
];

export interface SetupItem {
  id: string;
  group: string;
  label: string;
  unit: string;
  min: number;
  max: number;
  step: number;
  scale: number;
  base: number;
  write: (doc: ParamDoc, value: number) => void;
}

function setupPath(car: string): string {
  return `/sd/local/drivers/human/cars/${car}/default.xml`;
}

export interface SetupSource {
  fs: ParamFs;
  limits(
    car: string,
    path: string,
    key: string,
    unit: string,
  ): { value: number; min: number; max: number } | null;
}

export function readSetup(source: SetupSource, car: string): SetupItem[] {
  const model = ParamDoc.read(
    source.fs,
    `/sd/data/cars/models/${car}/${car}.xml`,
  );
  if (!model) return [];
  const local = ParamDoc.read(source.fs, setupPath(car));
  return setupSpecs.flatMap((spec) => {
    const first = spec.sections[0] ?? "";
    const unit = model.num(first, spec.name)?.unit ?? "";
    const merged = source.limits(car, first, spec.name, unit);
    if (!merged || merged.min >= merged.max) return [];
    return [setupItem(spec, unit, merged, local?.num(first, spec.name)?.value)];
  });
}

function setupItem(
  spec: SetupSpec,
  unit: string,
  merged: { value: number; min: number; max: number },
  local: number | undefined,
): SetupItem {
  const sign = spec.signs?.[0] ?? 1;
  const low = Math.min(merged.min * sign, merged.max * sign);
  const high = Math.max(merged.min * sign, merged.max * sign);
  const base = Math.max(low, Math.min(high, (local ?? merged.value) * sign));
  return {
    id: spec.id,
    group: spec.group,
    label: spec.label,
    unit: spec.unit ?? unit,
    min: Math.max(low, spec.range?.[0] ?? low),
    max: Math.min(high, spec.range?.[1] ?? high),
    step: spec.step,
    scale: spec.scale ?? 1,
    base,
    write: (doc, v) => {
      spec.sections.forEach((section, i) => {
        doc.setNum(section, spec.name, v * (spec.signs?.[i] ?? 1), unit);
      });
    },
  };
}

const prefsPath = "/sd/local/drivers/human/preferences.xml";
const racePath = "/sd/local/config/raceman/quickrace.xml";

export function applySettings(
  source: SetupSource,
  settings: Settings,
  stage: Stage | null,
): void {
  const fs = source.fs;
  const car = carOf(settings).car;

  const race = ParamDoc.read(fs, racePath);
  if (!race) throw new Error("quickrace.xml is missing");
  race.setNum(
    "Quick Race",
    "laps",
    stage === "race" ? settings.laps : practiceFuelLaps,
  );
  race.setStr("Quick Race", "time of day", settings.timeOfDay);
  race.setStr("Quick Race", "clouds", settings.clouds);
  race.setStr(
    "Quick Race",
    "rain",
    settings.rain === "dynamic" ? "none" : settings.rain,
  );
  race.setStr("Quick Race", "season", settings.season);
  race.setStr("Quick Race", "weather", "config");
  race.write(fs, racePath);

  const prefs = ParamDoc.read(fs, prefsPath);
  if (!prefs) throw new Error("preferences.xml is missing");
  const driver = "Preferences/Drivers/1";
  const yes = (on: boolean) => (on ? "yes" : "no");
  prefs.setStr(driver, "transmission", settings.transmission);
  prefs.setStr(driver, "auto reverse", yes(settings.autoReverse));
  prefs.setStr(driver, "ABS on", yes(settings.abs));
  prefs.setStr(driver, "ASR on", yes(settings.tc));
  prefs.setStr(driver, "up shift", "e");
  prefs.setStr(driver, "down shift", "q");
  prefs.setNum(driver, "steer sensitivity", settings.steerSensitivity);
  prefs.setNum(
    driver,
    "steer speed sensitivity",
    settings.steerSpeedSensitivity,
  );
  prefs.setNum(driver, "steer dead zone", settings.steerDeadZone);
  prefs.write(fs, prefsPath);

  const setup = ParamDoc.read(fs, setupPath(car)) ?? ParamDoc.empty(car);
  const chosen = settings.setup[car] ?? {};
  for (const item of readSetup(source, car)) {
    const value = chosen[item.id];
    if (value !== undefined) item.write(setup, value);
  }
  setup.setNum("Car", "initial fuel", startFuel(settings, stage), "l");
  setup.write(fs, setupPath(car));
}
