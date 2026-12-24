import * as THREE from "three/webgpu";
import {
  attribute,
  cameraPosition,
  exp,
  float,
  floor,
  fract,
  fwidth,
  mix,
  modelViewMatrix,
  modelWorldMatrixInverse,
  mx_noise_float,
  normalLocal,
  normalView,
  positionLocal,
  positionView,
  positionViewDirection,
  sin,
  smoothstep,
  step,
  transpose,
  uv,
  varying,
  vec2,
  vec3,
  vec4,
} from "three/tsl";
import { dampness, type Value } from "./finish-coat.ts";
import { screenBump } from "./track-surface.ts";
import { keepMirrorMask } from "./mirror-mask.ts";

export interface MastClimate {
  dirt: [number, number, number];
  dust: number;
  rust: number;
  moss: number;
  zinc: [number, number, number];
}

function roll(value: Value, salt: number): Value {
  return fract(sin(value.mul(91.7).add(salt)).mul(4375.85));
}

function mark() {
  return varying(attribute("mastMark", "vec2"));
}

const apronWide = 1.75;

type Tone = [number, number, number];

export function mastCoat(
  climate: MastClimate,
  glow: Value,
  tint: Tone,
): THREE.Material {
  const m = new THREE.MeshStandardNodeMaterial();
  m.name = "mast metal";
  const data = attribute("mast", "vec4");
  const kind = varying(floor(data.x));
  const batch = varying(fract(data.x));
  const wear = varying(data.z);
  const lit = varying(data.w);
  const own = mark();
  const seed = own.x;
  const tall = own.y;
  const grown = varying(step(data.y, -0.999));
  const plain = varying(data.y);
  const low = varying(step(data.y, 12));
  const h = mix(plain, plain.add(1).negate().mul(tall), grown);
  const along = mix(uv().y, uv().y.mul(tall), grown);
  const only = (n: number) => step(kind.sub(n).abs(), 0.5);
  const [concrete, dark, cable, alloy] = [only(1), only(2), only(3), only(4)];
  const at = vec2(uv().x.add(seed.mul(17)), along.add(seed.mul(31)));
  const close = smoothstep(0.09, 0.012, fwidth(at.x).max(fwidth(at.y)));
  const broad = mx_noise_float(
    at.mul(mix(vec2(1.4, 0.34), vec2(1.7, 1.5), concrete)),
  );
  const drawn = mx_noise_float(
    at.mul(mix(vec2(11, 0.42), vec2(5.3, 4.7), concrete)),
  );
  const fine = mx_noise_float(at.mul(vec2(23, 19))).mul(close);
  const batchTone = roll(batch.add(seed), 3.1).sub(0.5);
  const zinc = vec3(...climate.zinc).mul(
    float(1)
      .add(batchTone.mul(0.2))
      .add(broad.mul(0.13))
      .add(fine.mul(0.1))
      .add(drawn.mul(0.05)),
  );
  const cement = vec3(0.47, 0.462, 0.44).mul(
    float(1)
      .add(batchTone.mul(0.18))
      .add(broad.mul(0.16))
      .add(drawn.mul(0.16))
      .add(fine.mul(0.14))
      .sub(smoothstep(0.42, 0.62, fine).mul(0.2)),
  );
  const housing = vec3(0.235, 0.24, 0.245).mul(
    float(1).add(batchTone.mul(0.24)).add(drawn.mul(0.1)),
  );
  const bare = mix(
    mix(mix(mix(zinc, cement, concrete), vec3(0.075), dark), vec3(0.03), cable),
    housing,
    alloy,
  );
  const top = smoothstep(0.55, 0.9, normalLocal.y);
  const splash = smoothstep(
    broad.mul(0.35).add(fine.mul(0.2)).add(0.95),
    0.1,
    h,
  );
  const settled = top
    .mul(low.mul(0.45).add(0.15))
    .add(smoothstep(0.25, 0.8, broad).mul(low.mul(0.14).add(0.04)));
  const dusty = splash
    .mul(mix(float(0.55), float(0.34), concrete))
    .max(settled.mul(climate.dust))
    .clamp(0, 0.8);
  const bite = smoothstep(
    0.62,
    1.1,
    wear.add(fine.mul(0.5)).add(roll(seed, 7.7).mul(0.35)),
  ).mul(climate.rust);
  const damp = smoothstep(0.05, 0.6, broad.add(drawn.mul(0.5)))
    .mul(smoothstep(6, 0.4, h))
    .mul(climate.moss);
  const dirt = vec3(...climate.dirt);
  const soiled = mix(bare, dirt.mul(fine.mul(0.3).add(1)), dusty);
  const mossy = mix(soiled, vec3(0.075, 0.095, 0.05), damp);
  const colour = mix(mossy, vec3(0.2, 0.095, 0.045), bite).mul(
    dampness.mul(concrete.mul(0.25).add(0.1)).oneMinus(),
  );
  m.colorNode = colour;
  const matt = dusty.max(bite).max(concrete).max(dark.mul(0.6));
  m.roughnessNode = mix(
    float(0.44).add(fine.mul(0.14)).add(broad.mul(0.08)),
    float(0.92),
    matt,
  ).sub(dampness.mul(0.22));
  m.metalnessNode = mix(float(0.32), float(0.02), matt.max(cable));
  m.normalNode = screenBump(fine.mul(0.0016).add(broad.mul(0.0008)), 1);
  const facing = normalLocal.y.mul(-0.3).add(0.7);
  const skylit = smoothstep(30, 2, h).mul(0.05).add(0.075).mul(facing);
  m.emissiveNode = vec3(...tint)
    .mul(glow)
    .mul(colour.mul(skylit).add(lit.mul(lit).mul(vec3(0.62))));
  return m;
}

export function mastLens(
  glow: Value,
  tint: Tone,
  warm: Tone,
  peak: number,
): THREE.Material {
  const m = new THREE.MeshBasicNodeMaterial();
  m.name = "mast lens";
  const lamp = attribute("lamp", "vec2");
  const key = attribute("mastMark", "vec2").x.add(lamp.x);
  const luck = roll(key, 2.3);
  const level = varying(
    mix(float(0.74), float(1.12), roll(key, 5.9))
      .mul(step(0.011, luck))
      .mul(mix(float(0.3), float(1), step(0.026, luck))),
  );
  const shift = varying(roll(key, 8.1));
  const round = varying(lamp.y);
  const at = uv();
  const near = smoothstep(0.1, 0.02, fwidth(at.x).max(fwidth(at.y)));
  const cell = at.mul(vec2(8, 4));
  const spot = fract(cell).sub(0.5).length();
  const chips = smoothstep(0.5, 0.18, spot).mul(1.15).add(0.3);
  const away = at.sub(0.5).length().mul(2);
  const reflector = exp(away.mul(away).mul(-9))
    .mul(1.9)
    .add(
      smoothstep(0.2, 0.75, away)
        .mul(smoothstep(1, 0.8, away))
        .mul(0.6),
    )
    .add(0.24);
  const dust = smoothstep(0.42, 0, at.y.add(shift.mul(0.12))).mul(0.34);
  const texture = mix(chips, reflector, round).mul(dust.oneMinus());
  const facing = normalView.dot(positionViewDirection).max(0);
  const lobe = mix(float(0.1), float(1), smoothstep(0.02, 0.72, facing));
  const colour = mix(vec3(...tint), vec3(...warm), shift.mul(shift));
  m.colorNode = colour
    .mul(
      glow
        .mul(level)
        .mul(lobe)
        .mul(peak)
        .mul(mix(float(1), texture, near)),
    )
    .add(vec3(0.05, 0.055, 0.06).mul(texture.mul(0.4).add(0.6)));
  return m;
}

export function apronShape(): THREE.BufferGeometry {
  return new THREE.RingGeometry(0.2, apronWide, 14, 1).rotateX(-Math.PI / 2);
}

export function apronSoil(climate: MastClimate): THREE.Material {
  const m = new THREE.MeshStandardNodeMaterial({
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -8,
    roughness: 0.97,
  });
  m.name = "mast apron";
  const seed = attribute("mastMark", "vec2").x;
  const at = positionLocal.xz.mul(0.93).add(seed.mul(19));
  const broad = mx_noise_float(at);
  const fine = mx_noise_float(at.mul(7.3));
  const away = uv().sub(0.5).length().mul(2);
  m.colorNode = vec3(...climate.dirt).mul(
    fine.mul(0.13).add(broad.mul(0.2)).add(0.8),
  );
  m.opacityNode = smoothstep(
    1,
    0.32,
    away.add(broad.mul(0.42)).add(fine.mul(0.07)),
  )
    .mul(smoothstep(1, 0.86, away))
    .mul(0.82);
  return m;
}

export interface GlowLook {
  tint: Tone;
  radius: number;
  tilt: number;
  core: [number, number];
  veil: [number, number];
}

export function haloShape(radius: number, tilt: number): THREE.BufferGeometry {
  const mesh = new THREE.PlaneGeometry(0, 0).rotateX(tilt);
  mesh.boundingSphere = new THREE.Sphere(
    new THREE.Vector3(),
    Math.hypot(radius, radius, 0.36),
  );
  return mesh;
}

function clearing(near: number, far: number) {
  return smoothstep(near, far, varying(positionView.length()));
}

function additive(name: string) {
  const material = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
  });
  material.name = name;
  keepMirrorMask(material, true);
  return material;
}

export function haloGlow(glow: Value, look: GlowLook): THREE.Material {
  const material = additive("mast halo");
  const disc = uv().mul(2).sub(1);
  const offset = vec4(disc.mul(look.radius), 0.36, 0);
  material.positionNode = positionLocal.add(
    transpose(modelViewMatrix).mul(offset).xyz,
  );
  const aim = normalView.dot(positionViewDirection);
  const strength = smoothstep(-0.12, 0.68, aim).mul(clearing(7, 34));
  const r2 = disc.dot(disc);
  const core = exp(r2.mul(-look.core[0])).mul(look.core[1]);
  const veil = exp(r2.mul(-look.veil[0])).mul(look.veil[1]);
  material.colorNode = vec3(...look.tint).mul(
    glow
      .mul(strength)
      .mul(core.add(veil))
      .mul(smoothstep(1, 0.7, r2)),
  );
  return material;
}

export interface BeamLook {
  tint: Tone;
  reach: number;
  start: number;
  spread: number;
  tilt: number;
  power: number;
}

const beamRows = 5;

export function beamShape({ reach, tilt }: BeamLook): THREE.BufferGeometry {
  const position: number[] = [];
  const normal: number[] = [];
  const at: number[] = [];
  const index: number[] = [];
  const [down, out] = [-Math.sin(tilt), Math.cos(tilt)];
  for (let row = 0; row <= beamRows; row++)
    for (const side of [0, 1]) {
      const t = row / beamRows;
      position.push(0, down * reach * t, out * reach * t);
      normal.push(0, down, out);
      at.push(side, t);
    }
  for (let row = 0; row < beamRows; row++) {
    const a = row * 2;
    index.push(a, a + 1, a + 3, a, a + 3, a + 2);
  }
  const mesh = new THREE.BufferGeometry();
  mesh.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  mesh.setAttribute("normal", new THREE.Float32BufferAttribute(normal, 3));
  mesh.setAttribute("uv", new THREE.Float32BufferAttribute(at, 2));
  mesh.setIndex(index);
  mesh.boundingSphere = new THREE.Sphere(
    new THREE.Vector3(0, (down * reach) / 2, (out * reach) / 2),
    reach * 0.75,
  );
  return mesh;
}

export function beamGlow(glow: Value, look: BeamLook): THREE.Material {
  const material = additive("mast beam");
  material.side = THREE.DoubleSide;
  const across = uv().x.mul(2).sub(1);
  const t = uv().y;
  const eye = modelWorldMatrixInverse.mul(vec4(cameraPosition, 1)).xyz;
  const view = eye.sub(positionLocal);
  const axis = normalLocal.normalize();
  const side = axis.cross(view.normalize()).normalize();
  const half = t.mul(look.spread).add(look.start);
  material.positionNode = positionLocal.add(side.mul(across.mul(half)));
  const toward = varying(axis.dot(view.normalize()));
  const phase = smoothstep(-0.75, 0.95, toward).mul(0.85).add(0.15);
  const seed = varying(attribute("mastMark", "vec2").x);
  const rays = mx_noise_float(
    vec2(across.mul(1.9).add(seed.mul(41)), t.mul(0.4).add(seed.mul(13))),
  )
    .mul(t.oneMinus().mul(0.3))
    .add(1);
  const sides = exp(across.mul(across).mul(-3.2)).sub(0.041).max(0);
  const fall = exp(t.mul(-2.6)).mul(smoothstep(1, 0.35, t));
  const open = smoothstep(0, 0.045, t);
  material.colorNode = vec3(...look.tint).mul(
    glow
      .mul(look.power)
      .mul(phase)
      .mul(rays)
      .mul(sides)
      .mul(fall)
      .mul(open)
      .mul(clearing(5, 30))
      .mul(clearing(420, 90))
      .mul(dampness.mul(1.6).add(1))
      .mul(roll(seed, 4.4).mul(0.5).add(0.75)),
  );
  return material;
}

export function beaconGlow(glow: Value, peak: number): THREE.Material {
  const material = new THREE.MeshBasicNodeMaterial();
  material.colorNode = vec3(1, 0.06, 0.03).mul(glow.mul(peak).add(0.25));
  return material;
}
