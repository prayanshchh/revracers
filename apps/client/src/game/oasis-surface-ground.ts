import * as THREE from "three/webgpu";
import {
  float,
  mx_noise_float,
  sin,
  fwidth,
  mix,
  positionWorld,
  smoothstep,
  step,
  texture,
  uv,
  vec2,
  vec3,
} from "three/tsl";
import apronAUrl from "../../../../content/tracks/pearl-oasis/textures/apron_a.png?url";
import apronBUrl from "../../../../content/tracks/pearl-oasis/textures/apron_b.png?url";
import apronCUrl from "../../../../content/tracks/pearl-oasis/textures/apron_c.png?url";
import mosaicUrl from "../../../../content/tracks/pearl-oasis/textures/mosaic.png?url";
import surface from "../../../../content/tracks/pearl-oasis/surface.json";
import { paintedFinish } from "./pavement.ts";
import { releaseOnceUploaded } from "./preload.ts";
import { screenBump } from "./track-surface.ts";
import { duneEdge } from "./desert-surface.ts";
import {
  dressEdge,
  edgeRelief,
  edgeRoughness,
  fieldEdge,
} from "./ground-edge.ts";

import { type GroundUse, useDistances } from "./ground-use.ts";
import { strayTracks } from "./kerb-tracks.ts";
import {
  groundGrain,
  type SandLook,
  sandGrain,
  wornSand,
} from "./ground-wear.ts";

type Node = THREE.Node<"float">;
type Node3 = THREE.Node<"vec3">;
type Rgb = [number, number, number];

export const oasisGroundFiles = [apronAUrl, apronBUrl, apronCUrl, mosaicUrl];

const reach = 120;
const fold = 5412;
const fieldSpan = 0.54;
const edgeReach = 0.14;
const rowStep = 0.5;
const chalk: Rgb = [0.52, 0.42, 0.29];
const ochre: Rgb = [0.32, 0.207, 0.116];
const crust: Rgb = [0.58, 0.49, 0.36];
const runoffAsphalt: Rgb = [0.115, 0.125, 0.105];
const cream: Rgb = [0.71, 0.61, 0.33];
const turfGreen: Rgb = [0.048, 0.245, 0.019];
const rubberBlack: Rgb = [0.035, 0.036, 0.034];
const stripRed: Rgb = [0.47, 0.016, 0.042];
const stripWhite: Rgb = [0.71, 0.7, 0.63];
const stripBlock = 5;
const stripReach = 4.6;
const grainTile = 3.1;
const grainMean = 0.0144;

export interface OasisGroundMaps {
  soil: THREE.Texture;
  grain: THREE.Texture;
  pavement: THREE.Texture;
  grass: THREE.Texture;
  streaks: THREE.Texture;
  use: GroundUse;
}

function load(url: string, colour: boolean) {
  const map = releaseOnceUploaded(new THREE.TextureLoader().load(url));
  map.flipY = false;
  map.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  map.wrapS = map.wrapT = THREE.ClampToEdgeWrapping;
  map.anisotropy = 8;
  return map;
}

function strip(lateral: Node, s: Node) {
  const row = s.div(rowStep);
  const second = step(fold, row);
  return vec2(
    lateral
      .add(reach)
      .div(reach * 2)
      .clamp(0, 1)
      .add(second)
      .mul(0.5),
    row.sub(second.mul(fold)).add(0.5).div(fold),
  );
}

function placedPaint(map: THREE.Texture, paint: Node3): Node3 {
  const [x0, z0, x1, z1] = surface.mosaic.box as [
    number,
    number,
    number,
    number,
  ];
  const at = uv()
    .mul(3)
    .sub(vec2(x0, z0))
    .div(vec2(x1 - x0, z1 - z0));
  const tile = texture(map, at.clamp(0, 1));
  const inside = step(0, at.x)
    .mul(step(at.x, 1))
    .mul(step(0, at.y))
    .mul(step(at.y, 1));
  return mix(paint, tile.rgb, tile.a.mul(inside));
}

function edge(mask: Node): Node {
  const soft = fwidth(mask).max(0.03);
  return smoothstep(float(0.5).sub(soft), float(0.5).add(soft), mask);
}

interface StripWear {
  dust: Node;
  faded: Node;
  tracks: Node;
  beside: Node;
}

function flatStrip(paint: Node3, s: Node, wear: StripWear): Node3 {
  const key = smoothstep(0.12, 0.28, paint.x.sub(paint.y.mul(4)));
  const phase = s.div(stripBlock).fract();
  const soft = fwidth(s.div(stripBlock)).max(1e-4);
  const white = smoothstep(
    float(0.5).sub(soft),
    float(0.5).add(soft),
    phase,
  ).mul(smoothstep(float(1).sub(soft.mul(2)), float(1), phase).oneMinus());
  const blocks = mix(vec3(...stripRed), vec3(...stripWhite), white);
  const bright = smoothstep(0.4, 0.54, paint.z).mul(wear.beside);
  const faded = mix(paint, blocks, key).mul(wear.faded.mul(-0.16).add(1));
  const pale = mix(float(0.035), float(0.42), white);
  const dusty = mix(faded, vec3(0.4, 0.35, 0.27), wear.dust.mul(pale));
  return mix(
    paint,
    mix(dusty, vec3(...rubberBlack), wear.tracks.mul(0.72)),
    key.max(bright),
  );
}

function desert(soil: THREE.Texture) {
  const world = positionWorld.xy;
  const zone = mx_noise_float(vec3(world.div(422), 0.76));
  const dunes = mx_noise_float(vec3(world.mul(vec2(0.0073, 0.012)), 3.46));
  const warp = world.add(vec2(zone, dunes).mul(vec2(62, 17)));
  const sheet = texture(soil, warp.div(317)).toVar();
  const patch = texture(soil, warp.mul(vec2(0.019, 0.013)).add(0.31)).toVar();
  const mid = texture(soil, world.div(9.7)).toVar();
  const chips = texture(soil, world.div(1.31)).toVar();
  const fine = texture(soil, world.div(0.37)).toVar();
  const mineral = sheet.r
    .mul(0.55)
    .add(patch.r.mul(0.45))
    .add(zone.mul(0.41))
    .add(dunes.mul(0.18));
  const base = mix(
    mix(vec3(...ochre), vec3(...chalk), smoothstep(0.25, 0.7, mineral)),
    vec3(...crust),
    smoothstep(0.55, 0.85, patch.a).mul(0.7),
  );
  const pebbles = chips.b.sub(0.5).mul(1.1).add(fine.b.sub(0.5).mul(0.5));
  const dark = smoothstep(0.62, 0.8, chips.b).mul(0.35);
  const pigment = float(1)
    .add(mid.r.sub(0.5).mul(0.3))
    .add(pebbles.mul(0.32))
    .sub(dark)
    .add(fine.r.sub(0.5).mul(0.14));
  const comb = world.x
    .mul(13)
    .add(world.y.mul(7.4))
    .add(mid.g.mul(5))
    .add(patch.a.mul(22));
  const ripple = sin(comb)
    .mul(smoothstep(0.62, 0.32, sheet.a))
    .mul(smoothstep(2.7, 0.4, fwidth(comb)))
    .mul(0.105)
    .add(1);
  const scree = smoothstep(0.51, 0.79, mid.b)
    .mul(smoothstep(0.3, 0.65, patch.g))
    .mul(-0.42)
    .add(1);
  const basin = patch.r
    .mul(0.62)
    .add(mid.a.mul(0.18))
    .add(sheet.g.mul(0.51))
    .add(dunes.mul(0.38));
  const channel = smoothstep(0.045, 0.004, basin.sub(0.695).abs()).mul(0.14);
  const outcrop = smoothstep(0.51, 0.89, basin).mul(0.48);
  const sunbaked = mix(base, vec3(0.314, 0.251, 0.179), outcrop);
  return {
    colour: sunbaked
      .mul(channel.oneMinus())
      .mul(pigment)
      .mul(ripple)
      .mul(scree)
      .mul(zone.mul(0.43).add(dunes.mul(0.265)).add(0.99)),
    relief: pebbles.mul(0.07).add(mid.r.sub(0.5).mul(0.02)),
    roughness: float(0.9).sub(smoothstep(0.55, 0.85, patch.a).mul(0.08)),
  };
}

function seam(value: Node, width: number) {
  const footprint = fwidth(value).max(0.0001);
  const line = value.add(0.5).fract().sub(0.5).abs();
  return smoothstep(footprint.add(width), 0, line).mul(
    smoothstep(width * 12, width, footprint),
  );
}

function washes(lateral: Node, s: Node, grain: Node, scour: Node) {
  const along = s.div(67).add(lateral.mul(0.008));
  const curve = along.fract().sub(0.5);
  const width = curve
    .mul(curve)
    .mul(82)
    .add(sin(s.mul(0.038)).mul(3.7));
  const track = lateral.abs().add(width).sub(17.3);
  const groove = track.abs().sub(0.83).abs();
  const drag = smoothstep(0.24, 0.04, groove).mul(
    smoothstep(0.42, 0.18, curve.abs()),
  );
  const fade = smoothstep(0.22, 0.66, scour).mul(
    smoothstep(0.42, 0.12, fwidth(track)),
  );
  const skidding = drag.mul(fade).mul(grain.min(1));
  const streak = seam(s.mul(0.017).add(lateral.mul(0.135)), 0.016);
  return skidding.mul(0.49).add(streak.mul(fade).mul(0.14));
}

const sakhirSand: SandLook = {
  packed: vec3(0.36, 0.27, 0.175),
  loose: vec3(0.6, 0.49, 0.34),
  stone: vec3(0.33, 0.28, 0.22),
};

function usedDesert(soil: THREE.Texture, use: GroundUse) {
  const bare = desert(soil);
  return {
    ...bare,
    ...wornSand(
      bare,
      useDistances(use),
      sakhirSand,
      groundGrain(sandGrain(soil)),
    ),
  };
}

export function shadeBasin(
  made: THREE.MeshStandardNodeMaterial,
  soil: THREE.Texture,
  use: GroundUse,
) {
  const ground = usedDesert(soil, use);
  made.colorNode = ground.colour;
  made.normalNode = screenBump(ground.relief, 1);
  made.roughnessNode = ground.roughness;
}

export function shadeOasisGround(
  made: THREE.MeshStandardNodeMaterial,
  maps: OasisGroundMaps,
): { sealed: Node; gravel: Node } {
  const a = load(apronAUrl, false);
  const b = load(apronBUrl, true);
  const placed = load(mosaicUrl, true);
  const c = load(apronCUrl, false);
  const lateral = uv(1).x;
  const s = uv(1).y;
  const at = strip(lateral, s);
  const within = step(lateral.abs(), reach - 0.5);
  const surface = texture(a, at).mul(within);
  const extra = texture(c, at).mul(within);
  const paint = placedPaint(placed, texture(b, at).rgb);
  const world = positionWorld.xy;
  const grain = texture(maps.grain, world.div(grainTile))
    .rgb.dot(vec3(1 / 3))
    .div(grainMean)
    .clamp(0.45, 1.7);
  const finish = paintedFinish(maps.pavement);
  const ground = usedDesert(maps.soil, maps.use);
  const verge = smoothstep(26, 6, lateral.abs()).mul(0.1);
  let colour: Node3 = ground.colour.mul(float(1).sub(verge));
  let relief: Node = ground.relief;
  let roughness: Node = ground.roughness;
  const cover = (mask: Node, tone: Node3, rough: number, bump: Node) => {
    colour = mix(colour, tone, mask);
    relief = mix(relief, bump, mask);
    roughness = mix(roughness, float(rough), mask);
  };
  const turf = edge(surface.b);
  const blades = texture(maps.grass, world.div(1.7)).rgb;
  const mowed = texture(maps.streaks, vec2(lateral.div(2.4), s.div(40))).r;
  const backing = seam(lateral.div(3.8), 0.005).max(seam(s.div(19), 0.001));
  const nap = texture(maps.grass, world.div(0.43));
  const torn = smoothstep(0.45, 0.78, texture(maps.soil, world.div(9)).a).mul(
    nap.g,
  );
  cover(
    turf,
    mix(vec3(...turfGreen), vec3(0.24, 0.23, 0.072), torn)
      .mul(backing.mul(-0.38).add(1))
      .mul(blades.dot(vec3(1 / 3)).mul(2.2))
      .mul(mowed.sub(0.5).mul(0.25).add(1)),
    0.85,
    blades.g.add(nap.g).mul(0.04),
  );
  const { bands, cut } = fieldEdge(
    surface.r.max(surface.g).max(extra.r),
    fieldSpan,
    edgeReach,
    edge,
  );
  const asphalt = cut(surface.r);
  cover(
    asphalt,
    vec3(...runoffAsphalt)
      .mul(mix(float(1), grain, 0.55))
      .mul(mix(float(1), finish.tone, 0.4)),
    0.88,
    finish.relief.mul(0.6),
  );
  const sealedCream = cut(surface.g);
  const worn = (colour: Node3) =>
    mix(colour, vec3(...cream).mul(0.82), finish.chips.mul(0.35)).mul(
      mix(float(1), grain, 0.12),
    );
  cover(sealedCream, worn(vec3(...cream)), 0.82, finish.relief.mul(0.5));
  const mural = cut(extra.r);
  const weather = texture(maps.soil, vec2(lateral.div(3.1), s.div(13)));
  const stripWear = {
    dust: smoothstep(0.28, 0.72, weather.r).mul(0.75).add(0.2),
    faded: smoothstep(0.45, 0.75, weather.a),
    tracks: strayTracks(lateral, s, sandGrain(maps.soil)),
    beside: smoothstep(
      stripReach,
      stripReach - 0.8,
      useDistances(maps.use).road,
    ),
  };
  cover(
    mural,
    worn(flatStrip(paint, s, stripWear)),
    0.8,
    finish.relief.mul(0.5),
  );
  const sealed = asphalt.max(sealedCream).max(mural);
  const marks = texture(maps.streaks, vec2(lateral.div(0.9), s.div(23))).r;
  const sand = texture(maps.soil, world.mul(vec2(0.027, 0.055)).add(0.74)).r;
  const rubber = extra.b
    .mul(smoothstep(0.42, 0.7, sand.mul(0.75).add(marks.mul(0.25))))
    .mul(smoothstep(0.35, 0.75, marks))
    .mul(sealed)
    .mul(0.75);
  colour = mix(colour, vec3(...rubberBlack), rubber);
  roughness = mix(roughness, float(0.6), rubber);
  const toWall = uv(2).x;
  const setback = uv(2).y;
  const clear = smoothstep(4.3, 5.1, setback);
  const fine = texture(maps.pavement, world.mul(vec2(0.22, 0.17)));
  const drift = smoothstep(sand.mul(3.6).add(0.4), 0, toWall).mul(
    sand.mul(0.86),
  );
  const boundary = smoothstep(1, 0, toWall).mul(0.34);
  const slab = seam(world.x.div(5.7), 0.003).max(seam(world.y.div(4.8), 0.003));
  const cuts = slab.mul(sealed).mul(0.28);
  const age = texture(maps.pavement, world.div(22)).g.sub(0.5);
  const chalking = age.mul(0.45).add(fine.g.sub(0.5).mul(0.23));
  const fresher = colour.sub(vec3(colour.dot(vec3(0.3, 0.57, 0.13)))).mul(0.65);
  const coat = colour
    .add(fresher.mul(mural))
    .max(vec3(0.012))
    .mul(chalking.add(0.97));
  const smear = washes(lateral, s, grain, sand).mul(sealed);
  const drain = toWall.sub(0.78).abs();
  const channel = smoothstep(0.19, 0.145, drain)
    .mul(sealed)
    .mul(smoothstep(0.38, 0.09, fwidth(toWall)));
  const slot = seam(s.mul(12), 0.28);
  const grate = mix(vec3(0.21, 0.19, 0.16), vec3(0.025, 0.023, 0.02), slot);
  const finalTurn = smoothstep(4810, 4850, s)
    .mul(smoothstep(5100, 5060, s))
    .mul(step(0, lateral))
    .mul(clear);
  const angle = s.mul(0.077).add(setback.mul(0.047));
  const crest = sin(angle)
    .mul(8)
    .add(sin(angle.mul(2.13)).mul(4));
  const curl = setback.sub(18).sub(crest);
  const twist = curl.add(sin(angle.mul(1.73)).mul(8.2)).sub(11);
  const stroke = smoothstep(3.6, 3.2, curl.abs()).max(
    smoothstep(2.2, 1.9, twist.abs()),
  );
  const sweep = mix(vec3(...cream), vec3(0.53, 0.033, 0.096), stroke);
  const ribbon = mix(
    sweep,
    vec3(0.87, 0.34, 0.07),
    smoothstep(1.2, 0.85, curl.sub(6).abs()),
  );
  const ink = mix(
    coat,
    ribbon.mul(chalking.add(0.96)),
    finalTurn.mul(sealedCream.max(mural)),
  );
  const darkened = ink.mul(
    float(1).sub(smear).sub(cuts).sub(boundary).max(0.31),
  );
  const washed = mix(darkened, ground.colour, drift);
  colour = mix(colour, mix(washed, grate, channel), clear);
  relief = relief.sub(cuts.add(channel.mul(slot)).mul(clear).mul(0.021));
  roughness = mix(roughness, float(0.52), smear.max(channel).mul(clear));
  const bare = turf.oneMinus();
  const rim = {
    ...bands,
    soil: bands.soil.mul(bare),
    seam: bands.seam.mul(bare),
  };
  made.colorNode = dressEdge(colour, rim, duneEdge);
  made.normalNode = screenBump(relief.add(edgeRelief(rim)), 1);
  made.roughnessNode = edgeRoughness(roughness, rim);
  return { sealed, gravel: float(0) };
}
