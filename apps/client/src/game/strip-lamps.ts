import * as THREE from "three/webgpu";
import {
  float,
  floor,
  fract,
  fwidth,
  mix,
  sin,
  smoothstep,
  step,
  uv,
  vec3,
} from "three/tsl";
import { cityGlow } from "./street-city.ts";

interface Battens {
  pitch: number;
  share: number;
  peak: number;
  unlit: number;
}

export function stripLamps(look: Battens): THREE.MeshBasicNodeMaterial {
  const material = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
  const at = uv().x.div(look.pitch);
  const id = floor(at);
  const roll = (salt: number) =>
    fract(sin(id.mul(12.99).add(salt)).mul(4375.5));
  const wide = fwidth(at);
  const from = fract(at).sub(0.5).abs().mul(2);
  const lit = smoothstep(wide.add(look.share), float(look.share), from);
  const luck = roll(1.7);
  const level = mix(float(0.72), float(1.12), roll(4.1))
    .mul(step(0.012, luck))
    .mul(mix(float(0.35), float(1), step(0.03, luck)));
  const blurred = smoothstep(0.25, 0.8, wide);
  const strength = mix(lit.mul(level), float(look.share * 0.9), blurred);
  const tone = mix(vec3(0.96, 0.98, 1), vec3(1, 0.93, 0.8), roll(8.3));
  material.colorNode = tone.mul(
    cityGlow.mul(look.peak).mul(strength).add(look.unlit),
  );
  return material;
}
