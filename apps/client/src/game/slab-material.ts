import type * as THREE from "three/webgpu";
import {
  exp,
  float,
  fract,
  fwidth,
  mx_noise_float,
  smoothstep,
  uv,
  vec2,
  vec3,
} from "three/tsl";
import { floodSheen } from "./pavement.ts";
import { cityGlow } from "./street-city.ts";

export interface SlabLook {
  tone: number[];
  wear: number;
  box: number;
}

const laneSheen = [0.012, 0.0135, 0.015];
const slabUnit = 3;
const slabAcross = 4.5;
const slabAlong = 5;
const wheelTrack = 0.8;
const wheelWide = 0.34;

export function laneAsphalt(
  made: THREE.MeshStandardNodeMaterial,
  [r = 1, g = 1, b = 1]: number[],
  pavement: THREE.Texture,
): void {
  if (!made.colorNode) return;
  made.colorNode = (made.colorNode as THREE.Node<"vec3">).mul(vec3(r, g, b));
  const [x = 0, y = 0, z = 0] = laneSheen;
  made.emissiveNode = vec3(x, y, z).mul(floodSheen(pavement)).mul(cityGlow);
}

function joint(metres: THREE.Node<"float">, pitch: number) {
  const cell = metres.div(pitch);
  const gap = fract(cell).sub(0.5).abs().oneMinus().sub(0.5).mul(pitch);
  return smoothstep(0.035, 0.012, gap).mul(
    smoothstep(0.03, 0.004, fwidth(cell)),
  );
}

export function slabs(
  made: THREE.MeshStandardNodeMaterial,
  { tone, wear, box }: SlabLook,
): void {
  if (!made.colorNode) return;
  const [r = 1, g = 1, b = 1] = tone;
  const across = uv().x.mul(slabUnit);
  const along = uv().y.mul(slabUnit);
  const seam = joint(across, slabAcross).max(joint(along, slabAlong));
  const stain = mx_noise_float(vec2(across.mul(0.55), along.mul(0.23)))
    .mul(0.1)
    .add(0.95);
  const scuff = mx_noise_float(vec2(across.mul(2.6), along.mul(0.11)));
  const wheel = across.sub(box).abs().sub(wheelTrack).div(wheelWide);
  const line = exp(wheel.mul(wheel).negate()).mul(
    mx_noise_float(vec2(across.mul(3.1), along.mul(0.16)))
      .mul(0.5)
      .add(0.6),
  );
  const rubber = smoothstep(0.1, 0.62, scuff).add(line).mul(wear).clamp(0, 0.7);
  made.colorNode = (made.colorNode as THREE.Node<"vec3">)
    .mul(vec3(r, g, b))
    .mul(stain)
    .mul(float(1).sub(rubber))
    .mul(float(1).sub(seam.mul(0.5)));
}
