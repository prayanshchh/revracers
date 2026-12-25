import * as THREE from "three/webgpu";
import {
  cameraViewMatrix,
  cameraWorldMatrix,
  cos,
  diffuseColor,
  float,
  instancedBufferAttribute,
  max,
  mix,
  normalView,
  positionGeometry,
  positionViewDirection,
  sin,
  smoothstep,
  sqrt,
  texture,
  uniform,
  varying,
  vec2,
  vec3,
  vec4,
} from "three/tsl";
import { keepMirrorMask } from "./mirror-mask.ts";
import { skyIrradiance } from "./sky-ambient.ts";
import { rememberFields, type Restore } from "./session-state.ts";

const textureSize = 128;
const wrapShare = 0.6;
const scatterShare = 0.55;
const scatterBias = 0.55;
const upLean = 0.35;
const groundSoftness = 0.3;
const nearFrom = 0.12;
const nearTo = 0.5;
const shutter = 1 / 70;
const longestStreak = 5;

type DirectInput = Parameters<THREE.LightingModel["direct"]>[0];

class DustLighting extends THREE.LightingModel {
  override direct(input: DirectInput) {
    const lightDirection = input.lightDirection as THREE.Node<"vec3">;
    const lightColor = input.lightColor as THREE.Node<"vec3">;
    const wrapped = normalView
      .dot(lightDirection)
      .add(wrapShare)
      .div(1 + wrapShare)
      .clamp();
    const toward = positionViewDirection.dot(lightDirection).negate();
    const g = scatterBias;
    const phase = float((1 - g * g) / (4 * Math.PI)).div(
      float(1 + g * g)
        .sub(toward.mul(2 * g))
        .pow(1.5),
    );
    const response = wrapped.mul(1 / Math.PI).add(phase.mul(scatterShare));
    (
      input.reflectedLight.directDiffuse as unknown as ReturnType<typeof vec3>
    ).addAssign(lightColor.mul(diffuseColor.rgb).mul(response));
  }

  override indirect(builder: THREE.NodeBuilder) {
    const { reflectedLight } = builder.context as {
      reflectedLight: { indirectDiffuse: THREE.Node<"vec3"> };
    };
    const facing = normalView
      .transformDirection(cameraWorldMatrix)
      .z.mul(0.5)
      .add(0.5);
    reflectedLight.indirectDiffuse.addAssign(
      skyIrradiance(facing)
        .mul(diffuseColor.rgb)
        .mul(1 / Math.PI),
    );
  }
}

class DustMaterial extends THREE.NodeMaterial {
  constructor() {
    super();
    this.lights = true;
    this.transparent = true;
    this.depthWrite = false;
  }

  override setupLightingModel(): THREE.LightingModel {
    return new DustLighting();
  }
}

function hash(x: number, y: number, seed: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453;
  return s - Math.floor(s);
}

function valueNoise(u: number, v: number, cells: number, seed: number) {
  const x = u * cells;
  const y = v * cells;
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const at = (a: number, b: number) =>
    hash(((a % cells) + cells) % cells, ((b % cells) + cells) % cells, seed);
  const top = at(ix, iy) + (at(ix + 1, iy) - at(ix, iy)) * sx;
  const bottom = at(ix, iy + 1) + (at(ix + 1, iy + 1) - at(ix, iy + 1)) * sx;
  return top + (bottom - top) * sy;
}

function fractal(u: number, v: number, cells: number, seed: number): number {
  let sum = 0;
  let weight = 0.5;
  for (let octave = 0; octave < 4; octave++) {
    sum += valueNoise(u, v, cells << octave, seed + octave) * weight;
    weight *= 0.5;
  }
  return sum;
}

function grain(x: number, y: number, u: number, v: number, seed: number) {
  const speck = hash(x, y, seed);
  const clump = valueNoise(u, v, 40, seed + 5);
  return Math.max(0, Math.min(1, (speck * 0.55 + clump * 0.65 - 0.42) * 2.4));
}

function lobeValue(x: number, y: number, size: number, layer: number) {
  const u = (x + 0.5) / size;
  const v = (y + 0.5) / size;
  const radial = Math.hypot(u - 0.5, (v - 0.5) * 1.1) * 2;
  const cloud = fractal(u, v, 3, layer * 9);
  const lobe = Math.max(0, 1 - radial * (1.2 - cloud * 0.55));
  const soft = lobe * lobe * (3 - 2 * lobe);
  const fine = grain(x, y, u, v, layer * 17 + 3);
  return soft * (0.3 + cloud * 0.45 + fine * 0.55);
}

function streakValue(x: number, y: number, size: number) {
  const u = (x + 0.5) / size;
  const v = (y + 0.5) / size;
  const band = Math.max(0, 1 - Math.abs(v - 0.5) * 2.4);
  const ends = Math.min(1, Math.min(u, 1 - u) * 5);
  const lines = valueNoise(u * 0.12, v, 28, 21);
  const fine = grain(x * 0.25, y, u * 0.2, v, 29);
  return band * band * ends * (0.35 + lines * 0.6 + fine * 0.35);
}

function dustTexture(): THREE.DataTexture {
  const size = textureSize;
  const data = new Uint8Array(size * size * 4);
  const byte = (value: number) =>
    Math.round(255 * Math.max(0, Math.min(1, value)));
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const at = (y * size + x) * 4;
      data[at] = byte(lobeValue(x, y, size, 0));
      data[at + 1] = byte(lobeValue(x, y, size, 1));
      data[at + 2] = byte(streakValue(x, y, size));
      data[at + 3] = 255;
    }
  const map = new THREE.DataTexture(data, size, size);
  map.colorSpace = THREE.NoColorSpace;
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.wrapS = THREE.ClampToEdgeWrapping;
  map.wrapT = THREE.ClampToEdgeWrapping;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  return map;
}

export interface PuffSpec {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  ground: number;
  start: number;
  peak: number;
  life: number;
  alpha: number;
  drag: number;
  rise: number;
  r: number;
  g: number;
  b: number;
}

export function blankPuff(): PuffSpec {
  return {
    x: 0,
    y: 0,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    ground: 0,
    start: 0,
    peak: 0,
    life: 0,
    alpha: 0,
    drag: 0,
    rise: 0,
    r: 0,
    g: 0,
    b: 0,
  };
}

const eyeJump = 2;

function read(values: Float32Array, i: number): number {
  return values[i] ?? 0;
}

const fieldCount = 17;
const f = {
  x: 0,
  y: 1,
  z: 2,
  vx: 3,
  vy: 4,
  vz: 5,
  ground: 6,
  start: 7,
  peak: 8,
  life: 9,
  age: 10,
  alpha: 11,
  drag: 12,
  rise: 13,
  spin: 14,
  variant: 15,
  shade: 16,
} as const;

export class DustCloud {
  readonly mesh: THREE.InstancedMesh;
  private readonly state: Float32Array;
  private readonly tints: Float32Array;
  private readonly centre: THREE.InstancedBufferAttribute;
  private readonly motion: THREE.InstancedBufferAttribute;
  private readonly look: THREE.InstancedBufferAttribute;
  private readonly tint: THREE.InstancedBufferAttribute;
  private readonly attributes: THREE.InstancedBufferAttribute[];
  private readonly eyeVelocity = uniform(new THREE.Vector3());
  private readonly lastEye = new THREE.Vector3();
  private eyeKnown = false;
  private live = 0;
  private cursor = 0;

  constructor(readonly capacity = 2048) {
    this.state = new Float32Array(capacity * fieldCount);
    this.tints = new Float32Array(capacity * 3);
    const attribute = () =>
      new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
    this.centre = attribute();
    this.motion = attribute();
    this.look = attribute();
    this.tint = attribute();
    this.attributes = [this.centre, this.motion, this.look, this.tint];
    for (const a of this.attributes) a.setUsage(THREE.DynamicDrawUsage);
    const material = new DustMaterial();
    keepMirrorMask(material);
    const centre = instancedBufferAttribute(this.centre, "vec4" as const);
    const motion = instancedBufferAttribute(this.motion, "vec4" as const);
    const look = instancedBufferAttribute(this.look, "vec4" as const);
    const tint = instancedBufferAttribute(this.tint, "vec4" as const);
    const view = cameraViewMatrix.mul(vec4(centre.xyz, 1)).xyz;
    const drift = cameraViewMatrix.mul(
      vec4(motion.xyz.sub(this.eyeVelocity), 0),
    ).xy;
    const sweep = drift.length();
    const streak = sweep.mul(shutter).min(longestStreak);
    const stretched = smoothstep(0.02, 0.2, streak.div(centre.w.max(0.01)));
    const axis = mix(
      vec2(cos(look.y), sin(look.y)),
      drift.div(sweep.max(1e-4)),
      stretched,
    ).normalize();
    const across = vec2(axis.y.negate(), axis.x);
    const corner = positionGeometry.xy.mul(2);
    const along = centre.w.add(streak);
    const offset = axis
      .mul(corner.x.mul(along).mul(0.5))
      .add(across.mul(corner.y.mul(centre.w).mul(0.5)));
    const placed = view.add(vec3(offset, 0));
    const world = cameraWorldMatrix.mul(vec4(placed, 1)).xyz;
    material.positionNode = world;
    const height = varying(world.z.sub(motion.w));
    const reach = varying(placed.length());
    const thin = varying(centre.w.div(along.max(1e-4)).sqrt());
    const at = positionGeometry.xy.add(0.5);
    const puffs = texture(dustTexture(), at);
    const lobes = mix(puffs.r, puffs.g, look.z);
    const shape = mix(lobes, puffs.b.max(lobes.mul(0.6)), stretched);
    const sphere = vec3(
      corner,
      sqrt(max(float(0), float(1).sub(corner.dot(corner)))).add(0.25),
    ).normalize();
    const lean = cameraViewMatrix.mul(vec4(0, 0, 1, 0)).xyz;
    material.normalNode = mix(
      vec3(axis.mul(sphere.x).add(across.mul(sphere.y)), sphere.z),
      lean,
      upLean,
    ).normalize();
    material.colorNode = vec4(tint.rgb, 1);
    material.opacityNode = look.x
      .mul(shape)
      .mul(thin)
      .mul(smoothstep(0, centre.w.mul(groundSoftness), height))
      .mul(smoothstep(nearFrom, nearTo, reach))
      .clamp(0, 1);
    this.mesh = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(1, 1),
      material,
      capacity,
    );
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = true;
    this.mesh.renderOrder = 2;
    this.mesh.visible = false;
  }

  get alive(): number {
    return this.live;
  }

  emit(puff: PuffSpec): void {
    let i = this.live;
    if (i >= this.capacity) {
      i = this.cursor;
      this.cursor = (this.cursor + 1) % this.capacity;
    } else this.live += 1;
    const s = this.state;
    const o = i * fieldCount;
    s[o + f.x] = puff.x;
    s[o + f.y] = puff.y;
    s[o + f.z] = puff.z;
    s[o + f.vx] = puff.vx;
    s[o + f.vy] = puff.vy;
    s[o + f.vz] = puff.vz;
    s[o + f.ground] = puff.ground;
    s[o + f.start] = puff.start;
    s[o + f.peak] = puff.peak;
    s[o + f.life] = puff.life;
    s[o + f.age] = 0;
    s[o + f.alpha] = puff.alpha;
    s[o + f.drag] = puff.drag;
    s[o + f.rise] = puff.rise;
    s[o + f.spin] = Math.random() * Math.PI * 2;
    s[o + f.variant] = Math.random();
    s[o + f.shade] = 0.9 + Math.random() * 0.2;
    this.tints[i * 3] = puff.r;
    this.tints[i * 3 + 1] = puff.g;
    this.tints[i * 3 + 2] = puff.b;
  }

  clear(): void {
    this.live = 0;
    this.cursor = 0;
    this.eyeKnown = false;
    this.mesh.count = 0;
    this.mesh.visible = false;
  }

  update(dt: number, eye: THREE.Vector3): void {
    this.track(dt, eye);
    let i = 0;
    while (i < this.live) {
      if (this.advance(i * fieldCount, dt)) i += 1;
      else this.remove(i);
    }
    this.upload();
  }

  private track(dt: number, eye: THREE.Vector3): void {
    const jump = eye.distanceTo(this.lastEye);
    if (dt > 0 && this.eyeKnown && jump < eyeJump)
      this.eyeVelocity.value.subVectors(eye, this.lastEye).divideScalar(dt);
    else if (dt > 0) this.eyeVelocity.value.set(0, 0, 0);
    this.lastEye.copy(eye);
    this.eyeKnown = true;
  }

  private advance(o: number, dt: number): boolean {
    const s = this.state;
    const age = read(s, o + f.age) + dt;
    if (age >= read(s, o + f.life)) return false;
    s[o + f.age] = age;
    const drag = Math.exp(-read(s, o + f.drag) * dt);
    const vx = read(s, o + f.vx) * drag;
    const vy = read(s, o + f.vy) * drag;
    const vz = read(s, o + f.vz) * drag + read(s, o + f.rise) * dt;
    s[o + f.vx] = vx;
    s[o + f.vy] = vy;
    s[o + f.vz] = vz;
    s[o + f.x] = read(s, o + f.x) + vx * dt;
    s[o + f.y] = read(s, o + f.y) + vy * dt;
    s[o + f.z] = Math.max(
      read(s, o + f.ground) + 0.02,
      read(s, o + f.z) + vz * dt,
    );
    return true;
  }

  private remove(i: number): void {
    const last = this.live - 1;
    if (i !== last) {
      this.state.copyWithin(
        i * fieldCount,
        last * fieldCount,
        (last + 1) * fieldCount,
      );
      this.tints.copyWithin(i * 3, last * 3, last * 3 + 3);
    }
    this.live = last;
    if (this.cursor >= this.live) this.cursor = 0;
  }

  private upload(): void {
    const count = this.live;
    this.mesh.count = count;
    this.mesh.visible = count > 0;
    if (count === 0) return;
    for (let i = 0; i < count; i++) this.write(i);
    for (const a of this.attributes) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, count * 4);
      a.needsUpdate = true;
    }
  }

  private write(i: number): void {
    const s = this.state;
    const o = i * fieldCount;
    const k = i * 4;
    const centre = this.centre.array as Float32Array;
    const motion = this.motion.array as Float32Array;
    const look = this.look.array as Float32Array;
    const tint = this.tint.array as Float32Array;
    const t = Math.min(
      1,
      read(s, o + f.age) / Math.max(1e-3, read(s, o + f.life)),
    );
    const start = read(s, o + f.start);
    const grow = 1 - (1 - t) * (1 - t);
    centre[k] = read(s, o + f.x);
    centre[k + 1] = read(s, o + f.y);
    centre[k + 2] = read(s, o + f.z);
    centre[k + 3] = start + (read(s, o + f.peak) - start) * grow;
    motion[k] = read(s, o + f.vx);
    motion[k + 1] = read(s, o + f.vy);
    motion[k + 2] = read(s, o + f.vz);
    motion[k + 3] = read(s, o + f.ground);
    const fadeIn = Math.min(1, t * 20);
    const fadeOut = (1 - t) * Math.sqrt(1 - t);
    look[k] = read(s, o + f.alpha) * fadeIn * fadeOut;
    look[k + 1] = read(s, o + f.spin) + t * 0.6;
    look[k + 2] = read(s, o + f.variant);
    look[k + 3] = 0;
    const shade = read(s, o + f.shade);
    tint[k] = read(this.tints, i * 3) * shade;
    tint[k + 1] = read(this.tints, i * 3 + 1) * shade;
    tint[k + 2] = read(this.tints, i * 3 + 2) * shade;
    tint[k + 3] = 1;
  }

  remember(): Restore {
    const {
      live,
      cursor,
      eyeKnown,
      state,
      tints,
      centre,
      motion,
      look,
      tint,
      eyeVelocity,
      lastEye,
      mesh,
    } = this;
    return rememberFields(this, {
      live,
      cursor,
      eyeKnown,
      state,
      tints,
      centre,
      motion,
      look,
      tint,
      eyeVelocity,
      lastEye,
      mesh,
    });
  }
}
