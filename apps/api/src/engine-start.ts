interface WeatherCurve {
  start: number;
  shifts: { at: number; level: number }[];
}

interface RaceRules {
  safetyCar: number;
  redFlags: boolean;
  rollingStart: boolean;
  interventions: boolean;
}

export interface RaceSystems<Weather extends WeatherCurve = WeatherCurve> {
  weather: Weather | null;
  compound: number;
  wearScale: number;
  isRace: boolean;
  ersMode: number;
  fuelMix: number;
  ersAssist: boolean;
  straightAssist: boolean;
  countdown: number;
  lightInterval: number;
  rules: RaceRules;
}

interface FieldEntrant {
  code: string;
  name: string;
  team: string;
  garage: number;
  seat: number;
  player: boolean;
  speed: number;
  raceSpeed: number;
  power: number;
  stints: { compound: number; from: number }[];
}

export const sessionKinds = {
  practice: 0,
  race: 1,
  qualifying: 2,
} as const;

type SessionKind = (typeof sessionKinds)[keyof typeof sessionKinds];

export interface SessionPlan {
  kind: SessionKind;
  laps: number;
  difficulty: number;
  seed: number;
  reference: number;
  field: { entrants: FieldEntrant[]; slots: number[] };
  humans?: number[];
  view?: number;
}

export interface EngineStart {
  ccall(
    name: string,
    returns: "number" | null,
    args: ("string" | "number")[],
    values: (string | number)[],
  ): number;
  _sdFieldClear(): void;
  _sdFieldPlayer(garage: number, seat: number, slot: number): void;
  _sdFieldHuman(index: number, on: number): void;
  _sdFieldView(index: number): void;
  _sdFieldPlan(
    index: number,
    speed: number,
    raceSpeed: number,
    power: number,
  ): void;
  _sdFieldStint(index: number, compound: number, from: number): void;
  _sdSessionConfigure(
    kind: number,
    laps: number,
    difficulty: number,
    seed: number,
  ): void;
  _sdSessionReference(lap: number): void;
  _sdPracticeGridSlot(slot: number): void;
  _sdRaceCountdown(seconds: number): void;
  _sdStewardsLights(interval: number): void;
  _sdRaceControlConfigure(
    safetyCar: number,
    redFlags: number,
    rollingStart: number,
  ): void;
  _sdRaceControlInterventions(on: number): void;
  _sdInputAssist(on: number): void;
  _sdInputAntiLock(on: number): void;
  _sdTyresConfigure(compound: number, scale: number): void;
  _sdWeatherConfigure(dynamic: number, startLevel: number): void;
  _sdWeatherShift(at: number, level: number): void;
  _sdEnergyConfigure(
    isRace: number,
    mode: number,
    fuelMix: number,
    assist: number,
  ): void;
  _sdEnergyStraight(assisted: number, armed: number): void;
}

export interface EngineLaunch {
  category: string;
  track: string;
  car: string;
  assist: boolean;
  antiLock: boolean;
  now: number;
  race: RaceSystems;
  session: SessionPlan | null;
}

const practiceGridSlot = 1;
const fieldAddArgs: ("string" | "number")[] = [
  "string",
  "string",
  "string",
  "number",
  "number",
  "number",
  "number",
  "number",
  "number",
];

function configureField(module: EngineStart, plan: SessionPlan): void {
  module._sdFieldClear();
  plan.field.entrants.forEach((entrant, index) => {
    const slot = plan.field.slots[index] ?? index;
    if (entrant.player)
      module._sdFieldPlayer(entrant.garage, entrant.seat, slot);
    else
      module.ccall("sdFieldAdd", null, fieldAddArgs, [
        entrant.name,
        entrant.code,
        entrant.team,
        entrant.garage,
        entrant.seat,
        slot,
        entrant.speed,
        entrant.raceSpeed,
        1,
      ]);
    module._sdFieldPlan(index, entrant.speed, entrant.raceSpeed, entrant.power);
    for (const stint of entrant.stints)
      module._sdFieldStint(index, stint.compound, stint.from);
  });
  for (const index of plan.humans ?? []) module._sdFieldHuman(index, 1);
  if (plan.view !== undefined) module._sdFieldView(plan.view);
  module._sdSessionConfigure(plan.kind, plan.laps, plan.difficulty, plan.seed);
  module._sdSessionReference(plan.reference);
}

function configureRules(module: EngineStart, race: RaceSystems): void {
  module._sdStewardsLights(race.lightInterval);
  module._sdRaceControlConfigure(
    race.rules.safetyCar,
    race.rules.redFlags ? 1 : 0,
    race.rules.rollingStart ? 1 : 0,
  );
  module._sdRaceControlInterventions(race.rules.interventions ? 1 : 0);
}

function configureWeather(
  module: EngineStart,
  plan: WeatherCurve | null,
): void {
  module._sdWeatherConfigure(plan ? 1 : 0, plan?.start ?? 0);
  for (const shift of plan?.shifts ?? [])
    module._sdWeatherShift(shift.at, shift.level);
}

export function launchEngine(module: EngineStart, launch: EngineLaunch): void {
  const { race, session } = launch;
  if (session) configureField(module, session);
  else module._sdPracticeGridSlot(practiceGridSlot);
  module._sdRaceCountdown(race.countdown);
  configureRules(module, race);
  module._sdInputAssist(launch.assist ? 1 : 0);
  module._sdInputAntiLock(launch.antiLock ? 1 : 0);
  module._sdTyresConfigure(race.compound, race.wearScale);
  configureWeather(module, race.weather);
  module._sdEnergyConfigure(
    race.isRace ? 1 : 0,
    race.ersMode,
    race.fuelMix,
    race.ersAssist ? 1 : 0,
  );
  const status = module.ccall(
    "sdInit",
    "number",
    ["string", "string", "string", "string", "number"],
    [
      launch.category,
      launch.track,
      "config/raceman/quickrace.xml",
      launch.car,
      launch.now,
    ],
  );
  if (status !== 0)
    throw new Error(
      `Speed Dreams failed to start the race (${String(status)})`,
    );
  module._sdEnergyStraight(race.straightAssist ? 1 : 0, 0);
}
