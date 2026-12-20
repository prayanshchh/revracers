import * as THREE from "three/webgpu";
import {
  atan,
  attribute,
  dFdx,
  dFdy,
  float,
  Fn,
  fract,
  fwidth,
  If,
  max,
  mix,
  positionGeometry,
  sign,
  sin,
  smoothstep,
  step,
  texture,
  uniform,
  uniformArray,
  vec2,
  vec3,
  vec4,
  renderGroup,
} from "three/tsl";
import { type CarEnvironment, useEnvironment } from "./carpaint.ts";
import { carFile } from "./teams.ts";
import { swapLater } from "./upgrades.ts";
import { releaseOnceUploaded } from "./preload.ts";
import { screenBump } from "./track-surface.ts";
import { compounds } from "./tyres.ts";
import { tyreField } from "./frame-layout.ts";

type FloatNode = THREE.Node<"float">;

export const tyreAttribute = "tyre";
const wallFrom = 0.224;
const wallTo = 0.36;
const treadHalf = 0.21;
const blocks = 3;
const taps = 5;
const turn = Math.PI * 2;
const wallRubber = 0.024;
const treadRubber = 0.03;
const wornRubber = 0.032;
const pickupRubber = 0.011;
const paintGain = 0.82;
const whitePaint = 0.6;
const wallRoughness = 0.57;
const paintRoughness = 0.4;
const treadRoughness = 0.61;
const pickupRoughness = 0.92;
const reliefStrength = 0.022;
const averagedFrom = 0.12;
const averagedTo = 0.35;
const shutter = 0.5;
const reflection = 0.5;
const rimRadius = 0.2286;
const treadRadius = 0.354;
const maxSag = 0.085;
const sagEase = 0.002;
const bulge = 0.55;
const bulgeSpread = 2.6;
const bulgePeak = 1.6;
const loadBulge = 0.6;
const tuck = 1.2;
const rollUnder = 28;
const shearReach = 3;
const flatDepth = 0.007;
const flatShort = 0.045;
const flatLong = 0.115;
const treadDepth = 0.011;
const chunkDepth = 0.075;
const scuffedRubber = 0.11;
const lumpRubber = 0.02;
const flatSpotDull = 0.04;
const flatSpotBright = 0.1;
const flatGouge = 0.012;
const carcassDark = 0.03;
const carcassLight = 0.075;
const tornRoughness = 0.78;
const chunkTipRoughness = 0.42;
const grassDirt = new THREE.Color(0.036, 0.035, 0.027);
const grassBlade = new THREE.Color(0.038, 0.048, 0.026);
const gravelDust = new THREE.Color(0.19, 0.182, 0.17);
const gritSpeck = new THREE.Color(0.36, 0.345, 0.32);
const interSipes = 30;
const wetSipes = 38;
const interSlant = 1.4;
const wetSlant = 0.9;
const interSipeWidth = 0.16;
const wetSipeWidth = 0.22;
const ringWidth = 0.025;
const grooveShade = 0.45;
const grooveDepth = 0.6;
const wetRoughness = 0.45;
const wetCoat = 0.3;
const wetCoatRoughness = 0.5;
const dustAlbedo = 0.2;
const dustCover = 0.55;
const dustRoughness = 0.9;

export interface TyreLook {
  compound: THREE.Color;
  tread: number;
  blur: number;
  wear: number;
  scrub: number;
  graining: number;
  inside: number;
  phase: number;
  flat: number;
  flatTurn: number;
  shred: number;
  sag: number;
  deflated: number;
  flex: THREE.Vector4;
  slope: number;
  tilt: number;
  down: THREE.Vector2;
  dirt: number;
  gravel: number;
  dust: number;
}

export const tyreWetness = uniform(0).setGroup(renderGroup);
const tyreDustTint = uniform(new THREE.Color(0.5, 0.47, 0.42)).setGroup(
  renderGroup,
);

export function setTyreDustTint([r, g, b]: readonly [number, number, number]) {
  tyreDustTint.value.setRGB(r, g, b);
}

export function tyreLook(wheel = 0): TyreLook {
  return {
    compound: new THREE.Color(compounds[1].colour),
    tread: 0,
    blur: 0,
    wear: 0,
    scrub: 0,
    graining: 0,
    inside: wheel % 2 === 0 ? 1 : -1,
    phase: (wheel * 0.382) % 1,
    flat: 0,
    flatTurn: 0,
    shred: 0,
    sag: 0,
    deflated: 0,
    flex: new THREE.Vector4(0, 0, 0, treadRadius),
    slope: 0,
    tilt: 0,
    down: new THREE.Vector2(-1, 0),
    dirt: 0,
    gravel: 0,
    dust: 0,
  };
}

export function setTreadFinish(
  look: TyreLook,
  state: ArrayLike<number>,
  at: number,
): void {
  look.scrub = state[at + tyreField.scrub] ?? 0;
  look.graining = state[at + tyreField.grain] ?? 0;
}

export function deflatedSag(leak: number): number {
  const deflated = THREE.MathUtils.clamp(leak, 0, 1);
  return maxSag * deflated * deflated;
}

export function treadOf(compound: number): number {
  const id = compounds[compound]?.id;
  if (id === "wet") return 2;
  return id === "inter" ? 1 : 0;
}

function band(phase: THREE.Node<"float">, width: number, smear: FloatNode) {
  const centre = fract(phase).sub(0.5).abs();
  const edge = fwidth(phase).add(smear).max(1e-4);
  const sharp = smoothstep(
    float(width / 2).add(edge),
    float(width / 2).sub(edge),
    centre,
  );
  return mix(sharp, float(width), smoothstep(0.2, 0.6, edge));
}

function grooves(
  angle: FloatNode,
  across: FloatNode,
  tread: FloatNode,
  blur: FloatNode,
): FloatNode {
  const wet = step(1.5, tread);
  const inter = step(0.5, tread).mul(float(1).sub(wet));
  const sipePitch = mix(float(interSipes), float(wetSipes), wet);
  const sipeSlant = mix(float(interSlant), float(wetSlant), wet);
  const phase = angle.mul(sipePitch).add(across.mul(sipeSlant));
  const smear = blur.mul(sipePitch);
  const sipe = mix(
    band(phase, interSipeWidth, smear),
    band(phase, wetSipeWidth, smear),
    wet,
  );
  const inside = smoothstep(
    mix(float(0.26), float(0.1), wet),
    mix(float(0.34), float(0.16), wet),
    across,
  ).mul(
    smoothstep(
      mix(float(0.8), float(0.9), wet),
      mix(float(0.72), float(0.84), wet),
      across,
    ),
  );
  const ring = (centre: number) =>
    smoothstep(
      float(ringWidth).add(fwidth(across)),
      float(ringWidth).sub(fwidth(across)).max(0),
      across.sub(centre).abs(),
    );
  const rings = ring(0.37).max(ring(0.7)).mul(wet);
  return sipe.mul(inside).max(rings).mul(wet.add(inter));
}

export function spinBlur(radiansPerSecond: number, seconds: number): number {
  return Math.min(Math.abs(radiansPerSecond) * seconds * shutter, turn) / turn;
}

function tyreMap(
  map: THREE.Texture,
  anisotropy: number,
  later?: string,
): THREE.Texture {
  if (later) swapLater(map, later);
  map.flipY = false;
  map.colorSpace = THREE.NoColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.ClampToEdgeWrapping;
  map.anisotropy = anisotropy;
  return map;
}

const origin = new THREE.Vector3();

function groupOf(x: number, z: number, midZ: number, split: boolean): number {
  if (!split) return 0;
  return (x > 0 ? 0 : 1) + (z > midZ ? 0 : 2);
}

export function markTyres(geometry: THREE.BufferGeometry, split: boolean) {
  const position = geometry.getAttribute("position");
  geometry.computeBoundingBox();
  const box = geometry.boundingBox ?? new THREE.Box3();
  const midZ = (box.min.z + box.max.z) / 2;
  const boxes = Array.from({ length: 4 }, () => new THREE.Box3());
  const point = new THREE.Vector3();
  const groups = new Uint8Array(position.count);
  for (let i = 0; i < position.count; i++) {
    point.fromBufferAttribute(position, i);
    const group = groupOf(point.x, point.z, midZ, split);
    groups[i] = group;
    boxes[group]?.expandByPoint(point);
  }
  const centres = boxes.map((b) => b.getCenter(new THREE.Vector3()));
  const halves = boxes.map((b) => (b.max.x - b.min.x) / 2);
  const local = new Float32Array(position.count * 4);
  for (let i = 0; i < position.count; i++) {
    const group = groups[i] ?? 0;
    const centre = centres[group] ?? origin;
    local[i * 4] = position.getX(i) - centre.x;
    local[i * 4 + 1] = position.getY(i) - centre.y;
    local[i * 4 + 2] = position.getZ(i) - centre.z;
    local[i * 4 + 3] = halves[group] ?? 0;
  }
  geometry.setAttribute(tyreAttribute, new THREE.BufferAttribute(local, 4));
}

type Vec2Node = THREE.Node<"vec2">;
type Vec4Node = THREE.Node<"vec4">;

function detailed(look: TyreLook): boolean {
  return (
    look.scrub > 0 ||
    look.wear > 0.3 ||
    look.flat > 0 ||
    look.shred > 0 ||
    look.dirt > 0 ||
    look.dust > 0
  );
}

const partNames = [
  "compound",
  "surface",
  "coat",
  "shape",
  "finish",
  "flex",
] as const;
type LookPart = (typeof partNames)[number];
export type LookNodes = Record<LookPart, Vec4Node>;

const fillPart: Record<
  LookPart,
  (to: THREE.Vector4, look: TyreLook, worn: boolean) => void
> = {
  compound: (to, look, worn) => {
    const { r, g, b } = look.compound;
    to.set(r, g, b, detailed(look) && worn ? 1 : 0);
  },
  surface: (to, look, worn) => {
    to.set(look.wear, look.flat, look.flatTurn, worn ? look.shred : 0);
  },
  coat: (to, look) => {
    to.set(look.dirt, look.gravel, look.tread, look.dust);
  },
  shape: (to, look) => {
    to.set(look.tilt, look.down.x, look.down.y, look.blur);
  },
  finish: (to, look) => {
    to.set(look.scrub, look.graining, look.inside, look.phase);
  },
  flex: (to, look) => {
    to.copy(look.flex);
  },
};

function eachPart<T>(make: (part: LookPart) => T): Record<LookPart, T> {
  return Object.fromEntries(
    partNames.map((part) => [part, make(part)]),
  ) as Record<LookPart, T>;
}

function lookOfMesh(condition: THREE.Texture): LookNodes {
  const fallback = tyreLook();
  return eachPart((part) => {
    const node = uniform(new THREE.Vector4());
    node.onObjectUpdate(({ object }) => {
      const { tyre } = (object?.userData ?? {}) as { tyre?: TyreLook };
      fillPart[part](node.value, tyre ?? fallback, Boolean(condition.image));
    });
    return node;
  });
}

export function elementOf<T extends "vec4" | "mat4">(
  values: unknown[],
  type: T,
  index: THREE.Node<"int">,
): THREE.Node<T> {
  const list = uniformArray(values, type);
  list.setGroup(renderGroup);
  return list.element(index);
}

export class TyreLooks {
  private readonly values: Record<LookPart, THREE.Vector4[]>;

  constructor(count: number) {
    this.values = eachPart(() =>
      Array.from({ length: count }, () => new THREE.Vector4()),
    );
  }

  at(index: THREE.Node<"int">): LookNodes {
    return eachPart((part) => elementOf(this.values[part], "vec4", index));
  }

  set(index: number, look: TyreLook, worn: boolean): void {
    for (const part of partNames) {
      const value = this.values[part][index];
      if (value) fillPart[part](value, look, worn);
    }
  }
}

function fetchWhen(
  wanted: THREE.Node<"bool">,
  idle: Vec4Node,
  fetch: (...inputs: Vec2Node[]) => Vec4Node,
  ...inputs: Vec2Node[]
): Vec4Node {
  return Fn(() => {
    const result = idle.toVar();
    const held = inputs.map((input) => input.toVar());
    If(wanted, () => {
      result.assign(fetch(...held));
    });
    return result;
  })();
}

function wrapped(turns: FloatNode): FloatNode {
  return fract(turns.add(0.5)).sub(0.5);
}

function contactFinish(
  inside: FloatNode,
  finish: Vec4Node,
  wear: FloatNode,
  worn: Vec4Node,
  grit: FloatNode,
) {
  const pressure = inside.sub(0.09).abs();
  const start = pressure.mul(pressure).mul(0.55);
  const travel = finish.x.add(worn.g.sub(0.5).mul(0.45)).add(grit.mul(0.12));
  const scrub = smoothstep(start, start.add(0.42), travel)
    .mul(smoothstep(0, 0.16, finish.x))
    .max(smoothstep(0, 0.018, wear));
  const glaze = float(1).sub(
    scrub.mul(float(1).sub(smoothstep(0.79, 0.94, inside.abs()).mul(0.65))),
  );
  const grain = finish.y;
  const drift = worn.g.sub(0.5).mul(0.19).add(worn.b.sub(0.5).mul(0.09));
  const centre = finish.w.mul(0.15).add(0.38);
  const width = grain.mul(0.23).add(0.065);
  const distance = inside.sub(centre).add(drift).abs();
  const strip = float(1).sub(
    smoothstep(width.mul(0.3), width.mul(1.6), distance),
  );
  const patch = smoothstep(0.25, 0.65, worn.g.add(grit.mul(0.3)));
  const band = strip
    .mul(smoothstep(0, 0.23, grain))
    .mul(patch.mul(0.6).add(0.4));
  const spread = smoothstep(0.09, 0.76, grain).mul(patch);
  return { glaze, scoured: band.max(spread).mul(scrub) };
}

interface TyreMaps {
  map: THREE.Texture;
  condition: THREE.Texture;
}

type Place = (position: THREE.Node<"vec3">) => THREE.Node<"vec3">;

function buildMaterial(
  { map, condition }: TyreMaps,
  { compound, surface, coat, shape, finish, flex }: LookNodes,
  place: Place = (position) => position,
): THREE.MeshPhysicalNodeMaterial {
  const material = new THREE.MeshPhysicalNodeMaterial({ name: "tyre" });
  const blur = shape.w;
  const wear = surface.x;
  const flat = surface.y;
  const shred = surface.w;
  const treadKind = coat.z;
  const local = attribute<"vec4">(tyreAttribute, "vec4");
  const axial = local.x;
  const radial = vec2(local.y, local.z);
  const radius = radial.length();
  const across = axial.abs().div(local.w.max(1e-4));
  const facing = sign(axial).negate();
  const angle = atan(local.z, local.y).div(turn);
  const conditionV = axial.div(treadHalf * 4).add(0.25);
  const patternV = axial.div(local.w.max(1e-4)).mul(0.25).add(0.75);
  const flatSpan = mix(float(flatShort), float(flatLong), flat);
  const flatArc = (spread: FloatNode) =>
    wrapped(angle.sub(surface.z))
      .abs()
      .mul(turn * treadRadius)
      .sub(spread.mul(turn * treadRadius * 0.5))
      .max(0);
  const tearFrom = mix(float(0.78), float(0.42), shred.sqrt());
  const tearAt = (tear: FloatNode) =>
    smoothstep(tearFrom.sub(0.025), tearFrom.add(0.025), tear);

  const wallHeight = radius.sub(rimRadius).max(0);
  const wallShare = wallHeight.div(treadRadius - rimRadius).min(1);
  const down = vec2(shape.y, shape.z);
  const ahead = vec2(shape.z, shape.y.negate());
  const unit = radial.div(radius.max(1e-4));
  const toward = unit.dot(down);
  const pushed = flex.x.add(axial.mul(shape.x)).max(0);
  const flattened = pushed
    .add(
      pushed
        .mul(pushed)
        .add(pushed.mul(4 * sagEase))
        .sqrt(),
    )
    .mul(0.5);
  const below = toward.mul(flex.w).sub(flex.w);
  const reach = below.add(flattened).max(0);
  const squeeze = reach.mul(reach).div(reach.add(sagEase));
  const near = below.add(pushed.mul(bulgeSpread)).max(0).div(bulgeSpread);
  const vertexTear = smoothstep(
    tearFrom.sub(0.1),
    tearFrom.add(0.1),
    fetchWhen(
      shred.greaterThan(0),
      vec4(0),
      (at) => texture(condition, at).level(float(5)),
      vec2(angle.add(finish.w), conditionV),
    ).a,
  ).mul(step(0.001, shred));
  const spot = float(1)
    .sub(smoothstep(flatSpan.mul(0.55), flatSpan, flatArc(float(0))))
    .mul(flat.mul(flatDepth));
  const tornDepth = shred.mul(shred).mul(chunkDepth).add(treadDepth);
  const sunk = squeeze
    .mul(wallShare)
    .add(spot.add(vertexTear.mul(tornDepth)).mul(wallShare.mul(wallShare)));
  const side = sign(axial);
  const profile = sin(wallShare.pow(bulgePeak).mul(Math.PI));
  const rolled = float(1).sub(side.mul(flex.y).mul(rollUnder)).max(0.2);
  const carried = wallShare
    .pow(1.5)
    .mul(toward.add(1).mul(0.5).pow(shearReach));
  const bulged = side
    .mul(
      near
        .mul(
          mix(float(loadBulge), float(bulge), smoothstep(0.015, 0.04, pushed)),
        )
        .mul(rolled),
    )
    .mul(profile)
    .sub(
      side
        .mul(squeeze)
        .mul(tuck)
        .mul(smoothstep(0.5, 0.95, across))
        .mul(smoothstep(0.75, 1, wallShare)),
    )
    .add(flex.y.mul(carried));
  const sheared = ahead.mul(flex.z.mul(carried));
  const scale = radius.sub(sunk).div(radius.max(1e-4));
  material.positionNode = place(
    vec3(
      positionGeometry.x.add(bulged),
      positionGeometry.y.add(local.y.mul(scale.sub(1))).add(sheared.x),
      positionGeometry.z.add(local.z.mul(scale.sub(1))).add(sheared.y),
    ),
  );

  const spin = (d: THREE.Node<"vec2">) =>
    local.y
      .mul(d.y)
      .sub(local.z.mul(d.x))
      .div(radius.mul(radius).max(1e-6))
      .div(turn);
  const dx = dFdx(radial);
  const dy = dFdy(radial);
  const wallV = radius.sub(wallFrom).div((wallTo - wallFrom) * blocks);
  const treadV = axial
    .add(treadHalf)
    .div(treadHalf * 2 * blocks)
    .add(1 / blocks);
  const onTread = float(1).sub(smoothstep(0.86, 0.97, across));
  const onWall = float(1).sub(onTread);
  const wallSeen = onWall.greaterThan(0);
  const treadSeen = onTread.greaterThan(0);
  const averaged = smoothstep(averagedFrom, averagedTo, blur);
  const wallU = angle.mul(facing);
  const wallRise = [dFdx(wallV), dFdy(wallV)] as const;
  const treadRise = [dFdx(treadV), dFdy(treadV)] as const;
  const wallSharp = fetchWhen(
    wallSeen.and(averaged.lessThan(1)),
    vec4(0),
    (at, gx, gy) => {
      let sum = vec4(0) as Vec4Node;
      for (let k = 0; k < taps; k++) {
        const offset = blur.mul(k / (taps - 1) - 0.5);
        sum = sum.add(texture(map, vec2(at.x.add(offset), at.y)).grad(gx, gy));
      }
      return sum.div(taps);
    },
    vec2(wallU, wallV),
    vec2(
      spin(dx)
        .mul(facing)
        .abs()
        .max(blur.div(taps - 1)),
      wallRise[0],
    ),
    vec2(spin(dy).mul(facing), wallRise[1]),
  ).rgb;
  const read = (at: Vec2Node, gx: Vec2Node, gy: Vec2Node) =>
    texture(map, at).grad(gx, gy);
  const wallAverage = fetchWhen(
    wallSeen.and(averaged.greaterThan(0)),
    vec4(0),
    read,
    vec2(wallU, wallV.add(2 / blocks)),
    vec2(0, wallRise[0]),
    vec2(0, wallRise[1]),
  ).rgb;
  const wall = mix(wallSharp, wallAverage, averaged);
  const aroundX = spin(dx).abs().max(blur);
  const aroundY = spin(dy);
  const treadAngle = angle.add(finish.w);
  const tread = fetchWhen(
    treadSeen,
    vec4(0.5),
    read,
    vec2(treadAngle, treadV),
    vec2(aroundX, treadRise[0]),
    vec2(aroundY, treadRise[1]),
  ).rgb;
  const tracks = fetchWhen(
    treadSeen.and(finish.x.greaterThan(0)),
    vec4(0.5),
    read,
    vec2(finish.w.add(0.043), treadV),
    vec2(0, treadRise[0]),
    vec2(0, treadRise[1]),
  ).rg;
  const detail = compound.w.greaterThan(0.5);
  const conditionAt = (at: Vec2Node, gx: Vec2Node, gy: Vec2Node) =>
    texture(condition, at).grad(gx, gy);
  const worn = fetchWhen(
    detail,
    vec4(0.5, 0.5, 0.5, 0),
    conditionAt,
    vec2(treadAngle, conditionV),
    vec2(aroundX, dFdx(conditionV)),
    vec2(aroundY, dFdy(conditionV)),
  );
  const pattern = fetchWhen(
    detail,
    vec4(0, 0, 0, 0.5),
    conditionAt,
    vec2(treadAngle, patternV),
    vec2(aroundX, dFdx(patternV)),
    vec2(aroundY, dFdy(patternV)),
  );
  const paint = vec3(
    wall.r.mul(onWall),
    wall.g.mul(onWall),
    mix(wall.b, tread.b, onTread),
  );
  const grain = tread.r.sub(0.5).mul(2);
  const blobs = tread.g.sub(0.5).mul(2);
  const grit = pattern.a.sub(0.5);
  const { glaze, scoured } = contactFinish(
    axial.div(local.w.max(1e-4)).mul(finish.z),
    finish,
    wear,
    worn,
    grit,
  );
  const rolls = scoured.mul(pattern.r);
  const crease = scoured.mul(pattern.g);
  const polished = glaze.mul(float(1).sub(step(0.5, treadKind).mul(0.65)));
  const pickup = smoothstep(
    0.35,
    0.75,
    blobs.add(smoothstep(0.62, 0.9, across).mul(0.6)).sub(0.45),
  )
    .mul(smoothstep(0.55, 0.85, across))
    .mul(onTread)
    .mul(mix(finish.x.mul(0.4), float(1), wear));

  const scuff = smoothstep(0.68, 1, wear);
  const matte = smoothstep(0.3, 0.9, wear);
  const fatigue = smoothstep(0.3, 0.8, wear);
  const cover = smoothstep(
    float(0.9).sub(fatigue.mul(0.32)),
    float(1.1).sub(fatigue.mul(0.32)),
    worn.g,
  ).mul(fatigue);
  const ripple = worn.r.sub(0.5);
  const granular = smoothstep(0.55, 1, wear)
    .mul(smoothstep(0.55, 1, wear))
    .add(shred.mul(0.6))
    .min(1);
  const lumps = worn.b.sub(0.5);
  const marbles = smoothstep(0.85, 0.9, worn.b).mul(granular).mul(onTread);
  const cracks = pattern.b;
  const torn = tearAt(worn.a.add(worn.b.sub(0.5).mul(0.45)))
    .mul(step(0.001, shred))
    .mul(onTread.max(smoothstep(0.31, 0.34, radius)));
  const tearEdge = smoothstep(0.15, 0.5, torn).mul(
    float(1).sub(smoothstep(0.5, 0.9, torn)),
  );
  const flatSpread = blur.mul(2);
  const flatMask = float(1)
    .sub(smoothstep(flatSpan.mul(0.45), flatSpan, flatArc(flatSpread)))
    .mul(flatSpan.div(flatSpan.add(flatSpread.mul(turn * treadRadius))))
    .mul(float(1).sub(smoothstep(0.75, 0.95, across)))
    .mul(smoothstep(0, 0.6, flat))
    .mul(onTread);
  const flatRim = smoothstep(
    flatSpan.mul(0.55),
    flatSpan.mul(0.85),
    flatArc(flatSpread),
  )
    .mul(
      float(1).sub(
        smoothstep(flatSpan.mul(0.85), flatSpan.mul(1.1), flatArc(flatSpread)),
      ),
    )
    .mul(flatMask.max(smoothstep(0, 0.08, flat).mul(onTread).mul(0.5)));
  const groove = grooves(angle, across, treadKind, blur)
    .mul(float(1).sub(wear.mul(0.75)))
    .mul(onTread)
    .mul(float(1).sub(torn));
  const dirtReach = mix(
    smoothstep(0.3, 0.35, radius).mul(0.55),
    float(1),
    onTread,
  );
  const dirtFrom = float(1.05).sub(coat.x.mul(0.6));
  const dirty = smoothstep(
    dirtFrom.sub(blur.mul(1.5)),
    dirtFrom.add(0.22).add(blur.mul(1.5)),
    worn.g.mul(0.5).add(pattern.a.mul(0.5)),
  )
    .mul(dirtReach)
    .mul(step(0.001, coat.x))
    .max(smoothstep(0.35, 1, coat.x).mul(coat.y).mul(dirtReach).mul(0.9))
    .mul(float(1).sub(groove.mul(0.8)));

  const shoulder = smoothstep(0.65, 0.95, across);
  const pressed = float(1).sub(smoothstep(0.5, 0.91, across));
  const textureWeight = float(1).sub(wear.mul(0.65));
  const rubberGrain = grain
    .mul(textureWeight)
    .mul(mix(float(0.48), float(0.2), polished));
  const lines = tracks.r
    .sub(0.5)
    .mul(0.65)
    .add(tracks.g.sub(0.5).mul(0.35))
    .mul(finish.x)
    .mul(smoothstep(0, 0.08, blur).mul(0.7).add(0.3));
  const abrasion = grit.mul(finish.x).add(lines);
  const fresh = mix(float(treadRubber), float(wornRubber), wear)
    .mul(mix(float(1.13), float(0.62), polished))
    .mul(abrasion.mul(0.58).add(1))
    .mul(rubberGrain.mul(0.56).add(1))
    .mul(float(1).sub(shoulder.mul(0.14)));
  const treadTone = mix(
    mix(fresh, float(scuffedRubber), scuff),
    float(lumpRubber),
    shred.mul(0.7),
  )
    .mul(lumps.mul(granular).mul(0.7).add(1))
    .mul(ripple.mul(cover).mul(-0.9).add(1))
    .mul(
      float(1)
        .add(scoured.mul(0.06))
        .sub(rolls.mul(0.62))
        .sub(crease.mul(0.86))
        .max(0.12),
    );
  const spotTone = mix(
    mix(
      float(flatSpotDull),
      float(flatSpotBright),
      smoothstep(0.3, 0.7, tread.r),
    ),
    float(flatGouge),
    smoothstep(0.16, 0.3, lumps),
  );
  const rubber = mix(
    float(wallRubber).mul(
      float(1).add(scuff.mul(0.45)).add(wall.b.sub(0.5).mul(0.93)),
    ),
    mix(
      mix(mix(treadTone, float(lumpRubber), marbles), spotTone, flatMask),
      float(lumpRubber),
      flatRim.mul(0.7),
    ),
    onTread,
  );
  const base = vec3(
    mix(rubber, float(pickupRubber), pickup).mul(
      float(1).sub(groove.mul(1 - grooveShade)),
    ),
  );
  const coloured = compound.xyz.mul(paintGain);
  const withCompound = mix(base, coloured, paint.r);
  const painted = mix(withCompound, vec3(whitePaint), paint.g);
  const carcass = mix(float(carcassDark), float(carcassLight), worn.b)
    .mul(float(1).sub(cracks.mul(0.8)))
    .mul(float(1).sub(tearEdge.mul(0.85)));
  const shredded = mix(
    painted,
    vec3(carcass, carcass.mul(0.97), carcass.mul(0.93)),
    torn,
  );
  const grass = mix(
    vec3(grassDirt.r, grassDirt.g, grassDirt.b),
    vec3(grassBlade.r, grassBlade.g, grassBlade.b),
    smoothstep(0.5, 0.8, worn.r).mul(0.7),
  );
  const soil = mix(
    grass,
    vec3(gravelDust.r, gravelDust.g, gravelDust.b),
    coat.y,
  ).mul(lumps.mul(mix(float(0.8), float(0.35), coat.y)).add(1));
  const speck = smoothstep(0.74, 0.86, pattern.a).mul(coat.y);
  const soiled = mix(
    shredded,
    mix(soil, vec3(gritSpeck.r, gritSpeck.g, gritSpeck.b), speck),
    dirty,
  );
  const filmed = coat.w
    .mul(mix(smoothstep(0.32, 0.345, radius).mul(0.6), float(1), onTread))
    .mul(smoothstep(0.15, 0.85, pattern.a.mul(0.6).add(worn.g.mul(0.4))))
    .mul(float(1).sub(groove.mul(0.5)))
    .mul(float(1).sub(tyreWetness));
  material.colorNode = mix(
    soiled,
    tyreDustTint.mul(dustAlbedo),
    filmed.mul(dustCover),
  );
  const isPainted = paint.r.max(paint.g);
  const rough = mix(
    float(wallRoughness).add(scuff.mul(0.12)).sub(wall.b.sub(0.5).mul(0.42)),
    float(treadRoughness)
      .sub(shoulder.mul(0.08))
      .sub(polished.mul(0.12))
      .add(abrasion.mul(0.14))
      .add(scoured.mul(0.1))
      .sub(rolls.mul(0.32))
      .add(rubberGrain.mul(0.21))
      .sub(pressed.mul(wear).mul(0.1))
      .add(matte.mul(0.16))
      .add(scuff.mul(0.2))
      .sub(ripple.mul(cover).mul(0.2))
      .sub(marbles.mul(0.2))
      .add(flatMask.mul(0.2)),
    onTread,
  );
  const dry = mix(
    mix(
      mix(
        mix(rough, float(paintRoughness), isPainted),
        float(pickupRoughness),
        pickup,
      ),
      mix(
        float(tornRoughness),
        float(chunkTipRoughness),
        smoothstep(0.08, 0.2, lumps),
      ),
      torn,
    ),
    float(0.96),
    dirty,
  );
  material.roughnessNode = mix(
    mix(dry, float(dustRoughness), filmed.mul(0.8)),
    dry.min(wetRoughness),
    tyreWetness,
  );
  material.metalnessNode = float(0);
  material.specularIntensityNode = float(1)
    .sub(torn.mul(float(0.55).add(smoothstep(0.1, 0.5, cracks).mul(0.4))))
    .sub(dirty.mul(0.4))
    .mul(float(1).sub(scoured.mul(onTread).mul(0.22)))
    .mul(float(1).sub(crease.mul(onTread).mul(0.85)));
  const sheen = polished
    .mul(onTread)
    .mul(float(1).sub(dirty))
    .mul(float(1).sub(flatMask))
    .mul(float(1).sub(filmed));
  material.clearcoatNode = mix(
    sheen.mul(0.19),
    float(wetCoat),
    tyreWetness,
  ).mul(float(1).sub(groove.mul(0.6)));
  material.clearcoatRoughnessNode = mix(
    float(0.55),
    float(wetCoatRoughness),
    tyreWetness,
  );
  const relief = paint.b
    .sub(0.5)
    .mul(mix(float(6), float(2.5).sub(polished.mul(1.65)), onTread))
    .add(abrasion.mul(onTread).mul(5.2))
    .add(rolls.mul(onTread).mul(17))
    .sub(crease.mul(onTread).mul(4))
    .add(rubberGrain.mul(onTread).mul(1.35))
    .add(pickup.mul(0.25))
    .add(ripple.mul(cover).mul(2.2))
    .add(lumps.mul(granular).mul(1.3))
    .add(marbles.mul(1.6))
    .add(tread.r.sub(0.5).mul(flatMask).mul(3))
    .sub(smoothstep(0.16, 0.3, lumps).mul(flatMask).mul(1.5))
    .sub(groove.mul(grooveDepth))
    .sub(torn.mul(1.2))
    .add(tearEdge.mul(0.8))
    .add(lumps.mul(torn).mul(14))
    .sub(cracks.mul(torn).mul(5))
    .add(max(pattern.a.sub(0.5), 0).mul(dirty).mul(1.2));
  material.normalNode = screenBump(relief, reliefStrength);
  return material;
}

interface SharedTyres extends TyreMaps {
  material: THREE.Material;
}

const shared = new WeakMap<CarEnvironment, SharedTyres>();

export function disposeTyres(env: CarEnvironment): void {
  shared.get(env)?.material.dispose();
}

function sharedTyres(
  env: CarEnvironment,
  anisotropy: number,
  lite: boolean,
): SharedTyres {
  const known = shared.get(env);
  if (known) return known;
  const full = carFile("shared", "tyre.png");
  const worn = carFile("shared", "tyre-condition.png");
  const loader = new THREE.TextureLoader();
  const map = tyreMap(
    releaseOnceUploaded(
      loader.load(lite ? carFile("shared", "lite/tyre.jpg") : full),
    ),
    anisotropy,
    lite ? full : undefined,
  );
  const condition = tyreMap(
    lite ? new THREE.Texture() : releaseOnceUploaded(loader.load(worn)),
    anisotropy,
    lite ? worn : undefined,
  );
  const material = buildMaterial({ map, condition }, lookOfMesh(condition));
  useEnvironment(material, env, reflection);
  const made = { map, condition, material };
  const release = () => {
    material.removeEventListener("dispose", release);
    if (shared.get(env) === made) shared.delete(env);
    map.dispose();
    condition.dispose();
  };
  material.addEventListener("dispose", release);
  shared.set(env, made);
  return made;
}

export function tyreMaterial(
  env: CarEnvironment,
  anisotropy: number,
  lite = false,
): THREE.Material {
  return sharedTyres(env, anisotropy, lite).material;
}

export function placedTyres(
  env: CarEnvironment,
  anisotropy: number,
  look: LookNodes,
  place: Place,
): { material: THREE.Material; condition: THREE.Texture } {
  const { map, condition } = sharedTyres(env, anisotropy, false);
  const material = buildMaterial({ map, condition }, look, place);
  useEnvironment(material, env, reflection);
  return { material, condition };
}
