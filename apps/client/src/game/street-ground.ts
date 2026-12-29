import type { GarageWall } from "./garage-stone.ts";
import { garageArt } from "./garage-art.ts";
import { finishCircuit } from "./circuit-materials.ts";
import { structureSources } from "./finish-structure.ts";
import * as THREE from "three/webgpu";
import {
  dot,
  float,
  fract,
  fwidth,
  mix,
  mx_noise_float,
  normalViewGeometry,
  positionViewDirection,
  sin,
  smoothstep,
  texture,
  uv,
  vec2,
  vec3,
} from "three/tsl";
import { smearedTexture } from "./nearby-blur.ts";
import { floodSheen } from "./pavement.ts";
import { streetUpgrades } from "./training-files.ts";
import wrapsUrl from "../../../../content/tracks/neon-boulevard/textures/wraps.webp?url";
import fenceUrl from "../../../../content/tracks/neon-boulevard/textures/fence.webp?url";
import screensUrl from "../../../../content/tracks/neon-boulevard/textures/screens.webp?url";
import { releaseOnceUploaded } from "./preload.ts";
import { type BakedGround, type SkyRadiance, surface } from "./road.ts";
import {
  bakedGround,
  loadMaps,
  type Maps,
  meshOf,
  sources,
} from "./training-ground.ts";
import { roadHistory } from "./road-history-map.ts";
import {
  stations,
  place,
  stationAt,
  wrap,
  type LinePath,
} from "./training-layout.ts";
import {
  type StreetPole,
  type StreetTrack,
  streetParts,
} from "./street-layout.ts";
import { buildCity, type CityData, cityGlow } from "./street-city.ts";
import { nightShow } from "./street-show.ts";
import { entranceMesh } from "./street-entrances.ts";
import { buildLandmarks } from "./street-landmarks.ts";
import {
  garageInteriorMaterial,
  garageMaterial,
  hallMaterial,
  lightStripMaterial,
  pitKitMaterial,
  pitSignMaterial,
} from "./street-materials.ts";
import { laneAsphalt, type SlabLook, slabs } from "./slab-material.ts";
import type { CrewSpot, GarageCar } from "./street-pit.ts";
import {
  type GroundUse,
  groundUse,
  trafficOf,
  useDistances,
} from "./ground-use.ts";
import { groundGrain, wornStreet } from "./ground-wear.ts";
import { keepMirrorMask } from "./mirror-mask.ts";

export const streetFiles = [wrapsUrl, fenceUrl, screensUrl];

const lampColour = new THREE.Color(0.93, 0.96, 1);
const lampPeak = 55;
const fenceColour = new THREE.Color(0.8, 0.82, 0.85);
const fenceDensity = 0.86;
const fenceSpill = 0.24;
const steelSpill = 0.22;
export const wrapGlow = 0.95;
const plainAt = 0.016;
const shaftRadius = 4.6;
const shaftStrength = 0.055;
const shaftTop = 0.2;
const shaftFade = 0.6;
const shaftSegments = 10;
const roofGlow = 0.2;
const roofSheet = 0.45;
const roofLap = 13;
const roadTile = 2;
const gutterSilt: [number, number, number] = [0.205, 0.19, 0.165];
const laneWear = new THREE.Color(0.36, 0.36, 0.35);
const slabLook = { tone: [2.05, 2.1, 2.2], wear: 0.22, box: 18.2 };
const laneTone = [0.66, 0.655, 0.67];
const grating = new THREE.Color(0.03, 0.031, 0.033);
const goreRed = new THREE.Color(0.5, 0.05, 0.045);

function image(url: string, colour: boolean, anisotropy: number) {
  const map = releaseOnceUploaded(new THREE.TextureLoader().load(url));
  map.flipY = false;
  map.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = anisotropy;
  return map;
}

export function streetSources(
  maps: Maps,
  anisotropy: number,
): Record<string, THREE.MeshStandardMaterial> {
  const wraps = image(wrapsUrl, true, anisotropy);
  wraps.wrapT = THREE.ClampToEdgeWrapping;
  const fence = image(fenceUrl, true, anisotropy);
  const make = (name: string, params: THREE.MeshStandardMaterialParameters) =>
    new THREE.MeshStandardMaterial({ name, roughness: 1, ...params });
  return {
    ...sources(maps),
    ...structureSources(),
    "track runoff asphalt": make("track runoff asphalt", {
      map: maps.asphalt,
      normalMap: maps.asphaltNormal,
      roughnessMap: maps.asphaltRoughness,
    }),
    "track lane asphalt": make("track lane asphalt", {
      map: maps.asphalt,
      normalMap: maps.asphaltNormal,
      roughnessMap: maps.asphaltRoughness,
    }),
    "track slab asphalt": make("track slab asphalt", {
      map: maps.asphalt,
      normalMap: maps.asphaltNormal,
      roughnessMap: maps.asphaltRoughness,
    }),
    "track gore road paint": make("track gore road paint", {
      map: maps.paint,
      normalMap: maps.paintNormal,
      roughnessMap: maps.paintRoughness,
      color: goreRed,
    }),
    "track drain road paint": make("track drain road paint", {
      map: maps.paint,
      normalMap: maps.paintNormal,
      roughnessMap: maps.paintRoughness,
      color: grating,
    }),
    "track barrier print": make("track barrier print", {
      map: wraps,
      roughness: 0.66,
    }),
    "track wall wraps": make("track wall wraps", {
      map: wraps,
      roughness: 0.55,
    }),
    "track aged wraps": make("track aged wraps", {
      map: wraps,
      roughness: 0.7,
    }),
    "track lane road paint": make("track lane road paint", {
      map: maps.paint,
      normalMap: maps.paintNormal,
      roughnessMap: maps.paintRoughness,
      color: laneWear,
    }),
    "track barrier soil": make("track barrier soil", {}),
    "track mesh fence": make("track mesh fence", {
      map: fence,
      color: fenceColour,
      roughness: 0.55,
      metalness: 0.2,
    }),
    "track fence steel": make("track fence steel", {
      color: new THREE.Color(0.6, 0.61, 0.62),
      roughness: 0.5,
      metalness: 0.1,
    }),
    "track stand concrete": make("track stand concrete", {
      color: new THREE.Color(0.5, 0.5, 0.52),
      roughness: 0.9,
    }),
    "track stand aisle": make("track stand aisle", {
      color: new THREE.Color(0.6, 0.61, 0.63),
      roughness: 0.8,
    }),
    "track stand skirt": make("track stand skirt", {
      color: new THREE.Color(0.045, 0.047, 0.055),
      roughness: 0.92,
    }),
    "track stand roof": make("track stand roof", {
      color: new THREE.Color(0.82, 0.83, 0.85),
      roughness: 0.5,
      metalness: 0.2,
    }),
    "track pole steel": make("track pole steel", {
      color: new THREE.Color(0.52, 0.53, 0.54),
      roughness: 0.5,
      metalness: 0.25,
    }),
  };
}

export type Decorate = (
  made: THREE.MeshStandardNodeMaterial,
  source: THREE.MeshStandardMaterial,
) => void;

function glowOf(source: THREE.MeshStandardMaterial, share: number) {
  return vec3(source.color.r, source.color.g, source.color.b).mul(
    cityGlow.mul(share),
  );
}

const steelGlow: Decorate = (made, source) => {
  made.emissiveNode = glowOf(source, steelSpill);
};

const printGlow =
  (share: number): Decorate =>
  (made, source) => {
    if (source.map)
      made.emissiveNode = texture(source.map, uv()).rgb.mul(
        cityGlow.mul(share),
      );
  };

function plainBefore(map: THREE.Texture) {
  const u = uv().x;
  return smearedTexture(map, vec2(u.max(u.negate().min(plainAt)), uv().y)).rgb;
}

export const wordPrint =
  (share: number): Decorate =>
  (made, source) => {
    if (!source.map) return;
    const ink = plainBefore(source.map);
    made.colorNode = ink;
    if (share) made.emissiveNode = ink.mul(cityGlow.mul(share));
  };

export const decorations: Record<string, Decorate> = {
  "track mesh fence": (made, source) => {
    if (!source.map) return;
    made.opacityNode = texture(source.map, uv()).a.mul(fenceDensity).min(1);
    made.emissiveNode = vec3(fenceColour.r, fenceColour.g, fenceColour.b).mul(
      cityGlow.mul(fenceSpill),
    );
  },
  "track stand roof": (made, source) => {
    const sheet = uv().x.div(roofSheet);
    const ribs = sin(sheet.mul(Math.PI * 2))
      .mul(0.5)
      .add(0.5);
    const seen = float(1).sub(smoothstep(0.12, 0.5, fwidth(sheet)));
    const lap = smoothstep(0.03, 0, fract(sheet.div(roofLap)).sub(0.5).abs());
    const shade = mix(float(1), ribs.mul(0.34).add(0.7), seen).mul(
      lap.mul(seen).mul(0.3).oneMinus(),
    );
    const tone = vec3(source.color.r, source.color.g, source.color.b);
    made.colorNode = tone.mul(shade);
    made.emissiveNode = glowOf(source, roofGlow).mul(shade);
  },
  "track barrier print": wordPrint(0.42),
  "track wall wraps": wordPrint(wrapGlow),
  "track aged wraps": printGlow(wrapGlow),
  "dune wall wraps": wordPrint(wrapGlow),
  "monza wall wraps": wordPrint(0),
  "track fence steel": steelGlow,
  "track pole steel": steelGlow,
};

function lightShafts(poles: StreetPole[]): THREE.InstancedMesh {
  const cone = new THREE.CylinderGeometry(
    shaftTop,
    1,
    1,
    shaftSegments,
    1,
    true,
  );
  cone.translate(0, -0.5, 0);
  const material = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
  });
  keepMirrorMask(material, true);
  material.fog = false;
  const down = float(1).sub(uv().y);
  const facing = dot(normalViewGeometry, positionViewDirection).abs();
  material.colorNode = vec3(lampColour.r, lampColour.g, lampColour.b).mul(
    smoothstep(1, 0, down)
      .mul(facing.mul(facing).mul(facing))
      .mul(cityGlow.mul(shaftStrength)),
  );
  const shafts = new THREE.InstancedMesh(cone, material, poles.length);
  const matrix = new THREE.Matrix4();
  const turn = new THREE.Quaternion();
  const below = new THREE.Vector3(0, -1, 0);
  poles.forEach((pole, i) => {
    const head = new THREE.Vector3().fromArray(pole.head);
    const axis = new THREE.Vector3().fromArray(pole.aim).sub(head);
    const reach = axis.length() * shaftFade;
    turn.setFromUnitVectors(below, axis.normalize());
    matrix.compose(
      head,
      turn,
      new THREE.Vector3(shaftRadius, reach, shaftRadius),
    );
    shafts.setMatrixAt(i, matrix);
  });
  shafts.computeBoundingSphere();
  shafts.castShadow = false;
  shafts.receiveShadow = false;
  shafts.renderOrder = 2;
  shafts.name = "lamp shafts";
  return shafts;
}

function lampMaterial(): THREE.MeshBasicNodeMaterial {
  const lamp = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
  lamp.colorNode = vec3(lampColour.r, lampColour.g, lampColour.b).mul(
    float(lampPeak).mul(cityGlow).add(0.05),
  );
  const cells = uv().mul(vec2(4, 12));
  const cut = smoothstep(0.49, 0.32, fract(cells).sub(0.5).length());
  const close = smoothstep(0.62, 0.1, fwidth(cells).length());
  lamp.colorNode = lamp.colorNode.mul(
    mix(float(1), cut.mul(1.48).add(0.23), close),
  );
  return lamp;
}

export function materialPicker(
  byName: Record<string, THREE.MeshStandardMaterial>,
  decorate: Decorate,
  look: {
    track: StreetTrack;
    anisotropy: number;
    baked: BakedGround;
    sky: SkyRadiance | null;
    special?: Record<string, THREE.Material>;
    garage?: GarageWall;
  },
): (name: string) => THREE.Material {
  const materials = new Map<string, THREE.Material>();
  const { boards, back } = garageArt(look.track);
  const special: Record<string, THREE.Material> = {
    "track pole lamps": lampMaterial(),
    "track stand lights": lightStripMaterial(),
    "track paddock lights": lightStripMaterial(),
    "track garage front": garageMaterial(boards, look.garage),
    "track garage interior": garageInteriorMaterial(back),
    "track pit kit": pitKitMaterial(),
    "track pit signs": pitSignMaterial(),
    "track paddock hall": hallMaterial(),
    ...look.special,
  };
  return (name) => {
    const custom = special[name] ?? materials.get(name);
    if (custom) return custom;
    const source = byName[name];
    if (!source) throw new Error(`circuit has no material ${name}`);
    const made = surface(source, look.anisotropy, look.baked, look.sky);
    decorate(made, source);
    if (name === "track lane asphalt")
      laneAsphalt(
        made,
        (source.userData["tone"] as number[] | undefined) ?? laneTone,
        look.baked.pavement,
      );
    if (name === "track slab asphalt")
      slabs(
        made,
        (source.userData["slabs"] as SlabLook | undefined) ?? slabLook,
      );
    materials.set(name, made);
    return made;
  };
}

function streetReflection() {
  const across = uv().x.mul(roadTile);
  const along = uv().y.mul(roadTile);
  const spill = (centre: number, reach: number, side: number) => {
    const near = smoothstep(reach, 0, along.sub(centre).abs());
    return near.mul(smoothstep(-5, 7, across.mul(side)));
  };
  const violet = spill(2122, 275, 1).add(spill(4094, 185, 1));
  const gold = spill(4595, 260, 1).add(spill(3442, 175, 1));
  const blue = spill(4605, 280, -1).add(spill(3933, 135, -1));
  const colour = vec3(0.108, 0.005, 0.08)
    .mul(violet)
    .add(vec3(0.11, 0.045, 0.008).mul(gold))
    .add(vec3(0.005, 0.04, 0.13).mul(blue));
  const gloss = mx_noise_float(vec2(across.mul(0.18), along.mul(0.064)))
    .mul(0.09)
    .add(0.9);
  return colour.mul(cityGlow).mul(gloss);
}

function stripAsphalt(
  made: THREE.MeshStandardNodeMaterial,
  pavement: THREE.Texture,
) {
  if (!made.colorNode) return;
  const coloured = streetReflection();
  const pools = mx_noise_float(uv().mul(vec2(0.22, 0.08)).add(2.27))
    .mul(0.065)
    .add(0.93);
  made.colorNode = (made.colorNode as THREE.Node<"vec3">)
    .mul(coloured.add(1))
    .mul(mix(float(1), pools, cityGlow));
  made.emissiveNode = coloured
    .mul(0.054)
    .add(vec3(0.009, 0.01, 0.012).mul(cityGlow))
    .mul(floodSheen(pavement));
}

function kerbsideWear(made: THREE.MeshStandardNodeMaterial, use: GroundUse) {
  if (!made.colorNode) return;
  const worn = wornStreet(
    made.colorNode as THREE.Node<"vec3">,
    useDistances(use),
    vec3(...gutterSilt),
    groundGrain(),
    { across: uv().x.mul(roadTile), along: uv().y.mul(roadTile) },
  );
  made.colorNode = worn.colour;
}

const boulevardMaterials: Decorate = (made, source) => {
  decorations[source.name]?.(made, source);

  if (source.name === "track mesh fence" && source.map) {
    made.opacityNode = texture(source.map, uv()).a.mul(0.72);
    made.emissiveNode = glowOf(source, 0.035);
    made.color.multiplyScalar(0.24);
  }
  if (source.name === "track wall concrete") made.color.multiplyScalar(0.5);
  if (
    source.name === "track fence steel" ||
    source.name === "track pole steel"
  ) {
    const fence = source.name === "track fence steel";
    made.color.multiplyScalar(fence ? 0.35 : 0.64);
    made.emissiveNode = glowOf(source, fence ? 0.035 : 0.12);
  }
};

export async function buildStreetCircuit(
  track: StreetTrack,
  line: LinePath | null,
  city: CityData,
  anisotropy: number,
  skyLoad: Promise<SkyRadiance | null>,
): Promise<THREE.Object3D> {
  const worn = roadHistory(track, stations(track, line), line, anisotropy);
  const maps = await loadMaps(anisotropy, streetUpgrades);
  const byName = streetSources(maps, anisotropy);
  const { parts, poles, crew, cars } = streetParts(
    track,
    line,
    city.bridges.map((b) => b.distance),
    city.venue,
    city.ground,
  );
  const use = groundUse(trafficOf(parts, stations(track, line), [], line));
  const kerb = byName["track road kerb"];
  if (kerb)
    kerb.userData["kerb"] = {
      red: [0.72, 0.022, 0.025],
      white: [0.82, 0.81, 0.77],
      line: [0.072, 0.071, 0.07],
      lineWidth: 0.13,
      lineRubber: 0.3,
      suit: [0.03, 0.03, 0.034],
      faint: [0.1, 0.095, 0.095],
      worn: 0.7,
      soil: [0.21, 0.195, 0.17],
      use,
    };
  const sky = await skyLoad;
  const history = await worn;
  const materialOf = materialPicker(
    byName,
    (made, source) => {
      boulevardMaterials(made, source);
      if (source.name === "track road asphalt")
        stripAsphalt(made, maps.pavement);
      if (source.name === "track runoff asphalt") kerbsideWear(made, use);
    },
    {
      track,
      anisotropy,
      baked: { ...bakedGround(maps), street: true, history },
      sky,
    },
  );
  const root = new THREE.Group();
  root.name = "street circuit";
  for (const part of parts)
    if (part.index.length > 0)
      root.add(meshOf(part, materialOf(part.material)));
  const screens = image(screensUrl, true, anisotropy);
  screens.wrapS = THREE.ClampToEdgeWrapping;
  screens.wrapT = THREE.ClampToEdgeWrapping;
  const show = nightShow();
  root.addEventListener("removed", () => {
    show.map.dispose();
  });
  root.add(
    buildCity(city, screens, show),
    entranceMesh(city.entrances),
    buildLandmarks(city.landmarks, show),
    lightShafts(poles),
  );
  const lane = track.pitLane;
  const samples = stations(track, null);
  const span = wrap(lane.garageEnd - lane.garageStart, track.length);
  for (
    let offset = lane.baySpacing / 2;
    offset < span;
    offset += lane.baySpacing
  ) {
    const at = stationAt(samples, track.length, lane.garageStart + offset);
    const head = place(at, 23.4, 6.1);
    poles.push({ head, arm: head, base: head, aim: place(at, 18, 0) });
  }
  root.userData["poles"] = poles;
  root.userData["crew"] = crew;
  root.userData["lap"] = track.length;
  finishCircuit(root, maps.pavement);
  root.userData["cars"] = cars;
  return root;
}

export function crewOf(root: THREE.Object3D): {
  spots: CrewSpot[];
  length: number;
} {
  return {
    spots: (root.userData["crew"] as CrewSpot[] | undefined) ?? [],
    length: (root.userData["lap"] as number | undefined) ?? 1,
  };
}

export function garageCarsOf(root: THREE.Object3D): GarageCar[] {
  return (root.userData["cars"] as GarageCar[] | undefined) ?? [];
}

export function polesOf(root: THREE.Object3D): StreetPole[] {
  return (root.userData["poles"] as StreetPole[] | undefined) ?? [];
}
