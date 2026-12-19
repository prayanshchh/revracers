import * as THREE from "three/webgpu";
import {
  float,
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

type Node = THREE.Node<"float">;
type Node3 = THREE.Node<"vec3">;
type Rgb = [number, number, number];

export const oasisGroundFiles = [apronAUrl, apronBUrl, apronCUrl, mosaicUrl];

const reach = 120;
const fold = 5412;
const rowStep = 0.5;
const chalk: Rgb = [0.52, 0.42, 0.29];
const ochre: Rgb = [0.4, 0.31, 0.2];
const crust: Rgb = [0.58, 0.49, 0.36];
const runoffAsphalt: Rgb = [0.115, 0.125, 0.105];
const cream: Rgb = [0.71, 0.61, 0.33];
const turfGreen: Rgb = [0.035, 0.1, 0.02];
const rubberBlack: Rgb = [0.035, 0.036, 0.034];
const stripRed: Rgb = [0.47, 0.016, 0.042];
const stripWhite: Rgb = [0.71, 0.7, 0.63];
const stripBlock = 5;
const grainTile = 3.1;
const grainMean = 0.0144;

export interface OasisGroundMaps {
  soil: THREE.Texture;
  grain: THREE.Texture;
  pavement: THREE.Texture;
  grass: THREE.Texture;
  streaks: THREE.Texture;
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

function flatStrip(paint: Node3, s: Node): Node3 {
  const key = smoothstep(0.12, 0.28, paint.x.sub(paint.y.mul(4)));
  const phase = s.div(stripBlock).fract();
  const soft = fwidth(s.div(stripBlock)).max(1e-4);
  const white = smoothstep(
    float(0.5).sub(soft),
    float(0.5).add(soft),
    phase,
  ).mul(smoothstep(float(1).sub(soft.mul(2)), float(1), phase).oneMinus());
  const blocks = mix(vec3(...stripRed), vec3(...stripWhite), white);
  return mix(paint, blocks, key);
}

function desert(soil: THREE.Texture) {
  const world = positionWorld.xy;
  const sheet = texture(soil, world.div(241)).toVar();
  const patch = texture(soil, world.mul(vec2(0.023, 0.017)).add(0.31)).toVar();
  const mid = texture(soil, world.div(9.7)).toVar();
  const chips = texture(soil, world.div(1.31)).toVar();
  const fine = texture(soil, world.div(0.37)).toVar();
  const mineral = sheet.r.mul(0.55).add(patch.r.mul(0.45));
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
  return {
    colour: base.mul(pigment),
    relief: pebbles.mul(0.07).add(mid.r.sub(0.5).mul(0.02)),
    roughness: float(0.9).sub(smoothstep(0.55, 0.85, patch.a).mul(0.08)),
  };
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
  const ground = desert(maps.soil);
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
  cover(
    turf,
    vec3(...turfGreen)
      .mul(blades.dot(vec3(1 / 3)).mul(2.2))
      .mul(mowed.sub(0.5).mul(0.25).add(1)),
    0.85,
    blades.g.mul(0.04),
  );
  const asphalt = edge(surface.r);
  cover(
    asphalt,
    vec3(...runoffAsphalt)
      .mul(mix(float(1), grain, 0.55))
      .mul(mix(float(1), finish.tone, 0.4)),
    0.88,
    finish.relief.mul(0.6),
  );
  const sealedCream = edge(surface.g);
  const worn = (colour: Node3) =>
    mix(colour, vec3(...cream).mul(0.82), finish.chips.mul(0.35)).mul(
      mix(float(1), grain, 0.12),
    );
  cover(sealedCream, worn(vec3(...cream)), 0.82, finish.relief.mul(0.5));
  const mural = edge(extra.r);
  cover(mural, worn(flatStrip(paint, s)), 0.8, finish.relief.mul(0.5));
  const sealed = asphalt.max(sealedCream).max(mural);
  const marks = texture(maps.streaks, vec2(lateral.div(0.9), s.div(23))).r;
  const rubber = extra.b
    .mul(smoothstep(0.35, 0.75, marks))
    .mul(sealed)
    .mul(0.75);
  colour = mix(colour, vec3(...rubberBlack), rubber);
  roughness = mix(roughness, float(0.6), rubber);
  made.colorNode = colour;
  made.normalNode = screenBump(relief, 1);
  made.roughnessNode = roughness;
  return { sealed, gravel: float(0) };
}
