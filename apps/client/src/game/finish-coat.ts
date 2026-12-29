import type * as THREE from "three/webgpu";
import {
  fract,
  fwidth,
  materialColor,
  mix,
  normalLocal,
  normalViewGeometry,
  positionLocal,
  positionViewDirection,
  smoothstep,
  step,
  texture,
  vec2,
  vec3,
  renderGroup,
  uniform,
} from "three/tsl";

import { smearedTexture } from "./nearby-blur.ts";

export type Surface = THREE.MeshStandardNodeMaterial;
export type Value = THREE.Node<"float">;
export const dampness = uniform(0).setGroup(renderGroup);

export type Colour = THREE.Node<"vec3">;

export function emission(material: Surface) {
  return (material.emissiveNode ?? vec3(0)) as THREE.Node<"vec3">;
}

export function shade(material: Surface, tone: Value) {
  material.colorNode = (material.colorNode ?? materialColor).mul(tone);
  if (material.emissiveNode)
    material.emissiveNode = emission(material).mul(tone);
}

function metres() {
  const n = normalLocal.abs();
  const across = mix(positionLocal.x, positionLocal.z, step(n.z, n.x));
  return mix(vec2(across, positionLocal.y), positionLocal.xz, step(0.72, n.y));
}

export function joint(cell: Value, width: number) {
  const distance = fract(cell.add(0.5)).sub(0.5).abs();
  const edge = fwidth(cell);
  return smoothstep(edge.add(width), 0, distance).mul(
    smoothstep(width * 6, width, edge),
  );
}

export function finishCoat(map: THREE.Texture, beside = false) {
  const read = beside ? smearedTexture : texture;
  const plane = metres();
  const flake = read(map, plane.div(3.6));
  const stains = read(map, plane.mul(vec2(0.34, 0.085)));
  const grit = flake.r.sub(0.5);
  const run = stains.g.sub(0.5);
  const facing = normalViewGeometry
    .dot(positionViewDirection)
    .abs()
    .clamp(0, 1);
  const graze = facing.oneMinus().pow(3);
  const grain = (at: THREE.Node<"vec2">) => texture(map, at);
  return { plane, grit, run, graze, grain };
}

export type Coat = ReturnType<typeof finishCoat>;

export function tinted(material: Surface, colour: Colour, share: Value) {
  const base = (material.colorNode ?? materialColor) as Colour;
  material.colorNode = mix(base, colour, share);
}
