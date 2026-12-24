import * as THREE from "three/webgpu";
import { exp, uv, vec3, mix, smoothstep } from "three/tsl";
import { cityGlow } from "./street-city.ts";

const lensPeak = 9;

export function lampLens(): THREE.MeshBasicNodeMaterial {
  const material = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
  material.name = "track lamp lens";
  const at = uv().sub(0.5).mul(2);
  const level = uv(1).x;
  const warmth = uv(1).y;
  const core = exp(at.dot(at).mul(-1.6)).mul(0.75).add(0.4);
  const grime = smoothstep(0.75, 1.05, at.x.abs().max(at.y.abs())).mul(0.45);
  const white = mix(
    vec3(0.93, 0.96, 1),
    vec3(1, 0.86, 0.64),
    warmth.mul(warmth).min(1),
  );
  material.colorNode = mix(
    white,
    vec3(1, 0.46, 0.13),
    smoothstep(1, 1.9, warmth),
  ).mul(
    cityGlow.mul(level.mul(level)).mul(core.sub(grime)).mul(lensPeak).add(0.07),
  );
  return material;
}
