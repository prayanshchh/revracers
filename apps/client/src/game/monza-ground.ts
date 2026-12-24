import * as THREE from "three/webgpu";
import {
  float,
  fract,
  fwidth,
  mix,
  positionLocal,
  positionWorld,
  smoothstep,
  step,
  texture,
  uv,
  vec2,
  vec3,
} from "three/tsl";
import gravelUrl from "../../../../content/tracks/hill-country/textures/baked/gravel_base_color.jpg?url";
import gravelHeightUrl from "../../../../content/tracks/hill-country/textures/source/gravel_floor_height.jpg?url";
import turfUrl from "../../../../content/tracks/hill-country/textures/baked/turf_base_color.jpg?url";
import { lampLens } from "./lamp-post.ts";
import { finishCircuit } from "./circuit-materials.ts";
import { lotMaterial, roadMaterial, venueSources } from "./desert-ground.ts";
import { vehicleShade } from "./vehicle-paint.ts";
import type { DesertVenue } from "./desert-layout.ts";
import type { KerbPaint } from "./kerb-paint.ts";
import { garageWear } from "./oasis-pit-materials.ts";
import { releaseOnceUploaded } from "./preload.ts";
import { type SkyRadiance, wetRunoff } from "./road.ts";
import { SkyLitMaterial } from "./sky-ambient.ts";
import {
  decorations,
  materialPicker,
  streetFiles,
  streetSources,
} from "./street-ground.ts";
import type { StreetTrack } from "./street-layout.ts";
import {
  gravelBed,
  mownAlong,
  screenBump,
  turf,
  type GravelMaps,
} from "./track-surface.ts";
import { bakedGround, loadMaps, meshOf, type Maps } from "./training-ground.ts";
import { roadHistory } from "./road-history-map.ts";
import { type LinePath, stations } from "./training-layout.ts";
import {
  type GroundUse,
  groundUse,
  trafficOf,
  useDistances,
} from "./ground-use.ts";
import { groundGrain, type LawnLook, wornLawn } from "./ground-wear.ts";
import { monzaPoles } from "./monza-lights.ts";
import { monzaParts } from "./monza-layout.ts";
import { monzaSigns } from "./monza-signs.ts";
import { monzaWalls } from "./monza-walls.ts";
import { runoffPaintMaterial } from "./monza-runoff-material.ts";
import {
  dressEdge,
  edgeNoise,
  edgeRelief,
  edgeRoughness,
  metricEdge,
  vergeBands,
  type EdgeLook,
} from "./ground-edge.ts";

const edgeReach = 0.16;
const parkVerge: [number, number, number] = [0.115, 0.118, 0.052];
const monzaEdge: EdgeLook = {
  soil: vec3(0.098, 0.076, 0.048),
  grit: vec3(0.2, 0.188, 0.15),
  soilShare: 0.7,
  gritShare: 0.32,
  seamShade: 0.36,
};

export function monzaFiles(): string[] {
  return [...streetFiles, gravelUrl, gravelHeightUrl, turfUrl];
}

function vergeMaterial(
  maps: Maps,
  grass: THREE.Texture,
  gravel: GravelMaps,
  sky: SkyRadiance | null,
  inset: number,
  use: GroundUse,
) {
  const m = new SkyLitMaterial({ name: "monza grass", side: THREE.DoubleSide });
  const l = uv().x,
    s = positionLocal.x.sub(positionLocal.z);
  const within = (pair: THREE.Node<"vec2">) => l.sub(pair.x).min(pair.y.sub(l));
  const loose = within(uv(1));
  const paved = within(uv(2));
  const bed = gravelBed(
    gravel,
    loose.add(0.5).clamp(0, 1),
    l,
    s,
    vec3(1.07, 1.025, 0.94),
  );
  const patch = texture(grass, positionWorld.xy.div(34)).rgb;
  const lawn = turf(grass, patch);
  const grain = groundGrain();
  const distances = useDistances(use);
  const mown = wornLawn(
    {
      colour: lawn.colour.mul(mownAlong(l)).mul(vec3(0.58, 1.16, 0.83)),
      relief: lawn.relief,
    },
    distances,
    parkland,
    grain,
  );
  const grit = grain.sample(grain.at.div(0.31).add(0.71));
  const turned = vec2(
    grain.at.x.mul(0.83).sub(grain.at.y.mul(0.56)),
    grain.at.x.mul(0.56).add(grain.at.y.mul(0.83)),
  );
  const ragged = grain.sample(
    turned.div(6.7).add(grain.fine.rg.sub(0.5).mul(0.1)),
  );
  const stray = ragged.a.sub(0.5).mul(5).add(grit.r.sub(0.5));
  const runWide = smoothstep(9.2, 6.2, distances.line.add(stray))
    .mul(smoothstep(4.4, 1.2, l.sub(inset).add(stray)))
    .mul(
      smoothstep(0.34, 0.66, ragged.r.mul(0.7).add(grain.fields.g.mul(0.3))),
    );
  const green = mix(
    mown.colour,
    mix(parkland.straw, parkland.soil, grain.fine.g).mul(
      grit.a.mul(0.9).add(0.55),
    ),
    smoothstep(0.2, 0.75, runWide.add(grit.g.sub(0.5).mul(0.7))).mul(
      smoothstep(0, 0.2, runWide).mul(0.78),
    ),
  );
  const natural = mix(green, bed.colour, bed.cover);
  const shoulder = l;
  const width = uv().y.max(0);
  const besidePit = step(0.5, uv().y.negate());
  const fade = fwidth(l).max(0.04).mul(0.6);
  const mask = (d: THREE.Node<"float">) => smoothstep(fade.negate(), fade, d);
  const lip = width.add(0.82).sub(shoulder);
  const lipped = smoothstep(0.05, 0.45, width);
  const span = uv(2);
  const rim = mix(
    float(-9),
    l
      .sub(span.x)
      .add(step(span.x, inset + 0.3).mul(9))
      .min(span.y.sub(l)),
    step(0.05, span.y.sub(span.x)),
  ).max(lip.sub(lipped.oneMinus().mul(9)));
  const noise = edgeNoise();
  const open = besidePit.oneMinus();
  const rimmed = metricEdge(rim, edgeReach, noise);
  const nudge = rimmed.shift.mul(edgeReach * 2).mul(open);
  const turfed = bed.cover.oneMinus().mul(open);
  const bands = {
    ...rimmed,
    soil: rimmed.soil.mul(turfed),
    grit: rimmed.grit.mul(open),
    seam: rimmed.seam.mul(turfed),
  };
  const verge = vergeBands(l.sub(inset), noise);
  const trackside = verge.soil.mul(turfed);
  const edging = mask(lip.add(nudge)).mul(lipped);
  const sealed = mask(paved.add(nudge)).max(edging).max(besidePit);
  const speck = texture(maps.pavement, positionWorld.xy.div(3.4)).r;
  const speckled = speck.sub(0.5).mul(0.48).add(1);
  const strip = mask(width.add(2.8).sub(shoulder)).max(edging);
  const border = mask(lip.abs().negate().add(0.065)).mul(step(0.65, width));
  const lane = mix(vec3(0.107, 0.107, 0.103), vec3(0.012, 0.265, 0.145), strip);
  const paint = mix(lane, vec3(0.72, 0.725, 0.68), border).mul(speckled);
  const apron = pitShoulder(shoulder, speckled);
  const earth = monzaEdge.soil.mul(noise.wobble.mul(0.2).add(1));
  const beaten = mix(natural, earth, trackside.mul(0.88)).mul(
    verge.seam.mul(turfed).mul(-monzaEdge.seamShade).add(1),
  );
  m.colorNode = dressEdge(
    mix(beaten, mix(paint, apron, besidePit), sealed),
    bands,
    monzaEdge,
  );
  m.normalNode = screenBump(
    mix(
      mix(mown.relief, bed.relief, bed.cover).mul(trackside.mul(-0.7).add(1)),
      speck.mul(0.015).add(edgeRelief(bands)),
      sealed,
    ),
    1,
  );
  m.roughnessNode = edgeRoughness(
    mix(mix(float(0.96), bed.roughness, bed.cover), float(0.73), sealed),
    bands,
  );
  wetRunoff(m, sky, sealed, bed.cover);
  return m;
}

function pitShoulder(d: THREE.Node<"float">, grain: THREE.Node<"float">) {
  const white = vec3(0.78, 0.77, 0.73);
  const rubber = textureRunningMarks(d);
  const asphalt = vec3(0.076, 0.08, 0.087).mul(rubber);
  const flag = mix(
    mix(vec3(0.006, 0.23, 0.116), white, smoothstep(1.41, 1.45, d)),
    vec3(0.59, 0.009, 0.022),
    smoothstep(1.76, 1.8, d),
  );
  const strip = smoothstep(0.94, 0.98, d).mul(smoothstep(2.24, 2.2, d));
  return mix(asphalt, flag, strip).mul(grain);
}
function textureRunningMarks(d: THREE.Node<"float">) {
  return smoothstep(0.02, 0.22, fract(d.mul(0.357)).sub(0.5).abs())
    .mul(0.15)
    .add(0.85);
}

function pitSurface(
  m: THREE.MeshStandardNodeMaterial,
  track: StreetTrack,
  maps: Maps,
) {
  const x = uv().x.mul(-2),
    s = uv().y.mul(2).mod(track.length);
  const pit = track.pitLane;
  const start = pit.garageStart,
    end = pit.garageEnd;
  const apron = smoothstep(start - 4, start, s).mul(
    smoothstep(end + 4, end, s),
  );
  const bay = s.sub(start).div(pit.baySpacing * 2);
  const along = fract(bay.add(0.5))
    .sub(0.5)
    .abs()
    .mul(pit.baySpacing * 2);
  const across = x.sub(pit.boxLateral).abs();
  const line = (a: THREE.Node<"float">, centre: number, r: number) =>
    smoothstep(r + 0.025, r, a.sub(centre).abs());
  const pitEdge = pit.fastLane + 2.45;
  const band = line(x, pitEdge, 0.45);
  const outer = line(x, pitEdge, 0.56);
  const boundary = line(x, pit.fastLane - 2.2, 0.1);
  const marble = texture(maps.streaks, vec2(x.mul(0.2), s.mul(0.05))).r;
  const tyres = line(across, 0.87, 0.23)
    .mul(smoothstep(5, 2.4, along))
    .mul(marble);
  const road = (m.colorNode ?? vec3(0.19)) as THREE.Node<"vec3">;
  const pavement = road.mul(
    mix(vec3(0.55, 0.58, 0.61), vec3(0.88, 0.9, 0.94), step(pitEdge, x)),
  );
  const guide = line(across, 0, 0.061).mul(step(along, 4.5));
  const stop = line(along, 2.94, 0.12).mul(step(across, 1.42));
  const stripe = outer
    .max(boundary)
    .max(line(across, 1.32, 0.08).mul(step(along, 3)));
  const white = mix(pavement, vec3(0.78, 0.78, 0.73), stripe);
  const jade = mix(white, vec3(0.002, 0.235, 0.123), band);
  const gold = mix(jade, vec3(0.95, 0.49, 0.026), guide.max(stop));
  m.colorNode = mix(road, gold.mul(tyres.mul(-0.68).add(1)), apron);
}

const parkland: LawnLook = {
  soil: vec3(0.105, 0.083, 0.054),
  straw: vec3(0.185, 0.158, 0.068),
  clover: vec3(0.6, 1.3, 0.24),
  sheen: 0.115,
  litter: 0.55,
  bare: 0,
};

function meadowMaterial(
  grass: THREE.Texture,
  sky: SkyRadiance | null,
  use: GroundUse,
) {
  const m = new SkyLitMaterial({ name: "monza meadow" });
  const clump = texture(grass, positionWorld.xy.div(20)).rgb;
  const fine = texture(grass, positionWorld.xy.div(2.3)).rgb;
  const meadow = mix(clump, fine, 0.68).mul(vec3(0.52, 0.96, 0.53));
  const lawn = wornLawn(
    {
      colour: meadow,
      relief: fine.dot(vec3(1 / 3)).mul(0.55),
    },
    useDistances(use),
    parkland,
    groundGrain(),
  );
  const grove = texture(grass, positionWorld.xy.div(460)).g;
  const foothills = mix(
    vec3(0.04, 0.082, 0.043),
    vec3(0.136, 0.2, 0.246),
    smoothstep(25, 185, positionLocal.y),
  );
  m.colorNode = mix(
    lawn.colour,
    foothills,
    smoothstep(15, 80, positionLocal.y).max(
      smoothstep(0.22, 0.48, grove).mul(0.42),
    ),
  );
  m.normalNode = screenBump(lawn.relief, 1);
  m.roughnessNode = float(0.96);
  wetRunoff(m, sky);
  return m;
}

const kerb: KerbPaint = {
  red: [0.65, 0.015, 0.026],
  white: [0.76, 0.75, 0.71],
  edge: [0.006, 0.28, 0.115],
  edgeWidth: 0.172,
  border: 0.046,
  block: 2.3,
  sand: [0.13, 0.26, 0.14],
  soil: [0.17, 0.135, 0.083],
};

export async function buildMonzaCircuit(
  track: StreetTrack,
  line: LinePath | null,
  venue: DesertVenue,
  anisotropy: number,
  skyLoad: Promise<SkyRadiance | null>,
): Promise<THREE.Object3D> {
  const worn = roadHistory(track, stations(track, line), line, anisotropy);
  const maps = await loadMaps(anisotropy);
  const loader = new THREE.TextureLoader();
  const load = (url: string, colour = true) => {
    const map = releaseOnceUploaded(loader.load(url));
    map.flipY = false;
    map.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.anisotropy = anisotropy;
    return map;
  };
  const grass = load(turfUrl);
  const gravel = {
    albedo: load(gravelUrl),
    height: load(gravelHeightUrl, false),
    streaks: maps.streaks,
  };
  const signs = monzaSigns(anisotropy);
  const base: Record<string, THREE.MeshStandardMaterial> = {
    ...streetSources(maps, anisotropy),
    ...venueSources(),
    "monza signs": new THREE.MeshStandardMaterial({
      name: "monza wall wraps",
      map: signs,
      roughness: 0.57,
    }),
    "monza aged signs": new THREE.MeshStandardMaterial({
      name: "monza aged wraps",
      map: signs,
      roughness: 0.7,
    }),
    "monza rails": new THREE.MeshStandardMaterial({
      name: "monza guard rail",
      color: 0xbbc3c5,
      metalness: 0.52,
      roughness: 0.48,
    }),
    "track scenery facade": new THREE.MeshStandardMaterial({
      name: "monza render",
      color: 0xdbccb6,
      roughness: 0.83,
    }),
  };
  const edge = base["track road kerb"];
  const { parts, crew, cars, lamps } = monzaParts(track, line, venue);
  const use = groundUse(
    trafficOf(parts, stations(track, line), venue.roads ?? [], line),
  );
  if (edge) edge.userData["kerb"] = { ...kerb, use };
  const sky = await skyLoad;
  const history = await worn;
  const materialOf = materialPicker(
    base,
    (made, source) => {
      if (source.name === "track runoff asphalt") pitSurface(made, track, maps);
      else decorations[source.name]?.(made, source);
    },
    {
      track,
      anisotropy,
      sky,
      baked: {
        ...bakedGround(maps),
        street: true,
        roadDrainage: true,
        history,
      },
      special: {
        "monza grass": vergeMaterial(
          maps,
          grass,
          gravel,
          sky,
          track.runoff,
          use,
        ),
        "monza meadow": meadowMaterial(grass, sky, use),
        "track lamp lens": lampLens(),
        "monza runoff paint": runoffPaintMaterial(
          anisotropy,
          maps.pavement,
          sky,
        ),
        ...monzaWalls(maps),
        "track service road": roadMaterial(maps.pavement, parkVerge),
        "track lot asphalt": lotMaterial(maps.pavement),
        "track vehicle shade": vehicleShade(),
      },
    },
  );
  garageWear(
    materialOf("track garage interior"),
    maps.pavement,
    track.pitLane.baySpacing,
  );
  const root = new THREE.Group();
  root.name = "Monza circuit";
  for (const part of parts) {
    const mesh = meshOf(part, materialOf(part.material));
    mesh.castShadow ||=
      /^(stand (roof|concrete)|paddock|garage front|billboard|overhead|scenery walls|banner wraps|fence steel|marquee)/.test(
        part.name,
      );
    root.add(mesh);
  }
  Object.assign(root.userData, {
    monzaPoles: monzaPoles(track, parts),
    lamps,
    crew,
    lap: track.length,
    cars,
  });
  finishCircuit(root, maps.pavement);
  return root;
}
