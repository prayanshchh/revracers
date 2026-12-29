import {
  hillAsphaltMaterial,
  hillConcreteMaterial,
  hillHorizon,
} from "./hill-materials.ts";
import horizonUrl from "../../../../content/tracks/hill-country/source/region-aerial.jpg?url";
import concreteUrl from "../../../../content/tracks/hill-country/textures/source/rough_concrete_base_color.jpg?url";
import asphaltNormalUrl from "../../../../content/tracks/hill-country/textures/source/asphalt_track_normal.jpg?url";
import { finishCircuit } from "./circuit-materials.ts";
import * as THREE from "three/webgpu";
import type { Station } from "./training-layout.ts";
import { dressVenue, type Frames } from "./venue-dressing.ts";
import { wearBuildings } from "./landmark-wear.ts";
import type { EntryTrack } from "./entry-road-site.ts";
import { drawEntryRoad } from "./hill-entry-road.ts";
import { loadLandmarks, placeLandmarks } from "./venue-landmarks.ts";
import { groundNoise } from "./ground-noise.ts";
import {
  type FlatPart,
  type GroundUse,
  groundUse,
  trafficOf,
  type UseDistances,
  useDistances,
} from "./ground-use.ts";
import {
  groundGrain,
  type LawnLook,
  photoGrain,
  untrodden,
  wornLawn,
} from "./ground-wear.ts";
import {
  BasicShadowFilter,
  Fn,
  If,
  dot,
  exp,
  float,
  fwidth,
  hash,
  materialEmissive,
  materialNormal,
  materialRoughness,
  mix,
  mx_noise_float,
  cameraWorldMatrix,
  normalMap,
  normalView,
  normalViewGeometry,
  positionViewDirection,
  positionWorld,
  renderGroup,
  screenCoordinate,
  smoothstep,
  step,
  materialColor,
  output,
  texture,
  uniform,
  uniformArray,
  uv,
  vec2,
  vec3,
  vec4,
  PCFShadowFilter,
} from "three/tsl";
import { CSMShadowNode } from "three/examples/jsm/csm/CSMShadowNode.js";
import { gltfLoader } from "./gltf-loader.ts";
import { MatteLighting, SkyLitMaterial } from "./sky-ambient.ts";
import type { SkyState } from "./sky.ts";
import apronAUrl from "../../../../content/tracks/hill-country/textures/baked/apron_a.png?url";
import apronBUrl from "../../../../content/tracks/hill-country/textures/baked/apron_b.png?url";
import apronCUrl from "../../../../content/tracks/hill-country/textures/baked/apron_c.png?url";
import runoff from "../../../../content/tracks/hill-country/source/runoff.json";
import pavementUrl from "../../../../content/tracks/pavement.png?url";
import { paintedFinish, roadWear, pavementSamples } from "./pavement.ts";
import { pitConcrete } from "./pit-concrete.ts";
import streaksUrl from "../../../../content/tracks/hill-country/textures/baked/asphalt_streaks.png?url";
import terrainUrl from "../../../../content/tracks/hill-country/textures/baked/terrain_albedo.jpg?url";
import grainUrl from "../../../../content/tracks/hill-country/textures/source/asphalt_track_base_color.jpg?url";
import gravelUrl from "../../../../content/tracks/hill-country/textures/baked/gravel_base_color.jpg?url";
import gravelHeightUrl from "../../../../content/tracks/hill-country/textures/source/gravel_floor_height.jpg?url";
import turfUrl from "../../../../content/tracks/hill-country/textures/baked/turf_base_color.jpg?url";
import { frustumContains, type ShadowView } from "./world-culler.ts";
import {
  asphaltDetail,
  gravelBed,
  type GravelMaps,
  lushGrass,
  mownAlong,
  meadow,
  screenBump,
  turfMean,
  type Turf,
  turf,
} from "./track-surface.ts";
import { type KerbPaint, shadeKerb } from "./kerb-paint.ts";
import {
  asphaltGrain,
  asphaltMean,
  grazing,
  wornLine,
  wornRoad,
} from "./road-look.ts";
import { laidStreaks } from "./road-grain.ts";
import type { RoadHistory } from "./road-history-map.ts";
import { releaseOnceUploaded } from "./preload.ts";
import { prime, primed } from "./prime.ts";
import {
  type BankedTrack,
  drapeMarks,
  edgeLineGeometry,
  reliefKerbs,
} from "./kerb-relief.ts";
import { cloudShade } from "./scenery-look.ts";
import { glaze } from "./venue-facade.ts";
import {
  dressEdge,
  edgeRelief,
  edgeNoise,
  edgeRoughness,
  fieldEdge,
  metricEdge,
  type EdgeBands,
  type EdgeLook,
} from "./ground-edge.ts";
import type { Restore } from "./session-state.ts";

export const groundFiles = [
  apronAUrl,
  apronBUrl,
  apronCUrl,
  streaksUrl,
  pavementUrl,
  terrainUrl,
  grainUrl,
  horizonUrl,
  concreteUrl,
  asphaltNormalUrl,
  gravelUrl,
  gravelHeightUrl,
  turfUrl,
];

const asphaltDark = 0.165;
const asphaltLight = 0.22;
const asphaltTint = vec3(1.0, 0.967, 0.875);
const streakStrength = 0.11;
const laidTone = 0.065;
const streakAcross = 1 / 7;
const streakAlong = 1 / 24;
const apronShade = 0.5;
const grassMean = 0.315;
const grassDetail = 0.75;
const growingFrom = 0.3;
const growingFull = 0.42;
const terrainGain = 0.62;
const apronReach = 60;
const grassTile = 3;
const detailAnisotropy = 4;
const maskEdge = 0.012;
const terrainEdge = 0.2;
const terrainWander = 0.45;
const terrainLawn = 1.6;
const calmBias = 3;
const edgeReach = 0.16;
const fieldSpan = 2.4;
const hillEdge: EdgeLook = {
  soil: vec3(0.118, 0.092, 0.06),
  grit: vec3(0.3, 0.262, 0.2),
  soilShare: 0.72,
  gritShare: 0.34,
  seamShade: 0.38,
};
const paintGrain = 0.24;
const hillLawn: LawnLook = {
  soil: vec3(0.31, 0.215, 0.112),
  straw: vec3(0.27, 0.205, 0.092),
  clover: vec3(0.72, 1.12, 0.4),
  sheen: 0.15,
  litter: 0.2,
  bare: 0.85,
};
const shelteredGrass = vec3(0.17, 0.135, 0.065);
const groundAfterStands = /(?:terrain|road kerb|road grass)$/;
interface RunoffPaint {
  red: THREE.Node<"vec3">;
  teal: THREE.Node<"vec3">;
  blue: THREE.Node<"vec3">;
  white: THREE.Node<"vec3">;
  burgundy: THREE.Node<"vec3">;
  navy: THREE.Node<"vec3">;
  sky: THREE.Node<"vec3">;
  concrete: THREE.Node<"vec3">;
  runoff: THREE.Node<"vec3">;
}
const trainingPaint: RunoffPaint = {
  red: vec3(0.47, 0.085, 0.09),
  teal: vec3(0.047, 0.296, 0.114),
  blue: vec3(0.035, 0.06, 0.26),
  white: vec3(0.63, 0.62, 0.59),
  burgundy: vec3(0.16, 0.035, 0.1),
  navy: vec3(0.06, 0.056, 0.125),
  sky: vec3(0.11, 0.33, 0.52),
  concrete: vec3(0.3, 0.295, 0.275),
  runoff: vec3(0.14, 0.135, 0.13),
};
const hillPaint: RunoffPaint = {
  red: vec3(0.54, 0.014, 0.021),
  teal: vec3(0.035, 0.28, 0.085),
  blue: vec3(0.05, 0.08, 0.24),
  white: vec3(0.8, 0.82, 0.8),
  burgundy: vec3(0.2, 0.04, 0.08),
  navy: vec3(0.016, 0.035, 0.125),
  sky: vec3(0.11, 0.33, 0.52),
  concrete: vec3(0.181, 0.178, 0.17),
  runoff: vec3(0.15, 0.145, 0.14),
};
const hillKerb: KerbPaint = {
  red: [0.65, 0.021, 0.023],
  white: [0.8, 0.84, 0.82],
  edge: [0.06, 0.28, 0.6],
  edgeWidth: 0.17,
  soil: [0.3, 0.235, 0.15],
  rubber: 1.6,
  trueSize: true,
};
const hillAsphalt = vec3(0.625, 0.68, 0.735);
const designStep = 16;
const hillDrySpecular = 0.4;

const hillGravel = vec3(0.78, 0.725, 0.63);
const pavedChroma = 0.12;
const pavedTile = 3;
const pavedMean = 0.26;
const pavedPhoto = 0.45;
const pavedGrain = 0.45;
const hillGround = new WeakSet<THREE.Material>();
const panelFrom = 0.5;
const panelTo = 0.56;
const paintRoughness = 0.62;
const paintGloss = 0.2;
const asphaltGloss = 0.5;
const grassRoughness = 0.95;
const startLampRows = 2;
const startLampRed = vec3(5.4, 0.039, 0.013);
const rubberWidth = 1.3;
const lineHalfWidth = 1.0;
const lineBlend = 1.2;
const trackAcross = 1.1;
const trackAlong = 0.024;
const trackWidth = 0.18;
const trackReach = 2.6;
const trackFloor = 0.3;
const trackDrying = 0.084;
const laneDrying = 0.5;
const wetFrom = 0.015;
const wetFull = 0.56;
const wetDarkening = 0.56;
const wetRoughness = 0.61;
const puddleScale = 0.112;
const puddleFrom = 0.6;
const puddleGrowth = 0.354;
const puddleShore = 0.105;
const puddleRipple = 0.15;
const puddleDarkening = 0.19;
const puddleRoughness = 0.245;
const paintGlint = 0.025;
const filmFrom = 0.23;
const filmFull = 0.94;
const filmRoughness = 0.4;
const filmFlattening = 0.46;
const pondBias = 0.047;
const pondReach = 0.82;
const pondMottle = 0.34;
const pondScale = 0.6;
const dampShare = 0.42;
const fresnelBase = 0.04;
const mirrorWet = 0.56;
const mirrorPuddle = 0.92;
const horizonFrom = 0.04;
const horizonTo = 0.24;
const surroundShade = 0.35;
const drySpecular = 0.12;
const mirrorPaint = 0.212;
const mirrorLevels = 2048;
const mirrorRow = 4099;
const kerbWetDarkening = 0.235;
const kerbMaterial = "track road kerb";
const edgeLines = "edge_lines";
const tyreMarks = "track track marks";
const grassWetDarkening = 0.1;
const gravelWetDarkening = 0.38;
const sealedWetDarkening = 0.42;
const rubberDarkening = 0.345;
const rubberSmoothing = 0.3;
const shadowMapSize = 2048;
const shadowDistance = 4000;
const shadowSoftness = 1.5;
const floodShadow = 0.45;
const cascadeEnds = [24, 90, 340, 1600];
const cascadePeriods = [1, 2, 4, 8];
const nearCascades = 2;
const cascadeTurns = [0, 1, 2, 5];
const busyMirrorTurns = [0, 1, 3, 5];
const cascadePixels = [4096, 4096, 2048, 2048];
const casterMargin = 6;
export const shadowOnlyLayer = 1;
export const alphaTestedOrder = 1;
const shadowMask = (1 << 0) | (1 << shadowOnlyLayer);
const firstCascadeLayer = 2;
const casterFreeMask = 1 << 31;
export const cascadeLayers = cascadeEnds.map(
  (_, cascade) => firstCascadeLayer + cascade,
);
const fineCasters =
  /fence|rail|armco_post|banner_steel|stand_seats|stand_aisles|scaffold|paddock_people|crew|tyres/;
const fineCascades = 2;

export function casterCascades(mesh: THREE.Mesh): number {
  return fineCasters.test(mesh.name) ? fineCascades : cascadeEnds.length;
}
const bodyContact = { x: 0.07, hx: 2.3, hy: 0.72, reach: 0.75, strength: 0.62 };
const tyreContacts = [
  [1.49, -0.74, 0.08, 0.14],
  [1.49, 0.74, 0.08, 0.14],
  [-2.01, -0.74, 0.09, 0.19],
  [-2.01, 0.74, 0.09, 0.19],
] as const;
const tyreCount = 4;
const tyreShadowSoftness = 0.03;
const tyreReach = 0.3;
const tyreStrength = 0.45;
const contactLine = 0.05;
const contactLineStrength = 0.88;
const contactRange = 6;
const tyreHubMargin = 0.5;
const groundMaterials =
  /(asphalt|road paint|road kerb|road grass|pit strip|pit red|pit yellow)$/;
const skyReflecting =
  /(road asphalt|pit asphalt|apron asphalt|road paint|road kerb|pit strip|pit red|pit yellow|track marks|glass|paddock panels)$/;
const blendedMaterials = new Set([tyreMarks]);
const alphaCutoffs: Record<string, number> = {
  "track debris fence": 0.5,
  "track pit decals": 0.35,
  "track words road paint": 0.5,
};
const shadowCasters =
  /^(wall|fence_steel|stand_seats|stand_concrete|roofs|rooftops|columns|tower_plates|tower_core|veil|gantry|light_panel|paddock|billboard|prop)/;
const depthOffsets: Record<string, number> = {
  "track road paint": -1,
  "track lane road paint": -1,
  "track road kerb": -1,
  "track exit road kerb": -1,
  "track pit decals": -2,
  "track words road paint": -2,
  [tyreMarks]: -1.5,
  "track road grass": 1,
  "track pit asphalt": 0.5,
  "track apron asphalt": 0.25,
  "track lane asphalt": -0.25,
  "track slab asphalt": -0.5,
  "track gore road paint": -1,
  "track band road paint": -1,
  "track drain road paint": -1,
  "track field road paint": -0.75,
  "track pit strip": -1,
  "track pit red": -1,
  "track pit yellow": -1,
  "track terrain": 2,
};

function sharpen(map: THREE.Texture | null, anisotropy: number): void {
  if (!map || map.anisotropy === anisotropy) return;
  map.anisotropy = anisotropy;
  if (map.image) map.needsUpdate = true;
}

const contactCentre = uniform(new THREE.Vector2()).setGroup(renderGroup);
const contactForward = uniform(new THREE.Vector2(1, 0)).setGroup(renderGroup);

export function setCarContact(x: number, y: number, fx: number, fy: number) {
  contactCentre.value.set(x, y);
  contactForward.value.set(fx, fy);
}

const contactShade = Fn(() => {
  const offset = positionWorld.xy.sub(contactCentre);
  const result = float(1).toVar();
  If(offset.dot(offset).lessThan(contactRange * contactRange), () => {
    const along = offset.dot(contactForward);
    const across = offset.y
      .mul(contactForward.x)
      .sub(offset.x.mul(contactForward.y));
    const box = (x: number, y: number, hx: number, hy: number) => {
      const dx = along.sub(x).abs().sub(hx).max(0);
      const dy = across.sub(y).abs().sub(hy).max(0);
      return dx.mul(dx).add(dy.mul(dy)).sqrt();
    };
    const fade = (distance: ReturnType<typeof box>, reach: number) =>
      float(1).sub(smoothstep(0, reach, distance));
    let shade = float(1).sub(
      fade(
        box(bodyContact.x, 0, bodyContact.hx, bodyContact.hy),
        bodyContact.reach,
      ).mul(bodyContact.strength),
    );
    for (const [x, y, hx, hy] of tyreContacts) {
      const patch = box(x, y, hx, hy);
      shade = shade
        .mul(float(1).sub(fade(patch, tyreReach).mul(tyreStrength)))
        .mul(float(1).sub(fade(patch, contactLine).mul(contactLineStrength)));
    }
    result.assign(shade);
  });
  return result;
});

const sunDirection = uniform(new THREE.Vector3(0, 0, 1)).setGroup(renderGroup);
const tyresPresent = uniform(0).setGroup(renderGroup);
const tyres = Array.from({ length: tyreCount }, () => ({
  centre: uniform(new THREE.Vector3()).setGroup(renderGroup),
  axis: uniform(new THREE.Vector3(0, 1, 0)).setGroup(renderGroup),
  size: uniform(new THREE.Vector2()).setGroup(renderGroup),
}));
const tyreHub = uniform(new THREE.Vector3()).setGroup(renderGroup);
const tyreHubReach = uniform(0).setGroup(renderGroup);
const hubPoint = new THREE.Vector3();

export interface TyreShadow {
  centre: THREE.Vector3;
  axis: THREE.Vector3;
  radius: number;
  halfWidth: number;
}

export function setTyreShadows(present: boolean, wheels: TyreShadow[]): void {
  tyresPresent.value = present ? 1 : 0;
  hubPoint.set(0, 0, 0);
  wheels.forEach((wheel, i) => {
    tyres[i]?.centre.value.copy(wheel.centre);
    tyres[i]?.axis.value.copy(wheel.axis);
    tyres[i]?.size.value.set(wheel.radius, wheel.halfWidth);
    hubPoint.add(wheel.centre);
  });
  hubPoint.divideScalar(wheels.length);
  tyreHub.value.copy(hubPoint);
  let reach = 0;
  wheels.forEach((wheel) => {
    reach = Math.max(
      reach,
      wheel.centre.distanceTo(hubPoint) +
        Math.hypot(wheel.radius, wheel.halfWidth),
    );
  });
  tyreHubReach.value = reach * reach + tyreHubMargin;
}

const tyreSunlight = Fn(() => {
  const fromHub = positionWorld.sub(tyreHub);
  const towardSun = fromHub.dot(sunDirection);
  const result = float(1).toVar();
  If(
    fromHub.dot(fromHub).sub(towardSun.mul(towardSun)).lessThan(tyreHubReach),
    () => {
      const open = tyres.map((tyre) => {
        const radius = tyre.size.x;
        const halfWidth = tyre.size.y;
        const offset = positionWorld.sub(tyre.centre);
        const across = offset.dot(tyre.axis);
        const sunAcross = sunDirection.dot(tyre.axis);
        const radial = offset.sub(tyre.axis.mul(across));
        const sunRadial = sunDirection.sub(tyre.axis.mul(sunAcross));
        const a = sunRadial.dot(sunRadial).max(1e-4);
        const b = radial.dot(sunRadial);
        const c = radial.dot(radial).sub(radius.mul(radius));
        const root = b.mul(b).sub(a.mul(c)).max(0).sqrt();
        const safeAcross = sunAcross
          .abs()
          .max(1e-4)
          .mul(step(0, sunAcross).mul(2).sub(1));
        const enter = halfWidth.negate().sub(across).div(safeAcross);
        const leave = halfWidth.sub(across).div(safeAcross);
        const from = b.negate().sub(root).div(a).max(enter.min(leave)).max(0);
        const to = b.negate().add(root).div(a).min(enter.max(leave));
        const blocked = smoothstep(0, tyreShadowSoftness, to.sub(from));
        return float(1).sub(blocked.mul(tyresPresent));
      });
      result.assign(open.reduce((all, one) => all.mul(one)));
    },
  );
  return result;
});

const withTyreSunlight = ((shadow: ReturnType<typeof tyreSunlight>) =>
  shadow.mul(tyreSunlight())) as unknown as () => THREE.Node;

const wetLine = uniform(0).setGroup(renderGroup);
const wetOff = uniform(0).setGroup(renderGroup);
const sealedShare = new WeakMap<THREE.Material, THREE.Node<"float">>();
const gravelShare = new WeakMap<THREE.Material, THREE.Node<"float">>();
const pondMottles = new WeakMap<THREE.Material, THREE.Node<"float">>();

export function setWetness(line: number, off: number): void {
  wetLine.value = line;
  wetOff.value = off;
}

export type SkyRadiance = (direction: THREE.Node<"vec3">) => THREE.Node<"vec3">;

function emissiveOf(material: THREE.MeshStandardNodeMaterial) {
  return (material.emissiveNode ?? materialEmissive) as THREE.Node<"vec3">;
}

function wetOf(water: THREE.Node<"float">) {
  return smoothstep(wetFrom, wetFull, water);
}

const trackWet = wetLine.max(wetOff).greaterThan(wetFrom);

function whenWet(wet: () => THREE.Node<"vec4">): THREE.Node<"vec4"> {
  return Fn(() => {
    const result = vec4(0).toVar();
    If(trackWet, () => {
      result.assign(wet());
    });
    return result;
  })();
}

function lineWater() {
  const offset = uv(1).x.abs();
  const share = float(lineHalfWidth + lineBlend)
    .sub(offset)
    .div(lineBlend)
    .clamp(0, 1);
  return mix(wetOff, wetLine, share);
}

function tyreTracks() {
  const lateral = uv(1).x;
  const field = mx_noise_float(
    vec2(lateral.mul(trackAcross), uv().y.mul(trackAlong)),
  );
  const soft = fwidth(field).add(trackWidth);
  const line = smoothstep(soft, 0, field.abs()).mul(
    soft.reciprocal().mul(trackWidth),
  );
  const reach = exp(lateral.div(trackReach).pow(2).negate());
  const strip = lateral.abs().sub(0.82).add(field.mul(0.32)).abs();
  const lanes = smoothstep(0.54, 0.065, strip);
  return line
    .mul(mix(float(trackFloor), float(1), reach))
    .mul(trackDrying)
    .max(lanes.mul(field.mul(0.5).add(0.85)).mul(laneDrying))
    .min(1);
}

function trackedWater() {
  return lineWater().mul(float(1).sub(tyreTracks()));
}

function puddles(water: THREE.Node<"float">, road: boolean) {
  const result = float(0).toVar();
  const xy = positionWorld.xy;
  const terrain = mx_noise_float(xy.mul(0.039).add(18.41)).toVar();
  const hollows = mx_noise_float(
    xy.mul(puddleScale).add(terrain.mul(0.83)),
  ).toVar();
  const edge = mx_noise_float(xy.mul(0.83).add(2.17));
  const fine = mx_noise_float(xy.mul(4.89));
  const fill = water.sub(puddleFrom).mul(puddleGrowth).toVar();
  const shoulder = road
    ? smoothstep(2.6, 6.7, uv(1).x.abs()).mul(0.112).toVar()
    : float(0);
  const level = hollows
    .mul(0.376)
    .add(terrain.mul(0.16))
    .add(edge.mul(0.109))
    .add(fine.mul(0.031))
    .add(fill)
    .add(shoulder);
  const most = hollows
    .mul(0.376)
    .add(terrain.mul(0.16))
    .add(fill)
    .add(shoulder)
    .add(puddleRipple);
  If(most.greaterThan(puddleShore), () => {
    result.assign(
      smoothstep(puddleShore, 0.37, level).mul(smoothstep(0.29, 0.86, water)),
    );
  });
  return result;
}

function filmFresnel() {
  const facing = dot(normalViewGeometry, positionViewDirection)
    .abs()
    .oneMinus();
  return float(fresnelBase).add(float(1 - fresnelBase).mul(facing.pow(5)));
}

function mirrorShare(
  material: THREE.MeshStandardNodeMaterial,
  share: THREE.Node<"float">,
): void {
  const pixel = screenCoordinate.xy.floor();
  const grain = hash(pixel.x.add(pixel.y.mul(mirrorRow)));
  const level = share
    .mul(filmFresnel())
    .clamp(0, 0.98)
    .mul(mirrorLevels)
    .add(grain)
    .floor();
  material.outputNode = vec4(output.rgb, float(1).sub(level.div(mirrorLevels)));
}

class HorizonEnvironment extends THREE.EnvironmentNode {
  constructor(
    envNode: THREE.Node | null,
    private readonly shade: THREE.Node<"float">,
  ) {
    super(envNode);
  }

  override setup(builder: THREE.NodeBuilder): undefined {
    const context = builder.context as { radiance: THREE.Node<"vec3"> };
    const radiance = context.radiance;
    const own = vec3(0).toVar();
    context.radiance = own;
    super.setup(builder);
    context.radiance = radiance;
    radiance.addAssign(own.mul(this.shade));
    return undefined;
  }
}

class GroundMaterial extends THREE.MeshPhysicalNodeMaterial {
  horizon: THREE.Node<"float"> | null = null;
  gloss: THREE.Node<"float"> | null = null;

  override setupLightingModel(): THREE.PhysicalLightingModel {
    return this.gloss
      ? new MatteLighting(this.gloss)
      : super.setupLightingModel();
  }

  override setupEnvironment(
    builder: THREE.NodeBuilder,
  ): THREE.EnvironmentNode | null {
    const base = super.setupEnvironment(builder);
    if (!base || !this.horizon) return base;
    return new HorizonEnvironment(base.envNode, this.horizon);
  }
}

function shadeHorizon(
  material: THREE.MeshStandardNodeMaterial,
  wet: THREE.Node<"float">,
): void {
  if (!(material instanceof GroundMaterial)) return;
  const up = positionViewDirection
    .negate()
    .reflect(normalView)
    .transformDirection(cameraWorldMatrix).z;
  const open = smoothstep(horizonFrom, horizonTo, up);
  material.horizon = mix(
    float(1),
    mix(float(surroundShade), float(1), open),
    wet,
  );
  material.specularIntensityNode = mix(
    float(hillGround.has(material) ? hillDrySpecular : drySpecular),
    float(0.51),
    wet,
  );
  if (hillGround.has(material))
    material.gloss = mix(float(asphaltGloss), float(0.65), wet);
}

function skyGlint(sky: SkyRadiance | null, strength: THREE.Node<"float">) {
  if (!sky) return vec3(0);
  return Fn(() => {
    const result = vec3(0).toVar();
    const fresnel = filmFresnel().toVar();
    const mirrored = positionViewDirection
      .negate()
      .reflect(normalViewGeometry)
      .transformDirection(cameraWorldMatrix)
      .toVar();
    const amount = strength.toVar();
    If(trackWet, () => {
      result.assign(sky(mirrored).mul(fresnel).mul(amount));
    });
    return result;
  })();
}

function wetAsphalt(
  material: THREE.MeshStandardNodeMaterial,
  water: () => THREE.Node<"float">,
  sky: SkyRadiance | null,
  pooled: boolean,
  drainage = false,
): void {
  const known = pondMottles.get(material);
  const state = whenWet(() => {
    const level = drainage ? water().mul(uv(3).y) : water();
    return vec4(
      wetOf(level),
      pooled ? puddles(level, water === trackedWater) : float(0),
      smoothstep(filmFrom, filmFull, level),
      known ? float(0) : mx_noise_float(positionWorld.xy.mul(pondScale)),
    );
  });
  const wet = state.x;
  const pool = state.y;
  const mottle = known ?? state.w;
  const standing = state.z
    .mul(pondReach)
    .add(mottle.mul(pondMottle))
    .sub(pondBias)
    .clamp(0, 1)
    .mul(wet);
  const shade = mix(float(1), float(1 - wetDarkening), wet).mul(
    mix(float(1), float(1 - puddleDarkening), pool),
  );
  material.colorNode = (material.colorNode ?? materialColor).mul(shade);
  const rough = material.roughnessNode ?? materialRoughness;
  material.roughnessNode = mix(
    mix(
      mix(rough as ReturnType<typeof float>, float(wetRoughness), wet),
      float(filmRoughness),
      standing,
    ),
    float(puddleRoughness),
    pool,
  );
  if (material.normalMap || material.normalNode)
    material.normalNode = mix(
      (material.normalNode ?? materialNormal) as THREE.Node<"vec3">,
      normalView,
      standing.mul(filmFlattening).max(pool.mul(0.72)),
    ).normalize();
  if (sky)
    mirrorShare(
      material,
      mix(
        wet.mul(mirrorWet).mul(mix(float(dampShare), float(1), standing)),
        float(mirrorPuddle),
        pool,
      ),
    );
  shadeHorizon(material, wet);
}

function wetPaint(
  material: THREE.MeshStandardNodeMaterial,
  sky: SkyRadiance | null,
): void {
  const wet = wetOf(wetOff);
  material.colorNode = (material.colorNode ?? materialColor).mul(
    mix(float(1), float(1 - kerbWetDarkening), wet),
  );
  const rough = material.roughnessNode ?? materialRoughness;
  material.roughnessNode = mix(
    rough as ReturnType<typeof float>,
    float(wetRoughness),
    wet,
  );
  material.emissiveNode = emissiveOf(material).add(
    skyGlint(sky, wet.mul(paintGlint)),
  );
  if (sky) {
    const gloss = whenWet(() => vec4(puddles(wetOff, false), 0, 0, 0)).x;
    mirrorShare(
      material,
      wet
        .mul(mirrorPaint)
        .mul(smoothstep(0.08, 0.81, wetOff))
        .mul(mix(float(0.86), float(1.53), gloss)),
    );
  }
  shadeHorizon(material, wet);
}

export function wetRunoff(
  material: THREE.MeshStandardNodeMaterial,
  sky: SkyRadiance | null,
  sealed = sealedShare.get(material),
  gravel = gravelShare.get(material),
  looseDarkening = grassWetDarkening,
): void {
  const wet = wetOf(wetOff);
  const loose = gravel
    ? mix(float(looseDarkening), float(gravelWetDarkening), gravel)
    : float(looseDarkening);
  const darkening = sealed
    ? mix(loose, float(sealedWetDarkening), sealed)
    : loose;
  material.colorNode = (material.colorNode ?? materialColor).mul(
    float(1).sub(darkening.mul(wet)),
  );
  if (!sealed) return;
  const soaked = wet.mul(sealed);
  const rough = material.roughnessNode ?? materialRoughness;
  material.roughnessNode = mix(
    rough as ReturnType<typeof float>,
    float(filmRoughness),
    soaked,
  );
  if (sky) {
    const pooling = whenWet(() => vec4(puddles(wetOff, false), 0, 0, 0)).x;
    mirrorShare(
      material,
      soaked
        .mul(smoothstep(0.08, 0.81, wetOff))
        .mul(mix(float(mirrorPaint), float(mirrorPuddle), pooling)),
    );
  }
}

function applyWetness(
  material: THREE.MeshStandardNodeMaterial,
  source: THREE.MeshStandardMaterial,
  sky: SkyRadiance | null,
  drainage = false,
): void {
  const name = source.name;
  if (name.endsWith("road asphalt"))
    wetAsphalt(material, trackedWater, sky, true, drainage);
  else if (name.endsWith("asphalt"))
    wetAsphalt(material, () => wetOff, sky, !name.includes("pit"));
  else if (
    /(road paint|road kerb|pit strip|pit red|pit yellow|pit decals)$/.test(name)
  )
    wetPaint(material, sky);
  else if (/(road grass|terrain)$/.test(name)) wetRunoff(material, sky);
}

export interface BakedGround {
  apronA: THREE.Texture;
  apronB: THREE.Texture;
  streaks: THREE.Texture;
  pavement: THREE.Texture;
  terrain: THREE.Texture;
  grain: THREE.Texture;
  natural?: NaturalGround;
  street?: boolean;
  roadDrainage?: boolean;
  use?: GroundUse;
  history?: RoadHistory | null;
}

interface NaturalGround {
  horizon: THREE.Texture;
  concrete: THREE.Texture;
  asphaltNormal: THREE.Texture;
  gravel: GravelMaps;
  turf: THREE.Texture;
  designs: THREE.Texture;
}

const designPalette = uniformArray(
  runoff.palette.map((entry) => new THREE.Vector3(...entry.albedo)),
  "vec3",
);

function designColour(code: THREE.Node<"float">): THREE.Node<"vec3"> {
  const slot = (code as Share)
    .mul(255 / designStep)
    .floor()
    .clamp(0, runoff.palette.length - 1)
    .toInt();
  return designPalette.element(slot) as unknown as THREE.Node<"vec3">;
}

interface Ground {
  colour: THREE.Node<"vec3">;
  cover: THREE.Node<"float">;
  roughness: THREE.Node<"float">;
  relief: THREE.Node<"float"> | null;
}

function rubber() {
  const line = uv(1);
  return exp(line.x.div(rubberWidth).pow(2).negate()).mul(line.y);
}

function shadeRoad(
  material: THREE.MeshStandardNodeMaterial,
  source: THREE.MeshStandardMaterial,
  baked: BakedGround,
): void {
  if (!source.map) return;
  const { history } = baked;
  const sample = pavementSamples(uv());
  const grain = asphaltGrain(sample(source.map));
  const stone = source.normalMap
    ? (normalMap(
        sample(source.normalMap),
        vec2(0.39),
      ) as unknown as THREE.Node<"vec3">)
    : normalView;
  const bumped = (relief: THREE.Node<"float">) =>
    screenBump(relief, 1).add(stone.sub(normalView)).normalize();
  if (history) {
    hillGround.add(material);
    const worn = wornRoad(history, grain, baked.pavement);
    material.colorNode = worn.colour;
    material.roughnessNode = worn.roughness;
    material.normalNode = bumped(worn.relief);
    pondMottles.set(material, worn.mottle);
    return;
  }
  const tone = mix(
    float(asphaltDark),
    float(asphaltLight),
    smoothstep(0.08, 0.42, texture(baked.apronB, uv(2)).b),
  );
  const streak = pavementSamples(
    vec2(uv().x.mul(streakAcross), uv().y.mul(streakAlong)),
  )(baked.streaks).r;
  const band = rubber();
  const detail = asphaltDetail(true);
  const wear = roadWear(baked.pavement);
  const laid = laidStreaks(uv().x.mul(2), uv().y.mul(2));
  material.normalNode = bumped(wear.relief);
  pondMottles.set(material, detail.mottle);
  material.colorNode = grain
    .mul(tone)
    .mul(detail.tone)
    .mul(wear.tone)
    .mul(laid.mul(laidTone).add(1))
    .mul(asphaltTint)
    .mul(float(1).add(streak.sub(0.5).mul(streakStrength)))
    .mul(float(1).sub(band.mul(rubberDarkening)));
  if (source.roughnessMap)
    material.roughnessNode = sample(source.roughnessMap)
      .g.sub(0.74)
      .mul(0.41)
      .add(0.74)
      .mul(float(1).sub(band.mul(rubberSmoothing)))
      .mul(detail.roughness)
      .mul(wear.roughness)
      .clamp(0, 1);
}

function shadeLines(
  material: THREE.MeshStandardNodeMaterial,
  source: THREE.MeshStandardMaterial,
  baked: BakedGround | null,
): void {
  if (!baked?.history) return;
  material.userData["worn"] = true;
  const { r, g, b } = source.color;
  const print = source.map ? texture(source.map, uv()) : null;
  if (print && (source.transparent || source.alphaTest > 0))
    material.opacityNode = print.a.mul(source.opacity);
  const worn = wornLine(
    baked.history,
    (print?.rgb ?? vec3(1)).mul(vec3(r, g, b)),
    baked.pavement,
  );
  material.colorNode = worn.colour;
  material.roughnessNode = worn.roughness;
}

function shadeSkids(
  material: THREE.MeshStandardNodeMaterial,
  source: THREE.MeshStandardMaterial,
  baked: BakedGround | null,
): void {
  if (!baked || !source.map) return;
  material.userData["worn"] = true;
  const at = uv();
  const print = texture(source.map, at);
  const drawnPulse = at.x
    .mul(12 * Math.PI)
    .add(at.y.mul(3).floor())
    .sin()
    .mul(0.25)
    .add(0.75);
  const ground = positionWorld.xy;
  const pressure = mx_noise_float(ground.mul(0.19)).mul(0.24).add(0.74);
  const stone = texture(baked.pavement, ground.mul(0.64)).r.sub(0.5);
  material.colorNode = print.rgb;
  material.opacityNode = print.a
    .div(drawnPulse)
    .mul(pressure)
    .mul(stone.mul(0.7).add(1))
    .clamp(0, 1);
}

function shadePaved(
  material: THREE.MeshStandardNodeMaterial,
  source: THREE.MeshStandardMaterial,
  baked: BakedGround | null,
): void {
  if (!source.map) return;
  const shade = source.name.includes("apron") ? apronShade : 1;
  const sample = pavementSamples(uv());
  material.colorNode = asphaltGrain(sample(source.map))
    .mul(float(asphaltLight * shade))
    .mul(asphaltTint)
    .mul(baked?.natural ? hillAsphalt.mul(grazing()) : vec3(1));
  if (baked) {
    const surface = pavementSamples(positionWorld.xy.mul(0.29))(baked.pavement);
    const age = surface.g.sub(0.5).mul(0.26).sub(surface.b.mul(0.18));
    material.colorNode = material.colorNode.mul(age.add(1));
    material.normalNode = screenBump(surface.r.mul(0.033), 1);
  }
  if (baked && (source.name === "track pit asphalt" || baked.street)) {
    const detail = asphaltDetail(false);
    const joint = mx_noise_float(vec2(uv().x.mul(7), uv().y.mul(0.16)))
      .mul(0.105)
      .add(0.965);
    material.colorNode = material.colorNode.mul(detail.tone).mul(joint);
  }
  if (source.roughnessMap)
    material.roughnessNode = sample(source.roughnessMap).g;
}

function grassDetailFrom(source: THREE.MeshStandardMaterial) {
  const detail = texture(source.map as THREE.Texture, uv())
    .rgb.dot(vec3(1 / 3))
    .div(grassMean);
  return mix(float(1), detail, grassDetail);
}

function plainGrass(
  source: THREE.MeshStandardMaterial,
  baked: BakedGround,
  lateral: THREE.Node<"float">,
): Ground {
  const colour = lushGrass(
    texture(baked.terrain, uv(2)).rgb.mul(terrainGain),
    float(1),
  )
    .mul(grassDetailFrom(source))
    .mul(mownAlong(lateral));
  return {
    colour,
    cover: float(0),
    roughness: float(grassRoughness),
    relief: null,
  };
}

function grassAndGravel(
  natural: NaturalGround,
  baked: BakedGround,
  field: THREE.Node<"float">,
  lateral: THREE.Node<"float">,
  hardness: THREE.Node<"float">,
): Ground {
  const along = uv().y.mul(grassTile);
  const gravel = gravelBed(natural.gravel, field, lateral, along, hillGravel);
  const lawn = usedGrass(
    turf(natural.turf, texture(baked.terrain, uv(2)).rgb.mul(terrainGain)),
    {
      ...untrodden,
      road: float(0.5).sub(hardness).mul(fieldSpan),
    },
    photoGrain(natural.turf, turfMean),
  );
  return {
    colour: mix(
      lawn.colour.mul(mownAlong(lateral)),
      gravel.colour,
      gravel.cover,
    ),
    cover: gravel.cover,
    roughness: gravel.roughness,
    relief: mix(lawn.relief, gravel.relief, gravel.cover),
  };
}

function crisp(mask: THREE.Node) {
  const field = mask as ReturnType<typeof float>;
  const edge = fwidth(field).max(maskEdge);
  return smoothstep(float(0.5).sub(edge), float(0.5).add(edge), field);
}

type Share = ReturnType<typeof float>;

function paired(first: THREE.Node, second: THREE.Node) {
  return smoothstep(panelFrom, panelTo, (first as Share).min(second as Share));
}

interface Rim {
  colour: (colour: THREE.Node<"vec3">) => THREE.Node<"vec3">;
  roughness: (roughness: THREE.Node<"float">) => THREE.Node<"float">;
  relief: (relief: THREE.Node<"float">) => THREE.Node<"float">;
}

const plainRim: Rim = {
  colour: (colour) => colour,
  roughness: (roughness) => roughness,
  relief: (relief) => relief,
};

function wornRim(bands: EdgeBands, turfed: THREE.Node<"float">): Rim {
  const worn = {
    ...bands,
    soil: bands.soil.mul(turfed),
    seam: bands.seam.mul(turfed),
  };
  return {
    colour: (colour) => dressEdge(colour, worn, hillEdge),
    roughness: (roughness) => edgeRoughness(roughness, worn),
    relief: (relief) => relief.add(edgeRelief(worn)),
  };
}

interface ApronMasks {
  hardness: THREE.Node<"float">;
  a: THREE.Node<"vec4">;
  b: THREE.Node<"vec4">;
  c: THREE.Node<"vec4"> | null;
  worn: (turfed: THREE.Node<"float">) => Rim;
  cut: (mask: THREE.Node) => THREE.Node<"float">;
}

function apronMasks(baked: BakedGround): ApronMasks {
  const b = texture(baked.apronB, uv(1));
  if (!baked.natural)
    return {
      a: texture(baked.apronA, uv(1)),
      b,
      c: null,
      hardness: float(0),
      worn: () => plainRim,
      cut: crisp,
    };
  const a = texture(baked.apronA, uv(1));
  const c = texture(baked.natural.designs, uv(1));
  const hardness = b.r
    .max(b.g)
    .max(a.r)
    .max(a.g)
    .max(a.b)
    .max(a.a)
    .max(c.r)
    .max(c.b);
  const { bands, cut } = fieldEdge(hardness, fieldSpan, edgeReach, crisp);
  return {
    a,
    b,
    c,
    hardness,
    worn: (turfed) => wornRim(bands, turfed),
    cut,
  };
}

function shadeApron(
  material: THREE.MeshStandardNodeMaterial,
  source: THREE.MeshStandardMaterial,
  baked: BakedGround,
): void {
  if (!baked.natural && !source.map) return;
  const { a, b, c, hardness, worn, cut } = apronMasks(baked);
  const concrete = cut(b.r);
  const paved = cut(b.g);
  const teal = cut(a.g);
  const blue = cut(a.b);
  const red = cut(a.r);
  const white = cut(a.a);
  const lateral = uv(1).x.mul(2).sub(1).mul(apronReach);
  const ground = baked.natural
    ? grassAndGravel(baked.natural, baked, b.a, lateral, hardness)
    : plainGrass(source, baked, lateral);
  const hard = mix(
    float(1),
    texture(baked.grain, uv())
      .rgb.dot(vec3(1 / 3))
      .div(asphaltMean),
    paintGrain,
  );
  const paint = baked.natural ? hillPaint : trainingPaint;
  let color = mix(ground.colour, paint.concrete.mul(hard), concrete);
  color = mix(color, paint.runoff.mul(hard), paved);
  color = mix(color, paint.teal.mul(hard), teal);
  color = mix(color, paint.blue.mul(hard), blue);
  color = mix(color, paint.navy.mul(hard), cut(a.g.min(a.b)));
  color = mix(color, paint.red.mul(hard), red);
  color = mix(color, paint.burgundy.mul(hard), paired(a.r, a.b));
  color = mix(color, paint.white.mul(hard), white);
  color = mix(color, paint.sky.mul(hard), paired(a.b, a.a));
  let designed: THREE.Node<"float"> = float(0);
  if (c) {
    const first = cut(c.r);
    const second = cut(c.b);
    color = mix(color, designColour(c.g).mul(hard), first);
    color = mix(color, designColour(c.a).mul(hard), second);
    designed = first.max(second);
  }
  const finish = paintedFinish(baked.pavement);
  const sealed = concrete
    .max(paved)
    .max(teal)
    .max(blue)
    .max(red)
    .max(white)
    .max(designed);
  const surfaced = mix(color, finish.paint(color), sealed);
  const rim = worn(ground.cover.oneMinus());
  material.colorNode = rim.colour(surfaced);
  const loose = ground.cover.mul(sealed.oneMinus());
  sealedShare.set(material, sealed);
  gravelShare.set(material, loose);
  const roughness = mix(
    mix(float(grassRoughness), ground.roughness, loose),
    float(paintRoughness),
    sealed,
  );
  material.roughnessNode = rim.roughness(roughness);
  if (material instanceof SkyLitMaterial)
    material.gloss = mix(float(1), float(paintGloss), sealed);
  if (ground.relief)
    material.normalNode = mix(
      screenBump(ground.relief, 1),
      screenBump(rim.relief(finish.relief), 1),
      sealed,
    ).normalize();
}

function usedGrass(
  grass: Turf,
  use: UseDistances,
  sample?: Parameters<typeof groundGrain>[0],
): Turf {
  return wornLawn(grass, use, hillLawn, groundGrain(sample));
}

function openTo(bands: EdgeBands, open: THREE.Node<"float">): EdgeBands {
  return {
    ...bands,
    cover: bands.cover.mul(open),
    soil: bands.soil.mul(open),
    grit: bands.grit.mul(open),
    seam: bands.seam.mul(open),
  };
}

function shadeTerrain(
  material: THREE.MeshStandardNodeMaterial,
  source: THREE.MeshStandardMaterial,
  baked: BakedGround,
): void {
  if (!baked.natural && !source.map) return;
  const photo = texture(baked.terrain, uv(1)).rgb.mul(terrainGain);
  material.roughnessNode = float(grassRoughness);
  if (!baked.natural) {
    material.colorNode = lushGrass(photo, float(0)).mul(
      grassDetailFrom(source),
    );
    return;
  }
  const growing = smoothstep(
    float(growingFrom),
    float(growingFull),
    photo.g.sub(photo.b).div(photo.g.max(1e-4)),
  );
  const calm = texture(baked.terrain, uv(1))
    .bias(float(calmBias))
    .rgb.mul(terrainGain);
  const brightest = calm.r.max(calm.g).max(calm.b).max(1e-4);
  const greyness = smoothstep(
    float(pavedChroma * 0.5),
    float(pavedChroma),
    brightest.sub(calm.r.min(calm.g).min(calm.b)).div(brightest),
  ).oneMinus();
  const bare = smoothstep(
    float(growingFrom),
    float(growingFull),
    calm.g.sub(calm.b).div(calm.g.max(1e-4)),
  ).oneMinus();
  const use = baked.use ? useDistances(baked.use) : untrodden;
  const sheltered = smoothstep(
    2.4,
    0.8,
    use.stand.add(groundNoise(positionWorld.xy.div(5.3)).r.mul(1.6)),
  );
  const field = usedGrass(
    meadow(
      baked.natural.turf,
      mix(photo, shelteredGrass, sheltered.mul(greyness)),
    ),
    use,
  );
  const noise = edgeNoise();
  const footprint = fwidth(positionWorld.xy).length().max(1e-4);
  const slope = fwidth(bare).div(footprint).max(0.04);
  const tufts = groundNoise(positionWorld.xy.div(5.3));
  const wander = noise.patch
    .mul(terrainWander)
    .add(tufts.r.sub(0.5).mul(1.5))
    .add(tufts.a.sub(0.5).mul(0.8))
    .add(noise.wobble.mul(terrainWander * 0.3));
  const beyond = bare.sub(0.5).div(slope).add(wander);
  const slab = openTo(
    metricEdge(beyond, terrainEdge, noise),
    sheltered.oneMinus(),
  );
  const grey = smoothstep(0.25, 0.75, greyness.add(noise.patch.mul(0.2))).mul(
    slab.cover,
  );
  const grain = texture(baked.grain, positionWorld.xy.div(pavedTile))
    .rgb.dot(vec3(1 / 3))
    .div(asphaltMean);
  const level = dot(photo, vec3(0.2126, 0.7152, 0.0722))
    .div(pavedMean)
    .clamp(0.6, 1.4);
  const grained = mix(float(1), grain, pavedGrain);
  const concrete = hillPaint.concrete.mul(mix(float(1), level, pavedPhoto));
  const lawn = growing
    .max(smoothstep(-terrainLawn, -0.3, beyond))
    .max(sheltered);
  const verge = growing.mul(smoothstep(0.3, terrainLawn, beyond));
  const paved = mix(
    mix(photo, concrete, grey).mul(grained),
    field.colour,
    verge,
  );
  material.colorNode = dressEdge(
    mix(mix(photo, field.colour, lawn), paved, slab.cover),
    slab,
    hillEdge,
  );
  material.normalNode = screenBump(
    field.relief.mul(mix(lawn, verge, slab.cover)).add(edgeRelief(slab)),
    1,
  );
}

function shadeAsphaltSurface(
  material: THREE.MeshStandardNodeMaterial,
  source: THREE.MeshStandardMaterial,
  baked: BakedGround | null,
): void {
  if (baked && source.name.includes("road")) shadeRoad(material, source, baked);
  else if (baked?.natural && source.name === "track apron asphalt") {
    const slabs = pitConcrete(baked.natural.concrete);
    material.colorNode = slabs.colour;
    material.roughnessNode = slabs.roughness;
    material.normalNode = screenBump(slabs.relief, 1);
  } else shadePaved(material, source, baked);
}

const shadersBySuffix: {
  suffix: string;
  shade: (
    material: THREE.MeshStandardNodeMaterial,
    source: THREE.MeshStandardMaterial,
    baked: BakedGround | null,
  ) => void;
}[] = [
  { suffix: "asphalt", shade: shadeAsphaltSurface },
  { suffix: "road paint", shade: shadeLines },
  { suffix: "track marks", shade: shadeSkids },
  {
    suffix: "road kerb",
    shade: (material, source, baked) => {
      if (baked)
        shadeKerb(
          material,
          baked.grain,
          baked.pavement,
          (source.userData["kerb"] as KerbPaint | undefined) ??
            (baked.natural
              ? { ...hillKerb, ...(baked.use && { use: baked.use }) }
              : null),
        );
    },
  },
  {
    suffix: "road grass",
    shade: (material, source, baked) => {
      if (baked) shadeApron(material, source, baked);
    },
  },
  {
    suffix: "terrain",
    shade: (material, source, baked) => {
      if (baked) shadeTerrain(material, source, baked);
    },
  },
  {
    suffix: "horizon",
    shade: (material) => {
      material.roughnessNode = float(1);
    },
  },
  { suffix: "paddock panels", shade: glaze },
];

function applyShading(
  material: THREE.MeshStandardNodeMaterial,
  source: THREE.MeshStandardMaterial,
  baked: BakedGround | null,
  sky: SkyRadiance | null,
): void {
  shadersBySuffix
    .find(({ suffix }) => source.name.endsWith(suffix))
    ?.shade(material, source, baked);
  if (baked) applyWetness(material, source, sky, baked.roadDrainage);
  if (groundMaterials.test(source.name)) {
    material.colorNode = (material.colorNode ?? materialColor).mul(
      contactShade(),
    );
    material.receivedShadowNode = withTyreSunlight;
  }
}

export function surface(
  source: THREE.MeshStandardMaterial,
  anisotropy: number,
  baked: BakedGround | null = null,
  sky: SkyRadiance | null = null,
): THREE.MeshStandardNodeMaterial {
  if (source.name === "track start lamps") return startLampMaterial();
  const offset = depthOffsets[source.name] ?? 0;
  const Material = skyReflecting.test(source.name)
    ? GroundMaterial
    : SkyLitMaterial;
  const material = new Material({
    name: source.name,
    map: source.map,
    normalMap: source.normalMap,
    roughnessMap: source.roughnessMap,
    roughness: source.roughness,
    metalness: source.metalness,
    color: source.color,
    emissive: source.emissive,
    emissiveMap: source.emissiveMap,
    emissiveIntensity: source.emissiveIntensity,
    side: THREE.DoubleSide,
    forceSinglePass: true,
    alphaTest: alphaCutoffs[source.name] ?? 0,
    alphaToCoverage:
      source.name.endsWith("fence") || source.name in alphaCutoffs,
    transparent: blendedMaterials.has(source.name),
    depthWrite: !blendedMaterials.has(source.name),
    polygonOffset: offset !== 0,
    polygonOffsetFactor: -offset,
    polygonOffsetUnits: -offset * 4,
  });
  for (const map of [source.map, source.normalMap, source.roughnessMap])
    sharpen(map, anisotropy);
  applyShading(material, source, baked, sky);
  return material;
}

function fitImage(map: THREE.Texture, limit: number): void {
  const image = map.image as { width: number; height: number };
  const scale = limit / Math.max(image.width, image.height);
  if (scale >= 1) return;
  const canvas = new OffscreenCanvas(
    Math.max(1, Math.floor(image.width * scale)),
    Math.max(1, Math.floor(image.height * scale)),
  );
  canvas
    .getContext("2d")
    ?.drawImage(
      map.image as CanvasImageSource,
      0,
      0,
      canvas.width,
      canvas.height,
    );
  map.image = canvas;
}

async function loadBaked(
  anisotropy: number,
  limit: number,
): Promise<BakedGround> {
  const loader = new THREE.TextureLoader();
  const load = async (url: string, colorSpace: string) => {
    const map = releaseOnceUploaded(await loader.loadAsync(url));
    fitImage(map, limit);
    map.flipY = false;
    map.colorSpace = colorSpace;
    map.wrapS = THREE.ClampToEdgeWrapping;
    map.wrapT = THREE.RepeatWrapping;
    map.anisotropy = anisotropy;
    return map;
  };
  const [
    apronA,
    apronB,
    designs,
    streaks,
    pavement,
    terrain,
    grain,
    horizon,
    concrete,
    asphaltNormal,
    gravel,
    gravelHeight,
    lawn,
  ] = await Promise.all([
    load(apronAUrl, THREE.NoColorSpace),
    load(apronBUrl, THREE.NoColorSpace),
    load(apronCUrl, THREE.NoColorSpace),
    load(streaksUrl, THREE.NoColorSpace),
    load(pavementUrl, THREE.NoColorSpace),
    load(terrainUrl, THREE.SRGBColorSpace),
    load(grainUrl, THREE.SRGBColorSpace),
    load(horizonUrl, THREE.SRGBColorSpace),
    load(concreteUrl, THREE.SRGBColorSpace),
    load(asphaltNormalUrl, THREE.NoColorSpace),
    load(gravelUrl, THREE.SRGBColorSpace),
    load(gravelHeightUrl, THREE.NoColorSpace),
    load(turfUrl, THREE.SRGBColorSpace),
  ]);
  for (const map of [
    streaks,
    pavement,
    grain,
    horizon,
    concrete,
    asphaltNormal,
    gravel,
    gravelHeight,
    lawn,
  ])
    map.wrapS = THREE.RepeatWrapping;
  for (const map of [streaks, gravelHeight]) map.format = THREE.RedFormat;
  for (const map of [gravel, gravelHeight, lawn])
    map.anisotropy = Math.min(anisotropy, detailAnisotropy);
  return {
    apronA,
    apronB,
    streaks,
    pavement,
    terrain,
    grain,
    natural: {
      horizon,
      concrete,
      asphaltNormal,
      gravel: { albedo: gravel, height: gravelHeight, streaks },
      turf: lawn,
      designs,
    },
  };
}

const groundKey = "ground";

function roadKey(url: string): string {
  return `road:${url}`;
}

function dropRoad(gltf: { scene: THREE.Object3D }): void {
  gltf.scene.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    (object.geometry as THREE.BufferGeometry).dispose();
    const material = object.material as THREE.MeshStandardMaterial;
    for (const map of [
      material.map,
      material.normalMap,
      material.roughnessMap,
      material.emissiveMap,
    ])
      releaseImage(map);
  });
}

function dropBaked(baked: BakedGround): void {
  const maps = [
    baked.apronA,
    baked.apronB,
    baked.streaks,
    baked.pavement,
    baked.terrain,
    baked.grain,
    baked.natural?.horizon,
    baked.natural?.concrete,
    baked.natural?.asphaltNormal,
    baked.natural?.designs,
    baked.natural?.gravel.albedo,
    baked.natural?.gravel.height,
    baked.natural?.turf,
  ];
  for (const map of maps) map?.dispose();
}

export function roadPrimes(url: string): string[] {
  return [roadKey(url), groundKey];
}

export function primeRoad(
  url: string,
  anisotropy: number,
  textureLimit: number,
): void {
  prime(roadKey(url), () => gltfLoader().loadAsync(url), dropRoad);
  prime(groundKey, () => loadBaked(anisotropy, textureLimit), dropBaked);
}

function hillMaps(
  source: THREE.MeshStandardMaterial,
  baked: BakedGround,
): void {
  const maps = baked.natural;
  if (!maps) return;
  if (hillAsphaltMaterial.test(source.name)) {
    source.map = baked.grain;
    source.normalMap = maps.asphaltNormal;
  }
  if (hillConcreteMaterial.test(source.name)) source.map = maps.concrete;
  if (source.name === hillHorizon) source.map = maps.horizon;
}

type Solid = THREE.Mesh<THREE.BufferGeometry, THREE.Material>;

function replaced(old: Solid, geometries: THREE.BufferGeometry[]): void {
  for (const geometry of geometries) {
    const piece = new THREE.Mesh(geometry, old.material);
    piece.name = old.name;
    piece.matrix.copy(old.matrix);
    piece.matrix.decompose(piece.position, piece.quaternion, piece.scale);
    old.parent?.add(piece);
  }
  old.removeFromParent();
  old.geometry.dispose();
}

function raiseKerbs(
  root: THREE.Object3D,
  list: Station[],
  track: BankedTrack,
): void {
  const solids: Solid[] = [];
  root.traverse((object) => {
    if (object instanceof THREE.Mesh) solids.push(object as Solid);
  });
  for (const solid of solids) {
    if (solid.material.name === kerbMaterial)
      replaced(solid, reliefKerbs(list, track));
    if (solid.name === edgeLines)
      replaced(solid, [edgeLineGeometry(list, track)]);
    if (solid.material.name === tyreMarks)
      drapeMarks(solid.geometry, list, track);
  }
}

function hillUse(scene: THREE.Object3D, frames: Frames): GroundUse {
  const parts: FlatPart[] = [];
  scene.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const { attributes, index } = object.geometry as THREE.BufferGeometry;
    const name = object.name.replaceAll("_", " ");
    if (index && attributes["position"])
      parts.push({
        name,
        position: attributes["position"].array,
        index: index.array,
      });
  });
  const { list, length } = frames;
  return groundUse(
    trafficOf(parts, list, [], {
      length,
      x: list.map(({ x, lx, line }) => x + lx * line),
      z: list.map(({ z, lz, line }) => z + lz * line),
    }),
  );
}

export async function loadRoad(
  url: string,
  anisotropy: number,
  textureLimit: number,
  skyLoad: Promise<SkyRadiance | null> | SkyRadiance | null,
  frames: Promise<Frames>,
  layout: Promise<BankedTrack & EntryTrack>,
  worn: Promise<RoadHistory | null> | null = null,
): Promise<THREE.Object3D> {
  const landmarks = loadLandmarks();
  const [gltf, maps, sky, line, track, history] = await Promise.all([
    primed(roadKey(url), () => gltfLoader().loadAsync(url)),
    primed(groundKey, () => loadBaked(anisotropy, textureLimit)),
    skyLoad,
    frames,
    layout,
    worn,
  ]);
  const baked = { ...maps, history };
  const surfaces = new Map<THREE.Material, THREE.Material>();
  drawEntryRoad(gltf.scene, line.list, track);
  raiseKerbs(gltf.scene, line.list, track);
  const later: THREE.Mesh[] = [];
  const paint = (object: THREE.Mesh, ground: BakedGround) => {
    const source = object.material as THREE.MeshStandardMaterial;
    hillMaps(source, ground);
    const made =
      surfaces.get(source) ?? surface(source, anisotropy, ground, sky);
    surfaces.set(source, made);
    object.material = made;
    object.receiveShadow = true;
    object.castShadow = shadowCasters.test(object.name);
    if (made.alphaTest > 0) object.renderOrder = alphaTestedOrder;
  };
  gltf.scene.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const mesh = object as THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
    if (groundAfterStands.test(mesh.material.name)) later.push(mesh);
    else paint(mesh, baked);
  });
  const dress = (source: THREE.MeshStandardMaterial) =>
    surface(source, anisotropy, baked, sky);
  dressVenue(gltf.scene, line, { dress, anisotropy });
  placeLandmarks(gltf.scene, await landmarks, dress, line);
  wearBuildings(gltf.scene);
  const used = { ...baked, use: hillUse(gltf.scene, line) };
  for (const mesh of later) paint(mesh, used);
  finishCircuit(gltf.scene, baked.pavement);
  return gltf.scene;
}

function releaseGeometry(mesh: THREE.Mesh, kept: Set<unknown>): void {
  if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
  if (mesh instanceof THREE.InstancedMesh) mesh.computeBoundingSphere();
  const attributes = [
    ...Object.values(mesh.geometry.attributes),
    mesh.geometry.index,
    mesh instanceof THREE.InstancedMesh ? mesh.instanceMatrix : null,
  ];
  for (const attribute of attributes)
    if (attribute instanceof THREE.BufferAttribute && !kept.has(attribute))
      attribute.array = attribute.array.slice(0, 0);
}

function releaseImage(map: THREE.Texture | null): void {
  const image: unknown = map?.source.data;
  if (!map || !(image instanceof ImageBitmap)) return;
  map.source.data = { width: image.width, height: image.height };
  image.close();
}

export function releaseCpuCopies(
  root: THREE.Object3D,
  kept: Set<unknown>,
): void {
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh) || object.parent instanceof THREE.LOD)
      return;
    releaseGeometry(object as THREE.Mesh, kept);
    const materials = [object.material as THREE.MeshStandardMaterial].flat();
    for (const material of materials) {
      releaseImage(material.map);
      releaseImage(material.normalMap);
      releaseImage(material.roughnessMap);
      releaseImage(material.emissiveMap);
    }
  });
}

const startLightsLit = uniform(0).setGroup(renderGroup);

export function setStartLights(lit: number): void {
  startLightsLit.value = lit;
}

function startLampMaterial(): THREE.MeshStandardNodeMaterial {
  const material = new THREE.MeshStandardNodeMaterial({
    roughness: 0.3,
    color: new THREE.Color(0.04, 0.01, 0.01),
    side: THREE.DoubleSide,
  });
  const lamp = uv();
  const on = step(lamp.x, startLightsLit).mul(
    step(startLampRows, float(1).sub(lamp.y)),
  );
  const lens = uv(1);
  const r = lens.length();
  const cell = lens.mul(6).fract().sub(0.5).length();
  const diode = float(1).sub(smoothstep(0.28, 0.43, cell));
  const visible = float(1).sub(smoothstep(0.018, 0.11, fwidth(r)));
  const glow = mix(float(0.65), diode.mul(0.86).add(0.14), visible);
  const disc = float(1).sub(smoothstep(0.91, 1, r));
  const glint = float(1).sub(
    smoothstep(0.05, 0.72, lens.sub(vec2(-0.24, 0.32)).length()),
  );
  material.colorNode = vec3(0.008, 0.009, 0.011).add(
    vec3(0.063, 0.009, 0.006).mul(glow).mul(disc),
  );
  material.emissiveNode = startLampRed
    .mul(on)
    .mul(glow)
    .add(glint.mul(0.047))
    .mul(disc);
  material.opacityNode = disc;
  material.alphaTest = 0.32;
  return material;
}

type ShadowFilter = (taps: object) => THREE.Node<"float">;
const [sharpShadow, softShadow] = [
  BasicShadowFilter,
  PCFShadowFilter,
] as unknown as [ShadowFilter, ShadowFilter];

const sunFilter: ShadowFilter = (taps) =>
  Fn((_: unknown, { material }: THREE.NodeBuilder) =>
    material instanceof SkyLitMaterial && material.small
      ? sharpShadow(taps)
      : softShadow(taps),
  )();

export class Sunlight {
  readonly sun = new THREE.DirectionalLight(0xffffff, 1);
  private readonly tint = uniform(new THREE.Color()).setGroup(renderGroup);
  readonly direction = new THREE.Vector3();
  private readonly cascades: CSMShadowNode;
  tick = 0;
  followed: number | null = null;
  private scale = 1;
  private readonly reach = new THREE.Sphere();

  constructor(
    scene: THREE.Scene,
    private readonly intensity: number,
    colour: THREE.Color,
    private readonly elevation: number,
  ) {
    this.sun.color.copy(colour);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(shadowMapSize, shadowMapSize);
    const camera = this.sun.shadow.camera;
    camera.near = 1;
    camera.far = shadowDistance;
    camera.layers.mask = shadowMask;
    this.sun.shadow.bias = -0.00004;
    this.sun.shadow.normalBias = 0.02;
    this.sun.shadow.radius = shadowSoftness;
    const cloneShadow = this.sun.shadow.clone.bind(this.sun.shadow);
    let cloned = 0;
    this.sun.shadow.clone = () => {
      const shadow = Object.assign(cloneShadow(), {
        discardColorBuffer: true,
        filterNode: sunFilter,
      });
      const cascade = cloned++;
      const pixels = cascadePixels[cascade] ?? shadowMapSize;
      shadow.mapSize.set(pixels, pixels);
      shadow.camera.layers.mask =
        shadowMask | (1 << (cascadeLayers[cascade] ?? firstCascadeLayer));
      return shadow;
    };
    this.cascades = new CSMShadowNode(this.sun, {
      cascades: cascadeEnds.length,
      maxFar: cascadeEnds[cascadeEnds.length - 1],
      mode: "custom",
      lightMargin: shadowDistance / 2,
      customSplitsCallback: (_count, _near, far, target) => {
        target.length = 0;
        for (const end of cascadeEnds) target.push(end / far);
      },
    });
    this.cascades.fade = true;
    this.sun.shadow.shadowNode = this.cascades;
    (this.sun as { colorNode?: THREE.Node }).colorNode =
      this.tint.mul(cloudShade());
    scene.add(this.sun, this.sun.target);
  }

  dim(scale: number): void {
    this.scale = scale;
  }

  floodlit(cover: THREE.Node<"float">): void {
    (this.sun as { colorNode?: THREE.Node }).colorNode = this.tint.mul(cover);
    this.sun.shadow.intensity = floodShadow;
  }

  refit(): void {
    if (this.cascades.camera) this.cascades.updateFrustums();
  }

  intersectsSphere(sphere: THREE.Sphere): boolean {
    this.reach.copy(sphere);
    this.reach.radius += casterMargin;
    const lights = this.cascades.lights;
    return (
      lights.length === 0 ||
      lights.some(({ shadow }) =>
        shadow ? shadow.getFrustum().intersectsSphere(this.reach) : true,
      )
    );
  }

  readonly cascadeViews: ShadowView[] = cascadeEnds.map((_, cascade) => ({
    needsUpdate: () => {
      const shadow = this.cascades.lights[cascade]?.shadow;
      return !shadow || shadow.autoUpdate || shadow.needsUpdate;
    },
    intersectsSphere: (sphere: THREE.Sphere): boolean => {
      const shadow = this.cascades.lights[cascade]?.shadow;
      if (!shadow) return true;
      this.reach.copy(sphere);
      this.reach.radius += casterMargin;
      return shadow.getFrustum().intersectsSphere(this.reach);
    },
    containsSphere: (sphere: THREE.Sphere): boolean => {
      const shadow = this.cascades.lights[cascade]?.shadow;
      if (!shadow) return true;
      this.reach.copy(sphere);
      this.reach.radius += casterMargin;
      return frustumContains(shadow.getFrustum(), this.reach);
    },
  }));

  commit(): void {
    this.sun.updateMatrixWorld();
    this.sun.target.updateMatrixWorld();
    for (const light of this.cascades.lights) {
      light.updateMatrixWorld();
      light.target.updateMatrixWorld();
    }
  }

  freeze(): void {
    for (const { shadow } of this.cascades.lights)
      if (shadow) shadow.autoUpdate = false;
  }

  redraw(): void {
    for (const { shadow } of this.cascades.lights)
      if (shadow) shadow.needsUpdate = true;
  }

  drawUnshaded(draw: () => void): void {
    const cameras = this.cascades.lights.flatMap(({ shadow }) =>
      shadow ? [shadow.camera] : [],
    );
    const masks = cameras.map(({ layers }) => layers.mask);
    for (const { layers } of cameras) layers.mask = casterFreeMask;
    this.redraw();
    draw();
    cameras.forEach(({ layers }, i) => {
      layers.mask = masks[i] ?? shadowMask;
    });
    this.freeze();
  }

  private follows(cascade: number): boolean {
    if (this.followed === null) return false;
    const from = cascadeEnds[cascade - 1] ?? 0;
    return cascade < nearCascades || from < this.followed;
  }

  private schedule(mirrorEvery: number): void {
    this.tick++;
    const turns = mirrorEvery > 2 ? cascadeTurns : busyMirrorTurns;
    this.cascades.lights.forEach(({ shadow }, index) => {
      if (!shadow) return;
      const period = cascadePeriods[index] ?? 1;
      shadow.autoUpdate =
        this.follows(index) || this.tick % period === turns[index];
    });
  }

  update(
    state: SkyState,
    eyeX: number,
    eyeY: number,
    eyeZ: number,
    mirrorEvery: number,
  ): void {
    const [sx, sy] = state.sunPosition;
    const azimuth = Math.atan2(sy - eyeY, sx - eyeX);
    const level = Math.cos(this.elevation);
    this.direction.set(
      level * Math.cos(azimuth),
      level * Math.sin(azimuth),
      Math.sin(this.elevation),
    );
    sunDirection.value.copy(this.direction);
    this.sun.target.position.set(eyeX, eyeY, eyeZ);
    this.sun.position
      .copy(this.direction)
      .multiplyScalar(shadowDistance)
      .add(this.sun.target.position);
    this.sun.intensity = this.intensity * this.scale;
    this.tint.value.copy(this.sun.color).multiplyScalar(this.sun.intensity);
    this.schedule(mirrorEvery);
  }

  remember(): Restore {
    const { tick, followed, scale } = this;
    return () => {
      Object.assign(this, { tick, followed, scale });
    };
  }
}
