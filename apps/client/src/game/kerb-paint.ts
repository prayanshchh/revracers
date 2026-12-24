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

import {
  faceEnd,
  grooveShare,
  ribFrom,
  ribPitch,
  ribTo,
} from "./kerb-shape.ts";
import { paintedFinish } from "./pavement.ts";
import { screenBump } from "./track-surface.ts";
import { groundNoise } from "./ground-noise.ts";
import { type GroundUse, useDistances } from "./ground-use.ts";
import { awayFromEnds, wheelTracks } from "./kerb-tracks.ts";

type FloatNode = THREE.Node<"float">;
type ColourNode = THREE.Node<"vec3">;

export interface KerbPaint {
  red: [number, number, number];
  white: [number, number, number];
  edge?: [number, number, number];
  edgeWidth?: number;
  border?: number;
  block?: number;
  exit?: { line: [number, number, number]; from: number; to: number };
  sanded?: number;
  sand?: [number, number, number];
  worn?: number;
  rubber?: number;
  soil?: [number, number, number];
  use?: GroundUse;
}

const defaultRed: [number, number, number] = [0.52, 0.07, 0.068];
const defaultWhite: [number, number, number] = [0.76, 0.74, 0.69];
const defaultSand: [number, number, number] = [0.4, 0.33, 0.25];
const defaultSoil: [number, number, number] = [0.42, 0.35, 0.27];
const defaultBlock = 2.5;
const concreteGrey = vec3(0.25, 0.24, 0.225);
const rubberBlack = vec3(0.028, 0.026, 0.025);
const sandTan = vec3(0.42, 0.35, 0.27);
const dirtBrown = vec3(0.17, 0.14, 0.105);
const usualRide = 0.6;
const ridingFrom = 4.4;
const ridingFull = 1.2;
const brushWander = 0.03;
const kerbWidth = 1.5;
const jointDirt = vec3(0.06, 0.055, 0.05);
const faceGrime = vec3(0.09, 0.08, 0.065);
const blockJoint = 0.005;
const flatGrooveWidth = 0.012;

function aa(edge: number, value: FloatNode): FloatNode {
  const width = fwidth(value).max(1e-4);
  return smoothstep(float(edge).sub(width), float(edge).add(width), value);
}

function noise(x: FloatNode, y: FloatNode, salt: number): FloatNode {
  return mx_noise_float(vec2(x, y).add(salt)).mul(0.5).add(0.5);
}

function outerBorder(colours: KerbPaint | null, across: FloatNode): FloatNode {
  const border = colours?.border ?? 0;
  return border > 0 ? aa(1 - border, across) : float(0);
}

function exitLine(
  colours: KerbPaint | null,
  painted: ColourNode,
  white: ColourNode,
  across: FloatNode,
): ColourNode {
  if (!colours?.exit) return painted;
  const { line, from, to } = colours.exit;
  return mix(
    mix(white, vec3(...line), aa(from, across)),
    painted,
    aa(to, across),
  );
}

function blocks(
  colours: KerbPaint | null,
  across: FloatNode,
  phase: FloatNode,
): ColourNode {
  const red = vec3(...(colours?.red ?? defaultRed));
  const white = vec3(...(colours?.white ?? defaultWhite));
  const whiteBlock = aa(0.5, phase).mul(float(1).sub(aa(0.997, phase)));
  const painted = exitLine(
    colours,
    mix(mix(red, white, whiteBlock), white, outerBorder(colours, across)),
    white,
    across,
  );
  if (!colours?.edge) return painted;
  return mix(
    vec3(...colours.edge),
    painted,
    aa(colours.edgeWidth ?? 0, across),
  );
}

function ribs(ribbed: FloatNode, metres: FloatNode, across: FloatNode) {
  const phase = fract(metres.div(ribPitch));
  const inGroove = float(1)
    .sub(smoothstep(grooveShare - 0.06, grooveShare - 0.01, phase))
    .mul(smoothstep(0.0, 0.05, phase))
    .mul(smoothstep(ribFrom, ribTo, across))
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

function rideShare(distance: FloatNode): FloatNode {
  return smoothstep(ridingFrom, ridingFull, distance).mul(0.92).add(0.08);
}

function blockAge(metres: FloatNode, block: number) {
  const cell = floor(metres.div(block));
  const roll = (salt: number) => hash(cell.add(salt));
  const fade = roll(41.7);
  return {
    aged: (paint: ColourNode) =>
      mix(
        paint,
        mix(vec3(paint.dot(vec3(0.3, 0.59, 0.11))), concreteGrey, 0.4),
        fade.mul(fade).mul(0.26),
      ).mul(roll(63.1).mul(0.2).add(0.86)),
    opened: roll(29.9),
  };
}

function creeping(
  across: FloatNode,
  metres: FloatNode,
  ride: FloatNode,
  sanded: number,
) {
  const run = groundNoise(vec2(metres.div(31), 0.37));
  const ragged = groundNoise(vec2(across.div(5), metres.div(3.4)));
  const reach = run.r
    .mul(run.r)
    .mul(0.22)
    .mul(ride.mul(0.6).oneMinus())
    .add(0.025)
    .mul(sanded);
  const edge = float(1)
    .sub(reach)
    .add(ragged.a.sub(0.5).mul(0.11 * sanded))
    .add(ragged.g.sub(0.5).mul(0.1 * sanded));
  return smoothstep(edge.sub(0.02), edge.add(0.05), across);
}

function pouredSeam(
  colours: KerbPaint | null,
  across: FloatNode,
  flaw: THREE.Node<"vec4">,
): FloatNode {
  if (!colours?.edge || !colours.edgeWidth) return float(0);
  const away = across
    .sub(colours.edgeWidth)
    .add(flaw.a.sub(0.5).mul(0.02))
    .abs()
    .mul(kerbWidth);
  return smoothstep(0.012, 0.003, away).mul(smoothstep(0.34, 0.62, flaw.g));
}

function settings(colours: KerbPaint | null) {
  return {
    block: defaultBlock,
    worn: 1,
    rubber: 1,
    sanded: 1,
    sand: defaultSand,
    soil: defaultSoil,
    ...colours,
  };
}

export function shadeKerb(
  material: THREE.MeshStandardNodeMaterial,
  grain: THREE.Texture,
  pavement: THREE.Texture,
  colours: KerbPaint | null = null,
): void {
  const look = settings(colours);
  const across = uv().x;
  const along = uv().y;
  const shape = uv(1);
  const ribbed = shape.x;
  const metres = shape.y;
  const { worn, block } = look;
  const ride = look.use
    ? rideShare(useDistances(look.use).line)
    : float(usualRide);
  const run = awayFromEnds(metres);
  const driven = ride.mul(0.3).add(0.88).mul(run);
  const flaw = groundNoise(vec2(across.mul(0.41), metres.div(3.7)));
  const speckle = groundNoise(vec2(across.mul(2.3), metres.div(0.71)));
  const brushed = metres.add(
    groundNoise(vec2(across.div(3.1), metres.div(37)))
      .g.sub(0.5)
      .mul(brushWander),
  );
  const { aged, opened } = blockAge(brushed, block);
  const phase = fract(brushed.div(block * 2));
  const concrete = texture(grain, vec2(across.mul(1.35), along.mul(4.5)))
    .rgb.dot(vec3(1 / 3))
    .div(0.0152);
  const speck = mix(float(1), concrete, 0.3);
  const toJoint = phase.sub(0.5).abs().min(phase.min(phase.oneMinus()));
  const joint = float(1)
    .sub(smoothstep(0, blockJoint, toJoint))
    .mul(opened.mul(0.8).add(0.35));
  const besideJoint = smoothstep(0.05, 0.004, toJoint).mul(opened);
  const { inGroove, line } = ribs(ribbed, metres, across);
  const ridden = float(1).sub(smoothstep(0.12, 0.78, across));
  const repaired = smoothstep(
    0.9,
    0.93,
    hash(floor(metres.div(block)).add(17.3)),
  )
    .mul(smoothstep(0.06, 0.1, across))
    .mul(float(1).sub(smoothstep(0.9, 0.94, across)));
  const fresh = float(1).sub(repaired.mul(0.8)).mul(worn);
  const wear = ridden
    .mul(noise(across.mul(3), metres.mul(0.45), 2.1).mul(0.7).add(0.3))
    .mul(ride.mul(1.3).min(1))
    .mul(fresh);
  const flaking = speckle.g
    .mul(0.52)
    .add(speckle.a.mul(0.3))
    .add(flaw.a.mul(0.18))
    .add(wear.mul(0.1))
    .add(besideJoint.mul(0.13))
    .add(smoothstep(0.09, 0.02, across).mul(ride).mul(0.12));
  const chips = smoothstep(0.81, 0.835, flaking).mul(fresh);
  const bruised = smoothstep(0.75, 0.815, flaking).mul(fresh);
  const smear = smoothstep(
    0.5,
    0.9,
    noise(across.mul(9), metres.mul(0.32), 4.4).add(ridden.mul(0.34)),
  )
    .mul(ridden.mul(0.75).add(0.25))
    .mul(driven.min(1));
  const tracks = wheelTracks(across, metres)
    .mul(driven)
    .min(0.96)
    .oneMinus()
    .pow(look.rubber)
    .oneMinus();
  const lane = across
    .mul(7)
    .add(mx_noise_float(vec2(metres.mul(0.06), 1.7)).mul(1.2));
  const skid = float(1)
    .sub(smoothstep(0.05, 0.16, fract(lane).sub(0.5).abs()))
    .mul(
      smoothstep(0.52, 0.7, noise(metres.mul(0.05), floor(lane).mul(3.1), 6.2)),
    )
    .mul(ridden.add(0.2).min(1))
    .mul(driven.min(1));
  const crackField = mx_noise_float(
    vec2(across.mul(0.7), metres.mul(1.9)).add(5.3),
  );
  const crack = float(1)
    .sub(smoothstep(0.003, 0.014, crackField.abs()))
    .mul(smoothstep(0.6, 0.72, flaw.r.add(besideJoint.mul(0.3))))
    .mul(fresh);
  const dust = smoothstep(0.5, 1, across)
    .mul(noise(across.mul(4), metres.mul(1.2), 3.7).mul(0.6).add(0.4))
    .max(
      inGroove.mul(
        noise(across.mul(6), metres.mul(3), 1.3).mul(0.25).add(0.75),
      ),
    )
    .max(line.mul(0.7));
  const seam = pouredSeam(colours, across, flaw);
  const soilTone = vec3(...look.soil);
  const creep = creeping(across, metres, ride, look.sanded);
  const lip = float(1).sub(smoothstep(0.004, 0.03, across));
  const outerEdge = smoothstep(0.94, 1, across);
  const skirt = smoothstep(faceEnd - 0.01, faceEnd, across);
  const face = smoothstep(1, 1.004, across).mul(skirt.oneMinus());
  const reach = across
    .sub(faceEnd)
    .div(2 - faceEnd)
    .clamp(0, 1);
  const grit = noise(across.mul(23), metres.mul(5.5), 6.6);
  const drift = noise(across.mul(4), metres.mul(1.1), 2.2);
  const pebbles = smoothstep(
    0.78,
    0.82,
    noise(across.mul(90), metres.mul(55), 4.9),
  );
  const sandColour = mix(
    vec3(...look.sand)
      .mul(speck)
      .mul(grit.mul(0.3).add(0.72))
      .mul(drift.mul(0.4).add(0.8)),
    dirtBrown.mul(0.5),
    pebbles.mul(0.8),
  );
  const bank = mix(
    mix(dirtBrown.mul(speck), sandColour, smoothstep(0.02, 0.3, reach)),
    sandColour.mul(0.7),
    smoothstep(0.62, 0.82, noise(across.mul(5), metres.mul(0.9), 5.1)).mul(0.6),
  );
  const finish = paintedFinish(pavement);
  const paint = aged(blocks(colours, across, phase)).mul(speck);
  const thinned = mix(
    paint,
    mix(paint, concreteGrey.mul(speck), 0.35),
    wear.mul(0.35),
  );
  const chipped = mix(
    mix(thinned, thinned.mul(0.8).add(0.02), bruised),
    concreteGrey.mul(speck),
    chips.mul(0.82),
  );
  const smeared = mix(
    chipped,
    chipped.mul(0.36),
    smear.mul(0.85 * Math.min(1, look.rubber)),
  );
  const skidded = mix(
    smeared,
    rubberBlack,
    skid.mul(0.7).max(tracks.mul(0.88)),
  );
  const cracked = mix(skidded, jointDirt, crack.mul(0.8));
  const sanded = mix(
    cracked,
    mix(dirtBrown, sandTan, noise(across.mul(11), metres.mul(7), 2.9)).mul(
      speck,
    ),
    dust.mul(0.46),
  );
  const settled = mix(
    mix(sanded, soilTone.mul(0.6), seam.mul(0.75)),
    soilTone.mul(speck).mul(flaw.a.mul(0.5).add(0.68)),
    creep.mul(0.9),
  );
  const top = settled
    .mul(finish.tone.mul(0.5).add(0.5))
    .mul(float(1).sub(joint.mul(0.45)))
    .mul(float(1).sub(inGroove.mul(0.55)));
  const edged = mix(
    mix(top, jointDirt, lip.mul(look.exit ? 0.2 : 0.7)),
    dirtBrown.mul(speck),
    outerEdge.mul(0.55).mul(creep.oneMinus()),
  );
  material.colorNode = mix(
    mix(edged, mix(faceGrime, sandTan.mul(0.6), 0.35), face),
    bank,
    skirt,
  );
  const paintRough = mix(float(0.38), float(0.58), wear).sub(
    repaired.mul(0.06),
  );
  material.roughnessNode = mix(
    mix(
      mix(
        mix(paintRough, float(0.7), smear.max(skid).max(tracks).mul(0.8)),
        float(0.95),
        dust.max(lip).max(outerEdge).max(creep).mul(0.85),
      ),
      float(0.9),
      face,
    ),
    float(0.97),
    skirt,
  );
  const height = concrete
    .mul(0.0012)
    .add(finish.relief.mul(0.5))
    .sub(chips.mul(0.05))
    .sub(crack.mul(0.06))
    .sub(line.mul(0.12))
    .sub(joint.mul(0.08))
    .sub(seam.mul(0.05))
    .add(creep.mul(speckle.a).mul(0.035))
    .add(inGroove.mul(noise(across.mul(40), metres.mul(40), 7.7)).mul(0.05));
  material.normalNode = screenBump(
    height.mul(float(1).sub(face).sub(skirt)).add(grit.mul(0.03).mul(skirt)),
    1,
  );
}
