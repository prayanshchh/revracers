import { NearbyBlur } from "./nearby-blur.ts";
import { fitStartGrid } from "./start-grid.ts";
import { clubGuests } from "./desert-architecture.ts";
import * as THREE from "three/webgpu";
import { setCircuitRain } from "./circuit-materials.ts";
import {
  type Circuit,
  circuitFiles,
  engineDownloads,
  type NightLook,
} from "./circuits.ts";
import { liteCarFiles } from "./teams.ts";
import { buildTrainingGround } from "./training-ground.ts";
import { buildDesertCircuit } from "./desert-ground.ts";
import { buildMonzaCircuit } from "./monza-ground.ts";
import { roadHistory } from "./road-history-map.ts";
import { monzaSeats, monzaStandPlans } from "./monza-layout.ts";
import { buildOasisCircuit, oasisVenue } from "./oasis-ground.ts";
import { desertMastsOf } from "./desert-lights.ts";
import { monzaMasts } from "./monza-lights.ts";
import { oasisMasts } from "./oasis-lights.ts";
import { parkMastsOf } from "./park-lights.ts";
import type { DesertVenue } from "./desert-layout.ts";
import { lookoutTrees } from "./desert-lookout-plan.ts";
import {
  buildStreetCircuit,
  crewOf,
  garageCarsOf,
  polesOf,
} from "./street-ground.ts";
import { rigMeshes } from "./street-rig.ts";
import {
  type CityData,
  cityGlow,
  cityTrees,
  sidewalkCrowd,
  type Clear,
} from "./street-city.ts";
import {
  pitSign,
  type StreetPole,
  type StreetTrack,
  terraced,
} from "./street-layout.ts";
import { outside } from "./trackside-props.ts";
import { trainingTextures } from "./training-files.ts";
import {
  type LinePath,
  stationAt,
  stations,
  type TrainingTrack,
} from "./training-layout.ts";
import { benchAhead, standPlans, standSeats } from "./grandstand.ts";
import { balconyGuests } from "./oasis-pit-building.ts";
import { pitPlan } from "./oasis-pit-plan.ts";
import type { OasisTrack } from "./oasis-site.ts";
import { galleryGuests } from "./monza-pits.ts";
import { oasisSeats, oasisStandPlans } from "./oasis-stands.ts";
import { clearedTrees, type Frames, venuePeople } from "./venue-dressing.ts";
import { unbuilt } from "./landmark-footprints.ts";
import { dressed } from "./street-venue.ts";
import { FieldCars } from "./field-cars.ts";
import { frameIndex, type Engine, type HudInfo } from "./engine.ts";
import type { WeatherInfo } from "./weather.ts";
import { farRain, nearRain, RainStreaks, Spray } from "./rain.ts";
import { RainSplashes } from "./rain-splashes.ts";
import { stormFlash } from "./storm-flash.ts";
import { type CarEnvironment, carWetness, rainLight } from "./carpaint.ts";
import {
  carState,
  type LookChange,
  partCount,
  tyreState,
  updateLook,
} from "./car-damage.ts";
import { Debris, type Ground, type Walls } from "./debris.ts";
import { DamageLog } from "./damage-log.ts";
import {
  carField,
  carStride,
  carWheel,
  gravelFields,
  gravelStride,
} from "./frame-layout.ts";
import type { GroundFeed } from "./replay.ts";
import { GltfCar, placeOnTrack, type TrackFrame } from "./gltf.ts";
import { GridCars, type GridSlot } from "./grid.ts";
import { crewFile, roadFile, sceneFiles, treeKinds } from "./race-files.ts";
import {
  cascadeLayers,
  casterCascades,
  loadRoad,
  primeRoad,
  releaseCpuCopies,
  roadPrimes,
  setCarContact,
  setStartLights,
  setWetness,
  type SkyRadiance,
  Sunlight,
} from "./road.ts";
import { CameraFeel, onCarCamera } from "./camera-feel.ts";
import { Rumble, type RumbleWheel, type Shake } from "./rumble.ts";
import type { EntryTrack } from "./entry-road-site.ts";
import type { BankedTrack } from "./kerb-relief.ts";
import { KerbRide, kerbField } from "./kerb-ride.ts";
import type { AtmosphereState } from "./atmosphere.ts";
import type { CameraPose } from "./buildup-shots.ts";
import type { RacingLineData, RacingLineMode } from "./racing-line.ts";
import { RacingLineView } from "./racing-line-view.ts";
import { FieldCrews } from "./field-crews.ts";
import { paddockCrew } from "./paddock-crew.ts";
import { PitCrew } from "./pit-crew.ts";
import { ParkedBoxes } from "./pit-props.ts";
import { expectDownloads } from "./asset-store.ts";
import {
  rehearseShown,
  releaseUploadedImages,
  settleView,
  showLater,
  showWhole,
  uploadEverything,
  uploadShown,
  warmLater,
} from "./preload.ts";
import type { PitFeed } from "./pit-feed.ts";
import { furnishPits } from "./pit-environment.ts";
import type { PitTrack } from "./pit-layout.ts";
import { PitGate } from "./pit-gate.ts";
import type { PitControl, PitLayout } from "./pitstop.ts";
import { SkidMarks } from "./skidmarks.ts";
import { SafetyCar } from "./safety-car.ts";
import type { StartLights } from "./start-lights.ts";
import { SdSky } from "./sky.ts";
import { SkyBox } from "./skybox.ts";
import {
  irisStops,
  lightHour,
  sessionLight,
  type SessionLight,
} from "./daylight.ts";
import {
  clearLampPath,
  darkMap,
  floodMap,
  Floodlights,
  inWorld,
  layoutPoles,
  type MastStyle,
  parkMasts,
  type Pole,
  type TrackPoint,
} from "./floodlights.ts";
import type { LampSpot } from "./desert-lamps.ts";
import { type OpenCorner, rowsToBarriers } from "./open-corner.ts";
import { useFloodAmbient } from "./sky-ambient.ts";
import {
  Crowd,
  type CrowdSource,
  crowdLamps,
  crowdTint,
  placedCrowd,
  type Scheme,
} from "./crowd.ts";
import { schemeOf } from "./crowd-schemes.ts";
import { Trees, treeStride } from "./scenery-trees.ts";
import { Skyline } from "./skyline.ts";
import { CarParks } from "./car-parks.ts";
import { setCloudShadows } from "./scenery-look.ts";
import { TyreSmoke } from "./tyre-smoke.ts";
import { TyreStones } from "./tyre-stones.ts";
import {
  type CarMotion,
  GravelSpray,
  grassSurface,
  type WheelContact,
} from "./gravel-spray.ts";
import { type DustLook, KerbDust, plainDust } from "./kerb-dust.ts";
import { Marbles } from "./marbles.ts";
import { settleSand } from "./car-wear.ts";
import { setTyreDustTint, tyreWetness } from "./tyre-paint.ts";
import { rememberFields, type Restore } from "./session-state.ts";
import { frustumContains, WorldCuller } from "./world-culler.ts";
import type { TyreInfo } from "./tyres.ts";

const gateLead = 30;
const onboardReach = 3;
const onboardFollow = 0.35;
const shadowLensStep = 1;
const crewReach = 12;
const playerBayClear = 7;
const idleWheels = [false, false, false, false];
const flipX = new THREE.Matrix4().makeScale(-1, 1, 1);
const sunGlow = 2.4;
const kelvinOffset = 273.15;
const cinematicNear = 0.5;
const cinematicFar = 41000;
const cinematicDepth = 60;
const upAxis = new THREE.Vector3(0, 0, 1);
const clearVisibility = 3000;
const nightLift = 0.35;
const rainVisibility = 190;
const rainFogCurve = 2.1;
const overcastSun = 0.86;
const closedLowSun = 0.98;
const lowSunReach = 2;
const overcastExposure = 0.3;
const overcastAmbient = 0.4;
const rainDarkening = 0.42;
const overcastHaze = 0.96;
const chaseLens = 0.28;
const rainMist = 0.072;
const wakeMist = 0.24;
const flashSky = 0.9;
const flashAir = 1.1;
const splashReach = 45;
const lensSpeed = 65;
const sprayLight = 0.95;
const nightSpray = 0.52;
const streakLight = 0.69;
const forecastShare = 0.7;
const cloudsFromWater = 1.6;
const cloudSeconds = 25;
const rainLightHertz = 4;
const rainLightWater = 0.12;
const mirrorWater = 0.46;
const tyreWater = 0.56;
const bodyRain = 0.8;
const bodySeconds = 20;
const floodColour = new THREE.Color(1, 0.97, 0.92);
const floodIntensity = 2.4;
const floodElevation = (66 * Math.PI) / 180;
const floodAmbientUp = new THREE.Color(0.05, 0.05, 0.05);
const floodAmbientDown = new THREE.Color(0.1, 0.1, 0.095);
const nightGlare = 2.8;
const nightAir = 0.285;
const nightGlowMirror = 2.6;
const roadSheen = 1.8;
const fullCrowd: [number, number, number] = [1, 1, 1];
const cloudCover: Record<string, number> = {
  "no cloud": 0,
  "few clouds": 0.3,
  "scarce clouds": 0.45,
  "many clouds": 0.65,
  "full cover": 1,
};
const overcastFrom = 0.9;
const overcastDry = 0.85;
const brokenSun = 0.18;
const sunnyCover = 0.45;
const irisSeconds = 0.6;
const irisLongest = 0.25;
const irisCut = (25 * Math.PI) / 180;

const shockFrom = 0.3;
const shockFull = 1.2;
const shockHold = 2.2;
const shockFade = 1.6;

function reachOf({ eye, target }: CameraPose): number {
  return Math.hypot(...eye.map((at, axis) => (target[axis] ?? at) - at));
}

function crowdAt(
  circuit: Circuit,
  light: SessionLight,
): [number, number, number] {
  const night = light.night >= 1 ? circuit.night?.crowd : undefined;
  return night ?? fullCrowd;
}

function shareTyreDust(
  film: Float32Array,
  dust: DustLook,
  car: GltfCar,
  field: FieldCars | null,
): void {
  setTyreDustTint(dust.tint);
  settleSand(dust);
  car.useTyreDust(film);
  field?.useTyreDust(film);
}

function throughClosedSky(overcast: number, strength: number): number {
  const closed = THREE.MathUtils.smoothstep(overcast, overcastDry, 1);
  const low = Math.min(1, lowSunReach * (1 - strength));
  return 1 - closedLowSun * closed * low;
}

function coverOf(clouds: string): number {
  const known = cloudCover[clouds];
  if (known !== undefined) return known;
  const all = Object.values(cloudCover);
  return all[Math.floor(Math.random() * all.length)] ?? 0;
}

interface TrackData {
  length: number;
  grid: GridSlot[];
  centerline: TrackPoint[];
  pitLane: { entry: number; exit: number; side?: string } | null;
  openCorners?: OpenCorner[];
}

function venueLamps(road: THREE.Object3D): Pole[] {
  const spots = (road.userData["lamps"] ?? []) as LampSpot[];
  const vector = (p: number[]) => new THREE.Vector3(p[0], p[1], p[2]);
  return spots.map((spot) => {
    const head = vector(spot.head);
    const aim = vector(spot.aim);
    return {
      base: aim.clone(),
      head,
      aim,
      power: spot.gain * head.distanceToSquared(aim),
      reach: spot.reach,
      ...(spot.cone ? { cone: spot.cone } : {}),
      ...(spot.plot ? { plot: spot.plot.map(vector) } : {}),
    };
  });
}

function buildFloodlights(
  data: TrackData,
  frame: TrackFrame,
  start: [number, number, number],
  night: boolean,
  style: MastStyle,
  extra: Pole[] = [],
): Floodlights {
  const poles = layoutPoles(
    data.centerline,
    data.pitLane ?? { entry: 0, exit: 0 },
    style,
  );
  const holder = new THREE.Group();
  const placed = placeOnTrack(holder, frame, start);
  const toWorld = placed.matrix;
  const track = data.centerline.map((p) =>
    new THREE.Vector3(p.x, p.y, p.z).applyMatrix4(toWorld),
  );
  const lamps = inWorld([...poles, ...extra], toWorld);
  const wash = style.wash
    ? {
        level: style.wash,
        near: style.washNear ?? 0,
        far: style.washFar ?? 1,
      }
    : null;
  const { brightest, spill, floor } = style;
  const lights = new Floodlights(
    poles,
    night ? floodMap(track, lamps, brightest, spill, floor, wash) : darkMap,
    style,
    lamps.map((lamp) => lamp.head),
  );
  holder.add(lights.root);
  lights.placed = placed;
  return lights;
}

function buildStreetLights(
  data: TrackData,
  poles: StreetPole[],
  frame: TrackFrame,
  start: [number, number, number],
  night: boolean,
  people: number[],
): Floodlights {
  const holder = new THREE.Group();
  const placed = placeOnTrack(holder, frame, start);
  const toWorld = placed.matrix;
  const vector = (p: number[]) => new THREE.Vector3(p[0], p[1], p[2]);
  const lamps = poles.map((pole) => {
    const head = vector(pole.head);
    const aim = vector(pole.aim);
    return {
      base: vector(pole.base),
      head,
      aim,
      power: head.distanceToSquared(aim),
    };
  });
  const track = data.centerline.map((p) =>
    new THREE.Vector3(p.x, p.y, p.z).applyMatrix4(toWorld),
  );
  const placedLamps = inWorld(lamps, toWorld);
  const lights = new Floodlights(
    [],
    night ? floodMap(track, placedLamps) : darkMap,
    parkMasts,
    placedLamps.map((lamp) => lamp.head),
  );
  const bays = poles.flatMap(({ bay }) => (bay ? [bay] : []));
  lights.mount(rigMeshes(bays, lights.glow, people));
  holder.add(lights.root);
  lights.placed = placed;
  return lights;
}

function needsMasts(circuit: Circuit, lamps: number): boolean {
  return lamps > 0 || circuit.night?.permanentMasts === true;
}

function cullMasts(
  culler: WorldCuller,
  lights: Floodlights | null,
  lamps: number,
): void {
  if (!lights) return;
  if (lamps === 0) lights.unlit();
  culler.scatter(lights.scattered());
}

async function spectatorsOf(loads: SharedLoads): Promise<number[]> {
  return (await loads.city)?.spectators ?? [];
}

function circuitLights(
  circuit: Circuit,
  data: TrackData,
  road: THREE.Object3D,
  frame: TrackFrame,
  start: [number, number, number],
  night: boolean,
  people: number[],
): Floodlights {
  if (circuit.ground === "street")
    return buildStreetLights(data, polesOf(road), frame, start, night, people);
  if (circuit.ground === "desert")
    return buildFloodlights(
      data,
      frame,
      start,
      night,
      desertMastsOf(road),
      venueLamps(road),
    );
  if (circuit.ground === "monza")
    return buildFloodlights(
      data,
      frame,
      start,
      night,
      monzaMasts(road),
      venueLamps(road),
    );
  if (circuit.ground === "oasis")
    return buildFloodlights(
      data,
      frame,
      start,
      night,
      oasisMasts,
      venueLamps(road),
    );
  const centerline = rowsToBarriers(data);
  return buildFloodlights(
    { ...data, centerline },
    frame,
    start,
    night,
    parkMastsOf(road, data.pitLane),
  );
}

const dryWeather: WeatherInfo = {
  rain: 0,
  lineWater: 0,
  offWater: 0,
  carWater: 0,
  clock: 0,
  slickLimit: 0,
  interLimit: 0,
  forecast: [],
};

interface SessionLighting {
  colour: THREE.Color;
  intensity: number;
  elevation: number;
  haze: THREE.Color;
  sunGlow: number;
  glare: number;
  glowMirror: number;
  sheen: number;
  air: THREE.Color | null;
  cloudLight: number;
}

function nightLighting(
  skyBox: SkyBox,
  look: NightLook | null,
): SessionLighting {
  return {
    colour: look ? new THREE.Color(...look.tint) : floodColour.clone(),
    intensity: look ? look.flood : floodIntensity,
    elevation: floodElevation,
    haze: look ? new THREE.Color(...look.haze) : skyBox.nightHaze,
    sunGlow: 0,
    glare: look?.glare ?? nightGlare,
    glowMirror: nightGlowMirror,
    sheen: 0,
    air: floodColour.clone().multiplyScalar(nightAir),
    cloudLight: 0,
  };
}

function sessionLighting(
  skyBox: SkyBox,
  night: boolean,
  look: NightLook | null,
): SessionLighting {
  if (night) return nightLighting(skyBox, look);
  const [sr = 1, sg = 1, sb = 1] = skyBox.meta.sunColor;
  const [r, g, b] = skyBox.day?.sunlight ?? [1, 1, 1];
  return {
    colour: new THREE.Color(sr * r, sg * g, sb * b),
    intensity: skyBox.sunIntensity,
    elevation: skyBox.meta.elevation,
    haze: skyBox.airHaze,
    sunGlow: sunGlow * skyBox.sunStrength,
    glare: 1,
    glowMirror: 0,
    sheen: roadSheen,
    air: null,
    cloudLight: 1,
  };
}

function eased(current: number, target: number, step: number): number {
  return current < 0 ? target : current + (target - current) * step;
}

function rainLightLevel(weather: WeatherInfo, time: number): number {
  if (weather.rain <= 0.05 && weather.lineWater <= rainLightWater) return 0;
  return Math.sin(time * Math.PI * 2 * rainLightHertz) > 0 ? 1 : 0.12;
}

function settle(object: THREE.Object3D): void {
  object.static =
    object instanceof THREE.Mesh && !(object instanceof THREE.InstancedMesh);
}

function presentRoots(
  ...items: ({ root: THREE.Object3D } | null)[]
): THREE.Object3D[] {
  return items.flatMap((item) => (item ? [item.root] : []));
}

function lightFiles(circuit: Circuit, team: string): string[] {
  return [
    ...engineDownloads(circuit),
    ...circuitFiles(circuit),
    ...trainingTextures,
    ...liteCarFiles(team),
  ];
}

export async function fetchJson<T>(url: string): Promise<T> {
  THREE.DefaultLoadingManager.itemStart(url);
  try {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`failed to load ${url}`);
    return (await response.json()) as T;
  } finally {
    THREE.DefaultLoadingManager.itemEnd(url);
  }
}

function venueOf(circuit: Circuit): Promise<DesertVenue> | null {
  if (!circuit.plan) return null;
  if (circuit.ground === "oasis") return oasisVenue(circuit.plan, fetchJson);
  return circuit.ground === "desert" || circuit.ground === "monza"
    ? fetchJson(circuit.plan)
    : null;
}

interface SharedLoads {
  sky: Promise<SkyBox>;
  env: Promise<CarEnvironment>;
  radiance: Promise<SkyRadiance>;
  track: Promise<TrackData>;
  line: Promise<RacingLineData>;
  city: Promise<CityData> | null;
  plan: Promise<DesertVenue> | null;
}

function sharedLoads(
  renderer: THREE.WebGPURenderer,
  light: SessionLight,
  circuit: Circuit,
): SharedLoads {
  const sky = SkyBox.load(
    light.elevation,
    light.afternoon,
    light.night,
    circuit.sky,
    circuit.night,
    circuit.day,
    circuit.id,
  ).then((loaded) => {
    loaded.refreshEnvironment(renderer, 0, 1);
    return loaded;
  });
  return {
    sky,
    env: sky.then((loaded) => ({
      texture: loaded.environment,
      rotation: loaded.environmentRotation,
    })),
    radiance: sky.then(
      (loaded): SkyRadiance =>
        (direction) =>
          loaded.radiance(direction, false),
    ),
    track: fetchJson<TrackData>(circuit.track),
    line: fetchJson<RacingLineData>(circuit.racingLine),
    city:
      circuit.ground === "street" && circuit.city
        ? fetchJson<CityData>(circuit.city)
        : null,
    plan: venueOf(circuit),
  };
}

function framesOf(loads: SharedLoads): Promise<Frames> {
  return Promise.all([loads.track, loads.line]).then(([data, line]) => {
    const track = data as unknown as TrainingTrack;
    return { list: stations(track, line), length: track.length };
  });
}

const venueBuilders: Partial<
  Record<Circuit["ground"], typeof buildDesertCircuit>
> = {
  oasis: buildOasisCircuit,
  monza: buildMonzaCircuit,
};

function groundOf(
  circuit: Circuit,
  renderer: THREE.WebGPURenderer,
  loads: SharedLoads,
): Promise<THREE.Object3D> {
  const anisotropy = renderer.getMaxAnisotropy();
  if (loads.plan) {
    return Promise.all([loads.track, loads.line, loads.plan]).then(
      ([data, line, plan]) =>
        (venueBuilders[circuit.ground] ?? buildDesertCircuit)(
          data as unknown as StreetTrack,
          line as LinePath,
          plan,
          anisotropy,
          loads.radiance,
        ),
    );
  }
  if (loads.city) {
    return Promise.all([loads.track, loads.line, loads.city]).then(
      ([data, line, cityData]) =>
        buildStreetCircuit(
          data as unknown as StreetTrack,
          line as LinePath,
          cityData,
          anisotropy,
          loads.radiance,
        ),
    );
  }
  if (circuit.ground === "glb")
    return loadRoad(
      roadFile,
      anisotropy,
      textureLimit(renderer),
      loads.radiance,
      framesOf(loads),
      loads.track as unknown as Promise<BankedTrack & EntryTrack>,
      Promise.all([framesOf(loads), loads.track, loads.line]).then(
        ([{ list }, data, line]) =>
          roadHistory(
            data as unknown as TrainingTrack,
            list,
            line,
            anisotropy,
            true,
          ),
      ),
    );
  return Promise.all([loads.track, loads.line]).then(([data, line]) =>
    buildTrainingGround(
      data as unknown as TrainingTrack,
      line as LinePath,
      anisotropy,
      loads.radiance,
    ),
  );
}

function clearOf(frames: Frames): Clear {
  const zones = terraced(frames.list, frames.length);
  return (values, stride) =>
    outside(values, stride, zones, frames.list, frames.length);
}

function skylineOf(circuit: Circuit): Promise<Skyline> | null {
  return circuit.skyline ? Skyline.load(circuit.skyline) : null;
}

function parkedOf(circuit: Circuit): Promise<CarParks> | null {
  return circuit.parked ? CarParks.load(circuit.parked) : null;
}

function treeRows(url: string, circuit: Circuit, loads: SharedLoads) {
  if (circuit.ground === "desert" && loads.plan)
    return lookoutTrees(url, loads.plan);
  if (circuit.ground !== "glb") return url;
  return clearedTrees(url, framesOf(loads), treeStride).then((trees) =>
    unbuilt(trees, treeStride),
  );
}

function plantTrees(
  circuit: Circuit,
  loads: SharedLoads,
  anisotropy: number,
): Promise<Trees> | null {
  const kinds = treeKinds(circuit);
  if (circuit.trees)
    return Trees.load(
      treeRows(circuit.trees, circuit, loads),
      anisotropy,
      kinds,
      circuit.floraDress,
    );
  if (!loads.city) return null;
  const rows = Promise.all([loads.city, framesOf(loads)]).then(
    ([city, frames]) => cityTrees(city, clearOf(frames)),
  );
  return Trees.load(rows, anisotropy, kinds);
}

const chairAhead = 0.37;

async function streetCrowd(
  loads: SharedLoads,
  cityLoad: Promise<CityData>,
): Promise<CrowdSource> {
  const [city, data, line] = await Promise.all([
    cityLoad,
    loads.track,
    loads.line,
  ]);
  const track = data as unknown as TrainingTrack;
  const list = stations(track, line);
  const stands = city.venue.stands.map(dressed);
  const seats = standSeats(list, track.length, stands);
  const clear = clearOf({ list, length: track.length });
  return {
    rows: placedCrowd({ stands: sidewalkCrowd(city, clear), seats }),
    list,
    length: track.length,
    plans: standPlans(list, track.length, stands),
    seatAhead: benchAhead,
  };
}

async function desertCrowd(
  loads: SharedLoads,
  planLoad: Promise<DesertVenue>,
  ground: Circuit["ground"],
): Promise<CrowdSource> {
  const [plan, data, line] = await Promise.all([
    planLoad,
    loads.track,
    loads.line,
  ]);
  const track = data as unknown as TrainingTrack;
  const list = stations(track, line);
  const { length } = track;
  if (ground === "monza")
    return {
      rows: placedCrowd({
        seats: monzaSeats(list, length, plan),
        guests: plan.paddock
          ? galleryGuests(
              list,
              length,
              plan.paddock,
              pitSign(data as unknown as StreetTrack),
            )
          : [],
      }),
      list,
      length,
      plans: monzaStandPlans(list, length, plan),
      seatAhead: benchAhead,
    };
  if (ground === "oasis")
    return {
      rows: placedCrowd({
        seats: oasisSeats(),
        guests: balconyGuests(
          pitPlan({
            track: data as unknown as OasisTrack,
            list,
            length,
            at: (s) => stationAt(list, length, s),
          }),
        ),
      }),
      list,
      length,
      plans: oasisStandPlans(),
      seatAhead: chairAhead,
    };
  const stands = plan.stands.map(dressed);
  return {
    rows: placedCrowd({
      seats: standSeats(list, length, stands),
      guests: clubGuests(list, length, plan.paddock),
    }),
    list,
    length,
    plans: standPlans(list, length, stands),
    seatAhead: benchAhead,
  };
}

function crowdSource(
  circuit: Circuit,
  loads: SharedLoads,
  road: Promise<THREE.Object3D>,
): Promise<CrowdSource> | null {
  if (loads.plan) return desertCrowd(loads, loads.plan, circuit.ground);
  if (loads.city) return streetCrowd(loads, loads.city);
  return circuit.ground === "glb" ? venuePeople(road, framesOf(loads)) : null;
}

async function venueExtras(
  circuit: Circuit,
  renderer: THREE.WebGPURenderer,
  team: string,
  loads: SharedLoads,
  others: string[],
  road: Promise<THREE.Object3D>,
  scheme: Scheme,
): Promise<{ people: Crowd | null; crews: PitCrew[] }> {
  if (!circuit.venue) return { people: null, crews: [] };
  const source = crowdSource(circuit, loads, road);
  const [people, crews] = await Promise.all([
    source ? Crowd.load(renderer, source, scheme) : null,
    PitCrew.load(crewFile, renderer.getMaxAnisotropy(), team, others),
  ]);
  return { people, crews };
}

function cullScatter(
  culler: WorldCuller,
  people: Crowd | null,
  parked: CarParks | null,
  skyline: Skyline | null,
): void {
  for (const spread of [people, parked])
    if (spread) culler.scatter(spread.scattered);
  if (people) culler.follow(people);
  if (skyline) culler.add(skyline.mesh);
}

function otherTeams(team: string, rivals: string[]): string[] {
  return [...new Set(rivals)].filter((rival) => rival !== team);
}

function fieldCrewsFor(
  crews: PitCrew[],
  field: FieldCars | null,
): FieldCrews | null {
  return field && crews.length > 1
    ? new FieldCrews(crews.slice(1), field)
    : null;
}

function standingCars(
  circuit: Circuit,
  engine: Engine,
  team: string,
  road: Promise<THREE.Object3D>,
  frame: Promise<PitFrame>,
  loads: SharedLoads,
): Promise<GridCars> {
  return circuit.ground === "glb" || circuit.ground === "training"
    ? parkedGrid(engine, team, loads)
    : garagedCars(engine, road, frame, loads);
}

async function parkedGrid(
  engine: Engine,
  team: string,
  loads: SharedLoads,
): Promise<GridCars> {
  const [gridData, env] = await Promise.all([loads.track, loads.env]);
  const lengthScale = engine.trackLength() / gridData.length;
  return GridCars.load(
    team,
    gridData.grid.map((slot) => ({
      distance: slot.distance * lengthScale,
      offset: slot.offset,
    })),
    engine.trackPoint.bind(engine),
    env,
  );
}

function textureLimit(renderer: THREE.WebGPURenderer): number {
  const { device, gl } = renderer.backend as {
    device?: GPUDevice;
    gl?: WebGL2RenderingContext;
  };
  if (device) return device.limits.maxTextureDimension2D;
  return gl
    ? (gl.getParameter(gl.MAX_TEXTURE_SIZE) as number)
    : defaultTextureLimit;
}

export function groundPrimes(circuit: Circuit): string[] {
  return circuit.ground === "glb" ? roadPrimes(roadFile) : [];
}

export function primeGround(
  renderer: THREE.WebGPURenderer,
  circuit: Circuit,
): void {
  if (circuit.ground !== "glb") return;
  primeRoad(roadFile, renderer.getMaxAnisotropy(), textureLimit(renderer));
}

interface PitFrame extends TrackFrame {
  pit?: (PitLayout & { garageDistances?: number[] }) | null;
}

async function garagedCars(
  engine: Engine,
  road: Promise<THREE.Object3D>,
  frame: Promise<PitFrame>,
  loads: SharedLoads,
): Promise<GridCars> {
  const [ground, sd, data, env] = await Promise.all([
    road,
    frame,
    loads.track,
    loads.env,
  ]);
  const length = engine.trackLength();
  const scale = length / data.length;
  const shift = sd.pit?.shift ?? 0;
  const box = sd.pit?.boxDistance ?? -length;
  const gap = (distance: number) => {
    const ahead = (((distance - box) % length) + length) % length;
    return Math.min(ahead, length - ahead);
  };
  const slots = garageCarsOf(ground)
    .map((car) => ({
      distance: sd.pit?.garageDistances?.[2 * car.bay + 1] ?? car.s * scale,
      offset: car.lateral - shift,
      team: car.team,
    }))
    .filter((slot) => gap(slot.distance) > playerBayClear);
  return GridCars.garages(slots, engine.trackPoint.bind(engine), env);
}

const defaultTextureLimit = 8192;
const aiWheelRadius = 0.36;
const dustCars = 22;

function offTrack(gravel: Float64Array, car: number): boolean {
  for (let i = 0; i < 4; i++)
    if ((gravel[(car * 4 + i) * gravelFields] ?? 0) >= grassSurface)
      return true;
  return false;
}

const openingLens = { fov: 67.5, near: 1, far: 41000 };

export class Scene {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(
    openingLens.fov,
    1,
    openingLens.near,
    openingLens.far,
  );
  private readonly view = new THREE.Matrix4();
  private readonly rumble = new Rumble();
  private readonly cameraFeel = new CameraFeel();
  private shadowFov = openingLens.fov;
  private readonly shakeMatrix = new THREE.Matrix4();
  private readonly carPose = new THREE.Matrix4();
  private readonly shakeTurn = new THREE.Matrix4();
  private readonly shakeEye = new THREE.Vector3();
  private readonly cinematicLook = new THREE.Matrix4();
  private readonly rollMatrix = new THREE.Matrix4();
  private shake: Shake | null = null;
  readonly nearbyBlur = new NearbyBlur();
  private lastFeel = 0;
  private readonly eye = new THREE.Vector3();
  private readonly sunShine = new THREE.Color();
  private readonly carPosition = new THREE.Vector3();
  private viewMirrored = false;
  private cinematic: CameraPose | null = null;
  private readonly sunlight: Sunlight;
  private readonly smoke = new TyreSmoke();
  private readonly splashes = new RainSplashes();
  private readonly rain = new RainStreaks(nearRain);
  private readonly farRain = new RainStreaks(farRain);
  private readonly spray = new Spray();
  private readonly debris = new Debris();
  private readonly damageLog = new DamageLog();
  private readonly noDamage = new Float32Array(carState);
  private readonly noParts = new Float32Array(partCount);
  private readonly playerParts = new Float64Array(partCount);
  private damageState = new Float64Array(0);
  private shockPeak = 0;
  private shockAt = -Infinity;
  private pastShown = false;
  private readonly tyreStones: TyreStones;
  private readonly gravelMatrix = new THREE.Matrix4();
  private readonly gravelPoint = new THREE.Vector3();
  private readonly gravelForward = new THREE.Vector3();
  private readonly damageMatrix = new THREE.Matrix4();
  private readonly damageVelocity = new THREE.Vector3();
  private weather = dryWeather;
  private overcast = -1;
  private bodyWater = -1;
  private weatherTime = 0;
  private iris = 0;
  private irisClock = 0;
  private irisTurn = 0;
  private cars: Float64Array | null = null;
  private ride: KerbRide | null = null;
  private kerbRises: (() => Float64Array) | null = null;
  private pits: Float64Array | null = null;
  private pitFeed: PitFeed | null = null;
  private crewGuest = -1;
  private readonly baseHaze = new THREE.Color();
  private readonly greyHaze = new THREE.Color();
  private readonly streakColour = new THREE.Color();
  private readonly sprayColour = new THREE.Color();
  private baseExposure = 1;
  private readonly cloudLight: number;
  private readonly airLight: THREE.Color | null;
  private readonly clearSight: number;
  private readonly moving: THREE.Object3D[];
  private readonly safetyCar = new SafetyCar();
  private signalAt = 0;
  private readonly viewFrustum = new THREE.Frustum();
  private mirrorViews: THREE.Frustum[] = [];
  private insetView: THREE.Frustum | null = null;
  private liveFrame: Float64Array | null = null;
  private liveDraw: GltfCar["drawn"] | null = null;
  private liveShown: boolean[] = [];
  private readonly forward = {
    intersectsSphere: (sphere: THREE.Sphere): boolean =>
      this.viewFrustum.intersectsSphere(sphere) ||
      (this.insetView?.intersectsSphere(sphere) ?? false),
    containsSphere: (sphere: THREE.Sphere): boolean =>
      frustumContains(this.viewFrustum, sphere),
  };
  private readonly backward = {
    intersectsSphere: (sphere: THREE.Sphere): boolean =>
      this.mirrorViews.some((view) => view.intersectsSphere(sphere)),
  };
  private readonly seen = {
    intersectsSphere: (sphere: THREE.Sphere): boolean =>
      this.forward.intersectsSphere(sphere) ||
      this.backward.intersectsSphere(sphere),
    containsSphere: this.forward.containsSphere,
  };
  private readonly viewMatrix = new THREE.Matrix4();
  private warming = false;
  private debrisCars = false;
  private crewOut = false;
  private parked: ParkedBoxes | null = null;
  private pitPoint:
    ((d: number, l: number) => [number, number, number]) | null = null;
  private pitLateral = 0;
  private playerBox = 0;
  private pitLength = 1;
  private readonly pitEye = new THREE.Vector3();
  private readonly pitCar = new THREE.Matrix4();
  private readonly posts: number[] = [];
  private readonly crewBounds = new THREE.Sphere(
    new THREE.Vector3(),
    crewReach,
  );
  readonly marks = new SkidMarks(dustCars * 4);
  private readonly marbles = new Marbles();
  private readonly kerbDust: KerbDust;
  private readonly radii = [0, 0, 0, 0];
  readonly gate = new PitGate();
  readonly atmosphere: AtmosphereState = {
    sunDirection: new THREE.Vector3(),
    haze: new THREE.Color(),
    spray: new THREE.Color(1, 1, 1),
    sun: new THREE.Color(),
    exposure: 1,
    visibility: clearVisibility,
    lensWater: 0,
    rain: 0,
    lampHeads: [],
    reflections: 0,
    mist: 0,
    airflow: 0,
    time: 0,
    detail: false,
    glare: 1,
    glowMirror: 0,
    sheen: 0,
    shock: 0,
    layer: 0,
    layerBase: 0,
    rearView: 0,
    film: 1,
    lift: 1,
    scatter: 0,
    veil: 0,
  };
  rearMirror = 0;
  sprayShare = 1;

  get puffs(): THREE.InstancedMesh {
    return this.spray.root;
  }

  get rearView(): THREE.Texture {
    return this.car.rearView;
  }

  private constructor(
    readonly pit: PitLayout | null,
    private readonly sky: SdSky,
    private readonly skyBox: SkyBox,
    private readonly people: Crowd | null,
    private readonly trees: Trees | null,
    private readonly car: GltfCar,
    private readonly grid: GridCars | null,
    track: THREE.Object3D,
    private readonly road: THREE.Object3D,
    private readonly culler: WorldCuller,
    private readonly racingLine: RacingLineView,
    readonly crew: PitCrew | null,
    private readonly fieldCrews: FieldCrews | null,
    private readonly lapScale: number,
    private readonly field: FieldCars | null,
    private readonly gravel: GravelSpray,
    dust: DustLook,
    private lights: StartLights,
    light: SessionLight,
    floodlights: Floodlights | null,
    private readonly cover: number,
    look: NightLook | null,
  ) {
    this.camera.matrixAutoUpdate = false;
    this.camera.matrixWorldAutoUpdate = false;
    this.scene.environment = skyBox.environment;
    const extras = presentRoots(grid, field);
    this.scene.add(
      skyBox.mesh,
      track,
      car.root,
      warmLater(this.smoke.root),
      warmLater(this.rain.mesh),
      warmLater(this.farRain.mesh),
      warmLater(this.splashes.mesh),
      warmLater(this.spray.root),
      warmLater(this.debris.root),
      warmLater(this.gravel.root),
      ...extras,
    );
    this.tyreStones = new TyreStones(car.tyreMounts());
    this.tyreStones.meshes.forEach(warmLater);
    this.kerbDust = new KerbDust(
      dust,
      gravel.cloud,
      this.marks,
      this.marbles,
      gravel,
      dustCars,
    );
    shareTyreDust(this.kerbDust.film, dust, car, field);
    crew?.attachCar(car.tyreMounts(), car.wingParts(), car.damage);
    const night = light.night >= 1;
    const lit = sessionLighting(skyBox, night, look);
    this.clearSight =
      night && look ? look.visibility : skyBox.sight(clearVisibility);
    this.atmosphere.layer = night && look ? look.layer : 0;
    this.cloudLight = lit.cloudLight;
    this.airLight = lit.air;
    this.sunlight = new Sunlight(
      this.scene,
      lit.intensity,
      lit.colour,
      lit.elevation,
    );
    this.placeFloodlights(floodlights, track, light.lamps, night);
    this.atmosphere.sun.copy(lit.colour).multiplyScalar(lit.sunGlow);
    this.atmosphere.glare = lit.glare;
    this.atmosphere.film = night ? 0 : 1;
    this.atmosphere.lift = night ? nightLift : 1;
    this.atmosphere.scatter = skyBox.scatter;
    this.atmosphere.veil = skyBox.glare;
    this.atmosphere.glowMirror = lit.glowMirror;
    this.atmosphere.sheen = lit.sheen;
    this.atmosphere.haze.copy(lit.haze);
    this.atmosphere.exposure = skyBox.exposure;
    this.baseExposure = skyBox.exposure;
    this.baseHaze.copy(this.atmosphere.haze);
    this.greyHaze.copy(skyBox.overcastHorizon).multiplyScalar(overcastHaze);
    this.scene.add(
      this.marks.mesh,
      warmLater(this.marbles.mesh),
      ...presentRoots(this.crew),
      ...(fieldCrews?.roots ?? []),
      warmLater(this.gate.mesh),
      warmLater(this.safetyCar.root),
    );
    this.moving = [
      skyBox.mesh,
      car.root,
      this.gate.mesh,
      this.safetyCar.root,
      ...extras,
    ];
    culler.narrowViews();
    car.focusMirror = (view) => {
      culler.focus(view);
    };
    this.scene.updateMatrixWorld(true);
    this.scene.matrixWorldAutoUpdate = false;
    culler.bake();
    track.traverse(settle);
  }

  private drawCar(current: boolean, driver: boolean, onboard: boolean): void {
    const rear = this.rearMirror > 0 && !this.cinematic;
    const wheel = onboard || (driver && this.cinematic !== null);
    this.car.setDraw(current, driver, onboard, rear, wheel);
    this.atmosphere.rearView = this.car.rearViewShown ? this.rearMirror : 0;
  }

  private placeFloodlights(
    floodlights: Floodlights | null,
    track: THREE.Object3D,
    lamps: number,
    night: boolean,
  ): void {
    if (!floodlights) return;
    floodlights.glow.value = lamps;
    if (floodlights.placed) track.add(floodlights.placed);
    if (!night) return;
    this.atmosphere.lampHeads = floodlights.heads;
    this.sunlight.floodlit(floodlights.cover);
    useFloodAmbient(floodlights.cover, floodAmbientUp, floodAmbientDown);
  }

  static async load(
    engine: Engine,
    team: string,
    renderer: THREE.WebGPURenderer,
    lineMode: RacingLineMode,
    rivals: string[],
    lights: StartLights,
    weather: { clouds: string; rain: string },
    circuit: Circuit,
  ): Promise<Scene> {
    const venue = circuit.venue;
    expectDownloads(Scene.downloads(circuit, team, rivals));
    const anisotropy = renderer.getMaxAnisotropy();
    const sdLocal = engine.trackLocal();
    const local = {
      ...sdLocal,
      timeOfDay: lightHour(sdLocal.timeOfDay / 3600) * 3600,
    };
    const light = sessionLight(local.timeOfDay / 3600);
    const cover = coverOf(weather.clouds);
    const loads = sharedLoads(renderer, light, circuit);
    const carLoad = loads.env.then((env) =>
      GltfCar.load(team, renderer, env, venue ? "race" : "school"),
    );
    const frameLoad = fetchJson<PitFrame>(circuit.frame);
    const roadLoad = groundOf(circuit, renderer, loads);
    const [
      skyBox,
      frame,
      { people, crews },
      trees,
      skyline,
      parked,
      road,
      data,
      car,
      gridData,
      grid,
      field,
    ] = await Promise.all([
      loads.sky,
      frameLoad,
      venueExtras(
        circuit,
        renderer,
        team,
        loads,
        otherTeams(team, rivals),
        roadLoad,
        schemeOf(circuit.id, weather.rain, light.night >= 1),
      ),
      plantTrees(circuit, loads, anisotropy),
      skylineOf(circuit),
      parkedOf(circuit),
      roadLoad,
      loads.line,
      carLoad,
      loads.track,
      venue && rivals.length === 0
        ? standingCars(circuit, engine, team, roadLoad, frameLoad, loads)
        : null,
      rivals.length > 0
        ? loads.env.then((env) => FieldCars.load(rivals, env))
        : null,
    ]);
    const racingLine = new RacingLineView(data, data.profile, lineMode);
    const start = engine.trackPoint(0, 0);
    const feed = furnishPits(road, gridData as unknown as PitTrack, anisotropy);
    fitStartGrid(road);
    const placed = placeOnTrack(road, frame, start);
    placed.updateMatrixWorld(true);
    clearLampPath(road, light.night >= 1);
    const culler = new WorldCuller(road, cascadeLayers, casterCascades);
    cullScatter(culler, people, parked, skyline);
    cityGlow.value = light.lamps;
    crowdLamps.value = light.lamps;
    crowdTint.value.setRGB(...crowdAt(circuit, light));
    const spectators = await spectatorsOf(loads);
    const floodlights =
      venue && needsMasts(circuit, light.lamps)
        ? circuitLights(
            circuit,
            gridData,
            road,
            frame,
            start,
            light.night >= 1,
            spectators,
          )
        : null;
    cullMasts(culler, floodlights, light.lamps);
    const track = new THREE.Group();
    track.add(
      placed,
      ...presentRoots(people, trees, skyline, parked).map((root) =>
        placeOnTrack(root, frame, start),
      ),
      placeOnTrack(racingLine.root, frame, start),
    );
    const scene = new Scene(
      frame.pit ?? null,
      new SdSky(local, circuit.day, frame.heading),
      skyBox,
      people,
      trees,
      car,
      grid,
      track,
      road,
      culler,
      racingLine,
      crews[0] ?? null,
      fieldCrewsFor(crews, field),
      data.length / engine.trackLength(),
      field,
      new GravelSpray(
        circuit.ground === "desert" || circuit.ground === "oasis",
      ),
      circuit.dust ?? plainDust,
      lights,
      light,
      floodlights,
      cover,
      circuit.night,
    );
    scene.pitFeed = feed;
    scene.atmosphere.layerBase = start[2];
    scene.useKerbs(new KerbRide(kerbField(placed), engine.carCount));
    scene.useEngine(engine);
    return scene;
  }

  warmMirrors(renderer: THREE.WebGPURenderer): void {
    this.car.warmMirrors(renderer, this.scene);
  }

  compileMirrors(renderer: THREE.WebGPURenderer): Promise<void> {
    const hide = showLater(this.scene);
    try {
      return this.car.compileMirrors(renderer, this.scene);
    } finally {
      hide();
    }
  }

  static downloads(circuit: Circuit, team: string, rivals: string[]): string[] {
    return circuit.venue
      ? sceneFiles(circuit, team, rivals)
      : lightFiles(circuit, team);
  }

  finishCar(): Promise<void> {
    return this.car.finish();
  }

  updateField(cars: Float64Array, pits: Float64Array | null = null): void {
    this.cars = cars;
    this.pits = pits;
    if (pits && this.fieldCrews) {
      this.pitEye.setFromMatrixPosition(this.camera.matrixWorld);
      this.fieldCrews.update(pits, cars, this.pitEye, performance.now() / 1000);
    }
    this.field?.update(cars, this.camera);
  }

  updateSafetyCar(
    pose: ArrayLike<number> | null,
    lightsOn: boolean,
    now: number,
  ): void {
    this.safetyCar.update(pose, lightsOn, now);
  }

  restartLights(lights: StartLights, signalAt: number): void {
    this.lights = lights;
    this.signalAt = signalAt;
  }

  get fieldCars(): Float64Array | null {
    return this.cars;
  }

  setDamage(
    damage: Float64Array,
    tyres: Float64Array,
    frame: Float64Array,
  ): void {
    const count = Math.floor(damage.length / partCount);
    const time = frame[frameIndex.time] ?? 0;
    if (this.pastShown) {
      this.pastShown = false;
      this.showLogged(time);
    }
    if (this.damageState.length !== count * carState)
      this.damageState = new Float64Array(count * carState);
    const state = this.damageState;
    for (let i = 0; i < count; i++) {
      state.set(
        damage.subarray(i * partCount, (i + 1) * partCount),
        i * carState,
      );
      state.set(
        tyres.subarray(i * 4 * tyreState, (i + 1) * 4 * tyreState),
        i * carState + partCount,
      );
    }
    this.damageLog.record(time, state, carState);
    this.feelHit(time, state);
    for (let i = 0; i < count; i++) {
      const changes = this.applyCar(
        i,
        state.subarray(i * carState, (i + 1) * carState),
      );
      if (changes.length === 0 || !this.placeDamaged(i, frame)) continue;
      for (const change of changes)
        this.debris.spawn(
          time,
          i,
          this.damageMatrix,
          this.damageVelocity,
          change,
        );
    }
  }

  private addDebrisCars(): void {
    if (this.debrisCars) return;
    this.debrisCars = true;
    const { field } = this;
    this.debris.addCar(0, this.car.debrisPieces());
    this.debris.addWheels(0, this.car.wheelPieces);
    for (let i = 1; ; i++) {
      const pieces = field?.piecesOf(i);
      if (!pieces) return;
      this.debris.addCar(i, pieces);
      this.debris.addWheels(i, field?.wheelPiecesOf(i) ?? []);
    }
  }

  private feelHit(time: number, state: Float64Array): void {
    let hit = 0;
    for (let k = 0; k < partCount; k++) {
      const now = state[k] ?? 0;
      hit += Math.max(0, now - (this.playerParts[k] ?? 0));
      this.playerParts[k] = now;
    }
    if (hit < shockFrom) return;
    const level = Math.min(
      1,
      (hit - shockFrom) / (shockFull - shockFrom) + 0.5,
    );
    this.shockPeak = Math.max(this.shockLevel(time), level);
    this.shockAt = time;
  }

  private shockLevel(time: number): number {
    if (this.cinematic) return 0;
    const age = time - this.shockAt;
    if (age < 0 || age > shockHold + shockFade) return 0;
    const fade = Math.min(1, Math.max(0, (age - shockHold) / shockFade));
    return this.shockPeak * (1 - fade * fade * (3 - 2 * fade));
  }

  get shock(): number {
    return this.atmosphere.shock;
  }

  private applyCar(index: number, state: ArrayLike<number>): LookChange[] {
    const look = index === 0 ? this.car.damage : this.field?.damageOf(index);
    if (!look) return [];
    const changes = updateLook(look, state, 0);
    if (index === 0) this.car.setDamageState(state);
    else this.field?.setDamageState(index, state);
    return changes;
  }

  useGround(ground: Ground, walls: Walls): void {
    this.marbles.setGround(ground);
    this.debris.setGround(ground);
    this.debris.setWalls(walls);
  }

  useKerbs(ride: KerbRide): void {
    this.ride = ride;
    this.car.useRide(ride);
    this.field?.useRide(ride);
  }

  private placeDamaged(index: number, frame: Float64Array): boolean {
    const source = index === 0 ? frame : this.cars;
    if (!source) return false;
    const at = index === 0 ? frameIndex.posMat : index * carStride;
    const speed =
      index === 0
        ? (frame[frameIndex.speed] ?? 0)
        : (source[at + carField.speed] ?? 0);
    this.damageMatrix.fromArray(source, at);
    this.damageVelocity
      .setFromMatrixColumn(this.damageMatrix, 0)
      .multiplyScalar(speed);
    return true;
  }

  cutDebris(time: number): void {
    this.debris.cut(time);
    this.gravel.clear();
    this.kerbDust.clear();
    this.tyreStones.clear();
    this.damageLog.cut(time);
    this.shockPeak = 0;
    this.playerParts.set(
      this.damageLog.partsAt(0, time)?.subarray(0, partCount) ?? this.noParts,
    );
  }

  private showPast(time: number): void {
    this.pastShown = true;
    this.showLogged(time);
    const wheels = this.damageLog.tyresAt(time);
    if (wheels) this.car.setTyreCondition(wheels);
  }

  private showLogged(time: number): void {
    for (let i = 0; i < this.damageLog.carCount; i++)
      this.applyCar(i, this.damageLog.partsAt(i, time) ?? this.noDamage);
  }

  get tyreDust(): Float32Array {
    return this.kerbDust.film;
  }

  updateDust(
    frame: Float64Array,
    wheels: readonly { radius: number }[],
    dust: Float64Array,
  ): void {
    for (let i = 0; i < 4; i++) this.radii[i] = wheels[i]?.radius ?? 0.33;
    this.kerbDust.update(
      frame[frameIndex.time] ?? 0,
      frame,
      this.radii,
      this.cars,
      dust,
      this.eye.x,
      this.eye.y,
      aiWheelRadius,
    );
  }

  updateGravel(
    frame: Float64Array,
    wheels: readonly { spin: number; radius: number }[],
    gravel: Float64Array,
  ): void {
    const player = this.gravelSource(
      frame,
      frameIndex.posMat,
      frame[frameIndex.speed] ?? 0,
      (i) => [
        frame[frameIndex.wheels + i * 7] ?? 0,
        frame[frameIndex.wheels + i * 7 + 1] ?? 0,
        frame[frameIndex.wheels + i * 7 + 2] ?? 0,
      ],
      gravel,
      0,
      (i) => wheels[i]?.radius ?? aiWheelRadius,
      (i, speed) =>
        Math.abs(wheels[i]?.spin ?? 0) * (wheels[i]?.radius ?? 0) -
        Math.abs(speed),
    );
    const sources = [player];
    const cars = this.cars;
    const count = gravel.length / gravelStride;
    if (cars)
      for (let k = 1; k < count; k++) {
        if (!offTrack(gravel, k)) continue;
        const at = k * carStride;
        sources.push(
          this.gravelSource(
            cars,
            at,
            cars[at + carField.speed] ?? 0,
            (i) => [
              cars[at + carWheel.from + i * carWheel.stride] ?? 0,
              cars[at + carWheel.from + i * carWheel.stride + 1] ?? 0,
              cars[at + carWheel.from + i * carWheel.stride + 2] ?? 0,
            ],
            gravel,
            k,
            () => aiWheelRadius,
            () => 0,
          ),
        );
      }
    this.gravel.update(frame[frameIndex.time] ?? 0, sources, this.eye);
    const stones = [0, 1, 2, 3].map((i) => gravel[i * gravelFields + 1] ?? 0);
    this.tyreStones.update(
      stones,
      [0, 1, 2, 3].map((i) => frame[frameIndex.wheels + i * 7 + 6] ?? 0),
      player.motion,
      this.gravel,
    );
  }

  private gravelSource(
    source: Float64Array,
    at: number,
    speed: number,
    wheelAt: (i: number) => [number, number, number],
    gravel: Float64Array,
    car: number,
    radius: (i: number) => number,
    slip: (i: number, speed: number) => number,
  ): { key: string; motion: CarMotion; wheels: WheelContact[] } {
    this.gravelMatrix.fromArray(source, at);
    this.gravelForward.setFromMatrixColumn(this.gravelMatrix, 0).normalize();
    const motion = {
      vx: this.gravelForward.x * speed,
      vy: this.gravelForward.y * speed,
      vz: 0,
      fx: this.gravelForward.x,
      fy: this.gravelForward.y,
    };
    const wheels = [0, 1, 2, 3].map((i): WheelContact => {
      const [x, y, z] = wheelAt(i);
      this.gravelPoint.set(x, y, z - radius(i)).applyMatrix4(this.gravelMatrix);
      return {
        x: this.gravelPoint.x,
        y: this.gravelPoint.y,
        z: this.gravelPoint.z,
        surface: gravel[(car * 4 + i) * gravelFields] ?? 0,
        slip: slip(i, speed),
      };
    });
    return { key: String(car), motion, wheels };
  }

  setWeather(weather: WeatherInfo): void {
    this.weather = weather;
  }

  private irisScale(shaded: number): number {
    const now = performance.now();
    const dt = Math.min(irisLongest, (now - this.irisClock) / 1000);
    this.irisClock = now;
    const [, , , , , , , , backX, backY] = this.camera.matrixWorld.elements;
    const target =
      irisStops(
        { x: -backX, y: -backY },
        this.sunlight.direction,
        this.skyBox.iris,
      ) *
      (1 - shaded);
    const turn = Math.atan2(backY, backX);
    const cut =
      Math.abs(
        Math.atan2(
          Math.sin(turn - this.irisTurn),
          Math.cos(turn - this.irisTurn),
        ),
      ) > irisCut;
    this.irisTurn = turn;
    this.iris +=
      (target - this.iris) * (cut ? 1 : Math.min(1, dt / irisSeconds));
    return 2 ** this.iris;
  }

  private applyWeather(frame: Float64Array, onboard: boolean): void {
    const w = this.weather;
    const time = frame[frameIndex.time] ?? 0;
    const rain = w.rain;
    const coming = Math.max(rain, (w.forecast[0] ?? 0) * forecastShare);
    const overcastFloor = this.cover >= overcastFrom ? overcastDry : 0;
    const target = Math.min(
      1,
      Math.max(coming * 4, w.offWater * cloudsFromWater, overcastFloor),
    );
    const dt = Math.max(0, Math.min(1, time - this.weatherTime));
    this.weatherTime = time;
    this.overcast = eased(
      this.overcast,
      target,
      Math.min(1, dt / cloudSeconds),
    );
    const overcast = this.overcast;
    this.skyBox.overcast.value = overcast;
    const flash = stormFlash(time, rain);
    this.skyBox.overcastLight.value =
      (1 - rainDarkening * rain * rain) * (1 + flash * flashSky);
    this.skyBox.cloudTime.value = time;
    const broken = this.cover < overcastFrom ? this.cover : 0;
    this.skyBox.broken.value = broken;
    const shaded = overcast * this.cloudLight;
    const blocking =
      (Math.max(0, broken - sunnyCover) / (1 - sunnyCover)) * this.cloudLight;
    this.sunlight.dim(
      (1 - overcastSun * shaded) *
        (1 - brokenSun * blocking) *
        throughClosedSky(shaded, this.skyBox.sunStrength),
    );
    setCloudShadows(broken > 0 ? this.cloudLight * (1 - overcast) : 0);
    this.scene.environmentIntensity =
      (1 - overcastAmbient * shaded) * (1 + flash * flashAir);
    this.atmosphere.exposure =
      this.baseExposure *
      (1 + overcastExposure * shaded) *
      this.irisScale(shaded);
    this.atmosphere.haze
      .copy(this.baseHaze)
      .lerp(this.greyHaze, overcast)
      .multiplyScalar(1 - rainDarkening * rain * rain)
      .multiplyScalar(1 + flash * flashAir);
    this.atmosphere.visibility =
      1 /
      (1 / this.clearSight +
        (1 / rainVisibility - 1 / this.clearSight) *
          Math.pow(rain, rainFogCurve));
    const speed = Math.abs(frame[frameIndex.speed] ?? 0);
    this.atmosphere.rain = rain;
    this.atmosphere.airflow = Math.min(1, speed / lensSpeed);
    this.atmosphere.time = time;
    setWetness(w.lineWater, w.offWater);
    setCircuitRain(w.offWater, rain, time);
    tyreWetness.value = Math.min(1, Math.max(w.carWater, rain) / tyreWater);
    const soaked = Math.min(1, rain / bodyRain);
    this.bodyWater = eased(
      this.bodyWater,
      soaked,
      Math.min(1, dt / bodySeconds),
    );
    carWetness.value = this.bodyWater;
    this.atmosphere.reflections = Math.min(
      1,
      Math.max(w.lineWater, w.offWater) / mirrorWater,
    );
    rainLight.value = rainLightLevel(w, time);
    const air = this.airLight ?? this.atmosphere.haze;
    this.streakColour.copy(air).multiplyScalar(streakLight);
    this.rain.update(rain, this.eye, time, this.streakColour);
    this.farRain.update(rain, this.eye, time, this.streakColour);
    this.raiseSplashes(rain, time);
    this.raiseSpray(frame);
    const wake = this.spray.immersion;
    this.atmosphere.lensWater =
      Math.min(1.26, rain + wake * 0.72) * (onboard ? 1 : chaseLens);
    this.atmosphere.mist = rainMist * rain * rain + wake * wakeMist;
  }

  private raiseSplashes(rain: number, time: number): void {
    const ground = this.car.root.matrix;
    const beside =
      this.eye.distanceTo(this.carPosition.setFromMatrixPosition(ground)) <
      splashReach;
    this.splashes.update(
      beside ? rain : 0,
      this.eye,
      ground,
      time,
      this.streakColour,
    );
  }

  private raiseSpray(frame: Float64Array): void {
    const { lineWater, offWater } = this.weather;
    this.sprayColour
      .copy(this.airLight ?? this.atmosphere.haze)
      .multiplyScalar(this.airLight ? nightSpray : sprayLight);
    this.atmosphere.spray.copy(this.sprayColour);
    this.spray.update(
      frame[frameIndex.time] ?? 0,
      {
        lamp: rainLight.value,
        water: ((lineWater + offWater) / 2) * this.sprayShare,
      },
      frame,
      this.cars,
      this.eye,
      this.sprayColour,
    );
  }

  clearGround(eye: [number, number, number] | null = null): void {
    if (eye) this.eye.set(...eye);
    this.gravel.clear();
    this.kerbDust.clear();
    this.tyreStones.clear();
  }

  leadIn(
    frame: Float64Array,
    cars: Float64Array | null,
    feed: GroundFeed | null = null,
  ): void {
    this.cars = cars;
    this.raiseSpray(frame);
    if (feed) this.raiseDust(frame, feed);
  }

  raiseDust(frame: Float64Array, { dust, gravel }: GroundFeed): void {
    const wheels = Array.from(this.radii, (radius, i) => ({
      radius,
      spin: frame[frameIndex.wheels + i * 7 + 6] ?? 0,
    }));
    this.updateDust(frame, wheels, dust);
    this.updateGravel(frame, wheels, gravel);
  }

  feel(
    wheels: RumbleWheel[],
    speed: number,
    now: number,
    tyreRough: number,
  ): number {
    this.shake = this.rumble.update(
      this.kerbKinds(wheels),
      speed,
      now - this.lastFeel,
      now,
      tyreRough,
    );
    this.lastFeel = now;
    this.car.setRumble(
      this.shake,
      wheels.map((_, i) => this.rumble.hop(i)),
    );
    return this.shake.amount;
  }

  watchButtons(mode: number, overtake: boolean): void {
    this.car.watchButtons(mode, overtake);
  }

  private feelKerbs(): void {
    if (this.ride && this.kerbRises) this.ride.useRises(this.kerbRises());
  }

  private kerbKinds(wheels: RumbleWheel[]): RumbleWheel[] {
    const ride = this.ride;
    if (!ride) return wheels;
    return wheels.map((wheel, i) => ({
      surface: wheel.surface,
      ribbed: ride.onKerb(0, i) ? ride.ribbed(0, i) : undefined,
      lift: ride.lifted(0, i),
    }));
  }

  updatePit(control: PitControl, frame: Float64Array, fresh: number): void {
    const phase =
      control.penalty.kind === "drive-through" ? "track" : control.phase;
    this.updatePitFeed(frame, phase);
    this.gate.update(control.countdown);
    if (!this.crew) {
      this.crewOut = phase !== "track";
      this.parked?.show(this.playerBox, !this.crewOut);
      return;
    }
    this.pitEye.setFromMatrixPosition(this.camera.matrixWorld);
    const guest = this.crewClient(phase, control);
    if (guest !== this.crewGuest) this.switchCrew(guest);
    if (guest >= 0 && this.pits && this.cars) {
      this.car.setPitService(0, 0, idleWheels);
      this.car.hideFrontWing(false);
      this.fieldCrews?.serveGuest(
        guest,
        this.pits,
        this.cars,
        this.pitEye,
        performance.now() / 1000,
      );
    } else this.servePlayer(phase, control, frame, fresh);
    this.crewOut = this.crew.out;
    this.parked?.show(this.playerBox, !this.crewOut);
  }

  private updatePitFeed(frame: Float64Array, phase: PitControl["phase"]) {
    if (!this.pitFeed) return;
    this.pitFeed.update(frame);
    this.pitFeed.setStop(this.playerBox, phase);
  }

  private servePlayer(
    phase: PitControl["phase"],
    control: PitControl,
    frame: Float64Array,
    fresh: number,
  ): void {
    if (!this.crew) return;
    this.crew.setCompounds(fresh);
    this.pitCar.fromArray(frame, frameIndex.posMat);
    const { heave, pitch, off, wingOff } = this.crew.update(
      phase,
      control.plan,
      control.serviceTime,
      this.pitCar,
      this.pitEye,
      performance.now() / 1000,
      this.cars,
      0,
    );
    this.car.setPitService(heave, pitch, off);
    this.car.hideFrontWing(wingOff);
  }

  private crewClient(phase: PitControl["phase"], control: PitControl): number {
    const guest = this.homeGuest();
    if (guest < 0 || phase === "service") return -1;
    if (phase === "boxing") return control.queued ? guest : -1;
    if (phase !== "lane" || !control.choosingTyres) return guest;
    return this.playerFirst(guest, control) ? -1 : guest;
  }

  private homeGuest(): number {
    return this.pits ? (this.fieldCrews?.guest(this.pits) ?? -1) : -1;
  }

  private playerFirst(guest: number, control: PitControl): boolean {
    if (this.pits && this.fieldCrews?.guestInBox(this.pits, guest))
      return false;
    const length = this.pitLength;
    const at = this.cars?.[guest * carStride + carField.distance] ?? 0;
    const theirs = (((this.playerBox - at) % length) + length) % length;
    return (control.distanceToBox ?? Infinity) < theirs;
  }

  private switchCrew(guest: number): void {
    if (this.crewGuest >= 0 && guest < 0) {
      this.fieldCrews?.dropGuest();
      this.crew?.attachCar(
        this.car.tyreMounts(),
        this.car.wingParts(),
        this.car.damage,
      );
    }
    this.crewGuest = guest;
  }

  crewPosts(steering: boolean): number[] {
    this.posts.length = 0;
    if (!steering) return this.posts;
    if (this.crewOut) this.crew?.posts(this.posts);
    this.fieldCrews?.posts(this.posts);
    return this.posts;
  }

  placePit(
    layout: PitLayout,
    point: (distance: number, lateral: number) => [number, number, number],
  ): void {
    const side = layout.side ?? 1;
    const lateral = side * layout.boxLateral - layout.shift;
    const [x, y, z] = point(layout.boxDistance, lateral);
    const [x2, y2] = point(layout.boxDistance + 2, lateral);
    this.crew?.setAnchor(x, y, z, Math.atan2(y2 - y, x2 - x), side);
    this.fieldCrews?.place(point, lateral, side);
    if (this.crew) this.fieldCrews?.lend(this.crew, layout.boxDistance);
    this.pitLength = layout.length;
    this.pitPoint = point;
    this.pitLateral = lateral;
    this.playerBox = layout.boxDistance;
    const turn = layout.boxDistance - gateLead;
    const gateLateral = side * layout.fastLane - layout.shift;
    const [gx, gy, gz] = point(turn, gateLateral);
    const [hx, hy] = point(turn + 2, gateLateral);
    this.gate.place(gx, gy, gz, Math.atan2(hy - gy, hx - gx), side);
  }

  parkBoxes(boxes: { distance: number; team: string }[]): void {
    const point = this.pitPoint;
    if (!point || this.parked) return;
    this.parked = new ParkedBoxes(
      boxes.map(({ distance, team }) => {
        const [x, y, z] = point(distance, this.pitLateral);
        const [x2, y2] = point(distance + 2, this.pitLateral);
        return {
          distance,
          team,
          matrix: new THREE.Matrix4()
            .makeRotationZ(Math.atan2(y2 - y, x2 - x))
            .setPosition(x, y, z),
        };
      }),
    );
    this.parked.root.updateMatrixWorld(true);
    this.scene.add(this.parked.root);
    this.fieldCrews?.park(this.parked);
  }

  async populatePaddock(box: number, anisotropy: number): Promise<void> {
    const { spots, length } = crewOf(this.road);
    const near = box * this.lapScale;
    const kept = spots.filter((spot) => {
      const gap = (((spot.s - near) % length) + length) % length;
      return !spot.garage || Math.min(gap, length - gap) > playerBayClear;
    });
    if (kept.length === 0) return;
    const group = await paddockCrew(crewFile, kept, anisotropy);
    this.road.add(group);
    group.updateMatrixWorld(true);
  }

  renderAuxiliary(renderer: THREE.WebGPURenderer): void {
    this.skyBox.refreshEnvironment(
      renderer,
      Math.max(0, this.overcast),
      this.skyBox.overcastLight.value,
    );
    this.sunlight.freeze();
    if (this.warming && this.crew) this.crew.root.visible = true;
    this.car.renderAuxiliary(renderer, this.scene, this.sunlight.tick);
  }

  setDash(info: HudInfo): void {
    this.car.setDash({
      fuel: info.tank > 0 ? info.fuel / info.tank : 0,
      tyres: info.tyreTemp.map((kelvin) => kelvin - kelvinOffset),
    });
  }

  get playerSlot(): number {
    return this.grid?.playerSlot ?? 0;
  }

  get mirrored(): boolean {
    return this.viewMirrored;
  }

  private updateContact(frame: Float64Array): void {
    const pose = frameIndex.posMat;
    setCarContact(
      frame[pose + 12] ?? 0,
      frame[pose + 13] ?? 0,
      frame[pose] ?? 1,
      frame[pose + 1] ?? 0,
    );
  }

  shellOf(car: number): THREE.Object3D | null {
    return car === 0 ? this.car.shell : (this.field?.shellOf(car) ?? null);
  }

  get driverHelmet(): THREE.Object3D | null {
    return this.car.helmet;
  }

  emptySeats(cars: number[]): void {
    this.car.emptySeat(cars.includes(0));
    this.field?.emptySeats(cars);
  }

  runAt(pace: number): void {
    if (this.field) this.field.pace = pace;
  }

  setCinematic(pose: CameraPose | null): void {
    this.cinematic = pose;
    this.sunlight.followed = pose && reachOf(pose) + cinematicDepth;
    this.racingLine.root.visible = pose === null;
  }

  private applyCinematic(pose: CameraPose): void {
    const eye = new THREE.Vector3(...pose.eye);
    this.cinematicLook.lookAt(eye, new THREE.Vector3(...pose.target), upAxis);
    if (pose.roll)
      this.cinematicLook.multiply(this.rollMatrix.makeRotationZ(pose.roll));
    this.cinematicLook.setPosition(eye);
    this.camera.matrixWorld.copy(this.cinematicLook);
    this.camera.matrixWorldInverse.copy(this.cinematicLook).invert();
    this.viewMirrored = false;
    this.setLens(pose.fov, cinematicNear, cinematicFar);
  }

  set cameraMovement(strength: number) {
    this.cameraFeel.strength = strength;
  }

  private setLens(
    fov: number,
    near: number,
    far: number,
    shadowFov = fov,
  ): void {
    const { camera } = this;
    const sameDepth = camera.near === near && camera.far === far;
    if (sameDepth && this.shadowFov === shadowFov && camera.fov === fov) return;
    const refit = !sameDepth || this.shadowFov !== shadowFov;
    camera.fov = fov;
    camera.near = near;
    camera.far = far;
    this.shadowFov = shadowFov;
    if (refit) this.fitShadows();
    camera.updateProjectionMatrix();
  }

  private fitShadows(): void {
    const { fov } = this.camera;
    this.camera.fov = this.shadowFov;
    this.sunlight.refit();
    this.camera.fov = fov;
    this.camera.updateProjectionMatrix();
  }

  private applyDriverView(frame: Float64Array): void {
    const c = frameIndex.camera;
    const at = (k: number) => frame[c + k] ?? 0;
    this.view.fromArray(frame, c);
    this.applyShake(frame);
    const fov = this.cameraFeel.move(frame, this.view);
    const det = this.view.determinant();
    if (Math.abs(det) > 1e-6) {
      this.viewMirrored = det < 0;
      if (this.viewMirrored) this.view.premultiply(flipX);
      this.camera.matrixWorld.copy(this.view).invert();
      this.camera.matrixWorldInverse.copy(this.view);
    }
    this.setLens(fov, at(17), at(18), this.shadowLens(fov, at(16)));
  }

  private shadowLens(fov: number, base: number): number {
    const spare = this.shadowFov - fov;
    if (fov !== base && spare >= 0 && spare < 2 * shadowLensStep)
      return this.shadowFov;
    return base + Math.ceil((fov - base) / shadowLensStep) * shadowLensStep;
  }

  private applyShake(frame: Float64Array): void {
    if (!this.shake) return;
    this.carPose.fromArray(frame, frameIndex.posMat);
    this.shakeEye.setFromMatrixPosition(
      this.shakeMatrix.copy(this.view).invert(),
    );
    const onboard =
      this.shakeEye.distanceToSquared(
        this.carPosition.setFromMatrixPosition(this.carPose),
      ) <
      onboardReach * onboardReach;
    if (!onboard && !onCarCamera(frame)) return;
    if (onboard)
      this.view
        .multiply(this.carPose)
        .multiply(this.car.bodyBounce(onboardFollow, this.shakeMatrix).invert())
        .multiply(this.carPose.invert());
    this.view.premultiply(
      this.shakeMatrix
        .makeRotationX(this.shake.buzzPitch)
        .multiply(this.shakeTurn.makeRotationY(this.shake.buzzYaw)),
    );
  }

  showInset(view: THREE.Frustum | null): void {
    this.insetView = view;
  }

  posePast(frame: Float64Array, cars: Float64Array, eye: THREE.Camera): void {
    if (!this.liveDraw) {
      this.liveDraw = this.car.drawn;
      this.liveShown = this.presentOnly().map((root) => root.visible);
    }
    this.ride?.useRises(null);
    this.car.pose(frame);
    this.car.showPastLamps(frame);
    this.car.setDraw(true, true, false, false, true);
    for (const root of this.presentOnly()) root.visible = false;
    this.field?.showPast(cars, eye, frame[frameIndex.time] ?? 0);
    this.commitPoses();
    this.field?.commitWheels(this.seen, eye);
  }

  posePresent(): void {
    if (!this.liveDraw || !this.liveFrame) return;
    this.car.pose(this.liveFrame);
    this.car.showLiveLamps();
    this.car.setDraw(...this.liveDraw);
    this.liveDraw = null;
    this.presentOnly().forEach((root, k) => {
      root.visible = this.liveShown[k] ?? true;
    });
    if (this.cars) this.field?.showPresent(this.cars, this.camera);
    this.commitPoses();
  }

  private presentOnly(): THREE.Object3D[] {
    return [this.racingLine.root, this.safetyCar.root, this.debris.root];
  }

  private commitPoses(): void {
    for (const object of this.moving)
      if (object.visible) object.updateMatrixWorld();
  }

  private stepFieldLamps(time: number): void {
    if (this.cars) this.field?.stepLamps(this.cars, time);
  }

  update(frame: Float64Array): void {
    this.liveFrame = frame;
    const time = frame[frameIndex.time] ?? 0;
    this.stepFieldLamps(time);
    if (this.cinematic) this.showPast(time);
    this.feelKerbs();
    this.car.update(frame);
    this.updateContact(frame);
    this.racingLine.update(
      (frame[frameIndex.distFromStart] ?? 0) * this.lapScale,
      Math.abs(frame[frameIndex.speed] ?? 0),
    );

    if (this.cinematic) this.applyCinematic(this.cinematic);
    else this.applyDriverView(frame);

    const [, , , , , , , , , , , , eyeX, eyeY, eyeZ] =
      this.camera.matrixWorld.elements;
    this.grid?.update(frame);
    const shown = (k: number) =>
      this.cinematic !== null || (frame[frameIndex.camera + k] ?? 0) !== 0;
    const onboard =
      this.eye
        .set(eyeX, eyeY, eyeZ)
        .distanceToSquared(
          this.carPosition.setFromMatrixPosition(this.car.root.matrix),
        ) <
      onboardReach * onboardReach;
    this.drawCar(shown(19), shown(20), onboard);
    this.streakGround(frame, time, onboard);
    this.atmosphere.shock = this.shockLevel(time);
    const lit = this.lights.lit(time - this.signalAt);
    setStartLights(this.cinematic ? 0 : lit);
    this.updateSky(time, eyeX, eyeY, eyeZ);
    this.eye.set(eyeX, eyeY, eyeZ);
    this.people?.update(
      this.camera,
      this.carPosition,
      this.cars,
      carStride,
      time,
    );
    this.trees?.update(
      this.eye,
      this.sunlight.direction,
      this.sunShine
        .copy(this.sunlight.sun.color)
        .multiplyScalar(this.sunlight.sun.intensity),
    );
    this.applyWeather(frame, onboard);
    this.debris.update(time);
  }

  private streakGround(
    frame: Float64Array,
    time: number,
    onboard: boolean,
  ): void {
    const { posMat } = frameIndex;
    this.nearbyBlur.update(
      this.camera.matrixWorld,
      Math.atan2(frame[posMat + 1] ?? 0, frame[posMat] ?? 1),
      time,
      this.cinematic === null && (onboard || onCarCamera(frame)),
    );
  }

  private updateSky(
    time: number,
    eyeX: number,
    eyeY: number,
    eyeZ: number,
  ): void {
    const sky = this.sky.update(time, time, eyeX, eyeY);
    const [focusX, focusY, focusZ] = this.cinematic?.target ?? [
      eyeX,
      eyeY,
      eyeZ,
    ];
    this.sunlight.update(sky, focusX, focusY, focusZ, this.car.mirrorEvery);
    this.atmosphere.sunDirection.copy(this.sunlight.direction);
    this.skyBox.update(this.sunlight.direction, eyeX, eyeY, this.scene);
  }

  commitMoves(): void {
    for (const object of this.moving)
      if (object.visible) object.updateMatrixWorld();
    this.sunlight.commit();
    if (this.warming) return;
    this.viewMatrix.multiplyMatrices(
      this.camera.projectionMatrix,
      this.camera.matrixWorldInverse,
    );
    this.viewFrustum.setFromProjectionMatrix(
      this.viewMatrix,
      this.camera.coordinateSystem,
      this.camera.reversedDepth,
    );
    this.mirrorViews = this.car.mirrorViews();
    this.culler.update(
      this.seen,
      this.sunlight.cascadeViews,
      this.forward,
      this.backward,
    );
    this.field?.commitWheels(this.seen, this.camera);
  }

  hideUnseenCrew(): void {
    this.fieldCrews?.hideUnseen(this.seen, this.sunlight, this.warming);
    if (!this.crew) return;
    const { root } = this.crew;
    if (!this.warming) {
      this.crewBounds.center.setFromMatrixPosition(root.matrix);
      root.visible =
        this.crewOut &&
        (this.seen.intersectsSphere(this.crewBounds) ||
          this.sunlight.intersectsSphere(this.crewBounds));
    }
    if (root.visible) this.crew.present();
  }

  async warmUp(
    renderer: THREE.WebGPURenderer,
    draw: () => void,
    mirrors: boolean,
  ): Promise<void> {
    this.warming = true;
    this.crew?.warm();
    this.fieldCrews?.warm();
    if (mirrors) this.addDebrisCars();
    await uploadEverything(
      renderer,
      this.scene,
      () => {
        draw();
        this.sunlight.freeze();
        if (mirrors) this.warmMirrors(renderer);
      },
      !mirrors,
      () => {
        this.skyBox.renewEnvironment();
      },
    );
    this.warming = false;
    this.fieldCrews?.rest();
    await settleView(renderer, draw);
    releaseCpuCopies(this.road, this.culler.retained());
    releaseUploadedImages(renderer, this.scene);
  }

  get racingLineData(): RacingLineData {
    return this.racingLine.data;
  }

  warmRest(renderer: THREE.WebGPURenderer, draw: () => void): Promise<void> {
    this.addDebrisCars();
    return uploadShown(renderer, draw, this.redrawShadows, () =>
      showLater(this.scene),
    );
  }

  rehearse(
    renderer: THREE.WebGPURenderer,
    draw: () => void,
    show: () => () => void,
  ): Promise<void> {
    return rehearseShown(renderer, draw, this.redrawShadows, show);
  }

  private readonly redrawShadows = () => {
    this.sunlight.redraw();
  };

  updateTyres(frame: Float64Array, tyres: TyreInfo): void {
    this.smoke.update(frame, tyres, this.car.wheelRadii());
    this.car.setCompound(tyres.compound);
    this.car.setTyreCondition(tyres.wheels);
    this.damageLog.recordTyres(frame[frameIndex.time] ?? 0, tyres.wheels);
  }

  private rememberParts(): Restore {
    const { car, crew, field, fieldCrews, sky, skyBox, people, trees } = this;
    const { racingLine, ride, parked, gate, safetyCar, gravel, spray } = this;
    const { cameraFeel } = this;
    const { smoke, rain, farRain, debris, damageLog, rumble, pitFeed } = this;
    const { marks, marbles, kerbDust, tyreStones, sunlight, culler } = this;
    const cars = { car, field, ride, smoke, debris, damageLog, rumble };
    const crews = { crew, fieldCrews, parked, gate, safetyCar, pitFeed };
    const ground = { marks, marbles, kerbDust, tyreStones, gravel, racingLine };
    const air = {
      sky,
      skyBox,
      rain,
      farRain,
      spray,
      people,
      trees,
      sunlight,
      culler,
    };
    const parts = { ...cars, ...crews, ...ground, ...air, cameraFeel };
    return rememberFields(this, parts);
  }

  remember(): Restore {
    const { shake, lastFeel, cinematic, damageState, playerParts } = this;
    const { shockPeak, shockAt, pastShown, weather, overcast } = this;
    const { bodyWater, weatherTime, iris, irisTurn, cars, pits } = this;
    const { signalAt, liveShown, liveDraw, crewOut, insetView } = this;
    const { atmosphere, rearMirror, sprayShare } = this;
    const felt = { shake, lastFeel, shockPeak, shockAt, pastShown };
    const sky = { weather, overcast, bodyWater, weatherTime, iris, irisTurn };
    const shown = { cinematic, liveShown, liveDraw, crewOut, insetView };
    const known = { damageState, playerParts, cars, pits, signalAt };
    const look = { atmosphere, rearMirror, sprayShare };
    const values = { ...felt, ...sky, ...shown, ...known, ...look };
    const restore = rememberFields(this, values);
    const parts = this.rememberParts();
    return () => {
      this.switchCrew(-1);
      restore();
      parts();
      this.irisClock = 0;
      this.camera.matrixWorld.identity();
      this.camera.matrixWorldInverse.identity();
      this.setLens(openingLens.fov, openingLens.near, openingLens.far);
    };
  }

  async startAgain(
    engine: Engine,
    lights: StartLights,
    renderer: THREE.WebGPURenderer,
    draw: () => void,
  ): Promise<void> {
    this.useEngine(engine);
    this.lights = lights;
    this.setWeather(engine.weather());
    this.update(engine.update(performance.now() / 1000));
    this.warming = true;
    this.sunlight.drawUnshaded(draw);
    this.drawOpeningMirrors(renderer);
    this.crew?.warm();
    this.fieldCrews?.warm();
    this.warming = false;
    this.fieldCrews?.rest();
    await settleView(renderer, draw);
  }

  private drawOpeningMirrors(renderer: THREE.WebGPURenderer): void {
    const hide = showWhole(this.scene);
    if (this.crew) this.crew.root.visible = false;
    for (const root of this.fieldCrews?.roots ?? []) root.visible = false;
    this.commitPoses();
    try {
      this.warmMirrors(renderer);
    } finally {
      hide();
    }
  }

  private useEngine(engine: Engine): void {
    this.useGround(
      (x, y) => engine.groundHeight(x, y),
      (x, y) => engine.barriers(x, y),
    );
    this.kerbRises = () => engine.carsKerb(engine.carCount);
    engine.barriers(0, 0);
  }

  resize(width: number, height: number, pixelRatio = 1): void {
    this.field?.resize(height * pixelRatio);
    this.camera.aspect = width / height;
    this.fitShadows();
  }
}
