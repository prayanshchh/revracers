import * as THREE from "three/webgpu";
import {
  float,
  floor,
  fract,
  fwidth,
  hash,
  mix,
  mx_noise_float,
  smoothstep,
  texture,
  uv,
  vec2,
  vec3,
} from "three/tsl";

import { ribPitch } from "./kerb-shape.ts";
import { paintedFinish } from "./pavement.ts";
import { screenBump } from "./track-surface.ts";

type FloatNode = THREE.Node<"float">;
type ColourNode = THREE.Node<"vec3">;

export interface KerbPaint {
  red: [number, number, number];
  white: [number, number, number];
  edge?: [number, number, number];
  edgeWidth?: number;
}

const defaultRed: [number, number, number] = [0.52, 0.07, 0.068];
const defaultWhite: [number, number, number] = [0.74, 0.74, 0.71];
const concreteGrey = vec3(0.25, 0.24, 0.225);
const rubberBlack = vec3(0.028, 0.026, 0.025);
const sandTan = vec3(0.36, 0.27, 0.16);
const dirtBrown = vec3(0.15, 0.115, 0.075);
const jointDirt = vec3(0.06, 0.055, 0.05);
const faceGrime = vec3(0.09, 0.08, 0.065);
const grooveShare = 0.36;
const blockJoint = 0.005;
const flatGrooveWidth = 0.012;

function aa(edge: number, value: FloatNode): FloatNode {
  const width = fwidth(value).max(1e-4);
  return smoothstep(float(edge).sub(width), float(edge).add(width), value);
}

function noise(x: FloatNode, y: FloatNode, salt: number): FloatNode {
  return mx_noise_float(vec2(x, y).add(salt)).mul(0.5).add(0.5);
}

function blocks(
  colours: KerbPaint | null,
  across: FloatNode,
  phase: FloatNode,
): ColourNode {
  const red = vec3(...(colours?.red ?? defaultRed));
  const white = vec3(...(colours?.white ?? defaultWhite));
  const whiteBlock = aa(0.5, phase).mul(float(1).sub(aa(0.997, phase)));
  const painted = mix(red, white, whiteBlock);
  if (!colours?.edge) return painted;
  return mix(
    vec3(...colours.edge),
    painted,
    aa(colours.edgeWidth ?? 0, across),
  );
}

function ribs(ribbed: FloatNode, metres: FloatNode) {
  const phase = fract(metres.div(ribPitch));
  const inGroove = float(1)
    .sub(smoothstep(grooveShare - 0.06, grooveShare - 0.01, phase))
    .mul(smoothstep(0.0, 0.05, phase))
    .mul(ribbed);
  const toFlat = phase.sub(0.5).abs().mul(ribPitch);
  const line = float(1)
    .sub(smoothstep(flatGrooveWidth * 0.4, flatGrooveWidth, toFlat))
    .mul(float(1).sub(ribbed));
  const near = float(1).sub(
    smoothstep(0.05, 0.3, fwidth(metres.div(ribPitch))),
  );
  return { inGroove, line: line.mul(near) };
}

export function shadeKerb(
  material: THREE.MeshStandardNodeMaterial,
  grain: THREE.Texture,
  pavement: THREE.Texture,
  colours: KerbPaint | null = null,
): void {
  const across = uv().x;
  const along = uv().y;
  const shape = uv(1);
  const ribbed = shape.x;
  const metres = shape.y;
  const phase = fract(along);
  const concrete = texture(grain, vec2(across.mul(1.35), along.mul(4.5)))
    .rgb.dot(vec3(1 / 3))
    .div(0.0152);
  const speck = mix(float(1), concrete, 0.3);
  const joint = float(1).sub(
    smoothstep(
      0,
      blockJoint,
      phase.sub(0.5).abs().min(phase.min(phase.oneMinus())),
    ),
  );
  const { inGroove, line } = ribs(ribbed, metres);
  const ridden = float(1).sub(smoothstep(0.12, 0.78, across));
  const block = floor(along.mul(2));
  const repaired = smoothstep(0.9, 0.93, hash(block.add(17.3)))
    .mul(smoothstep(0.06, 0.1, across))
    .mul(float(1).sub(smoothstep(0.9, 0.94, across)));
  const fresh = float(1).sub(repaired.mul(0.8));
  const wear = ridden
    .mul(noise(across.mul(3), metres.mul(0.45), 2.1).mul(0.7).add(0.3))
    .mul(fresh);
  const chips = smoothstep(
    0.73,
    0.76,
    noise(across.mul(30), metres.mul(10), 9.1).add(wear.mul(0.07)),
  ).mul(fresh);
  const smear = smoothstep(
    0.5,
    0.9,
    noise(across.mul(9), metres.mul(0.32), 4.4).add(ridden.mul(0.3)),
  ).mul(ridden.mul(0.75).add(0.25));
  const lane = across
    .mul(7)
    .add(mx_noise_float(vec2(metres.mul(0.06), 1.7)).mul(1.2));
  const skid = float(1)
    .sub(smoothstep(0.05, 0.16, fract(lane).sub(0.5).abs()))
    .mul(
      smoothstep(0.52, 0.7, noise(metres.mul(0.05), floor(lane).mul(3.1), 6.2)),
    )
    .mul(ridden.add(0.2).min(1))
    .mul(fresh);
  const crackField = mx_noise_float(
    vec2(across.mul(2.2), metres.mul(0.8)).add(5.3),
  );
  const crack = float(1)
    .sub(smoothstep(0.004, 0.02, crackField.abs()))
    .mul(smoothstep(0.55, 0.7, noise(metres.mul(0.07), float(0), 8.8)))
    .mul(fresh);
  const dust = smoothstep(0.5, 1, across)
    .mul(noise(across.mul(4), metres.mul(1.2), 3.7).mul(0.6).add(0.4))
    .max(
      inGroove.mul(
        noise(across.mul(6), metres.mul(3), 1.3).mul(0.25).add(0.75),
      ),
    )
    .max(line.mul(0.7));
  const lip = float(1).sub(smoothstep(0.004, 0.03, across));
  const outerEdge = smoothstep(0.94, 1, across);
  const face = smoothstep(1, 1.004, across);
  const finish = paintedFinish(pavement);
  const paint = blocks(colours, across, phase).mul(speck);
  const thinned = mix(
    paint,
    mix(paint, concreteGrey.mul(speck), 0.35),
    wear.mul(0.35),
  );
  const chipped = mix(thinned, concreteGrey.mul(speck), chips.mul(0.8));
  const smeared = mix(chipped, chipped.mul(0.36), smear.mul(0.85));
  const skidded = mix(smeared, rubberBlack, skid.mul(0.7));
  const cracked = mix(skidded, jointDirt, crack.mul(0.8));
  const sanded = mix(
    cracked,
    mix(dirtBrown, sandTan, noise(across.mul(11), metres.mul(7), 2.9)).mul(
      speck,
    ),
    dust.mul(0.62),
  );
  const top = sanded
    .mul(finish.tone.mul(0.5).add(0.5))
    .mul(float(1).sub(joint.mul(0.45)))
    .mul(float(1).sub(inGroove.mul(0.55)));
  const edged = mix(
    mix(top, jointDirt, lip.mul(0.7)),
    dirtBrown.mul(speck),
    outerEdge.mul(0.55),
  );
  material.colorNode = mix(edged, mix(faceGrime, sandTan.mul(0.6), 0.35), face);
  const paintRough = mix(float(0.38), float(0.58), wear).sub(
    repaired.mul(0.06),
  );
  material.roughnessNode = mix(
    mix(
      mix(paintRough, float(0.7), smear.max(skid).mul(0.8)),
      float(0.95),
      dust.max(lip).max(outerEdge).mul(0.85),
    ),
    float(0.9),
    face,
  );
  const height = concrete
    .mul(0.0012)
    .add(finish.relief.mul(0.5))
    .sub(chips.mul(0.05))
    .sub(crack.mul(0.06))
    .sub(line.mul(0.12))
    .sub(joint.mul(0.08))
    .add(inGroove.mul(noise(across.mul(40), metres.mul(40), 7.7)).mul(0.05));
  material.normalNode = screenBump(height.mul(float(1).sub(face)), 1);
}
