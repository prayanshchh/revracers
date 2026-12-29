import {
  PitStop,
  pitReport,
  steerCommand,
  type PitControl,
  type PitDrive,
  type PitLayout,
} from "./game/pitstop.ts";
import headsUrl from "../../../content/cars/shared/heads.glb?url";
import officialsUrl from "../../../content/cars/shared/officials.glb?url";
import crewUrl from "../../../content/tracks/hill-country/crew.glb?url";
import "@fontsource-variable/saira/wdth.css";
import "./drive.css";
import "./front.css";
import "./event.css";
import "./circuit-picker.css";
import "./circuit-leaderboard.css";
import "./buildup.css";
import "./tutorial.css";
import "./controls.css";
import "./lobby.css";
import "./podium.css";
import * as THREE from "three/webgpu";
import {
  boostMode,
  fuelMixes,
  nextErsMode,
  OvertakeDetector,
  toggleBoost,
} from "./game/energy.ts";
import {
  carField,
  carStride,
  carWheel,
  Engine,
  frameIndex,
  installTrack,
  prepareTrack,
  loadSpeedDreams,
  setupSource,
} from "./game/engine.ts";
import {
  type EngineLaunch,
  type RaceSystems,
  sessionKinds,
  type SessionPlan,
} from "../../api/src/engine-start.ts";
import {
  currentDriver,
  type Driver,
  driverOutbox,
  rememberDriver,
} from "./game/api.ts";
import { fieldStrategies } from "./game/ai-strategy.ts";
import { playBuildUp, type Weather } from "./game/buildup.ts";
import {
  airTemperature,
  type BuildUpVenue,
  buildUpVenue,
} from "./game/buildup-venues.ts";
import { FrontEnd } from "./game/front-end.ts";
import { hostRace, joinRace } from "./game/lobby-flow.ts";
import { type RaceLink, raceLink } from "./game/race-link.ts";
import { Hud, type HudOptions, lapTime, signed } from "./game/hud.ts";
import type { TrackMap } from "./game/minimap.ts";
import { cameraKey, engineKey, viewOnlyKey } from "./game/keys.ts";
import {
  type ControlAction,
  HeldActions,
  keyBindings,
  pitTyreActions,
} from "./game/key-bindings.ts";
import { watchKeyHints } from "./game/controls-panel.ts";
import { controller, type PadPress } from "./game/controller.ts";
import { startController } from "./game/controller-menus.ts";
import { steeringWeight } from "./game/wheel-force.ts";
import { wheelSetupNotice } from "./game/wheel.ts";
import {
  retirementLabel,
  tyreRoughness,
  wingRequested,
} from "./game/damage.ts";
import {
  compoundIndex,
  compounds,
  nextCompound,
  wearScale,
} from "./game/tyres.ts";
import { idealCompound } from "./game/weather.ts";
import { IncidentCam } from "./game/incident-cam.ts";
import { InstantReplay } from "./game/instant-replay.ts";
import { LapTrace, type StoredReference } from "./game/laptrace.ts";
import { Menu, type MenuAction } from "./game/menu.ts";
import type { CarStatus } from "./game/mfd.ts";
import { EngineImage } from "./game/engine-image.ts";
import { rememberPage } from "./game/session-page.ts";
import { endSession, sessionSignal } from "./game/session-life.ts";
import { type PadCommands, type PadInput, PadLink } from "./game/pad.ts";
import { PhotoMode } from "./game/photo-mode.ts";
import { PitWall, type PitWallContext } from "./game/pit-wall.ts";
import { playerMessage } from "./game/player-error.ts";
import { fastestOf } from "./game/field-timing.ts";
import { type Ceremony, PodiumCeremony } from "./game/podium.ts";
import { winnerResult } from "./game/podium-result.ts";
import { Radio } from "./game/radio.ts";
import { readyCard, type StrategyChoice } from "./game/ready-card.ts";
import { Atmosphere } from "./game/atmosphere.ts";
import { RaceLog } from "./game/race-log.ts";
import { loadReference, rememberReference } from "./game/reference.ts";
import { fetchJson, Scene } from "./game/scene.ts";
import { GameSound } from "./game/sound/game-sound.ts";
import { Music } from "./game/sound/music.ts";
import { LightCue, StartLights } from "./game/start-lights.ts";
import {
  flagCaption,
  flagTitle,
  pitPenaltyFor,
  stage as stewardStage,
  type StewardCar,
  type StewardMessage,
} from "./game/stewards.ts";
import { surname } from "./game/tower.ts";
import { Studio } from "./game/studio.ts";
import { type PlayerSeat, seatDriver, teams } from "./game/teams.ts";
import {
  applySettings,
  carOf,
  choices,
  loadSettings,
  saveSettings,
  type Settings,
  type SetupSource,
  stageOf,
  trackOf,
  weatherOf,
} from "./game/settings.ts";
import type { CourseTurn } from "./game/tutorial.ts";
import type { TvPlan } from "./game/tv-cameras.ts";
import {
  type TutorialHooks,
  type TutorialLive,
  TutorialRun,
  type TutorialTrack,
} from "./game/tutorial-run.ts";
import {
  armTutorial,
  consumeTutorial,
  keptChanges,
  rememberTutorial,
  tutorialSettings,
  tutorialStatus,
} from "./game/tutorial-settings.ts";
import {
  difficultyScale,
  lastSlot,
  loadWeekend,
  planWeekend,
  saveWeekend,
  segmentNames,
  type Stage,
  type WeekendPlan,
  type WeekendState,
} from "./game/weekend.ts";
import {
  sessionSeconds,
  type WeatherPlan,
  weatherPlan,
} from "./game/weather-plan.ts";
import { WeekendFlow } from "./game/weekend-flow.ts";
import { seatHumans } from "../../api/src/race-drive.ts";
import type { Driving } from "../../api/src/race-replay.ts";
import {
  type Launch,
  raceLaunch,
  startLights,
  writeQuickRace,
} from "../../api/src/race-plan.ts";
import type { EngineSeat } from "./game/engine-seat.ts";
import { LinePilot, type Traffic, traffic } from "./game/line-pilot.ts";
import type { SharedRace } from "./game/multiplayer-race.ts";
import { type SharedBot, SharedQualifying } from "./game/shared-qualifying.ts";
import {
  drivingOf,
  joinShared,
  localField,
  racingView,
  sharedBot,
  type SharedSeat,
  useConditions,
} from "./game/shared-race.ts";
import { SharedRaceFlow } from "./game/shared-race-flow.ts";
import type { RaceMessage } from "../../api/src/race-room.ts";
import { canRestart, type RestartKind } from "../../api/src/race-restart.ts";
import {
  HostRestart,
  noteRestart,
  restartNotice,
  takeRestart,
} from "./game/host-restart.ts";
import { LoadBar } from "./game/load-bar.ts";
import { type Circuit, circuitOf } from "./game/circuits.ts";
import { headed } from "./game/map-heading.ts";
import { seasonOf, useSeason } from "./game/scenery-look.ts";
import { dropEarly } from "./game/early.ts";
import {
  freshPlayer,
  gameAudio,
  startingDriver,
  schoolFirst,
} from "./game/school-early.ts";
import { gpuDevice } from "./game/gpu-device.ts";
import { canDraw, openCanvas } from "./game/graphics-support.ts";
import { showNoGraphics } from "./no-graphics.ts";
import { handOverStill, stillSeen, stillSkipped } from "./game/school-still.ts";
import { fitStage } from "./game/stage.ts";
import {
  claimDownloads,
  demand,
  fetchAhead,
  settle,
} from "./game/asset-store.ts";
import { releaseUploadedImages, useRenderer } from "./game/preload.ts";
import { earlyRaceFiles, raceFiles } from "./game/race-files.ts";
import {
  dropPrimes,
  eventFiles,
  loadingFiles,
  primeEvent,
  warmEvent,
  warmGame,
} from "./game/warm-cache.ts";
import { loadShow, openingScore } from "./game/opening.ts";
import { loadCard } from "./game/load-card.ts";
import { showActions } from "./game/weekend-ui.ts";
import { FrameGovernor, RefreshProbe } from "./game/frame-governor.ts";

const nightEnds = 6;
const nightStarts = 19;
const canvas = document.querySelector<HTMLCanvasElement>(
  "[data-testid=drive-canvas]",
);
const status = document.querySelector<HTMLElement>(
  "[data-testid=drive-status]",
);
const statusText = document.querySelector<HTMLElement>("[data-status-text]");
const statusBar = new LoadBar(
  document.querySelector<HTMLElement>("[data-status-bar]") ?? undefined,
);
const autostartKey = "revracers.autostart";
const redeployKey = "revracers.redeploy";
const speedDreams = schoolFirst() ? loadSpeedDreams() : null;
speedDreams?.catch(() => undefined);

function element(selector: string): HTMLElement {
  const found = document.querySelector<HTMLElement>(selector);
  if (!found) throw new Error(`drive page markup is missing ${selector}`);
  return found;
}

let livePad: PadLink | null = null;
let playAgain: (() => void) | null = null;

function padLink(): PadLink {
  livePad ??= new PadLink(element("[data-pad=panel]"));
  return livePad;
}

function leavePage(go: () => void): void {
  void (livePad?.comingBack() ?? Promise.resolve()).then(go);
}

function menuMusic(music: Music): void {
  music.play("menu");
}

function scoreLoadShow(music: Music): void {
  loadShow?.follow(() => statusBar.value);
  if (!openingScore) return;
  loadShow?.attach({
    get blocked() {
      return music.blocked;
    },
    start: () => {
      if (!music.cue) music.opening();
    },
  });
}

function setStatus(text: string): void {
  if (text === "") statusBar.set(1);
  else if (status?.hidden === true) {
    statusBar.reset();
    loadShow?.restart();
  }
  if (status) status.hidden = text === "";
  if (statusText && text) statusText.textContent = text;
}

function toHub(): void {
  const url = new URL(location.href);
  url.searchParams.delete("tutorial");
  url.searchParams.delete("autostart");
  leavePage(() => {
    location.assign(url);
  });
}

function restart(autostart: boolean): void {
  if (!autostart) toHub();
  else if (playAgain) playAgain();
  else reloadSession();
}

function reloadSession(): void {
  sessionStorage.setItem(autostartKey, "1");
  leavePage(() => {
    location.reload();
  });
}

function entryScript(html: string): string | undefined {
  return /<script type="module"[^>]*\ssrc="([^"]+)"/.exec(html)?.[1];
}

function liveEntry(signal?: AbortSignal): Promise<string | undefined> {
  return fetch("/", { cache: "no-cache", signal: signal ?? null })
    .then((response) => (response.ok ? response.text() : ""))
    .catch(() => "")
    .then(entryScript);
}

async function redeployed(
  tutorial: boolean,
  live = liveEntry(),
): Promise<boolean> {
  const ours = entryScript(document.documentElement.outerHTML);
  const theirs = await live;
  if (!ours || !theirs || ours === theirs) return false;
  if (sessionStorage.getItem(redeployKey) === theirs) return false;
  sessionStorage.setItem(redeployKey, theirs);
  if (tutorial) armTutorial();
  reloadSession();
  return true;
}

function cell(text: string, className = ""): HTMLTableCellElement {
  const td = document.createElement("td");
  td.textContent = text;
  if (className) td.className = className;
  return td;
}

function showResults(
  hud: Hud,
  title: string,
  again: (autostart: boolean) => void,
): void {
  const best = hud.laps.reduce<number | null>(
    (b, lap) => (b === null || lap.time < b ? lap.time : b),
    null,
  );
  const total = hud.laps.reduce((sum, lap) => sum + lap.time, 0);
  const sectorCount = hud.laps[0]?.sectors.length ?? 3;
  const bestSectors = Array.from({ length: sectorCount }, (_, i) =>
    Math.min(...hud.laps.map((lap) => lap.sectors[i] ?? Infinity)),
  );
  element("[data-results=title]").textContent = title;
  element("[data-results=summary]").textContent =
    `Total ${lapTime(total)} · Best ${lapTime(best)}`;
  element("[data-results=head]").replaceChildren(
    ...[
      "Lap",
      ...bestSectors.map((_, i) => `S${String(i + 1)}`),
      "Time",
      "Gap",
    ].map((label) => {
      const th = document.createElement("th");
      th.textContent = label;
      return th;
    }),
  );
  element("[data-results=laps]").replaceChildren(
    ...hud.laps.map((lap, index) => {
      const row = document.createElement("tr");
      row.style.setProperty("--i", String(index));
      row.classList.toggle("best", lap.time === best);
      row.append(
        cell(String(lap.lap), "pos"),
        ...lap.sectors.map((t, i) =>
          cell(t.toFixed(3), t === bestSectors[i] ? "purple" : ""),
        ),
        cell(lapTime(lap.time), lap.time === best ? "purple time" : "time"),
        cell(
          best === null || lap.time === best ? "" : signed(lap.time - best),
          "gap",
        ),
      );
      return row;
    }),
  );
  const root = element("[data-results=root]");
  root.hidden = false;
  requestAnimationFrame(() => {
    root.classList.add("open");
  });
  showActions([
    {
      label: "Restart Session",
      run: () => {
        again(true);
      },
    },
    {
      label: "Main Menu",
      run: () => {
        again(false);
      },
    },
  ]);
}

function sessionTitle(
  track: string,
  session: string,
  status: CarStatus,
): string {
  const ended = status.stopped
    ? ` - Session ended: ${retirementLabel(status.retired)}`
    : "";
  return `${track} - ${session}${ended}`;
}

function trackMap(engine: Engine, heading: number | undefined): TrackMap {
  const length = engine.trackLength();
  const count = Math.max(64, Math.min(600, Math.round(length / 10)));
  const points = Array.from({ length: count + 1 }, (_, i) => {
    const [x, y] = engine.trackPoint((i / count) * length, 0);
    return [x, y] as [number, number];
  });
  return { points: headed(points, heading, true), length };
}

function drawer(renderer: THREE.WebGPURenderer, scene: Scene): Drawer {
  const atmosphere = new Atmosphere(
    renderer,
    scene.scene,
    scene.camera,
    scene.puffs,
    scene.rearView,
  );
  const draw = () => {
    scene.commitMoves();
    scene.hideUnseenCrew();
    atmosphere.update(scene.atmosphere);
    atmosphere.render();
    scene.renderAuxiliary(renderer);
  };
  return { draw, atmosphere };
}

function raceControls(
  engine: Engine,
  hud: Hud,
  settings: Settings,
  race: boolean,
  planned: () => number | null,
) {
  let cruise = settings.ersMode === boostMode ? 1 : settings.ersMode;
  let padBoost = 0;
  let padErs = 0;
  let padPage = 0;
  let padWing = 0;
  let padTyre = 0;
  let wingChoice: boolean | null = null;
  let tyreChoice: number | null = null;
  const tyreWanted = () => {
    const fitted = engine.tyreInfo().compound;
    if (tyreChoice !== null) return tyreChoice;
    if (!race) return fitted;
    const weather = engine.weather();
    return idealCompound(
      Math.max(weather.lineWater, weather.forecast[0] ?? 0),
      weather,
      planned() ?? (fitted > 2 ? 1 : nextCompound(fitted)),
    );
  };
  const pickTyre = (compound: number) => {
    tyreChoice = compound;
  };
  const cycleTyre = () => {
    tyreChoice = (tyreWanted() + 1) % pitCompounds;
  };
  const wingWanted = () => wingRequested(wingChoice, engine.carStatus());
  const flipWing = () => {
    wingChoice = !wingWanted();
  };
  const cycleErs = () => {
    cruise = nextErsMode(engine.energyInfo().mode, cruise);
    engine.setErsMode(cruise);
  };
  const flipBoost = () => {
    const mode = engine.energyInfo().mode;
    if (mode !== boostMode) cruise = mode;
    engine.setErsMode(toggleBoost(mode, cruise));
  };
  const nudgeBias = (delta: number) => {
    engine.setBrakeBias(engine.energyInfo().brakeBias + delta);
  };
  const keys: Partial<Record<ControlAction, () => void>> = {
    boost: flipBoost,
    ersMode: cycleErs,
    fuelMix: () => {
      engine.setFuelMix((engine.energyInfo().fuelMix + 1) % fuelMixes.length);
    },
    brakeBiasDown: () => {
      nudgeBias(-0.01);
    },
    brakeBiasUp: () => {
      nudgeBias(0.01);
    },
    mfd: () => {
      hud.nextMfdPage();
    },
    tower: () => {
      hud.toggleTower();
    },
    wingChange: flipWing,
    tyreNext: cycleTyre,
    ...Object.fromEntries(
      pitTyreActions.map((action, compound) => [
        action,
        () => {
          pickTyre(compound);
        },
      ]),
    ),
    straightMode: () => {
      engine.armStraight();
    },
    differentialDown: () => {
      engine.setDifferential(engine.energyInfo().differential - 5);
    },
    differentialUp: () => {
      engine.setDifferential(engine.energyInfo().differential + 5);
    },
  };
  return {
    key(actions: readonly ControlAction[], fresh: boolean): boolean {
      const bound = actions.flatMap((action) => keys[action] ?? []);
      if (fresh) for (const action of bound) action();
      return bound.length > 0;
    },
    pad(pressed: PadCommands): void {
      if (pressed.boost !== padBoost) flipBoost();
      if (pressed.ers !== padErs) cycleErs();
      if (pressed.page !== padPage) hud.nextMfdPage();
      if (pressed.wing !== padWing) flipWing();
      if (pressed.tyre !== padTyre) cycleTyre();
      padPage = pressed.page;
      padWing = pressed.wing;
      padTyre = pressed.tyre;
      padBoost = pressed.boost;
      padErs = pressed.ers;
    },
    wingChange: wingWanted,
    wingServed(): void {
      wingChoice = null;
    },
    tyre: tyreWanted,
    tyreServed(): void {
      tyreChoice = null;
    },
  };
}

const wearShortestRace = 28;
const engineChoosesTyre = -1;
const pitCompounds = 5;
const gravelCars = 22;
const stewardPeriod = 0.1;
const damagePeriod = 0.1;
const fieldReferenceLap = 97.5;

function raceSystems(
  settings: Settings,
  stage: Stage | null,
  lights: StartLights,
  interventions: boolean,
): RaceSystems<WeatherPlan> {
  return {
    countdown: lights.countdown,
    lightInterval: lights.interval,
    rules: {
      safetyCar: choices.safetyCar.findIndex(
        (c) => c.id === settings.safetyCar,
      ),
      redFlags: settings.redFlags,
      rollingStart: settings.startType === "rolling" && stage === "race",
      interventions,
    },
    weather:
      settings.rain === "dynamic"
        ? weatherPlan(
            settings.weatherSeed,
            sessionSeconds(stage, settings.laps, trackOf(settings).length),
          )
        : null,
    compound:
      stage === "qualifying"
        ? engineChoosesTyre
        : compoundIndex(settings.compound),
    wearScale: sessionWear(settings, stage),
    isRace: stage === "race",
    ersMode: settings.ersMode,
    fuelMix: settings.fuelMix,
    ersAssist: settings.ersAssist,
    straightAssist: settings.straightAssist,
  };
}

function sessionWear(settings: Settings, stage: Stage | null): number {
  return wearScale(
    stage === "qualifying" ? "real" : settings.tyreWear,
    stage === "race" ? "race" : "practice",
    Math.max(settings.laps, wearShortestRace),
  );
}

function withStrategies(
  field: WeekendPlan,
  settings: Settings,
  seed: number,
): WeekendPlan {
  const stints = fieldStrategies(field.entrants, field.slots, {
    laps: settings.laps,
    wearScale: sessionWear(settings, "race"),
    seed,
  });
  return {
    ...field,
    entrants: field.entrants.map((entrant, i) => ({
      ...entrant,
      stints: stints[i] ?? [],
    })),
  };
}

function raceSeed(): number {
  const asked = Number(new URLSearchParams(location.search).get("seed"));
  return import.meta.env.DEV && asked > 0
    ? asked
    : Math.floor(Math.random() * 1_000_000);
}

function sessionPlan(
  settings: Settings,
  stage: Stage,
  field: WeekendPlan,
): SessionPlan {
  const seed = raceSeed();
  return {
    kind: stage === "race" ? sessionKinds.race : sessionKinds.qualifying,
    laps: settings.laps,
    difficulty: difficultyScale(settings.difficulty),
    seed,
    reference: fieldReferenceLap,
    field: stage === "race" ? withStrategies(field, settings, seed) : field,
  };
}

interface SessionSetup {
  stage: Stage | null;
  field: WeekendPlan | null;
  plan: SessionPlan | null;
  weekend: WeekendState | null;
}

function sharedSetup(shared: SharedSeat, race: Launch | null): SessionSetup {
  const { entrants, slots } = shared.plan.field;
  const field = { entrants, slots: race?.session?.field.slots ?? slots };
  return {
    stage: race ? "race" : "qualifying",
    field: localField(field, shared.index),
    plan: null,
    weekend: null,
  };
}

interface Joined {
  shared: SharedSeat | null;
  bot: SharedBot | null;
  race: Launch | null;
}

async function joinedRace(
  entry: Started,
  params: URLSearchParams,
  settings: Settings,
): Promise<Joined> {
  if (!entry.shared) return { shared: null, bot: null, race: null };
  const shared = await joinShared(entry.shared);
  useConditions(settings, shared.plan);
  const grid = racingView(shared.view) ? shared.view.grid : null;
  return {
    shared,
    bot: sharedBot(params),
    race: grid ? raceLaunch(shared.plan, grid) : null,
  };
}

function sessionSetupFor(
  shared: SharedSeat | null,
  race: Launch | null,
  settings: Settings,
): SessionSetup {
  return shared ? sharedSetup(shared, race) : prepareSession(settings);
}

type SpeedDreams = Awaited<ReturnType<typeof loadSpeedDreams>>;

function writeRaceFiles(
  module: SpeedDreams,
  source: SetupSource,
  race: { settings: Settings; stage: Stage | null; shared: SharedSeat | null },
): void {
  if (race.shared) writeQuickRace(module.FS, race.shared.plan.conditions);
  else applySettings(source, race.settings, race.stage);
}

function startEngine(
  module: SpeedDreams,
  joined: Joined,
  driving: Driving,
  solo: () => EngineLaunch,
): { engine: Engine; sharedSeat: EngineSeat | null } {
  const { shared, race } = joined;
  if (!shared)
    return { engine: Engine.start(module, solo()), sharedSeat: null };
  const engine = Engine.start(module, {
    ...(race ?? shared.plan.launch),
    now: performance.now() / 1000,
  });
  const seat = engine.share(shared.index, race === null);
  if (race) {
    seatHumans(module, shared.plan);
    module._sdCarDriving(
      shared.index,
      driving.assist ? 1 : 0,
      driving.antiLock ? 1 : 0,
      driving.sequential ? 1 : 0,
    );
  }
  return { engine, sharedSeat: seat };
}

function ceiling(limit: number, cap: number): number {
  const lowest = Math.min(limit > 0 ? limit : Infinity, cap);
  return Number.isFinite(lowest) ? lowest : 0;
}

type BotDrive = (
  frame: Float64Array,
  limit: number,
) => ReturnType<typeof steerCommand> | null;

function botDriver(
  bot: SharedBot | null,
  engine: Engine,
  layout: PitLayout,
  runOf: () => number | null,
  racing: boolean,
): BotDrive | null {
  if (!bot) return null;
  let pilot: { run: number; driver: LinePilot } | null = null;
  return (frame, limit) => {
    const run = runOf();
    if (run === null) return null;
    if (racing && (frame[frameIndex.time] ?? 0) < 0)
      return { steer: 0, throttle: 0, brake: 1 };
    if (pilot?.run !== run)
      pilot = {
        run,
        driver: new LinePilot(engine.racingLine(), layout, bot.pace, !racing),
      };
    const near = racing ? traffic(engine.cars()) : null;
    return botSteer(engine, pilot.driver, frame, limit, near);
  };
}

function botSteer(
  engine: Engine,
  driver: LinePilot,
  frame: Float64Array,
  limit: number,
  near: Traffic | null,
): ReturnType<typeof steerCommand> {
  const along = frame[frameIndex.distFromStart] ?? 0;
  const drive = driver.drive(
    along,
    Math.abs(frame[frameIndex.speed] ?? 0),
    ceiling(limit, near?.speed ?? Infinity),
  );
  return steerCommand(
    poseOf(frame),
    engine.trackPoint(along + drive.lookahead, near?.lateral ?? drive.lateral),
    drive.speed,
  );
}

function prepareSession(settings: Settings): SessionSetup {
  const weekend = settings.session === "weekend" ? loadWeekend() : null;
  const stage = stageOf(settings, weekend?.stage ?? null);
  if (!stage) return { stage, field: null, plan: null, weekend };
  const skipped = settings.session === "weekend" && !weekend?.grid;
  const field = planWeekend(
    carOf(settings).id,
    skipped ? lastSlot : settings.startSlot,
    weekend?.grid ?? null,
  );
  return {
    stage,
    field,
    plan: sessionPlan(settings, stage, field),
    weekend,
  };
}

function ceremonyOf(
  engine: Engine,
  field: WeekendPlan | null,
  seat: PlayerSeat,
): Ceremony {
  if (!field) return { places: [], result: null };
  const top = engine
    .timing()
    .filter((row) => !row.retired && !row.disqualified)
    .sort((a, b) => a.position - b.position)
    .slice(0, 3);
  const places = top.flatMap((row) => {
    const entrant = field.entrants[row.index];
    if (!entrant) return [];
    const { first, last, number } = seatDriver(seat, entrant);
    return [
      {
        car: row.index,
        first,
        last,
        number,
        team: entrant.team,
        teamId: entrant.car,
        colour: entrant.colour,
        player: entrant.player,
      },
    ];
  });
  const fastest = fastestOf(engine.fieldSectors());
  return { places, result: winnerResult(top, field.slots, fastest) };
}

function replayNames(field: WeekendPlan | null, seat: PlayerSeat): string[] {
  return field
    ? field.entrants.map((entrant) =>
        entrant.player ? "You" : seatDriver(seat, entrant).last,
      )
    : ["You"];
}

function rivalCars(field: WeekendPlan | null): string[] {
  return (field?.entrants ?? []).slice(1).map((entrant) => entrant.car);
}

function sessionLabel(stage: Stage | null): string {
  if (stage === "race") return "Race";
  return stage === "qualifying" ? (segmentNames[0] ?? "Q1") : "Practice";
}

function driverName(field: WeekendPlan | null, car: number): string {
  const entrant = field?.entrants[car];
  return entrant && car > 0 ? surname(entrant) : "You";
}

function hudOptions(
  settings: Settings,
  setup: SessionSetup,
  engine: Engine,
  best: number | null,
  lights: StartLights,
  turns: CourseTurn[],
  onLap: HudOptions["onLap"],
  heading: number | undefined,
): HudOptions {
  return {
    stewards: {
      turns,
      name: (car) => driverName(setup.field, car),
      racing: setup.stage === "race",
    },
    totalLaps: setup.stage === "race" ? settings.laps : null,
    parts: settings.hud,
    session: sessionLabel(setup.stage),
    reference: best,
    map: trackMap(engine, heading),
    field: setup.field?.entrants ?? null,
    qualifying: setup.stage === "qualifying",
    start: lights,
    startHint: setup.stage === "race" && settings.startType === "standing",
    rewindRetired: false,
    onLap,
  };
}

function closedPit(length: number): PitLayout {
  return {
    length,
    entry: 0,
    wallStart: 0,
    wallEnd: 0,
    exit: 0,
    pitWall: Infinity,
    shift: 0,
    ramp: 1,
    fastLane: 0,
    speedLimit: 80,
    boxDistance: 0,
    boxLateral: 0,
  };
}

function pitLayout(
  engine: Engine,
  field: WeekendPlan | null,
  pit: PitLayout | null,
  team: string,
): PitLayout {
  if (!pit) return closedPit(engine.trackLength());
  const garage = teams.findIndex(({ id }) => id === team);
  return {
    ...pit,
    boxDistance: field
      ? engine.playerBox()
      : engine.teamBox(Math.max(0, garage)),
  };
}

function afterFrames(count: number): Promise<void> {
  return new Promise((resolve) => {
    const tick = (left: number) => {
      if (left <= 0) resolve();
      else
        requestAnimationFrame(() => {
          tick(left - 1);
        });
    };
    tick(count);
  });
}

function warmInBackground(
  venue: boolean,
  event: Settings,
  renderer: THREE.WebGPURenderer,
  scene: Scene,
  draw: () => void,
): void {
  const release = () => {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        releaseUploadedImages(renderer, scene.scene);
      });
    });
  };
  if (!venue)
    void afterFrames(2)
      .then(() => scene.warmRest(renderer, draw))
      .then(() => scene.compileMirrors(renderer))
      .catch(() => undefined);
  void scene
    .finishCar()
    .then(() => warmGame(venue ? null : event, release))
    .catch(() => undefined);
}

function parkTeamBoxes(
  scene: Scene,
  engine: Engine,
  layout: PitLayout,
  venue: boolean,
): void {
  if (!venue || !Number.isFinite(layout.pitWall)) return;
  scene.parkBoxes(
    teams.map((team, garage) => ({
      team: team.id,
      distance: engine.teamBox(garage),
    })),
  );
}

function pitInput(frame: Float64Array, engine: Engine) {
  return {
    distance: frame[frameIndex.distFromStart] ?? 0,
    toMiddle: frame[frameIndex.toMiddle] ?? 0,
    speed: Math.abs(frame[frameIndex.speed] ?? 0),
    laneClear: engine.pitLaneClear(),
    boxTaken: engine.pitBoxTaken(),
    sideBlocked: engine.pitSideBlocked(),
    grip: engine.pitGrip(),
  };
}

function poseOf(frame: Float64Array) {
  const posMat = frameIndex.posMat;
  return {
    x: frame[posMat + 12] ?? 0,
    y: frame[posMat + 13] ?? 0,
    heading: Math.atan2(frame[posMat + 1] ?? 0, frame[posMat] ?? 1),
    speed: Math.abs(frame[frameIndex.speed] ?? 0),
  };
}

async function createRenderer(
  target: HTMLCanvasElement,
): Promise<THREE.WebGPURenderer> {
  const device = await gpuDevice();
  const context = device ? null : openCanvas(target);
  const renderer = new THREE.WebGPURenderer({
    canvas: target,
    reversedDepthBuffer: true,
    depth: false,
    alpha: false,
    ...(device ? { device } : {}),
    ...(context ? { context } : {}),
  });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  await renderer.init();
  useRenderer(renderer);
  return renderer;
}

function typing(event: KeyboardEvent): boolean {
  const target = event.target;
  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    (target instanceof HTMLElement && target.isContentEditable)
  );
}

function consumeAutostart(params: URLSearchParams): boolean {
  const restarted = sessionStorage.getItem(autostartKey) === "1";
  sessionStorage.removeItem(autostartKey);
  return restarted || params.has("autostart");
}

function chooseLights(
  stage: Stage | null,
  params: URLSearchParams,
  tutorial: boolean,
): StartLights {
  return tutorial || (stage === "race" && !params.has("autostart"))
    ? StartLights.race(Math.random())
    : StartLights.quick();
}

function lightsFor(
  joined: Joined,
  stage: Stage | null,
  params: URLSearchParams,
  tutorial: boolean,
): StartLights {
  if (joined.shared && joined.race) return startLights(joined.shared.plan);
  return chooseLights(stage, params, tutorial);
}

function compoundId(index: number): string {
  return compounds[index]?.id ?? "medium";
}

function playerSeat(driver: Driver | null, team: string): PlayerSeat {
  return {
    team,
    first: driver?.firstName ?? "You",
    last: driver?.lastName ?? "",
    number: driver?.number ?? 1,
    nationality: driver?.nationality ?? "US",
  };
}

function bestLapWatcher(
  trace: LapTrace,
  store: (best: NonNullable<LapTrace["reference"]>) => void,
): () => void {
  let saved = trace.bestTime ?? Infinity;
  return () => {
    const time = trace.bestTime ?? Infinity;
    if (time >= saved) return;
    saved = time;
    const best = trace.reference;
    if (best) store(best);
  };
}

interface LiveInput {
  phone: PadInput | null;
  input: PadInput | null;
}

interface BuildUpContext {
  title: string;
  turns: CourseTurn[];
  renderer: THREE.WebGPURenderer;
  scene: Scene;
  draw: () => void;
  engine: Engine;
  settings: Settings;
  seek: string | null;
  field: boolean;
  music: Music;
}

function parkedCars(live: Float64Array): Float64Array {
  const cars = Float64Array.from(live);
  for (let at = 0; at < cars.length; at += carStride) {
    cars[at + carField.steer] = 0;
    for (let wheel = 0; wheel < 4; wheel++)
      cars[at + carWheel.from + wheel * carWheel.stride + carWheel.yaw] = 0;
  }
  return cars;
}

async function runBuildUp(context: BuildUpContext): Promise<void> {
  const { renderer, scene, draw, engine, settings, seek, field } = context;
  const { music, title, turns } = context;
  const venue = buildUpVenue(settings.track);
  setStatus("Preparing the grid…");
  statusBar.followDownloads(0, 0.95);
  const opening = engine.update(performance.now() / 1000);
  scene.updateTyres(opening, engine.tyreInfo());
  scene.update(opening);
  const length = engine.trackLength();
  scene.atmosphere.detail = true;
  await playBuildUp(
    {
      circuit: settings.track,
      title,
      course: {
        length,
        point: (d, l) => engine.trackPoint(((d % length) + length) % length, l),
        lateral: engine.racingLine().map(({ line }) => line),
        speed: scene.racingLineData.profile.speed,
        turns,
      },
      renderer,
      world: scene,
      drawWorld: draw,
      frame: Float64Array.from(opening),
      field: field ? parkedCars(engine.cars()) : null,
      weather: weatherFor(settings, engine.trackLocal(), venue),
      timeOfDay: settings.timeOfDay,
      seek: Number(seek ?? 0) || 0,
    },
    document.body,
    () => {
      setStatus("");
      music.play("buildup");
    },
  ).catch(() => {
    setStatus("");
  });
  scene.atmosphere.detail = false;
  music.stop();
}

function raceLog(
  driver: Driver | null,
  settings: Settings,
  stage: Stage | null,
  shared: object | null,
  params: URLSearchParams,
): RaceLog | null {
  if (!driver || shared !== null || params.has("autopilot")) return null;
  return new RaceLog(driverOutbox(driver.id), {
    id: crypto.randomUUID(),
    track: settings.track,
    car: carOf(settings).car,
    team: settings.car,
    kind: stage === "race" ? "race" : "practice",
    plannedLaps: stage === "race" ? settings.laps : null,
    conditions: {
      compound: settings.compound,
      timeOfDay: settings.timeOfDay,
      clouds: settings.clouds,
      rain: settings.rain,
      season: settings.season,
      transmission: settings.transmission,
      assist: settings.assist,
    },
    startedAt: new Date().toISOString(),
  });
}

function weatherFor(
  settings: Settings,
  local: { rain: number; timeOfDay: number },
  venue: BuildUpVenue,
): Weather {
  const { rain } = local;
  const hour = local.timeOfDay / 3600;
  const night = hour < nightEnds || hour > nightStarts;
  const wet = rain > 0;
  const overcast = ["many clouds", "full cover"].includes(settings.clouds);
  const clear = night ? "moon" : "sun";
  return {
    temperature: airTemperature(venue, settings.season, rain, overcast),
    label: weatherOf(settings).label,
    icon: wet ? "rain" : overcast ? "cloud" : clear,
  };
}

interface Entry {
  driver: Driver | null;
  tutorial: boolean;
  shared?: SharedRace;
}

interface Started {
  driver: Promise<Driver | null>;
  tutorial: boolean;
  autostart: boolean;
  shared: SharedRace | null;
}

function newcomer(driver: Driver | null): boolean {
  return tutorialStatus() === null && driver?.onboarded !== true;
}

function frontEnd(
  renderer: THREE.WebGPURenderer,
  settings: Settings,
): { front: FrontEnd; studio: Studio } {
  const studio = new Studio(renderer);
  const front = new FrontEnd(
    element("[data-front=root]"),
    studio,
    settings,
    (step) => {
      warmEvent(settings);
      if (step !== "hub") loadShow?.prepare(settings.track);
      primeEvent(renderer, settings, step);
    },
  );
  return { front, studio };
}

async function enterRaceLink(
  link: RaceLink,
  renderer: THREE.WebGPURenderer,
  settings: Settings,
  music: Music,
): Promise<Started> {
  const { front, studio } = frontEnd(renderer, settings);
  front.open();
  menuMusic(music);
  const shared = await joinRace(
    link,
    { front, settings, status: setStatus },
    currentDriver(),
  );
  front.close();
  studio.dispose();
  return {
    driver: Promise.resolve(shared.driver),
    tutorial: false,
    autostart: true,
    shared: shared.race,
  };
}

async function enterGame(
  renderer: THREE.WebGPURenderer,
  settings: Settings,
  music: Music,
  known: Driver | null,
): Promise<Entry> {
  const { front, studio } = frontEnd(renderer, settings);
  front.open();
  music.opening();
  setStatus("");
  let driver = known ?? (await front.welcome());
  const leave = (tutorial: boolean): Entry => {
    front.close();
    studio.dispose();
    return { driver, tutorial };
  };
  for (;;) {
    if (!driver.onboarded) {
      menuMusic(music);
      driver = await front.onboard(driver);
    }
    rememberDriver(driver);
    const choice = await front.hub(driver);
    driver = choice.driver;
    rememberDriver(driver);
    settings.car = driver.team ?? settings.car;
    if (choice.action === "tutorial") return leave(true);
    menuMusic(music);
    const multiplayer = choice.action === "multiplayer";
    const pick = await front.raceEvent(multiplayer ? "multiplayer" : "solo");
    if (pick === "start" && multiplayer) {
      const shared = await hostRace(
        { front, settings, status: setStatus },
        driver,
      );
      return { ...leave(false), shared: shared.race };
    }
    if (pick === "start") return leave(false);
    dropPrimes();
  }
}

async function signIn(
  autostart: boolean,
  renderer: THREE.WebGPURenderer,
  settings: Settings,
  music: Music,
): Promise<Entry> {
  const known = await startingDriver();
  if (known?.onboarded === true && tutorialStatus() === null)
    rememberTutorial("skipped");
  if (autostart) return { driver: known, tutorial: false };
  if (newcomer(known)) return { driver: known, tutorial: true };
  const entry = await enterGame(renderer, settings, music, known);
  saveWeekend(null);
  return entry;
}

function never<T>(): Promise<T> {
  return new Promise(() => undefined);
}

function schoolEntry(early: Promise<Driver | null>, asked: boolean): Started {
  const live = liveEntry();
  const driver = early.then(async (known) => {
    if (!asked && !newcomer(known)) {
      rememberTutorial("skipped");
      toHub();
      return never<Driver | null>();
    }
    if (await redeployed(true, live)) return never<Driver | null>();
    return known;
  });
  return { driver, tutorial: true, autostart: true, shared: null };
}

async function enter(
  params: URLSearchParams,
  renderer: THREE.WebGPURenderer,
  settings: Settings,
  music: Music,
): Promise<Started> {
  const link = raceLink(location.pathname);
  if (link) return enterRaceLink(link, renderer, settings, music);
  const autostart = consumeAutostart(params);
  const asked = consumeTutorial(params);
  const early = startingDriver();
  if (schoolFirst() && (asked || !autostart)) return schoolEntry(early, asked);
  const entry = asked
    ? { driver: await early, tutorial: true }
    : await signIn(autostart, renderer, settings, music);
  void redeployed(entry.tutorial);
  return {
    driver: Promise.resolve(entry.driver),
    tutorial: entry.tutorial,
    autostart: autostart || entry.tutorial || entry.shared !== undefined,
    shared: entry.shared ?? null,
  };
}

function startTutorial(
  tutorial: boolean,
  settings: Settings,
  menu: Menu,
): void {
  if (!tutorial) return;
  const real = structuredClone(settings);
  Object.assign(settings, tutorialSettings(real));
  const start = structuredClone(settings);
  menu.useTutorial((now) => {
    saveSettings(keptChanges(real, start, now));
  });
}

function wantsBuildUp(
  settings: Settings,
  setup: SessionSetup,
  autostart: boolean,
  seek: string | null,
): boolean {
  const weekendRace =
    setup.weekend?.stage === "race" && setup.weekend.buildUpPlayed !== true;
  return (!autostart || weekendRace) && settings.buildUp && seek !== "off";
}

function markBuildUpPlayed(setup: SessionSetup): void {
  if (setup.weekend) saveWeekend({ ...setup.weekend, buildUpPlayed: true });
}

function readyFirst(
  params: URLSearchParams,
  coach: TutorialRun | null,
  shared: boolean,
) {
  return !shared && !params.has("autostart") && !coach;
}

function schoolHud(options: HudOptions, tutorial: boolean): HudOptions {
  return tutorial
    ? { ...options, session: "Tutorial", startHint: false, rewindRetired: true }
    : options;
}

function schoolRun(
  tutorial: boolean,
  hooks: TutorialHooks,
  track: TutorialTrack,
): TutorialRun | null {
  return tutorial ? TutorialRun.start(hooks, track, stillSeen()) : null;
}

function leaveStill(coach: TutorialRun | null): void {
  if (coach && stillSkipped()) coach.skip();
  handOverStill();
}

function debugHooks(
  params: URLSearchParams,
  engine: Engine,
  scene: Scene,
  renderer: THREE.WebGPURenderer,
): void {
  if (params.has("autopilot")) engine.autopilot(true);
  if (params.has("debug"))
    Object.assign(window, { f1Debug: { engine, scene, renderer } });
}

function hostRestartOf(shared: SharedSeat | null): HostRestart {
  return new HostRestart(shared?.race.hosting === true, (what) => {
    shared?.line.send({ type: "restart", what });
  });
}

function virtualPad(params: URLSearchParams): void {
  if (!params.has("virtualpad")) return;
  void import("./game/virtual-controller.ts").then((virtual) => {
    virtual.mountVirtualController();
  });
}

function bootEngine(): ReturnType<typeof loadSpeedDreams> {
  setStatus("Loading");
  statusBar.followDownloads(0, 0.95);
  const engine = speedDreams ?? loadSpeedDreams();
  engine.catch(() => undefined);
  return engine;
}

function showLoading(shown: boolean, label: string): void {
  if (!shown) return;
  setStatus(`Loading ${label}…`);
  statusBar.reset();
  statusBar.followDownloads(0, 0.85);
}

function showRaceLoading(tutorial: boolean, settings: Settings): void {
  if (tutorial) return;
  showLoading(true, trackOf(settings).label);
  loadShow?.circuit(loadCard(settings));
  claimDownloads(loadingFiles(settings));
}

function neededFiles(
  settings: Settings,
  circuit: Circuit,
  team: string,
  rivals: string[],
): string[] {
  return circuit.venue
    ? [...raceFiles(circuit, team, rivals), ...eventFiles(settings)]
    : Scene.downloads(circuit, team, rivals);
}

function pitWallFor(
  parts: Pick<PitWallContext, "engine" | "hud" | "trace" | "radio" | "fastest">,
  settings: Settings,
  setup: SessionSetup,
  systems: Pick<RaceSystems<WeatherPlan>, "wearScale" | "weather">,
): PitWall {
  const race = setup.stage === "race";
  return new PitWall({
    ...parts,
    entrants: setup.field?.entrants ?? null,
    race,
    qualifying: setup.stage === "qualifying",
    totalLaps: race ? settings.laps : null,
    trackLength: parts.engine.trackLength(),
    wearScale: systems.wearScale,
    weather: systems.weather,
    chatter: () => settings.engineer,
  });
}

function strategyChoice(
  stage: Stage | null,
  wall: PitWall,
): StrategyChoice | null {
  if (stage !== "race") return null;
  return {
    plans: wall.options,
    chosen: wall.chosen,
    choose: (index) => {
      wall.choose(index);
    },
  };
}

interface Drawer {
  draw: () => void;
  atmosphere: Atmosphere;
}

interface Visit {
  canvas: HTMLCanvasElement;
  renderer: THREE.WebGPURenderer;
  refreshProbe: RefreshProbe;
  params: URLSearchParams;
  settings: Settings;
  music: Music;
  entry: Started;
  joined: Joined;
  module: SpeedDreams;
  blankPage: () => void;
}

interface World {
  scene: Scene;
  drawer: Drawer;
  turns: CourseTurn[];
  tv: TvPlan;
}

interface Kept extends World {
  look: string;
  engine: EngineImage;
  restore: () => void;
  current?: Promise<unknown>;
}

interface Opening {
  visit: Visit;
  engine: Engine;
  lights: StartLights;
  layout: PitLayout;
  circuit: Circuit;
  image: EngineImage | null;
  look: string | null;
}

async function openWorld(
  kept: Kept | null,
  world: World,
  opening: Opening,
): Promise<Kept | null> {
  const { scene, drawer } = world;
  const { engine, lights, layout, circuit, image, look } = opening;
  const { renderer } = opening.visit;
  scene.placePit(layout, (d, l) => engine.trackPoint(d, l));
  scene.cameraMovement = opening.visit.settings.cameraMovement / 100;
  if (kept) {
    await scene.startAgain(engine, lights, renderer, drawer.draw);
    return kept;
  }
  parkTeamBoxes(scene, engine, layout, circuit.ground === "glb");
  await scene.populatePaddock(layout.boxDistance, renderer.getMaxAnisotropy());
  const keeping = keepWorld(world, image, look);
  scene.setWeather(engine.weather());
  scene.update(engine.update(performance.now() / 1000));
  setStatus("Preparing circuit…");
  statusBar.followDownloads(0.85, 0.99);
  await scene.warmUp(renderer, drawer.draw, circuit.venue);
  dropEarly();
  setStatus("");
  return keeping;
}

function fitRenderer(
  renderer: THREE.WebGPURenderer,
  width: number,
  height: number,
  scale: number,
): void {
  const ratio = Math.min(window.devicePixelRatio, 2) * scale;
  const size = renderer.getSize(new THREE.Vector2());
  const fits = size.x === width && size.y === height;
  if (fits && renderer.getPixelRatio() === ratio) return;
  renderer.setPixelRatio(ratio);
  renderer.setSize(width, height, false);
}

async function deviceLoss({ backend }: THREE.WebGPURenderer): Promise<void> {
  const { device } = backend as unknown as { device: GPUDevice };
  const { message } = await device.lost;
  throw new Error(message);
}

function lookOf(settings: Settings, rivals: string[]): string | null {
  const { track, car, clouds, rain, timeOfDay, racingLine } = settings;
  if (timeOfDay === "now") return null;
  const picked = [track, car, clouds, rain, timeOfDay, racingLine];
  if (picked.includes("random")) return null;
  const season = seasonOf(settings.season, circuitOf(track).season);
  return JSON.stringify([...picked, season, ...rivals]);
}

function nextLook({ params, joined }: Visit): string | null {
  const next = loadSettings(params);
  const { field } = sessionSetupFor(joined.shared, joined.race, next);
  return lookOf(next, rivalCars(field));
}

function keepsWorld({ renderer, params, settings, entry, joined }: Visit) {
  return (
    joined.shared === null &&
    !entry.tutorial &&
    circuitOf(settings.track).venue &&
    "isWebGPUBackend" in renderer.backend &&
    import.meta.env.BASE_URL === "/" &&
    !params.has("physicsthread")
  );
}

function keepWorld(
  world: World,
  engine: EngineImage | null,
  look: string | null,
): Kept | null {
  if (!engine || look === null) return null;
  const restoreScene = world.scene.remember();
  const restoreLens = world.drawer.atmosphere.remember();
  return {
    ...world,
    look,
    engine,
    restore: () => {
      engine.restore();
      restoreScene();
      restoreLens();
    },
  };
}

async function readyEngine(
  visit: Visit,
  look: string | null,
  rivals: string[],
): Promise<EngineImage | null> {
  const { module, settings, entry } = visit;
  const { category, id, label } = trackOf(settings);
  const circuit = circuitOf(id);
  const car = carOf(settings).id;
  demand(neededFiles(settings, circuit, car, rivals));
  const installing = installTrack(module, circuit.engineFiles);
  fetchAhead(earlyRaceFiles(circuit, car));
  await installing;
  showLoading(entry.tutorial, label);
  if (look === null || !keepsWorld(visit)) return null;
  prepareTrack(module, category, id);
  return new EngineImage(module);
}

async function referenceFor(
  { entry, settings }: Visit,
  car: string,
  kept: Kept | null,
): Promise<StoredReference | null> {
  const driver = await entry.driver;
  if (entry.tutorial && freshPlayer()) return null;
  const load = loadReference(driver, settings.track, car);
  await kept?.current;
  return load;
}

async function loadWorld(
  renderer: THREE.WebGPURenderer,
  circuit: Circuit,
  scene: Promise<Scene>,
): Promise<World> {
  const [loaded, { turns }, tv] = await Promise.all([
    scene,
    fetchJson<{ turns: CourseTurn[] }>(circuit.map),
    fetchJson<TvPlan>(circuit.cameras),
  ]);
  dropPrimes();
  return { scene: loaded, drawer: drawer(renderer, loaded), turns, tv };
}

async function playKept(visit: Visit, kept: Kept): Promise<void> {
  const { renderer, params, settings } = visit;
  const entry = { ...visit.entry, autostart: true };
  document.body.dataset["driveStatus"] = "loading";
  const current = redeployed(false, liveEntry(AbortSignal.timeout(2500))).then(
    (reloading) => (reloading ? never<undefined>() : undefined),
  );
  await renderer.setAnimationLoop(null);
  endSession();
  livePad?.close();
  livePad?.forgetPresses();
  visit.music.stop();
  Object.assign(settings, loadSettings(params));
  visit.blankPage();
  kept.restore();
  await Promise.race([
    runSession({ ...visit, entry }, { ...kept, current }),
    deviceLoss(renderer),
  ]);
}

async function main(): Promise<void> {
  if (!canvas) throw new Error("drive page markup is missing");
  const refreshProbe = new RefreshProbe((step) => requestAnimationFrame(step));
  fitStage();
  window.addEventListener("resize", fitStage);
  startController();
  watchKeyHints(document);
  if (!(await canDraw())) {
    showNoGraphics();
    return;
  }

  const renderer = await createRenderer(canvas);

  const params = new URLSearchParams(location.search);
  virtualPad(params);
  const engineLoad = bootEngine();
  const settings = loadSettings(params);
  const music = new Music(() => settings.musicVolume / 100);
  scoreLoadShow(music);

  const entry = await enter(params, renderer, settings, music);
  const joined = await joinedRace(entry, params, settings);
  showRaceLoading(entry.tutorial, settings);
  await runSession(
    {
      canvas,
      renderer,
      refreshProbe,
      params,
      settings,
      music,
      entry,
      joined,
      module: await engineLoad,
      blankPage: rememberPage(),
    },
    null,
  );
}

async function runSession(visit: Visit, kept: Kept | null): Promise<void> {
  const { canvas, renderer, refreshProbe, params, settings } = visit;
  const { music, entry, joined, module } = visit;
  const { shared, bot } = joined;
  const { autostart } = entry;
  const interventions = params.has("interventions");
  const event = structuredClone(settings);
  const signal = sessionSignal();
  const hudRoot = element("[data-testid=hud]");
  const source = setupSource(module);
  const menu = new Menu(source, settings, interventions);
  startTutorial(entry.tutorial, settings, menu);

  const track = trackOf(settings);
  const circuit = circuitOf(track.id);
  useSeason(seasonOf(settings.season, circuit.season));
  const setup = sessionSetupFor(shared, joined.race, settings);
  const rivals = rivalCars(setup.field);
  const seek = params.get("buildup");
  if (wantsBuildUp(settings, setup, autostart, seek)) music.preload("buildup");
  const { stage, field, plan } = setup;
  const lights = lightsFor(joined, stage, params, entry.tutorial);
  const car = carOf(settings);
  const referenceLoad = referenceFor(visit, car.car, kept);
  const look = lookOf(settings, rivals);
  const image = kept?.engine ?? (await readyEngine(visit, look, rivals));
  writeRaceFiles(module, source, { settings, stage, shared });
  const { engine, sharedSeat } = startEngine(
    module,
    joined,
    drivingOf(settings),
    () => ({
      category: track.category,
      track: track.id,
      car: car.car,
      assist: settings.assist,
      antiLock: settings.antiLock,
      now: performance.now() / 1000,
      race: raceSystems(settings, stage, lights, interventions),
      session: plan,
    }),
  );
  signal.addEventListener("abort", () => {
    engine.timeScale(1);
  });
  const worldLoad =
    kept ??
    loadWorld(
      renderer,
      circuit,
      Scene.load(
        engine,
        car.id,
        renderer,
        settings.racingLine,
        rivals,
        lights,
        { clouds: settings.clouds, rain: settings.rain },
        circuit,
      ),
    );
  const [world, sound] = await Promise.all([
    worldLoad,
    GameSound.start(gameAudio()),
  ]);
  const { scene, turns, tv } = world;
  const { draw } = world.drawer;
  const driver = await entry.driver;
  const log = raceLog(driver, settings, stage, shared, params);
  const seat = playerSeat(driver, car.id);
  debugHooks(params, engine, scene, renderer);
  scene.nearbyBlur.enabled = settings.nearbyBlur;

  const reference = await referenceLoad;
  const trace = new LapTrace(
    engine.trackLength(),
    engine.sectorBoundaries(),
    reference,
  );
  let wall: PitWall | null = null;
  const hud = new Hud(
    hudRoot,
    trace,
    schoolHud(
      hudOptions(
        settings,
        setup,
        engine,
        trace.bestTime,
        lights,
        turns,
        (lap) => {
          log?.lap(lap, compoundId(engine.tyreInfo().compound));
          wall?.onLap(lap, performance.now() / 1000);
        },
        circuit.mapHeading,
      ),
      entry.tutorial,
    ),
  );
  const radio = new Radio(element("[data-radio-root]"), () => ({
    on: settings.engineerVoice,
    volume: settings.engineerVolume,
    subtitles: settings.hud.radio,
  }));
  const pitWall = pitWallFor(
    {
      engine,
      hud,
      trace,
      radio,
      fastest: (time) => {
        replay?.fastestLap(
          engine.frame()[frameIndex.time] ?? 0,
          `Fastest lap - ${lapTime(time)}`,
        );
      },
    },
    settings,
    setup,
    raceSystems(settings, stage, lights, interventions),
  );
  wall = pitWall;
  const pad = padLink();

  let frameStale = true;
  let renderScale = 1;
  const resize = () => {
    frameStale = true;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    fitRenderer(renderer, width, height, renderScale);
    scene.resize(width, height, renderer.getPixelRatio());
    engine.viewResize(width, height);
  };
  window.addEventListener("resize", resize, { signal });
  resize();

  let pitPressed = false;
  const held = new HeldActions();
  const engineCodes = (actions: readonly ControlAction[]) =>
    actions.flatMap((action) => engineKey(action) ?? []);
  const releaseKeys = () => {
    for (const code of engineCodes(held.releaseAll())) engine.key(code, false);
  };
  window.addEventListener("blur", releaseKeys, { signal });
  let damageClock = 0;
  let hudFade = 1;
  let replay: InstantReplay | null = null;
  let pitPhase = "track";
  const jumpBack = (school: TutorialRun) => {
    const now = engine.frame()[frameIndex.time] ?? 0;
    if (!replay?.jumpBack(school.rewindTarget(now))) return false;
    school.rewound();
    return true;
  };
  const showReplay = () => {
    if (coach && jumpBack(coach)) return;
    replay?.open(performance.now() / 1000);
    if (replay?.active) coach?.replayed();
  };
  const openReplay = () => {
    if (!finished() && !shared && coach?.busy !== true) showReplay();
  };
  let buildingUp = false;
  let paused = false;
  let waiting = false;
  let ended = false;
  let flow: WeekendFlow | SharedQualifying | SharedRaceFlow | null = null;
  let coach: TutorialRun | null = null;
  const finished = () => ended || flow?.finished === true;
  const again = (auto: boolean) => {
    if (coach && auto) armTutorial();
    restart(auto);
  };
  const leave = (action: MenuAction) => {
    if (action !== "quit") again(true);
    else if (coach) coach.skip();
    else restart(false);
  };
  const hostCard = hostRestartOf(shared);
  const restartKind = (): RestartKind | null => {
    if (flow instanceof SharedRaceFlow)
      return canRestart(flow.phase, "race") ? "race" : null;
    if (!(flow instanceof SharedQualifying) || flow.phase === null) return null;
    return canRestart(flow.phase, "qualifying") ? "qualifying" : null;
  };
  const hostPause = () => {
    hostCard.toggle(restartKind());
    if (hostCard.open) releaseKeys();
  };
  const pause = () => {
    if (shared) {
      hostPause();
      return;
    }
    if (paused || finished()) return;
    paused = true;
    scene.nearbyBlur.still();
    frameStale = true;
    releaseKeys();
    sound.mute(true);
    radio.mute(true);
    void menu.run(true).then((action) => {
      if (action === "resume" || action === "replay" || action === "photo") {
        pad.close();
        hud.setParts(settings.hud);
        scene.cameraMovement = settings.cameraMovement / 100;
        scene.nearbyBlur.enabled = settings.nearbyBlur;
        paused = false;
        sound.mute(coach?.quiet ?? false);
        radio.mute(false);
        if (action === "replay") openReplay();
        if (action === "photo") livePhoto();
        return;
      }
      leave(action);
    });
  };

  const freshPress = (event: KeyboardEvent) =>
    event.type === "keydown" && !event.repeat && coach?.touring !== true;
  const names = replayNames(field, seat);
  let photoFrom: "live" | "replay" | "podium" = "live";
  const podium = new PodiumCeremony({
    engine,
    scene,
    renderer,
    draw,
    root: element("[data-podium-root]"),
    crewUrl,
    headsUrl,
    officialsUrl,
    mapUrl: circuit.map,
    track: track.id,
    place: track.label,
  });
  const playPodium = async (done: () => void): Promise<boolean> => {
    const bare = hudRoot.hidden;
    const shown = (on: boolean) => {
      hudRoot.hidden = bare || !on;
      radio.mute(!on);
    };
    shown(false);
    const started = await podium.play(
      ceremonyOf(engine, setup.field, seat),
      () => {
        shown(true);
        done();
      },
    );
    if (!started) shown(true);
    return started;
  };
  if (params.has("debug"))
    Object.assign(window, {
      f1Podium: () => playPodium(() => undefined),
    });
  const staged = (now: number): boolean => {
    const source = photo.active ? photo : podium.active ? podium : null;
    if (!source) return false;
    scene.setCinematic(source.update(now));
    const { frame, cars } = source === photo ? photo.scene : podium;
    scene.update(frame);
    scene.updateField(cars);
    draw();
    return true;
  };
  const photo = new PhotoMode(element("[data-photo-root]"), canvas, {
    draw,
    names,
    close: () => {
      if (photoFrom === "replay") replay?.photoClosed();
      if (photoFrom === "podium") podium.photoClosed();
      if (photoFrom !== "live") return;
      scene.setCinematic(null);
      hudRoot.hidden = false;
      engine.resync(performance.now() / 1000);
      sound.mute(false);
      radio.mute(false);
    },
  });
  const livePhoto = () => {
    if (podium.active) {
      photoFrom = "podium";
      podium.photoOpened();
      photo.show(
        podium.frame,
        podium.cars,
        podium.focusCar,
        performance.now() / 1000,
        podium.anchor,
      );
      return;
    }
    if (finished() || replay?.active || shared) return;
    photoFrom = "live";
    hudRoot.hidden = true;
    sound.mute(true);
    radio.mute(true);
    photo.show(
      engine.frame(),
      scene.fieldCars ?? engine.cars(),
      0,
      performance.now() / 1000,
    );
  };

  const phoneKey = (event: KeyboardEvent) => {
    if (!keyBindings.has("phone", event.code) || buildingUp || typing(event))
      return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (!freshPress(event)) return;
    pad.toggle();
    if (pad.panelOpen && !waiting && coach?.busy !== true) pause();
  };
  window.addEventListener("keydown", phoneKey, { capture: true, signal });
  window.addEventListener("keyup", phoneKey, { capture: true, signal });

  const controls = raceControls(engine, hud, settings, stage === "race", () =>
    pitWall.nextCompound(),
  );

  const holdKeys = (
    actions: ControlAction[],
    code: string,
    repeat: boolean,
  ) => {
    const pedals = actions.filter((action) => engineKey(action) !== undefined);
    held.press(code, pedals);
    if (!repeat) for (const key of engineCodes(pedals)) engine.key(key, true);
  };
  const fixedView = (event: KeyboardEvent) => {
    const view = viewOnlyKey(event);
    if (view === null) return;
    event.preventDefault();
    if (!event.repeat) engine.viewKey(view, event.ctrlKey);
  };
  const lift = (code: string) => {
    for (const key of engineCodes(held.lift(code))) engine.key(key, false);
  };
  const perform = (bound: ControlAction[], code: string, repeat: boolean) => {
    const pitButton = pitPhase !== "track" && bound.includes("pitStop");
    const actions: ControlAction[] = pitButton ? ["pitStop"] : bound;
    if (actions.includes("pitStop")) pitPressed = true;
    if (actions.includes("camera") && !repeat) engine.viewKey(cameraKey, false);
    controls.key(actions, !repeat);
    holdKeys(actions, code, repeat);
  };
  const drive = (event: KeyboardEvent) => {
    const bound = keyBindings.actions(event.code);
    if (bound.length === 0) {
      fixedView(event);
      return;
    }
    event.preventDefault();
    perform(bound, event.code, event.repeat);
  };
  const replayKey = (down: boolean, event: KeyboardEvent): boolean => {
    if (replay?.active) {
      replay.key(event, down);
      return true;
    }
    const wanted =
      down && keyBindings.has("replay", event.code) && !event.repeat && !paused;
    if (wanted) openReplay();
    return wanted;
  };
  const photoKey = (down: boolean, event: KeyboardEvent): boolean => {
    if (photo.active) {
      photo.key(event, down);
      return true;
    }
    if (replay?.active) return false;
    const wanted =
      down && keyBindings.has("photo", event.code) && !event.repeat && !paused;
    if (wanted) livePhoto();
    return wanted;
  };
  const podiumKey = (down: boolean, event: KeyboardEvent): boolean => {
    if (!podium.active) return false;
    podium.key(event, down);
    return true;
  };
  const sceneKey = (down: boolean, event: KeyboardEvent): boolean =>
    podiumKey(down, event) || replayKey(down, event);
  const pauseKey = (down: boolean, event: KeyboardEvent): boolean => {
    if (event.key !== "Escape") return false;
    event.preventDefault();
    if (down && !event.repeat) pause();
    return true;
  };
  const onKey = (down: boolean) => (event: KeyboardEvent) => {
    if (!down) lift(event.code);
    if (buildingUp || waiting || photoKey(down, event)) return;
    if (sceneKey(down, event) || pauseKey(down, event)) return;
    if (down && !paused && !finished()) drive(event);
  };
  window.addEventListener("keydown", onKey(true), { signal });
  window.addEventListener("keyup", onKey(false), { signal });

  const layout = pitLayout(engine, field, scene.pit, settings.car);
  const pit = new PitStop(layout, settings.pitExperience === "broadcast");
  const keeping = await openWorld(kept, world, {
    visit,
    engine,
    lights,
    layout,
    circuit,
    image,
    look,
  });
  replay = new InstantReplay({
    engine,
    scene,
    hud,
    trace,
    root: element("[data-replay-root]"),
    reelRoot: element("[data-reel-root]"),
    hidden: [hudRoot, element("[data-radio-root]")],
    names,
    totalLaps: stage === "race" ? settings.laps : null,
    tv,
    pit: layout,
    onTrack: () =>
      pitPhase === "track" && !finished() && (flow?.flashbackAllowed ?? true),
    rewound: () => {
      log?.rewound();
    },
    mute: (muted) => {
      sound.mute(muted);
      radio.mute(muted);
    },
    photo: (frame, cars, target) => {
      photoFrom = "replay";
      photo.show(frame, cars, target, performance.now() / 1000);
    },
  });
  const incident = new IncidentCam(
    element("[data-hud=incident]"),
    renderer,
    scene,
    replay.tape,
    replay.coverage,
  );
  const showIncidents = (messages: StewardMessage[]) => {
    const name = (car: number) => driverName(setup.field, car);
    for (const message of messages) {
      const mine = message.car === 0 || message.other === 0;
      if (message.stage === stewardStage.flag && mine)
        replay.incident(
          message.time - message.value,
          flagCaption(message, name, turns),
        );
      if (message.stage === stewardStage.flag)
        incident.play(
          message.car,
          message.time,
          message.value,
          flagTitle(message),
          flagCaption(message, name, turns),
        );
    }
  };
  document.body.dataset["driveStatus"] = "running";
  settle();
  if (!kept) warmInBackground(circuit.venue, event, renderer, scene, draw);

  const startFuel = engine.hudInfo().fuel;
  let padBrakeWas = false;
  const steerToward = (frame: Float64Array, target: PitDrive) => {
    const ahead = (frame[frameIndex.distFromStart] ?? 0) + target.lookahead;
    return steerCommand(
      poseOf(frame),
      engine.trackPoint(ahead, target.lateral - pit.shiftAt(ahead)),
      target.speed,
    );
  };

  const watchBest = bestLapWatcher(trace, (best) => {
    const saved = rememberReference(driver, settings.track, car.car, best);
    log?.personalBest(saved);
  });
  const finishRace = (status: CarStatus) => {
    ended = true;
    coach?.stop();
    log?.finish();
    sound.mute(true);
    music.play("menu");
    window.setTimeout(() => {
      showResults(
        hud,
        sessionTitle(track.label, sessionLabel(stage), status),
        again,
      );
    }, 1500);
  };
  const detector = new OvertakeDetector(engine.trackLength());
  const armOvertake = (frame: Float64Array) => {
    const distance = frame[frameIndex.distFromStart] ?? 0;
    const gap = trace.delta(distance, frame[frameIndex.curLapTime] ?? 0);
    if (detector.crossing(distance, gap)) engine.armOvertake();
  };
  let pitDriving = false;
  const pitButton = (phone: PadInput | null) => {
    const brakeDown = (phone?.brake ?? 0) > 0.5;
    const pressed = pitPressed || (brakeDown && !padBrakeWas);
    padBrakeWas = brakeDown;
    pitPressed = false;
    return pressed;
  };
  let servedTyre: number | null = null;
  const freshTyre = () => servedTyre ?? controls.tyre();
  const steerPit = (
    frame: Float64Array,
    { drive, limit }: PitControl,
    input: PadInput | null,
  ) => {
    const steering = drive
      ? steerToward(frame, drive)
      : (botDrive?.(frame, limit) ?? input);
    const steered = drive !== null || botDrive !== null;
    if (steered || pitDriving) engine.analog(steering, steered);
  };
  const applyPit = (
    frame: Float64Array,
    now: number,
    steward: StewardCar,
    { phone, input }: LiveInput,
  ) => {
    const pressed = pitButton(phone);
    pit.setPenalty(pitPenaltyFor(steward));
    const replaceWing = controls.wingChange();
    hud.setWingChoice(replaceWing);
    pit.requestWing(replaceWing);
    const tyre = controls.tyre();
    hud.setTyreChoice(tyre);
    const control = pit.update(pitInput(frame, engine), now, pressed);
    engine.playerPit(...pitReport(control));
    engine.speedLimit(control.limit);
    engine.pitHold(control.hold);
    steerPit(frame, control, input);
    if (control.serviceNow) {
      servedTyre = tyre;
      replay.pitStop(
        frame[frameIndex.time] ?? 0,
        `${compounds[tyre]?.label ?? ""} tyres`,
      );
      engine.setPitCompound(tyre);
      engine.pitService(startFuel, control.wingChange);
      controls.wingServed();
      controls.tyreServed();
    } else if (control.phase !== "service") servedTyre = null;
    return control;
  };
  const botRun = () => {
    if (flow instanceof SharedQualifying) return flow.runId;
    return flow instanceof SharedRaceFlow && flow.racing ? 1 : null;
  };
  const botDrive = botDriver(bot, engine, layout, botRun, joined.race !== null);
  const reload = () => {
    leavePage(() => {
      location.reload();
    });
  };
  const restarted = (seated: SharedSeat, message: RaceMessage) => {
    if (message.type !== "state") return false;
    if (message.race.restarts <= seated.view.restarts) return false;
    hostCard.close();
    noteRestart(message.race.restarted);
    reload();
    return true;
  };
  const openRace = (
    seated: SharedSeat,
    mine: EngineSeat,
    restart: RestartKind | null,
  ) => {
    if (restart) hud.announce(restartNotice(restart));
    const raceFlow = new SharedRaceFlow({
      module,
      engine,
      seat: mine,
      scene,
      hud,
      sound,
      music,
      hudRoot,
      trackLabel: track.label,
      field: setup.field ?? seated.plan.field,
      plan: seated.plan,
      line: seated.line,
      driving: drivingOf(settings),
      view: seated.view,
      backToLobby: reload,
    });
    flow = raceFlow;
    seated.listen((message) => {
      if (!restarted(seated, message)) raceFlow.heard(message);
    });
    seated.listenBytes((data) => {
      raceFlow.bytes(data);
    });
    raceFlow.start();
  };
  const openShared = (
    joined: SharedSeat,
    mine: EngineSeat,
    restart: RestartKind | null,
  ) => {
    const sharedFlow = new SharedQualifying({
      engine,
      seat: mine,
      scene,
      hud,
      pit,
      sound,
      music,
      hudRoot,
      trackLabel: track.label,
      field: setup.field ?? joined.plan.field,
      line: joined.line,
      driving: drivingOf(settings),
      bot,
      restarted: restart ? restartNotice(restart).detail : null,
      finished: () => {
        hudRoot.hidden = true;
        reload();
      },
    });
    flow = sharedFlow;
    sharedFlow.start();
    joined.listen((message) => {
      if (!restarted(joined, message)) sharedFlow.heard(message);
    });
  };
  const openFlow = () => {
    if (shared && sharedSeat) {
      const restart = takeRestart();
      if (joined.race) openRace(shared, sharedSeat, restart);
      else openShared(shared, sharedSeat, restart);
      return;
    }
    if (!field || !stage) return;
    flow = new WeekendFlow({
      engine,
      scene,
      hud,
      pit,
      sound,
      music,
      hudRoot,
      resultsRoot: element("[data-results=root]"),
      settings,
      trackLabel: track.label,
      stage,
      field,
      restart,
      flagged: () => {
        hudRoot.hidden = true;
        hudRoot.style.display = "none";
        scene.rearMirror = 0;
      },
      podium: async (done) => {
        await replay.flagged();
        return playPodium(done);
      },
      preparePodium: () => void podium.prepare(),
      onTiming: (timing) => {
        pitWall.receive(timing);
      },
      highlights: (done) =>
        replay.highlightsReel(
          { label: "Race Highlights", place: track.label },
          done,
        ),
    });
    flow.start();
  };
  const lightCue = new LightCue();
  let stewardSeen = 0;
  let stewardClock = 0;
  let lineups = 0;
  let restarts = 0;
  const watchRaceControl = () => {
    const rc = engine.raceControl();
    hud.updateRaceControl(rc);
    if (rc.lineups !== lineups) {
      lineups = rc.lineups;
      pit.abort();
    }
    if (rc.restarts !== restarts) {
      restarts = rc.restarts;
      const restart = StartLights.restart(rc.countdown);
      hud.restartLights(restart, rc.signalTime);
      scene.restartLights(restart, rc.signalTime);
    }
    return rc;
  };
  const watchStewards = (steward: StewardCar, now: number) => {
    if (now - stewardClock < stewardPeriod) return;
    stewardClock = now;
    const messages = engine.stewardMessages(stewardSeen);
    stewardSeen = messages.at(-1)?.id ?? stewardSeen;
    hud.updateStewards(messages, steward, engine.stewardFlags(), now);
    pitWall.stewards(messages, now);
    showIncidents(messages);
  };
  const beepLights = () => {
    if (lightCue.next(hud.litLights)) sound.startLight();
  };
  const clock = (now: number) => (coach ? coach.time(now) : now);
  const teach = (
    now: number,
    live: Omit<TutorialLive, "pit">,
    control: PitControl,
  ) => {
    coach?.update(now, {
      ...live,
      pit: control.phase,
    });
  };
  const endIfStopped = (status: CarStatus) => {
    if (!flow && !coach && status.stopped) finishRace(status);
  };
  const idle = (now: number) => {
    coach?.idle(now);
    return frameStale;
  };
  const liveInput = (now: number): LiveInput => {
    controls.pad(pad.pressed());
    const phone = pad.current(now);
    const input = controller.analog() ?? phone;
    if (!pitDriving && !bot) engine.analog(input);
    return { phone, input };
  };
  const step = (now: number) => {
    const live = liveInput(now);
    const frame = engine.update(clock(now));
    const steward = engine.stewardCar(0);
    const control = applyPit(frame, now, steward, live);
    pitDriving = control.drive !== null;
    watchStewards(steward, now);
    const rc = watchRaceControl();
    scene.updateSafetyCar(engine.safetyCarPose(), rc.safetyCarLights, now);
    pitPhase = control.phase;
    if (flow) flow.update(now);
    else armOvertake(frame);
    replay.record(frame, scene.fieldCars, { control, tyre: freshTyre() });
    const tyres = engine.tyreInfo();
    const energy = engine.energyInfo();
    scene.watchButtons(energy.mode, energy.overtakeActive);
    const speedKph = Math.abs(frame[frameIndex.speed] ?? 0) * 3.6;
    const weather = engine.weather();
    const audio = engine.carAudio(frame);
    audio.rain = weather.rain;
    audio.water = weather.carWater;
    const rumble = scene.feel(
      audio.wheels,
      audio.speed,
      now,
      tyreRoughness(tyres),
    );
    const shock = Math.min(1, scene.shock);
    controller.rumble(rumble, shock, now);
    controller.feel(
      steeringWeight(audio.speed, audio.wheels),
      Math.max(rumble, shock),
      now,
    );
    pad.feedback(now, speedKph, frame[frameIndex.gear] ?? 0, rumble, energy);
    scene.setWeather(weather);
    if (now - damageClock > damagePeriod) {
      damageClock = now;
      scene.setDamage(engine.carsDamage(), engine.carsTyres(), frame);
    }
    scene.rearMirror = Number(!hudRoot.hidden) * hudFade;
    scene.update(frame);
    const hudShown = Math.round((1 - Math.min(1, scene.shock * 1.6)) * 20) / 20;
    if (hudShown !== hudFade) {
      hudFade = hudShown;
      hudRoot.style.opacity = hudShown === 1 ? "" : String(hudShown);
    }
    incident.prepare(frame);
    const info = engine.hudInfo();
    scene.setDash(info);
    scene.updateTyres(frame, tyres);
    scene.updateDust(frame, audio.wheels, engine.carsDust());
    scene.updateGravel(frame, audio.wheels, engine.carsGravel(gravelCars));
    scene.updatePit(control, frame, freshTyre());
    engine.obstacles(scene.crewPosts(control.drive === null));
    const surfaces = audio.wheels.map((wheel) => wheel.surface);
    sound.update(audio);
    const status = engine.carStatus();
    hud.update(frame, info, tyres, energy, status, now, steward, weather);
    pitWall.update(now, { frame, weather, status, tyres });
    beepLights();
    hud.updatePit(control);
    watchBest();
    teach(
      now,
      {
        frame,
        surfaces,
        boost: energy.mode === boostMode,
        status,
        tyres,
      },
      control,
    );
    endIfStopped(status);
  };
  let flagLogged = false;
  const afterFlag = (now: number) => {
    if (!flagLogged) log?.finish();
    flagLogged = true;
    const frame = engine.update(now);
    flow?.update(now);
    scene.update(frame);
    replay.record(frame, scene.fieldCars);
    incident.prepare(frame);
  };
  if (wantsBuildUp(settings, setup, autostart, seek)) {
    buildingUp = true;
    sound.mute(true);
    await runBuildUp({
      title: track.label.replace(/ Circuit$/, ""),
      turns,
      renderer,
      scene,
      draw,
      engine,
      settings,
      seek,
      field: field !== null,
      music,
    });
    markBuildUpPlayed(setup);
    buildingUp = false;
    sound.mute(false);
    engine.update(performance.now() / 1000);
  }
  music.stop();
  hudRoot.hidden = false;
  coach = schoolRun(
    entry.tutorial,
    {
      root: element("[data-tutorial=root]"),
      engine,
      pad,
      stick: () => controller.analog(),
      menuOpen: () => menu.open,
      pause,
      guardMenu: (guard) => {
        menu.guard(guard);
      },
      mfdPage: () => element("[data-hud=mfd]").dataset["page"] ?? "quick",
      mute: (muted) => {
        sound.mute(muted);
      },
      finish: (result) => {
        rememberTutorial(result);
        toHub();
      },
    },
    {
      turns,
      lessons: circuit.lessons,
      racingLine: scene.racingLineData,
    },
  );
  leaveStill(coach);
  waiting = readyFirst(params, coach, shared !== null);
  if (waiting)
    void readyCard(
      element("[data-ready=root]"),
      pad,
      strategyChoice(stage, pitWall),
    ).then(() => {
      waiting = false;
    });
  openFlow();
  const holdForReady = () => {
    if (frameStale) draw();
    frameStale = false;
  };
  const governor = new FrameGovernor(
    refreshProbe.stop(),
    (scale) => {
      renderScale = scale;
      resize();
    },
    !params.has("fullres"),
  );
  const padDriving = () =>
    !waiting &&
    !paused &&
    !finished() &&
    !replay.active &&
    !photo.active &&
    !podium.active;
  const padPress = ({ input, actions }: PadPress) => {
    if (actions.includes("replay")) openReplay();
    else if (actions.includes("photo")) livePhoto();
    else {
      coach?.padPressed(actions);
      perform(actions, `pad:${input}`, false);
    }
  };
  let wheelTold = false;
  const askForWheelSetup = () => {
    if (wheelTold || controller.wheel?.drives !== false) return;
    wheelTold = true;
    hud.announce(wheelSetupNotice);
  };
  const padTick = () => {
    const frame = controller.tick(performance.now() / 1000, padDriving());
    if (!frame) return;
    askForWheelSetup();
    for (const input of frame.released) lift(`pad:${input}`);
    if (frame.pause) pause();
    else for (const press of frame.pressed) padPress(press);
  };
  const gridPage = element("[data-grid=root]");
  const showWorld = () => {
    if (!gridPage.hidden) {
      governor.pause();
      return;
    }
    frameStale = false;
    canvas.style.transform = scene.mirrored ? "scaleX(-1)" : "";
    podium.rehearse();
    incident.beforeMain();
    draw();
    incident.afterMain();
  };
  void renderer.setAnimationLoop(() => {
    padTick();
    if (waiting) {
      governor.pause();
      holdForReady();
      return;
    }
    governor.tick(performance.now());
    const now = performance.now() / 1000;
    if (staged(now)) return;
    if (replay.active) {
      replay.frame(now);
      draw();
      return;
    }
    const afterRace = flow?.finished === true;
    if (afterRace) afterFlag(now);
    else if (!paused && !ended) step(now);
    else if (!idle(now)) {
      governor.pause();
      return;
    }
    showWorld();
  });
  playAgain = () => {
    playAgain = null;
    if (!keeping || !podium.close() || nextLook(visit) !== keeping.look) {
      reloadSession();
      return;
    }
    sound.mute(true);
    radio.mute(true);
    incident.close();
    void playKept(visit, keeping).catch(reloadSession);
  };
}

main().catch((error: unknown) => {
  document.body.dataset["driveStatus"] = "error";
  statusBar.reset();
  setStatus(
    playerMessage(error, "The race could not load. Reload to try again."),
  );
});
