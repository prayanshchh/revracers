import * as THREE from "three/webgpu";
import {
  attribute,
  cross,
  dot,
  float,
  max,
  mix,
  normalView,
  positionView,
  smoothstep,
  step,
  texture,
  uv,
  vec2,
  vec3,
} from "three/tsl";
import { clothUse } from "./car-wear.ts";

const gloveSheet = [2304, 2048] as const;
const suitSheet = [2048, 2048] as const;
const reachRows = 1440;
const weaveTile = 128;
const weaveStitches = 8;
const gloveStitch = 5.4;
const suitStitch = 3.1;
const cavityShare = 0.45;
const soilTint = vec3(0.045, 0.04, 0.036);
const gloveSoil = 0.26;
const suitSoil = 0.2;
const openShade = 0.85;
const wetTone = 0.66;
const wetGloss = 0.72;
const skinTilt = 0.44;
const steel = vec3(0.58, 0.585, 0.6);

export interface ClothMaps {
  glove: THREE.Texture;
  gloveNormal: THREE.Texture;
  suit: THREE.Texture;
  suitNormal: THREE.Texture;
  suitReach: THREE.Texture | null;
}

type Pair = THREE.Node<"vec2">;
type Scalar = THREE.Node<"float">;

let weave: THREE.DataTexture | null = null;

function stitchHeight(x: number, y: number): number {
  const column = x * weaveStitches;
  const row = y * weaveStitches;
  const u = (column % 1) - 0.5;
  const v = row % 1;
  const lean = Math.abs(u) * 0.9;
  const rise = (((v - lean) % 1) + 1) % 1;
  const loop = Math.sin(rise * Math.PI) ** 0.8;
  const leg = Math.exp(-(((Math.abs(u) - 0.24) / 0.15) ** 2));
  return leg * (0.45 + 0.55 * loop);
}

function weaveMap(): THREE.DataTexture {
  if (weave) return weave;
  const size = weaveTile;
  const height = new Float32Array(size * size);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++)
      height[y * size + x] = stitchHeight((x + 0.5) / size, (y + 0.5) / size);
  const at = (x: number, y: number) =>
    height[((y + size) % size) * size + ((x + size) % size)] ?? 0;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * 2.4;
      const dy = (at(x, y + 1) - at(x, y - 1)) * 2.4;
      const length = Math.hypot(dx, dy, 1);
      const k = (y * size + x) * 4;
      data[k] = Math.round((0.5 - (dx / length) * 0.5) * 255);
      data[k + 1] = Math.round((0.5 - (dy / length) * 0.5) * 255);
      data[k + 2] = Math.round(at(x, y) * 255);
      data[k + 3] = 255;
    }
  weave = new THREE.DataTexture(data, size, size);
  weave.wrapS = weave.wrapT = THREE.RepeatWrapping;
  weave.magFilter = THREE.LinearFilter;
  weave.minFilter = THREE.LinearMipmapLinearFilter;
  weave.generateMipmaps = true;
  weave.anisotropy = 8;
  weave.needsUpdate = true;
  return weave;
}

function facing(
  q0: THREE.Node<"vec3">,
  q1: THREE.Node<"vec3">,
): THREE.Node<"vec3"> {
  const face = cross(q0, q1).normalize();
  const flat = face.mul(dot(face, positionView).sign().negate());
  const trust = smoothstep(0.1, 0.45, dot(normalView, flat));
  return mix(flat, normalView, trust).normalize();
}

function bent(sheet: Pair, tilt: Pair): THREE.Node<"vec3"> {
  const q0 = positionView.dFdx();
  const q1 = positionView.dFdy();
  const s0 = sheet.dFdx();
  const s1 = sheet.dFdy();
  const n = facing(q0, q1);
  const a = cross(q1, n);
  const b = cross(n, q0);
  const t = a.mul(s0.x).add(b.mul(s1.x));
  const u = a.mul(s0.y).add(b.mul(s1.y));
  const scale = max(max(dot(t, t), dot(u, u)), 1e-20).inverseSqrt();
  const rise = tilt.dot(tilt).oneMinus().max(0.05).sqrt();
  return t
    .mul(scale.mul(tilt.x))
    .add(u.mul(scale.mul(tilt.y)))
    .add(n.mul(rise))
    .normalize();
}

function mirrored(sheet: readonly [number, number]) {
  const at = uv();
  return {
    at,
    half: vec2(at.x.mul(2), at.y),
    pixels: at.mul(vec2(sheet[0], sheet[1])),
  };
}

interface Cloth {
  colour: THREE.Node<"vec3">;
  tilt: Pair;
  shade: Scalar;
  soil: number;
  stitch: number;
  roughness: Scalar;
  metalness: Scalar;
  woven: Scalar;
}

function wear(
  material: THREE.MeshPhysicalNodeMaterial,
  pixels: Pair,
  cloth: Cloth,
  wetness: Scalar,
): void {
  const knit = texture(weaveMap(), pixels.div(cloth.stitch * weaveStitches));
  const loops = mix(float(0.86), float(1.1), knit.b);
  const soil = clothUse().mul(cloth.soil).mul(cloth.woven);
  const wet = wetness.mul(cloth.woven);
  const cavity = mix(float(1), cloth.shade, cavityShare);
  material.colorNode = mix(cloth.colour, soilTint, soil)
    .mul(mix(float(1), loops, cloth.woven))
    .mul(cavity)
    .mul(mix(float(1), float(wetTone), wet));
  material.normalNode = bent(
    pixels,
    cloth.tilt.add(
      knit.xy
        .sub(0.5)
        .mul(2 * skinTilt)
        .mul(cloth.woven),
    ),
  );
  material.aoNode = cloth.shade;
  material.roughnessNode = mix(cloth.roughness, float(wetGloss), wet);
  material.metalnessNode = cloth.metalness;
}

function finish(): Pair {
  return attribute<"vec4">("_dress", "vec4").xy;
}

export function gloveCloth(
  material: THREE.MeshPhysicalNodeMaterial,
  maps: ClothMaps,
  wetness: Scalar,
): void {
  const { at, half, pixels } = mirrored(gloveSheet);
  const relief = texture(maps.gloveNormal, half);
  wear(
    material,
    pixels,
    {
      colour: texture(maps.glove, at).rgb,
      tilt: relief.xy.sub(0.5).mul(2),
      shade: relief.z.mul(finish().y),
      soil: gloveSoil,
      stitch: gloveStitch,
      roughness: float(0.93),
      metalness: float(0),
      woven: float(1),
    },
    wetness,
  );
}

export function suitCloth(
  material: THREE.MeshPhysicalNodeMaterial,
  maps: ClothMaps,
  folds: Pair,
  wetness: Scalar,
): void {
  const { at, half, pixels } = mirrored(suitSheet);
  const relief = texture(maps.suitNormal, half);
  const dress = finish();
  const kind = dress.x;
  const opened = mix(folds.x, folds.y, step(0.5, at.x)).mul(
    step(at.y, (reachRows - 8) / suitSheet[1]),
  );
  const reached = maps.suitReach
    ? mix(
        relief.xy,
        texture(maps.suitReach, half.mul(vec2(1, suitSheet[1] / reachRows))).xy,
        opened,
      )
    : relief.xy;
  const creased = relief.z.mul(dress.y);
  const metal = smoothstep(0.9, 0.95, kind);
  const hard = smoothstep(0.4, 0.45, kind);
  const web = smoothstep(0.1, 0.2, kind);
  wear(
    material,
    pixels,
    {
      colour: mix(texture(maps.suit, at).rgb, steel, metal.mul(0.4)),
      tilt: reached.sub(0.5).mul(2),
      shade: mix(creased, max(creased, float(openShade)), opened),
      soil: suitSoil,
      stitch: suitStitch,
      roughness: mix(mix(float(0.84), float(0.7), web), float(0.32), hard),
      metalness: metal,
      woven: web.oneMinus(),
    },
    wetness,
  );
}
