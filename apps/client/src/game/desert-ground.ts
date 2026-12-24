import { lampLens } from "./lamp-post.ts";
import { stripLamps } from "./strip-lamps.ts";
import { stoneWall } from "./garage-stone.ts";
import { vehicleShade, vehicleSources } from "./vehicle-paint.ts";
import { finishCircuit } from "./circuit-materials.ts";
import { cabinWindow } from "./finish-cabin.ts";
import { floodSheen, paintedFinish } from "./pavement.ts";
import { clubGlass, clubScreens, duneTrim } from "./desert-club.ts";
import { farSkyline, renderedFacade } from "./desert-facades.ts";
import * as THREE from "three/webgpu";
import {
  float,
  fract,
  mix,
  mx_noise_float,
  positionWorld,
  smoothstep,
  step,
  texture,
  uv,
  vec2,
  vec3,
} from "three/tsl";
import apronAUrl from "../../../../content/tracks/dune-bay/textures/apron_a.png?url";
import apronBUrl from "../../../../content/tracks/dune-bay/textures/apron_b.png?url";
import { releaseOnceUploaded } from "./preload.ts";
import { SkyLitMaterial } from "./sky-ambient.ts";
import { cityGlow } from "./street-city.ts";
import { wetRunoff, type SkyRadiance } from "./road.ts";
import { bakedGround, loadMaps, meshOf, sources } from "./training-ground.ts";
import { roadHistory } from "./road-history-map.ts";
import { roadPlans } from "./road-plans.ts";
import { type LinePath, stations } from "./training-layout.ts";
import { groundUse, trafficOf } from "./ground-use.ts";
import type { StreetTrack } from "./street-layout.ts";
import { type DesertVenue, desertParts } from "./desert-layout.ts";
import { desertPoles } from "./desert-lights.ts";
import { desertLandmarks } from "./desert-landmarks.ts";
import { pitField } from "./dune-paint.ts";
import {
  desertMaps,
  shadeDesertGround,
  surfaceFiles,
} from "./desert-surface.ts";
import { lotBay, lotModule } from "./desert-lots.ts";
import {
  decorations,
  materialPicker,
  streetFiles,
  streetSources,
  wrapGlow,
} from "./street-ground.ts";
import type { KerbPaint } from "./kerb-paint.ts";
import { laneBand } from "./pit-art.ts";

const laneTone = [0.38, 0.41, 0.44];
const slabLook = { tone: [1.62, 1.6, 1.6], wear: 0.45, box: 20.5 };

export const desertFiles = [
  ...streetFiles,
  ...surfaceFiles,
  apronAUrl,
  apronBUrl,
];

const lawnTint: [number, number, number] = [0.3, 0.44, 0.22];
const sandColour = new THREE.Color(0.26, 0.235, 0.16);
const sandRoughness = 0.96;
const kerbPaint: KerbPaint = {
  red: [0.3, 0.022, 0.105],
  white: [0.84, 0.82, 0.79],
  sand: [0.3, 0.26, 0.205],
  sanded: 0.3,
  rubber: 0.35,
  grooves: 0.3,
  soil: [0.44, 0.34, 0.23],
  line: [0.21, 0.57, 0.47],
  lineFrom: 0.15,
  lineWidth: 0.09,
  lineRubber: 0.35,
  trueSize: true,
};
const sandVerge: [number, number, number] = [0.34, 0.235, 0.15];
const distanceBlue: [number, number, number] = [0.02, 0.17, 0.62];
const distanceWhite: [number, number, number] = [0.86, 0.87, 0.88];

export function downlightMaterial(): THREE.MeshBasicNodeMaterial {
  return stripLamps({ pitch: 2.6, share: 0.14, peak: 7, unlit: 0.05 });
}

export function lotMaterial(
  worn?: THREE.Texture,
): THREE.MeshStandardNodeMaterial {
  const material = new SkyLitMaterial({ side: THREE.DoubleSide });
  material.name = "venue lot asphalt";
  const along = uv().x;
  const across = uv().y;
  const row = fract(across.div(lotModule)).mul(lotModule);
  const inRow = step(0.4, row)
    .mul(step(row, 4.8))
    .add(step(11.2, row).mul(step(row, 15.6)));
  const bay = fract(along.div(lotBay));
  const line = float(1)
    .sub(smoothstep(0.02, 0.05, bay.min(float(1).sub(bay))))
    .mul(inRow);
  const tar = worn ? vec3(0.077, 0.075, 0.071) : vec3(0.05, 0.05, 0.048);
  const chalk = vec3(0.34, 0.34, 0.33);
  material.colorNode = worn
    ? lotWear(worn, tar, mix(tar, chalk, line.mul(0.72)), {
        bay,
        row,
        inRow,
      })
    : mix(tar, chalk, line);
  material.roughnessNode = float(0.85);
  return material;
}

interface Stand {
  bay: THREE.Node<"float">;
  row: THREE.Node<"float">;
  inRow: THREE.Node<"float">;
}

function lotWear(
  worn: THREE.Texture,
  tar: THREE.Node<"vec3">,
  marked: THREE.Node<"vec3">,
  { bay, row, inRow }: Stand,
) {
  const broad = texture(worn, uv().div(37));
  const fine = texture(worn, uv().div(4.7));
  const rubbed = smoothstep(0.42, 0.68, broad.g.add(fine.r.mul(0.2)));
  const patch = smoothstep(0.62, 0.64, broad.r.add(fine.g.mul(0.06)));
  const floor = mix(marked, tar, rubbed.mul(0.75)).mul(
    broad.g.mul(0.5).add(fine.b.mul(0.45)).add(0.72),
  );
  const spot = vec2(
    bay.sub(0.5).mul(lotBay),
    row.sub(8).abs().sub(5.3),
  ).length();
  const drip = smoothstep(0.75, 0.1, spot.add(fine.g.mul(0.5)))
    .mul(inRow)
    .mul(smoothstep(0.35, 0.6, broad.b));
  return floor.mul(patch.mul(0.28).add(drip.mul(0.5)).oneMinus().max(0.3));
}

export function roadMaterial(
  soil: THREE.Texture,
  verge = sandVerge,
): THREE.MeshStandardNodeMaterial {
  const material = new SkyLitMaterial({ side: THREE.DoubleSide });
  const along = uv().x;
  const across = uv().y;
  const half = uv(1).x;
  const surface = texture(soil, positionWorld.xy.div(29));
  const fine = texture(soil, positionWorld.xy.div(2.6));
  const inward = across.abs().oneMinus().mul(half);
  const worn = smoothstep(0.46, 0.7, surface.g.add(fine.r.mul(0.2)));
  const lined = step(3.4, half).mul(worn.mul(0.55).add(0.4));
  const edge = smoothstep(0.2, 0.24, inward).sub(
    smoothstep(0.34, 0.38, inward),
  );
  const dash = step(fract(along.div(9)), 0.45).mul(
    smoothstep(0.08, 0.05, across.abs().mul(half)),
  );
  const grit = surface.r.mul(0.28).add(fine.b.mul(0.41)).add(0.63);
  const ragged = surface.g.sub(0.5).mul(1.5).add(fine.g.sub(0.5).mul(0.5));
  const creep = smoothstep(0.55, 0.05, inward.add(ragged));
  const patch = smoothstep(0.66, 0.69, surface.g.add(fine.g.mul(0.08)));
  const asphalt = mix(
    vec3(0.082, 0.077, 0.072),
    vec3(0.061, 0.059, 0.057),
    patch,
  );
  const marked = mix(
    asphalt,
    vec3(0.49, 0.47, 0.42),
    edge.add(dash).clamp(0, 1).mul(lined),
  );
  material.colorNode = mix(marked, vec3(...verge), creep.mul(0.8)).mul(grit);
  material.roughnessNode = float(0.85);
  return material;
}

export function lawnMaterial(
  grass: THREE.Texture,
): THREE.MeshStandardNodeMaterial {
  const material = new SkyLitMaterial({ side: THREE.DoubleSide });
  const blades = texture(grass, uv()).rgb;
  const patch = mx_noise_float(positionWorld.mul(0.08)).mul(0.18).add(1);
  material.colorNode = blades.mul(vec3(...lawnTint)).mul(patch);
  material.roughnessNode = float(0.92);
  return material;
}

function sandMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    name: "track desert sand",
    color: sandColour,
    roughness: sandRoughness,
  });
}

function apronMap(url: string): THREE.Texture {
  const map = releaseOnceUploaded(new THREE.TextureLoader().load(url));
  map.flipY = false;
  map.colorSpace = THREE.NoColorSpace;
  map.wrapS = THREE.ClampToEdgeWrapping;
  map.wrapT = THREE.ClampToEdgeWrapping;
  map.anisotropy = 8;
  return map;
}

export function venueSources(): Record<string, THREE.MeshStandardMaterial> {
  return {
    ...vehicleSources(),
    "track desert sand": sandMaterial(),
    "track prop crane": new THREE.MeshStandardMaterial({
      name: "track prop crane",
      color: new THREE.Color(0.78, 0.55, 0.05),
      roughness: 0.45,
      metalness: 0.3,
    }),
    "track prop dark": new THREE.MeshStandardMaterial({
      name: "track prop dark",
      color: new THREE.Color(0.03, 0.03, 0.031),
      roughness: 0.6,
    }),
    "track service white": new THREE.MeshStandardMaterial({
      name: "track service white",
      color: new THREE.Color(0.78, 0.79, 0.8),
      roughness: 0.45,
      metalness: 0.1,
    }),
    "track service glass": new THREE.MeshStandardMaterial({
      name: "track service glass",
      color: new THREE.Color(0.03, 0.035, 0.04),
      roughness: 0.1,
      metalness: 0.5,
    }),
    "track cabin steel": new THREE.MeshStandardMaterial({
      name: "track cabin steel",
      color: new THREE.Color(0.74, 0.74, 0.72),
      roughness: 0.5,
      metalness: 0.1,
    }),
    "track cabin glass": new THREE.MeshStandardMaterial({
      name: "track cabin glass",
      color: new THREE.Color(0.03, 0.035, 0.04),
      roughness: 0.1,
      metalness: 0.5,
    }),
    "track cabin blue": new THREE.MeshStandardMaterial({
      name: "track cabin blue",
      color: new THREE.Color(0.055, 0.13, 0.29),
      roughness: 0.6,
      metalness: 0.2,
    }),
    "track bollard orange": new THREE.MeshStandardMaterial({
      name: "track bollard orange",
      color: new THREE.Color(0.85, 0.22, 0.02),
      roughness: 0.5,
    }),
    "track marquee red": new THREE.MeshStandardMaterial({
      name: "track marquee red",
      color: new THREE.Color(0.42, 0.025, 0.03),
      roughness: 0.75,
    }),
    "track stand canopy": new THREE.MeshStandardMaterial({
      name: "track stand canopy",
      color: new THREE.Color(0.8, 0.81, 0.83),
      roughness: 0.5,
      metalness: 0.2,
    }),
  };
}

function dressPitFloor(
  byName: Record<string, THREE.MeshStandardMaterial>,
): void {
  const floor = byName["track slab asphalt"];
  if (floor) floor.userData["slabs"] = slabLook;
  const lane = byName["track lane asphalt"];
  if (lane) lane.userData["tone"] = laneTone;
}

function lampWarmth(): THREE.Node<"vec3"> {
  const look = roadPlans["dune-bay"]?.look;
  if (!look?.underLamps) return vec3(1);
  const warmed = vec3(...look.underLamps).div(vec3(...look.asphalt));
  return mix(vec3(1), warmed, cityGlow);
}

function tint(
  made: THREE.MeshStandardNodeMaterial,
  colour: THREE.Node<"vec3">,
): void {
  if (made.colorNode)
    made.colorNode = (made.colorNode as THREE.Node<"vec3">).mul(colour);
}

export async function buildDesertCircuit(
  track: StreetTrack,
  line: LinePath | null,
  venue: DesertVenue,
  anisotropy: number,
  skyLoad: Promise<SkyRadiance | null>,
): Promise<THREE.Object3D> {
  const worn = roadHistory(track, stations(track, line), line, anisotropy);
  const maps = await loadMaps(anisotropy);
  const byName: Record<string, THREE.MeshStandardMaterial> = {
    ...sources(maps),
    ...streetSources(maps, anisotropy),
    ...venueSources(),
    "track band road paint": laneBand(anisotropy),
    "track field road paint": new THREE.MeshStandardMaterial({
      name: "track field road paint",
      normalMap: maps.paintNormal,
      roughnessMap: maps.paintRoughness,
    }),
    "track yellow road paint": new THREE.MeshStandardMaterial({
      name: "track road paint",
      map: maps.paint,
      color: new THREE.Color(0.72, 0.6, 0.03),
      roughness: 1,
    }),
    "track dune guard rail": new THREE.MeshStandardMaterial({
      name: "dune guard rail",
      color: new THREE.Color(0.84, 0.84, 0.83),
      roughness: 0.55,
      metalness: 0.12,
    }),
  };
  dressPitFloor(byName);
  const wrap = byName["track wall wraps"];
  if (wrap) {
    wrap.name = "dune wall wraps";
    byName["track blue wall wraps"] = wrap.clone();
    byName["track blue wall wraps"].name = "track blue wall wraps";
  }
  const { parts, crew, cars, lamps } = desertParts(track, line, venue);
  const use = groundUse(
    trafficOf(parts, stations(track, line), venue.roads ?? [], line),
  );
  const kerb = byName["track road kerb"];
  if (kerb) kerb.userData["kerb"] = { ...kerbPaint, use };
  const { soil, gravel } = desertMaps(anisotropy, maps.streaks);
  const ground = {
    soil,
    a: apronMap(apronAUrl),
    b: apronMap(apronBUrl),
    grain: maps.asphalt,
    pavement: maps.pavement,
    streaks: maps.streaks,
    use,
  };

  const sky = await skyLoad;
  const history = await worn;
  const materialOf = materialPicker(
    byName,
    (made, source) => {
      if (source.name === "track desert sand") {
        const zones = shadeDesertGround(made, ground, gravel);
        wetRunoff(made, sky, zones.sealed, zones.gravel, 0.32);
      } else if (source.name === "track road asphalt") {
        made.emissiveNode = vec3(0.014, 0.016, 0.018)
          .mul(floodSheen(maps.pavement))
          .mul(cityGlow);
      } else if (
        source.name === "track lane asphalt" ||
        source.name === "track slab asphalt"
      ) {
        tint(made, lampWarmth());
      } else if (source.name === "track field road paint") {
        tint(made, paintedFinish(maps.pavement).paint(vec3(...pitField)));
      } else if (source.name === "track cabin glass") {
        made.emissiveNode = cabinWindow().mul(cityGlow);
      } else if (source.name === "track blue wall wraps" && source.map) {
        const face = mix(
          vec3(...distanceWhite),
          vec3(...distanceBlue),
          smoothstep(0.25, 0.6, texture(source.map, uv()).g),
        );
        made.colorNode = face;
        made.emissiveNode = face.mul(cityGlow.mul(wrapGlow));
      } else decorations[source.name]?.(made, source);
    },
    {
      track,
      anisotropy,
      baked: { ...bakedGround(maps), street: true, history },
      sky,
      garage: stoneWall,
      special: {
        "track stand lights": downlightMaterial(),
        "track lamp lens": lampLens(),
        "track paddock hall": clubGlass(),
        "track paddock lights": new THREE.MeshBasicMaterial({
          color: 0x908190,
          side: THREE.DoubleSide,
        }),
        "track dune screens": clubScreens(track),
        "track dune skyline": farSkyline(),
        "track dune trim": duneTrim(true),
        "track scenery facade": renderedFacade(),
        "track lot asphalt": lotMaterial(soil),
        "track vehicle shade": vehicleShade(),
        "track service road": roadMaterial(maps.pavement),
        "track desert lawn": lawnMaterial(maps.grass),
      },
    },
  );
  const root = new THREE.Group();
  root.name = "desert circuit";
  for (const part of parts)
    if (part.index.length > 0)
      root.add(meshOf(part, materialOf(part.material)));
  root.add(desertLandmarks(venue.landmarks, track.centerline[0]?.y ?? 0));
  root.userData["poles"] = [];
  root.userData["mastSites"] = desertPoles(
    track,
    parts,
    venue.landmarks?.tower,
  );
  root.userData["lamps"] = lamps;
  root.userData["crew"] = crew;
  root.userData["lap"] = track.length;
  finishCircuit(root, maps.pavement);
  root.userData["cars"] = cars;
  return root;
}
