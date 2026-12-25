import * as THREE from "three/webgpu";
import {
  attribute,
  cameraPosition,
  cameraProjectionMatrix,
  cross,
  float,
  fract,
  instancedBufferAttribute,
  length,
  max,
  mix,
  normalize,
  positionGeometry,
  screenSize,
  select,
  smoothstep,
  texture,
  uniform,
  varying,
  vec2,
  vec3,
  vec4,
} from "three/tsl";
import { carField, carStride, frameIndex } from "./frame-layout.ts";
import { keepMirrorMask } from "./mirror-mask.ts";
import { rememberFields, type Restore } from "./session-state.ts";

export interface StreakLayer {
  count: number;
  box: THREE.Vector3;
  minimum: number;
  maximum: number;
  pixelWidth: number;
  nearFrom: number;
  nearTo: number;
  brightness: number;
}

export const nearRain: StreakLayer = {
  count: 9000,
  box: new THREE.Vector3(36, 36, 18),
  minimum: 0.084,
  maximum: 0.89,
  pixelWidth: 0.00068,
  nearFrom: 0.88,
  nearTo: 4.2,
  brightness: 0.67,
};

export const farRain: StreakLayer = {
  count: 7000,
  box: new THREE.Vector3(170, 170, 70),
  minimum: 0.24,
  maximum: 1.9,
  pixelWidth: 0.00056,
  nearFrom: 14,
  nearTo: 30,
  brightness: 0.43,
};

const fallSpeed = 9.5;
const windDrift = new THREE.Vector3(0.6, 0.3, 0);
const streakShutter = 1 / 82;
const eyeShare = 0.46;
const lightRainShare = 0.015;
const sprayCapacity = 5200;
const sprayStartSpeed = 5.5;
const sprayFullSpeed = 55;
const sprayRate = 56;
const sprayLife = 1.89;
const sprayStartSize = 0.97;
const sprayPeakSize = 10.6;
const sprayOpacity = 0.56;
const sprayCarry = 0.49;
const sprayRise = 1.57;
const spraySpread = 1.66;
const sprayDrag = 1.6;
const sprayLift = 0.14;
const sprayNearFrom = 0.95;
const sprayNearTo = 3.6;
const sprayWaterFloor = 0.04;
const sprayTexture = 128;
const puffNarrowest = 0.69;
const sprayEmitters = [
  [-2.05, -0.74, 0.34],
  [-2.05, 0.74, 0.34],
  [-2.75, 0, 0.5],
] as const;
const drawReach = 260;
const jetRate = 78;
const mistRate = 44;
const mistLife = 0.32;
const mistStartSize = 0.21;
const mistPeakSize = 0.8;
const mistOpacity = 0.42;
const mistCarry = 0.94;
const mistRise = 1.2;
const mistAhead = 1.39;
const mistBehind = 0.35;
const mistTrack = 0.74;
const mistSpread = 0.15;
const mistHeight = 0.22;
const mistRiseSpread = 0.25;
const mistNear = 0.5;
const ownMistRate = 1.5;
const ownMistOpacity = 0.26;
const ownMistNear = 0.3;
const spritePull = 0.5;
const spritePullReach = 0.35;
const jetLife = 0.75;
const jetStartSize = 0.26;
const jetPeakSize = 2.45;
const jetOpacity = 0.7;
const jetCarry = 0.86;
const jetRise = 2.39;
const jetBehind = -2.01;
const jetTrack = 0.74;
const jetHeight = 0.19;
const jetNear = 0.6;
const ownNear = 2.5;
export interface RainState {
  water: number;
  lamp: number;
}

interface Puff {
  lamp: number;
  age: number;
  life: number;
  start: number;
  size: number;
  alpha: number;
  spin: number;
  turn: number;
  near: number;
  drag: number;
  stream: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
}

interface Tracked {
  x: number;
  y: number;
  owed: number;
  jets: number;
  mist: number;
}

function streakGeometry(dropCount: number): THREE.BufferGeometry {
  const seeds = new Float32Array(dropCount * 4 * 3);
  const corners = new Float32Array(dropCount * 4 * 2);
  const index = new Uint32Array(dropCount * 6);
  const corner = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ];
  for (let i = 0; i < dropCount; i++) {
    const seed = [Math.random(), Math.random(), Math.random()];
    for (let k = 0; k < 4; k++) {
      seeds.set(seed, (i * 4 + k) * 3);
      corners.set(corner[k] ?? [0, 0], (i * 4 + k) * 2);
    }
    index.set(
      [i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3],
      i * 6,
    );
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(seeds, 3));
  geometry.setAttribute("corner", new THREE.BufferAttribute(corners, 2));
  geometry.setIndex(new THREE.BufferAttribute(index, 1));
  return geometry;
}

export class RainStreaks {
  readonly mesh: THREE.Mesh;
  private readonly time = uniform(0);
  private readonly eye = uniform(new THREE.Vector3());
  private readonly relative = uniform(new THREE.Vector3(0, 0, -fallSpeed));
  private readonly brightness = uniform(new THREE.Color());
  private readonly previousEye = new THREE.Vector3();
  private readonly eyeVelocity = new THREE.Vector3();
  private lastTime: number | null = null;

  constructor(private readonly layer: StreakLayer) {
    const { box } = layer;
    const geometry = streakGeometry(layer.count);
    const material = new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
    });
    keepMirrorMask(material, true);
    const seed = attribute<"vec3">("position", "vec3");
    const corner = attribute<"vec2">("corner", "vec2");
    const size = vec3(box.x, box.y, box.z);
    const mass = fract(seed.x.mul(71).add(seed.z.mul(123)));
    const descent = mass.mul(0.52).add(0.69);
    const wind = this.time.mul(1.38).add(seed.z.mul(8)).sin().mul(0.22);
    const fall = vec3(windDrift.x, windDrift.y, descent.mul(-fallSpeed));
    const drifted = seed
      .mul(size)
      .add(fall.mul(this.time))
      .add(vec3(wind, wind.mul(0.4), 0))
      .sub(this.eye);
    const local = fract(drifted.div(size)).sub(0.5).mul(size);
    const centre = this.eye.add(local);
    const distance = length(local);
    const motion = this.relative
      .add(vec3(0, 0, descent.oneMinus().mul(fallSpeed)))
      .mul(streakShutter);
    const span = max(length(motion), layer.minimum);
    const along = normalize(motion)
      .mul(span.min(layer.maximum))
      .mul(mass.mul(0.69).add(0.72));
    const toEye = normalize(this.eye.sub(centre));
    const side = normalize(cross(along, toEye)).mul(
      distance.mul(layer.pixelWidth).mul(mass.mul(0.54).add(0.7)),
    );
    const near = smoothstep(layer.nearFrom, layer.nearTo, distance).mul(
      smoothstep(box.z * 0.95, box.z * 0.6, distance),
    );
    material.positionNode = select(
      near.greaterThan(0),
      centre
        .add(along.mul(corner.y.sub(0.5)))
        .add(side.mul(corner.x.sub(0.5).mul(2))),
      this.eye,
    );
    const across = float(1).sub(corner.x.sub(0.5).abs().mul(2));
    const fadeEnds = smoothstep(0, 0.58, corner.y).mul(
      smoothstep(1, 0.87, corner.y),
    );
    const strength = varying(
      mass
        .mul(0.78)
        .add(0.37)
        .mul(near)
        .mul(float(layer.minimum).div(span).sqrt().min(1)),
    );
    material.colorNode = vec4(this.brightness, 1);
    material.opacityNode = across.mul(fadeEnds).mul(strength);
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
    this.mesh.visible = false;
  }

  update(
    rain: number,
    eye: THREE.Vector3,
    time: number,
    light: THREE.Color,
  ): void {
    const dt =
      this.lastTime === null
        ? 0
        : Math.max(0, Math.min(0.1, time - this.lastTime));
    this.lastTime = time;
    if (dt > 0) {
      this.eyeVelocity.subVectors(eye, this.previousEye).divideScalar(dt);
      if (this.eyeVelocity.lengthSq() > 145 ** 2) this.eyeVelocity.setScalar(0);
    }
    this.previousEye.copy(eye);
    const count = Math.round(
      this.layer.count *
        Math.min(1, lightRainShare + (1 - lightRainShare) * rain ** 1.38),
    );
    const shown = rain > 0.01;
    this.mesh.visible = shown;
    if (!shown) return;
    this.mesh.geometry.setDrawRange(0, count * 6);
    this.time.value = time;
    this.eye.value.copy(eye);
    this.relative.value
      .set(windDrift.x, windDrift.y, -fallSpeed)
      .addScaledVector(this.eyeVelocity, -eyeShare);
    this.brightness.value
      .copy(light)
      .multiplyScalar(this.layer.brightness * Math.min(1, 0.21 + rain));
  }

  remember(): Restore {
    const { lastTime, mesh, previousEye, eyeVelocity } = this;
    return rememberFields(this, { lastTime, mesh, previousEye, eyeVelocity });
  }
}

function noise(size: number, seed: number): (x: number, y: number) => number {
  const grid = Array.from({ length: size * size }, (_, k) => {
    const v = Math.sin(k * 12.9898 + seed * 78.233) * 43758.5453;
    return v - Math.floor(v);
  });
  const at = (x: number, y: number) =>
    grid[(((y % size) + size) % size) * size + (((x % size) + size) % size)] ??
    0;
  return (x, y) => {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = x - ix;
    const fy = y - iy;
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    const top = at(ix, iy) + (at(ix + 1, iy) - at(ix, iy)) * sx;
    const bottom = at(ix, iy + 1) + (at(ix + 1, iy + 1) - at(ix, iy + 1)) * sx;
    return top + (bottom - top) * sy;
  };
}

function puffTexture(): THREE.DataTexture {
  const size = sprayTexture;
  const data = new Uint8Array(size * size * 4);
  const octaves = [noise(4, 1), noise(8, 2), noise(16, 3), noise(32, 4)];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size;
      const v = (y + 0.5) / size;
      let cloud = 0;
      let weight = 0.5;
      octaves.forEach((octave, k) => {
        const cells = 4 << k;
        cloud += octave(u * cells, v * cells) * weight;
        weight *= 0.5;
      });
      const radial = Math.hypot(u - 0.5, v - 0.5) * 2;
      const falloff = Math.max(0, 1 - radial);
      const soft = falloff * falloff * (3 - 2 * falloff);
      const value = Math.max(0, Math.min(1, soft * (0.35 + cloud * 1.25)));
      const at = (y * size + x) * 4;
      data[at] = Math.round(value * 255);
      const speck = Math.sin(97 * x + 71 * y) * 4113;
      const fine = speck - Math.floor(speck);
      data[at + 1] = Math.round(255 * soft * fine ** 11);
      data[at + 2] = data[at];
      data[at + 3] = 255;
    }
  }
  const map = new THREE.DataTexture(data, size, size);
  map.colorSpace = THREE.NoColorSpace;
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  return map;
}

function puffGeometry(): THREE.BufferGeometry {
  const reach = Math.tan(Math.PI / 8) / 2;
  const corners = [
    [0.5, -reach],
    [0.5, reach],
    [reach, 0.5],
    [-reach, 0.5],
    [-0.5, reach],
    [-0.5, -reach],
    [-reach, -0.5],
    [reach, -0.5],
  ];
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(
      corners.flatMap((corner) => [...corner, 0]),
      3,
    ),
  );
  geometry.setIndex(corners.slice(2).flatMap((_, k) => [0, k + 1, k + 2]));
  return geometry;
}

export class Spray {
  readonly root: THREE.InstancedMesh;
  private readonly puffs: (Puff | undefined)[] = [];
  private readonly centre: THREE.InstancedBufferAttribute;
  private readonly look: THREE.InstancedBufferAttribute;
  private readonly scatter = new THREE.InstancedBufferAttribute(
    new Float32Array(sprayCapacity),
    1,
  );
  private flash = 0;
  private density = 0;
  get immersion() {
    return Math.min(1, this.density);
  }
  private readonly tint = uniform(new THREE.Color());
  private readonly tracked = new Map<number, Tracked>();
  private readonly matrix = new THREE.Matrix4();
  private readonly point = new THREE.Vector3();
  private cursor = 0;
  private lastTime: number | null = null;

  constructor() {
    this.centre = new THREE.InstancedBufferAttribute(
      new Float32Array(sprayCapacity * 4),
      4,
    );
    this.look = new THREE.InstancedBufferAttribute(
      new Float32Array(sprayCapacity * 4),
      4,
    );
    const material = new THREE.SpriteNodeMaterial({
      transparent: true,
      depthWrite: false,
    });
    keepMirrorMask(material);
    const centre = instancedBufferAttribute(this.centre, "vec4" as const);
    const look = instancedBufferAttribute(this.look, "vec4" as const);
    const scatter = instancedBufferAttribute(this.scatter, "float" as const);
    const toPuff = centre.xyz.sub(cameraPosition);
    const reach = length(toPuff);
    const near = smoothstep(
      look.z,
      look.z.mul(sprayNearTo / sprayNearFrom),
      reach,
    );
    const pull = centre.w.mul(spritePull).min(reach.mul(spritePullReach));
    const shrink = reach.sub(pull).div(reach.max(0.001));
    const pixels = centre.w
      .div(reach.max(0.001))
      .mul(cameraProjectionMatrix.mul(vec4(0, 1, 0, 0)).y)
      .mul(screenSize.y)
      .mul(puffNarrowest / 2);
    const corner = select(
      pixels.lessThan(sprayTexture),
      vec2(0.5).div(positionGeometry.xy.abs()),
      vec2(1),
    );
    const at = varying(positionGeometry.xy.mul(corner).add(0.5));
    const cloud = texture(puffTexture(), at);
    const stream = varying(look.w.mul(1.7));
    const puff = cloud.r.add(cloud.g.mul(stream)).min(1);
    material.positionNode = cameraPosition.add(toPuff.mul(shrink));
    material.scaleNode = vec2(
      float(1).sub(look.w.mul(1 - puffNarrowest)),
      look.w.mul(0.56).add(1),
    )
      .mul(centre.w)
      .mul(shrink)
      .mul(corner)
      .mul(select(near.greaterThan(0), float(1), float(0)));
    material.rotationNode = look.y;
    const lit = varying(
      this.tint
        .mul(mix(float(0.68), float(1.18), at.y))
        .add(vec3(0.74, 0.043, 0.021).mul(scatter)),
    );
    material.colorNode = vec4(lit.mul(cloud.g.mul(0.85).add(1)), 1);
    material.opacityNode = varying(look.x.mul(near)).mul(puff);
    const mesh = new THREE.InstancedMesh(
      puffGeometry(),
      material,
      sprayCapacity,
    );
    mesh.frustumCulled = false;
    mesh.renderOrder = 2;
    mesh.visible = false;
    this.root = mesh;
  }

  update(
    time: number,
    state: RainState,
    player: Float64Array,
    cars: Float64Array | null,
    eye: THREE.Vector3,
    light: THREE.Color,
  ): void {
    const elapsed = this.lastTime === null ? 0 : time - this.lastTime;
    this.lastTime = time;
    if (elapsed < 0 || elapsed > 0.5) {
      this.density = 0;
      this.tracked.clear();
      this.puffs.length = 0;
      this.root.count = 0;
      this.cursor = 0;
      this.root.visible = false;
      return;
    }
    const dt = Math.min(0.1, elapsed);
    this.flash = state.lamp;
    this.tint.value.copy(light);
    if (dt <= 0) return;
    const wet = Math.max(0, state.water - sprayWaterFloor);
    if (wet === 0 && !this.root.visible) return;
    this.emit(
      0,
      player,
      frameIndex.posMat,
      player[frameIndex.speed] ?? 0,
      wet,
      dt,
      eye,
    );
    if (cars) this.emitField(cars, wet, dt, eye);
    this.advance(dt, eye);
  }

  private emitField(
    cars: Float64Array,
    wet: number,
    dt: number,
    eye: THREE.Vector3,
  ): void {
    const count = Math.floor(cars.length / carStride);
    for (let i = 1; i < count; i++) {
      const base = i * carStride;
      if ((cars[base + carField.visible] ?? 0) === 0) continue;
      this.emit(i, cars, base, cars[base + carField.speed] ?? 0, wet, dt, eye);
    }
  }

  private emit(
    id: number,
    source: Float64Array,
    offset: number,
    speed: number,
    wet: number,
    dt: number,
    eye: THREE.Vector3,
  ): void {
    this.matrix.fromArray(source, offset);
    const [, , , , , , , , , , , , x, y] = this.matrix.elements;
    const previous = this.tracked.get(id) ?? {
      x,
      y,
      owed: 0,
      jets: 0,
      mist: 0,
    };
    const vx = (x - previous.x) / dt;
    const vy = (y - previous.y) / dt;
    previous.x = x;
    previous.y = y;
    this.tracked.set(id, previous);
    const pace = Math.max(
      0,
      Math.min(
        1,
        (speed - sprayStartSpeed) / (sprayFullSpeed - sprayStartSpeed),
      ),
    );
    const far = Math.hypot(x - eye.x, y - eye.y) > drawReach;
    if (wet <= 0 || pace <= 0 || far || Math.hypot(vx, vy) > 150) {
      previous.owed = 0;
      previous.jets = 0;
      previous.mist = 0;
      return;
    }
    const strength = Math.min(1, wet * 1.19) * Math.sqrt(pace);
    this.release(previous, id === 0, vx, vy, pace, strength, dt);
  }

  private release(
    previous: Tracked,
    own: boolean,
    vx: number,
    vy: number,
    pace: number,
    strength: number,
    dt: number,
  ): void {
    previous.mist += mistRate * (own ? ownMistRate : 1) * strength * dt;
    while (previous.mist >= 1) {
      previous.mist -= 1;
      this.tyreMist(vx, vy, strength, own);
    }
    previous.jets += jetRate * strength * dt;
    while (previous.jets >= 1) {
      previous.jets -= 1;
      this.jet(vx, vy, strength, own ? ownNear : jetNear);
    }
    previous.owed += sprayRate * strength * dt;
    while (previous.owed >= 1) {
      previous.owed -= 1;
      this.plume(vx, vy, pace, strength, own ? ownNear : sprayNearFrom);
    }
  }

  private plume(
    vx: number,
    vy: number,
    pace: number,
    strength: number,
    near: number,
  ): void {
    const [ex, ey, ez] =
      sprayEmitters[Math.floor(Math.random() * sprayEmitters.length)] ??
      sprayEmitters[0];
    this.point
      .set(
        ex - Math.random() * 0.5,
        ey + (Math.random() - 0.5) * 0.35,
        ez + Math.random() * 0.2,
      )
      .applyMatrix4(this.matrix);
    const spread = () => (Math.random() - 0.5) * spraySpread * 2;
    this.puffs[this.cursor] = {
      age: 0,
      lamp: (ey === 0 ? 1 : 0.24) * strength,
      life:
        sprayLife * (0.71 + Math.random() * 0.58) * (0.63 + strength * 0.54),
      start: sprayStartSize,
      size:
        sprayPeakSize *
        (0.38 + 0.31 * pace + 0.31 * strength) *
        (0.7 + Math.random() * 0.6),
      alpha: sprayOpacity * (0.21 + 0.79 * strength),
      spin: Math.random() * Math.PI * 2,
      turn: (Math.random() - 0.5) * 0.8,
      near,
      drag: sprayDrag,
      stream: 0,
      x: this.point.x,
      y: this.point.y,
      z: this.point.z,
      vx: vx * sprayCarry + spread(),
      vy: vy * sprayCarry + spread(),
      vz: sprayRise * (0.5 + Math.random()),
    };
    this.cursor = (this.cursor + 1) % sprayCapacity;
  }

  private tyreMist(
    vx: number,
    vy: number,
    strength: number,
    own: boolean,
  ): void {
    const side = Math.random() < 0.5 ? -1 : 1;
    this.point
      .set(
        mistAhead - Math.random() * mistBehind,
        side * (mistTrack + Math.random() * mistSpread),
        mistHeight + Math.random() * mistRiseSpread,
      )
      .applyMatrix4(this.matrix);
    this.puffs[this.cursor] = {
      age: 0,
      lamp: 0,
      life: mistLife * (0.7 + Math.random() * 0.6),
      start: mistStartSize,
      size: mistPeakSize * (0.7 + Math.random() * 0.6),
      alpha: (own ? ownMistOpacity : mistOpacity) * (0.5 + 0.5 * strength),
      spin: Math.random() * Math.PI * 2,
      turn: (Math.random() - 0.5) * 3,
      near: own ? ownMistNear : mistNear,
      drag: 0,
      stream: 0.4,
      x: this.point.x,
      y: this.point.y,
      z: this.point.z,
      vx: vx * mistCarry + (Math.random() - 0.5) * 0.8,
      vy: vy * mistCarry + (Math.random() - 0.5) * 0.8,
      vz: mistRise * (0.6 + Math.random() * 0.8),
    };
    this.cursor = (this.cursor + 1) % sprayCapacity;
  }

  private jet(vx: number, vy: number, strength: number, near: number): void {
    const side = Math.random() < 0.5 ? -1 : 1;
    this.point
      .set(
        jetBehind - Math.random() * 0.3,
        side * jetTrack * (0.85 + Math.random() * 0.3),
        jetHeight,
      )
      .applyMatrix4(this.matrix);
    this.puffs[this.cursor] = {
      age: 0,
      lamp: strength * 0.22,
      life: jetLife * (0.7 + Math.random() * 0.6),
      start: jetStartSize,
      size: jetPeakSize * (0.75 + Math.random() * 0.5),
      alpha: jetOpacity * (0.5 + 0.5 * strength),
      spin: (Math.random() - 0.5) * 0.74,
      turn: (Math.random() - 0.5) * 2,
      near,
      drag: sprayDrag,
      stream: 1,
      x: this.point.x,
      y: this.point.y,
      z: this.point.z,
      vx:
        vx * jetCarry +
        (Math.random() - 0.5) * 0.8 +
        side * this.matrix.elements[4] * 1.35,
      vy:
        vy * jetCarry +
        (Math.random() - 0.5) * 0.8 +
        side * this.matrix.elements[5] * 1.35,
      vz: jetRise * (0.7 + Math.random() * 0.6),
    };
    this.cursor = (this.cursor + 1) % sprayCapacity;
  }

  private measure(puff: Puff, eye: THREE.Vector3, size: number, alpha: number) {
    if (puff.stream > 0 || puff.near === ownNear) return;
    const dx = eye.x - puff.x;
    const dy = eye.y - puff.y;
    const dz = eye.z - puff.z - size * sprayLift;
    const depth = 1 - (dx * dx + dy * dy + dz * dz) / (size * size * 0.25);
    if (depth > 0) this.density += alpha * depth * depth;
  }

  private advance(dt: number, eye: THREE.Vector3): void {
    this.density = 0;
    const centre = this.centre.array as Float32Array;
    const look = this.look.array as Float32Array;
    let alive = 0;
    for (let i = 0; i < sprayCapacity; i++) {
      const puff = this.puffs[i];
      if (!puff || puff.age >= puff.life) continue;
      const slot = alive++ * 4;
      puff.age += dt;
      const drag = Math.exp(-puff.drag * dt);
      puff.vx *= drag;
      puff.vy *= drag;
      puff.vz *= Math.exp(-0.8 * dt);
      puff.x += puff.vx * dt;
      puff.y += puff.vy * dt;
      puff.z += puff.vz * dt;
      puff.spin += puff.turn * dt;
      const t = Math.min(1, puff.age / puff.life);
      const size = puff.start + (puff.size - puff.start) * Math.sqrt(t);
      centre[slot] = puff.x;
      centre[slot + 1] = puff.y;
      centre[slot + 2] = puff.z + size * sprayLift;
      centre[slot + 3] = size;
      const opacity = puff.alpha * (1 - t) ** 1.48 * Math.min(1, t * 12);
      this.measure(puff, eye, size, opacity);
      this.scatter.setX(
        alive - 1,
        this.flash * puff.lamp * Math.max(0, 1 - puff.age * 3.9) ** 2,
      );
      look[slot] = opacity;
      look[slot + 1] = puff.spin;
      look[slot + 2] = puff.near;
      look[slot + 3] = puff.stream * (1 - t);
    }
    this.root.visible = alive > 0;
    this.root.count = alive;
    if (!alive) return;
    this.scatter.needsUpdate = true;
    this.centre.needsUpdate = true;
    this.look.needsUpdate = true;
  }

  remember(): Restore {
    const {
      flash,
      density,
      cursor,
      lastTime,
      root,
      puffs,
      centre,
      look,
      scatter,
      tracked,
    } = this;
    return rememberFields(this, {
      flash,
      density,
      cursor,
      lastTime,
      root,
      puffs,
      centre,
      look,
      scatter,
      tracked,
    });
  }
}
