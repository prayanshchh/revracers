import * as THREE from "three/webgpu";
import {
  exp,
  float,
  mix,
  modelViewMatrix,
  positionLocal,
  transpose,
  uv,
  vec3,
  vec4,
} from "three/tsl";
import { cityGlow } from "./street-city.ts";
import type { AreaMaterials } from "./oasis-site.ts";
import { keepMirrorMask } from "./mirror-mask.ts";

function glowMaterial() {
  const material = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  material.name = "oasis light haze";
  keepMirrorMask(material, true);
  material.forceSinglePass = true;
  const disc = uv();
  const size = uv(1).x;
  const intensity = uv(1).y;
  const offset = vec4(disc.mul(size), size.mul(0.075), 0);
  material.positionNode = positionLocal.add(
    transpose(modelViewMatrix).mul(offset).xyz,
  );
  const r = disc.dot(disc);
  const falloff = float(1).sub(r).max(0);
  const core = exp(r.mul(-185)).mul(2.3);
  const glare = exp(r.mul(-21)).mul(0.67);
  const atmosphere = exp(r.mul(-3.65)).mul(0.195);
  const star = exp(
    disc.x.mul(disc.x).mul(-8).sub(disc.y.mul(disc.y).mul(927)),
  ).mul(0.135);
  const lamp = mix(vec3(1, 0.526, 0.17), vec3(0.654, 0.801, 1), uv(2).x.min(1));
  const tone = mix(
    lamp,
    vec3(0.009, 0.088, 1.6),
    uv(2).x.sub(1).mul(2.31).clamp(0, 1),
  );
  material.colorNode = tone
    .mul(cityGlow)
    .mul(intensity)
    .mul(falloff)
    .mul(core.add(glare).add(atmosphere).add(star));
  return material;
}
export const oasisLightMaterials = (): AreaMaterials => ({
  special: { "track oasis light haze": glowMaterial() },
});
