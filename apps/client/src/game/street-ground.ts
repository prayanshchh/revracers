import { garageArt } from "./garage-art.ts";
import { finishCircuit } from "./circuit-materials.ts";
import * as THREE from "three/webgpu";
import {
  dot,
  exp,
  float,
  floor,
  fract,
  fwidth,
  mix,
  mx_fractal_noise_float,
  mx_noise_float,
  normalViewGeometry,
  positionViewDirection,
  sin,
  smoothstep,
  step,
  texture,
  uv,
  vec2,
  vec3,
} from "three/tsl";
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
import type { CrewSpot, GarageCar } from "./street-pit.ts";

export const streetFiles = [wrapsUrl, fenceUrl, screensUrl];

const lampColour = new THREE.Color(0.93, 0.96, 1);
const lampPeak = 55;
const fenceColour = new THREE.Color(0.8, 0.82, 0.85);
const fenceDensity = 0.86;
const fenceSpill = 0.24;
const steelSpill = 0.22;
const wrapGlow = 0.95;
const shaftRadius = 4.6;
const shaftStrength = 0.055;
const shaftTop = 0.2;
const shaftFade = 0.6;
const shaftSegments = 10;
const roofGlow = 0.2;
const roofSheet = 0.45;
const roofLap = 13;
const roadTile = 2;
const grimeAcross = 2;
const grimeAlong = 0.04;
const grimeStrength = 0.046;
const laneWidth = 3.7;
const dripReach = 0.42;
const dripRun = 0.035;
const dripShade = 0.035;
const coverAcross = 4.6;
const coverAlong = 64;
const coverSpread = 0.7;
const coverShare = 0.45;
const coverRadius = 0.42;
const coverShade = 0.5;
const coverRim = 0.22;
const patchAcross = 0.165;
const patchAlong = 0.055;
const patchShade = 0.938;
const laneWear = new THREE.Color(0.36, 0.36, 0.35);
const roadTone = new THREE.Color(0.81, 0.8, 0.82);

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
    "track runoff asphalt": make("track runoff asphalt", {
      map: maps.asphalt,
      normalMap: maps.asphaltNormal,
      roughnessMap: maps.asphaltRoughness,
    }),
    "track barrier print": make("track barrier print", {
      map: wraps,
      roughness: 0.66,
    }),
    "track wall wraps": make("track wall wraps", {
      map: wraps,
      roughness: 0.55,
    }),
    "track lane road paint": make("track lane road paint", {
      map: maps.paint,
      normalMap: maps.paintNormal,
      roughnessMap: maps.paintRoughness,
      color: laneWear,
    }),
    "track mesh fence": make("track mesh fence", {
      map: fence,
      color: fenceColour,
      roughness: 0.55,
      metalness: 0.2,
    }),
    "track fence steel": make("track fence steel", {
      color: new THREE.Color(0.84, 0.85, 0.86),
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

export const decorations: Record<string, Decorate> = {
  "track mesh fence": (made, source) => {
    if (!source.map) return;
    made.opacityNode = texture(source.map, uv()).a.mul(fenceDensity).min(1);
    made.emissiveNode = vec3(fenceColour.r, fenceColour.g, fenceColour.b).mul(
      cityGlow.mul(fenceSpill),
    );
  },
  "track road asphalt": (made) => {
    if (made.colorNode)
      made.colorNode = made.colorNode
        .mul(streetGrime())
        .mul(vec3(roadTone.r, roadTone.g, roadTone.b));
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
  "track wall wraps": (made, source) => {
    if (source.map)
      made.emissiveNode = texture(source.map, uv()).rgb.mul(
        cityGlow.mul(wrapGlow),
      );
  },
  "track fence steel": steelGlow,
  "track pole steel": steelGlow,
};

function cellRoll(cell: THREE.Node<"vec2">, salt: number): THREE.Node<"float"> {
  return fract(sin(cell.dot(vec2(12.9898, 78.233)).add(salt)).mul(43758.5453));
}

function drips(
  across: THREE.Node<"float">,
  along: THREE.Node<"float">,
): THREE.Node<"float"> {
  const centre = fract(across.div(laneWidth)).sub(0.5).abs().mul(laneWidth);
  const pooled = mx_noise_float(vec2(across.mul(0.4), along.mul(dripRun)))
    .mul(0.5)
    .add(0.5);
  return exp(centre.div(dripReach).pow(2).negate()).mul(pooled);
}

function manholes(
  across: THREE.Node<"float">,
  along: THREE.Node<"float">,
): THREE.Node<"float"> {
  const size = vec2(coverAcross, coverAlong);
  const at = vec2(across, along).div(size);
  const cell = floor(at);
  const centre = vec2(cellRoll(cell, 1.7), cellRoll(cell, 5.3))
    .sub(0.5)
    .mul(coverSpread);
  const reach = fract(at).sub(0.5).sub(centre).mul(size).length();
  const present = step(cellRoll(cell, 9.1), coverShare);
  const lid = smoothstep(coverRadius, coverRadius - 0.04, reach).mul(present);
  const rim = smoothstep(coverRadius * 0.72, coverRadius * 0.8, reach);
  return lid.mul(mix(float(coverShade), float(coverRim), rim));
}

function streetGrime(): THREE.Node<"float"> {
  const across = uv().x.mul(roadTile);
  const along = uv().y.mul(roadTile);
  const streaks = mx_fractal_noise_float(
    vec3(across.mul(grimeAcross), along.mul(grimeAlong), 0),
    3,
  );
  const patch = smoothstep(
    0.25,
    0.32,
    mx_fractal_noise_float(
      vec3(across.mul(patchAcross), along.mul(patchAlong), 7),
      2,
    ),
  );
  return float(1)
    .add(streaks.mul(grimeStrength))
    .mul(mix(float(1), float(patchShade), patch))
    .mul(float(1).sub(drips(across, along).mul(dripShade)))
    .mul(float(1).sub(manholes(across, along)));
}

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
    blending: THREE.AdditiveBlending,
    side: THREE.FrontSide,
  });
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
  },
): (name: string) => THREE.Material {
  const materials = new Map<string, THREE.Material>();
  const { boards, back } = garageArt(look.track);
  const special: Record<string, THREE.Material> = {
    "track pole lamps": lampMaterial(),
    "track stand lights": lightStripMaterial(),
    "track paddock lights": lightStripMaterial(),
    "track garage front": garageMaterial(boards),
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
  const violet = spill(2130, 275, 1).add(spill(4080, 185, 1));
  const gold = spill(4580, 260, 1).add(spill(3430, 175, 1));
  const blue = spill(4590, 280, -1).add(spill(3920, 135, -1));
  const colour = vec3(0.43, 0.02, 0.32)
    .mul(violet)
    .add(vec3(0.44, 0.18, 0.03).mul(gold))
    .add(vec3(0.02, 0.16, 0.52).mul(blue));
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
  const lane = uv().x.mul(roadTile / laneWidth);
  const joint = fract(lane.add(0.5)).sub(0.5).abs();
  const visible = smoothstep(0.08, 0.005, fwidth(lane));
  const worn = mx_noise_float(vec2(lane, uv().y.mul(0.155)))
    .mul(0.57)
    .add(0.48);
  const tar = smoothstep(0.007, 0.002, joint).mul(visible).mul(worn);
  const edge = smoothstep(3.8, 7.5, uv().x.mul(roadTile).abs());
  const shade = float(0.82).sub(edge.mul(0.22)).sub(tar.mul(0.14));
  const coloured = streetReflection();
  const pools = mx_noise_float(uv().mul(vec2(0.22, 0.08)).add(2.27))
    .mul(0.065)
    .add(0.93);
  const light = floodSheen(pavement);
  made.colorNode = made.colorNode
    .mul(shade)
    .mul(coloured.add(1))
    .mul(mix(float(1), pools, cityGlow));
  made.emissiveNode = coloured
    .mul(0.054)
    .add(vec3(0.009, 0.01, 0.012).mul(cityGlow))
    .mul(light);
}

const barrierPrint: Decorate = (made, source) => {
  if (!source.map) return;
  const print = texture(source.map, uv()).rgb;
  const rise = uv(1).y;
  const panel = uv(1).x.div(4);
  const foot = smoothstep(0.28, 0, rise);
  const seam = fract(panel.add(0.5)).sub(0.5).abs();
  const joint = smoothstep(0.006, 0, seam).mul(
    smoothstep(0.045, 0.005, fwidth(panel)),
  );
  const scuff = mx_noise_float(vec2(panel.mul(4), rise.mul(12)))
    .mul(0.15)
    .add(0.36);
  const shade = float(1).sub(foot.mul(scuff)).sub(joint.mul(0.42));
  made.colorNode = print.mul(shade);
  made.emissiveNode = print.mul(cityGlow.mul(0.42)).mul(shade);
};

const boulevardMaterials: Decorate = (made, source) => {
  decorations[source.name]?.(made, source);

  if (source.name === "track barrier print") barrierPrint(made, source);
  if (source.name === "track mesh fence" && source.map) {
    made.opacityNode = texture(source.map, uv()).a.mul(0.72);
    made.emissiveNode = glowOf(source, 0.035);
    made.color.multiplyScalar(0.24);
  }
  if (
    source.name === "track fence steel" ||
    source.name === "track pole steel"
  ) {
    const fence = source.name === "track fence steel";
    made.color.multiplyScalar(fence ? 0.25 : 0.64);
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
  const maps = await loadMaps(anisotropy, streetUpgrades);
  const byName = streetSources(maps, anisotropy);
  const kerb = byName["track road kerb"];
  if (kerb)
    kerb.userData["kerb"] = {
      red: [0.72, 0.022, 0.025],
      white: [0.82, 0.81, 0.77],
      edge: [0.9, 0.87, 0.8],
      edgeWidth: 0.08,
    };
  const sky = await skyLoad;
  const materialOf = materialPicker(
    byName,
    (made, source) => {
      boulevardMaterials(made, source);
      if (source.name === "track road asphalt")
        stripAsphalt(made, maps.pavement);
    },
    {
      track,
      anisotropy,
      baked: { ...bakedGround(maps), street: true },
      sky,
    },
  );
  const root = new THREE.Group();
  root.name = "street circuit";
  const { parts, poles, crew, cars } = streetParts(
    track,
    line,
    city.bridges.map((b) => b.distance),
    city.venue,
  );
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
