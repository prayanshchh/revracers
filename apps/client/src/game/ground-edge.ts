import type * as THREE from "three/webgpu";
import {
  float,
  fwidth,
  mix,
  mx_noise_float,
  positionWorld,
  smoothstep,
} from "three/tsl";

type Share = THREE.Node<"float">;
type Colour = THREE.Node<"vec3">;

export const edgeShape = {
  breakup: 0.19,
  soilFrom: 0.07,
  gritTo: 0.93,
  seam: 0.085,
  minimum: 0.012,
  sharpness: 0.7,
  nearFootprint: 0.05,
  farFootprint: 0.32,
};

export interface EdgeProfile {
  cover: number;
  soil: number;
  grit: number;
  seam: number;
}

function ramp(from: number, to: number, value: number): number {
  const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
}

export function shiftedField(field: number, wobble: number): number {
  return field + wobble * edgeShape.breakup * 4 * field * (1 - field);
}

export function edgeProfile(
  field: number,
  wobble: number,
  footprint = 0,
): EdgeProfile {
  const shifted = shiftedField(field, wobble);
  const width = Math.max(footprint * edgeShape.sharpness, edgeShape.minimum);
  const cover = ramp(0.5 - width, 0.5 + width, shifted);
  return {
    cover,
    soil: ramp(edgeShape.soilFrom, 0.5, shifted) * (1 - cover),
    grit: (1 - ramp(0.5, edgeShape.gritTo, shifted)) * cover,
    seam:
      1 - ramp(edgeShape.seam * 0.35, edgeShape.seam, Math.abs(shifted - 0.5)),
  };
}

export interface EdgeBands {
  shift: Share;
  cover: Share;
  soil: Share;
  grit: Share;
  seam: Share;
}

export interface EdgeNoise {
  wobble: Share;
  patch: Share;
  near: Share;
}

export function edgeNoise(): EdgeNoise {
  const world = positionWorld.xy;
  return {
    wobble: mx_noise_float(world.mul(2.3))
      .mul(0.62)
      .add(mx_noise_float(world.mul(9.7)).mul(0.38)),
    patch: mx_noise_float(world.mul(0.27).add(7.3)),
    near: smoothstep(
      edgeShape.nearFootprint,
      edgeShape.farFootprint,
      fwidth(world).length(),
    ).oneMinus(),
  };
}

function weatheredEdge(
  mask: THREE.Node,
  minimum = edgeShape.minimum,
  noise = edgeNoise(),
): EdgeBands {
  const field = (mask as Share).clamp(0, 1);
  const { wobble, patch, near } = noise;
  const shift = wobble
    .mul(edgeShape.breakup * 4)
    .mul(field.mul(field.oneMinus()));
  const shifted = field.add(shift);
  const width = fwidth(shifted).mul(edgeShape.sharpness).max(minimum);
  const cover = smoothstep(
    float(0.5).sub(width),
    float(0.5).add(width),
    shifted,
  );
  return {
    shift,
    cover,
    soil: smoothstep(edgeShape.soilFrom, 0.5, shifted)
      .mul(cover.oneMinus())
      .mul(smoothstep(-0.55, 0.25, patch))
      .mul(near),
    grit: smoothstep(0.5, edgeShape.gritTo, shifted)
      .oneMinus()
      .mul(cover)
      .mul(smoothstep(-0.35, 0.5, patch.negate()).mul(0.7).add(0.3))
      .mul(near),
    seam: smoothstep(
      edgeShape.seam * 0.35,
      edgeShape.seam,
      shifted.sub(0.5).abs(),
    )
      .oneMinus()
      .mul(near),
  };
}

export const vergeShape = {
  reach: 0.17,
  wander: 0.07,
  onset: 0.008,
  seam: 0.03,
  breakup: 0.22,
};

export interface VergeWear {
  soil: number;
  seam: number;
}

export function vergeWear(beyond: number, wobble: number): VergeWear {
  const onGrass = ramp(0, vergeShape.onset, beyond);
  const reach = vergeShape.reach + vergeShape.wander * wobble;
  const worn = (1 - ramp(0.2 * reach, reach, beyond)) * onGrass;
  return {
    soil: worn * ramp(0.1, 0.5, worn + wobble * vergeShape.breakup),
    seam: (1 - ramp(vergeShape.seam * 0.4, vergeShape.seam, beyond)) * onGrass,
  };
}

export interface VergeBands {
  soil: Share;
  seam: Share;
}

export function vergeBands(beyond: THREE.Node, noise: EdgeNoise): VergeBands {
  const metres = beyond as Share;
  const { wobble, near } = noise;
  const onGrass = smoothstep(0, vergeShape.onset, metres);
  const reach = wobble.mul(vergeShape.wander).add(vergeShape.reach);
  const worn = smoothstep(reach.mul(0.2), reach, metres)
    .oneMinus()
    .mul(onGrass);
  return {
    soil: worn
      .mul(smoothstep(0.1, 0.5, worn.add(wobble.mul(vergeShape.breakup))))
      .mul(near),
    seam: smoothstep(vergeShape.seam * 0.4, vergeShape.seam, metres)
      .oneMinus()
      .mul(onGrass)
      .mul(near),
  };
}

export function metricEdge(
  distance: THREE.Node,
  reach: number,
  noise = edgeNoise(),
): EdgeBands {
  return weatheredEdge(
    (distance as Share).div(reach * 2).add(0.5),
    edgeShape.minimum,
    noise,
  );
}

export interface FieldEdge {
  bands: EdgeBands;
  cut: (mask: THREE.Node) => Share;
}

export function fieldEdge(
  field: THREE.Node,
  span: number,
  reach: number,
  crisp: (mask: Share) => THREE.Node,
): FieldEdge {
  const bands = metricEdge((field as Share).sub(0.5).mul(span), reach);
  const nudge = bands.shift.mul((reach * 2) / span);
  return {
    bands,
    cut: (mask) => crisp((mask as Share).add(nudge)) as Share,
  };
}

export interface EdgeLook {
  soil: Colour;
  grit: Colour;
  soilShare: number;
  gritShare: number;
  seamShade: number;
}

export function dressEdge(
  colour: Colour,
  bands: EdgeBands,
  look: EdgeLook,
): Colour {
  const worn = mix(colour, look.soil, bands.soil.mul(look.soilShare));
  const dusted = mix(worn, look.grit, bands.grit.mul(look.gritShare));
  return dusted.mul(bands.seam.mul(-look.seamShade).add(1));
}

export function edgeRoughness(roughness: THREE.Node, bands: EdgeBands): Share {
  return mix(roughness as Share, float(0.95), bands.soil.max(bands.grit));
}

export function edgeRelief(bands: EdgeBands): Share {
  return bands.seam.mul(-0.012).add(bands.grit.mul(0.004));
}
