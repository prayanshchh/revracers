import * as THREE from "three/webgpu";
import { DustCloud, blankPuff } from "./dust-cloud.ts";
import { rememberFields, type Restore } from "./session-state.ts";

export const grassSurface = 2;
const gravelSurface = 3;

const stoneCapacity = 900;
const gravity = 9.81;
const emitSpeed = 2.5;
const stoneRate = 16;
const stoneRatePerSpeed = 3;
const clippingShare = 0.45;
const clippingScale = 0.45;
const dustRate = 5;
const dustRatePerSpeed = 0.45;
const grassDustShare = 0.3;
const carryLow = 0.2;
const carryHigh = 0.75;
const spinThrowLow = 0.3;
const spinThrowHigh = 0.8;
const sideSpread = 0.8;
const sideSpreadPerSpeed = 0.06;
const liftLow = 1;
const liftHigh = 3.5;
const liftPerSpeed = 0.08;
const stoneSizeLow = 0.008;
const stoneSizeHigh = 0.022;
const bounce = 0.3;
const skid = 0.55;
const settleSpeed = 1.1;
const restSeconds = 7;
const fadeSeconds = 1;
const flightSeconds = 4;
const airDrag = 0.15;
const tumble = 18;
const dustStart = 0.4;
const dustPeakLow = 2.2;
const dustPeakHigh = 3.6;
const dustLifeLow = 1.6;
const dustLifeHigh = 2.8;
const dustCarry = 0.25;
const dustRise = 0.4;
const dustDrift = 0.6;
const dustAlpha = 0.2;
const grassDustAlpha = 0.12;
const contactBehind = 0.2;
const contactSpread = 0.12;

const gravelTones = [
  [0.46, 0.42, 0.36],
  [0.36, 0.33, 0.29],
  [0.55, 0.51, 0.44],
  [0.3, 0.27, 0.23],
  [0.43, 0.38, 0.3],
] as const;
const clippingTones = [
  [0.16, 0.22, 0.06],
  [0.24, 0.27, 0.09],
  [0.3, 0.26, 0.14],
] as const;
const gravelDust = new THREE.Color(0.66, 0.6, 0.5);
const sandGrade = new THREE.Color(0.96, 0.815, 0.695);
const desertDust = new THREE.Color(0.56, 0.37, 0.219);
const grassDust = new THREE.Color(0.42, 0.39, 0.3);
const plainPuff = { life: 1, peak: 1, alpha: 1, rise: 1, drag: 0, sink: 0 };
const sandPuff = {
  life: 1.21,
  peak: 1.34,
  alpha: 0.79,
  rise: 0.78,
  drag: 1.62,
  sink: -0.18,
};

export interface SprayLook {
  gravelDust?: readonly [number, number, number];
  grassDust?: readonly [number, number, number];
}

export interface WheelContact {
  x: number;
  y: number;
  z: number;
  surface: number;
  slip: number;
}

export interface CarMotion {
  vx: number;
  vy: number;
  vz: number;
  fx: number;
  fy: number;
}

const random = (low: number, high: number) =>
  low + Math.random() * (high - low);

function rockGeometry(): THREE.BufferGeometry {
  const geometry = new THREE.IcosahedronGeometry(1, 0);
  const position = geometry.getAttribute("position") as THREE.BufferAttribute;
  const seen = new Map<string, number>();
  for (let i = 0; i < position.count; i++) {
    const key = [position.getX(i), position.getY(i), position.getZ(i)]
      .map((v) => v.toFixed(3))
      .join(",");
    const scale = seen.get(key) ?? 0.72 + (((i * 7919) % 97) / 97) * 0.5;
    seen.set(key, scale);
    position.setXYZ(
      i,
      position.getX(i) * scale,
      position.getY(i) * scale * 0.7,
      position.getZ(i) * scale,
    );
  }
  geometry.computeVertexNormals();
  return geometry;
}

export function rockMaterial(): THREE.MeshStandardNodeMaterial {
  return new THREE.MeshStandardNodeMaterial({ roughness: 0.82 });
}

export const pebble = rockGeometry();

interface Stone {
  live: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  ground: number;
  size: number;
  age: number;
  rest: number;
  axis: THREE.Vector3;
  turn: number;
}

export interface Fling {
  x: number;
  y: number;
  z: number;
  ground: number;
  vx: number;
  vy: number;
  vz: number;
  size: number;
  tone: readonly number[];
  graded?: boolean;
}

interface Source {
  key: string;
  motion: CarMotion;
  wheels: WheelContact[];
}

function newStone(): Stone {
  return {
    live: false,
    x: 0,
    y: 0,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    ground: 0,
    size: 0,
    age: 0,
    rest: -1,
    axis: new THREE.Vector3(0, 0, 1),
    turn: 0,
  };
}

function landStone(stone: Stone): void {
  const floor = stone.ground + stone.size * 0.4;
  if (stone.z >= floor) return;
  stone.z = floor;
  if (Math.abs(stone.vz) < settleSpeed) {
    stone.rest = 0;
    stone.vx = 0;
    stone.vy = 0;
    stone.vz = 0;
    return;
  }
  stone.vz = -stone.vz * bounce;
  stone.vx *= skid;
  stone.vy *= skid;
}

function flyStone(stone: Stone, dt: number): void {
  const drag = 1 - airDrag * dt;
  stone.vx *= drag;
  stone.vy *= drag;
  stone.vz -= gravity * dt;
  stone.x += stone.vx * dt;
  stone.y += stone.vy * dt;
  stone.z += stone.vz * dt;
  stone.turn += tumble * dt;
  landStone(stone);
  if (stone.age > flightSeconds && stone.rest < 0) stone.rest = restSeconds;
}

function stoneScale(stone: Stone, dt: number): number {
  stone.age += dt;
  if (stone.rest < 0) return 1;
  stone.rest += dt;
  const left = restSeconds + fadeSeconds - stone.rest;
  if (left <= 0) stone.live = false;
  return Math.max(0, Math.min(1, left / fadeSeconds));
}

export class GravelSpray {
  readonly root = new THREE.Group();
  readonly cloud: DustCloud;
  private readonly stones: THREE.InstancedMesh;
  private readonly flying = Array.from({ length: stoneCapacity }, newStone);
  private readonly owed = new Map<string, number>();
  private readonly matrix = new THREE.Matrix4();
  private readonly quaternion = new THREE.Quaternion();
  private readonly scale = new THREE.Vector3();
  private readonly point = new THREE.Vector3();
  private readonly colour = new THREE.Color();
  private readonly spec = blankPuff();
  private readonly gravelTint: THREE.Color;
  private readonly grassTint: THREE.Color;
  private readonly eye = new THREE.Vector3();
  private stoneCursor = 0;
  private lastTime: number | null = null;

  constructor(
    private readonly desert = false,
    look: SprayLook = {},
  ) {
    this.stones = new THREE.InstancedMesh(
      pebble,
      rockMaterial(),
      stoneCapacity,
    );
    this.stones.frustumCulled = false;
    this.stones.castShadow = false;
    this.stones.receiveShadow = true;
    this.matrix.makeScale(0, 0, 0);
    for (let i = 0; i < stoneCapacity; i++) {
      this.stones.setMatrixAt(i, this.matrix);
      this.stones.setColorAt(i, this.colour.setRGB(0.6, 0.56, 0.5));
    }
    this.stones.visible = false;
    this.gravelTint = look.gravelDust
      ? new THREE.Color(...look.gravelDust)
      : (desert ? desertDust : gravelDust).clone();
    this.grassTint = look.grassDust
      ? new THREE.Color(...look.grassDust)
      : grassDust.clone();
    this.cloud = new DustCloud();
    this.root.add(this.stones, this.cloud.mesh);
  }

  update(time: number, sources: readonly Source[], eye?: THREE.Vector3): void {
    const dt =
      this.lastTime === null
        ? 0
        : Math.max(0, Math.min(0.1, time - this.lastTime));
    this.lastTime = time;
    if (eye) this.eye.copy(eye);
    if (dt <= 0) return;
    for (const source of sources) this.emit(source, dt);
    this.advanceStones(dt);
    this.cloud.update(dt, this.eye);
  }

  clear(): void {
    this.flying.forEach((stone, i) => {
      stone.live = false;
      this.stones.setMatrixAt(i, this.matrix.makeScale(0, 0, 0));
    });
    this.cloud.clear();
    this.owed.clear();
    this.lastTime = null;
    this.advanceStones(0);
  }

  fling(throw_: Fling): void {
    const i = this.stoneCursor;
    this.stoneCursor = (this.stoneCursor + 1) % stoneCapacity;
    const stone = this.flying[i];
    if (!stone) return;
    stone.live = true;
    stone.x = throw_.x;
    stone.y = throw_.y;
    stone.z = throw_.z;
    stone.vx = throw_.vx;
    stone.vy = throw_.vy;
    stone.vz = throw_.vz;
    stone.ground = throw_.ground;
    stone.size = throw_.size;
    stone.age = 0;
    stone.rest = -1;
    stone.turn = Math.random() * Math.PI * 2;
    stone.axis.randomDirection();
    this.colour.setRGB(
      throw_.tone[0] ?? 0.6,
      throw_.tone[1] ?? 0.56,
      throw_.tone[2] ?? 0.5,
    );
    if (this.desert && throw_.graded !== false) this.colour.multiply(sandGrade);
    this.stones.setColorAt(i, this.colour);
    if (this.stones.instanceColor) this.stones.instanceColor.needsUpdate = true;
  }

  private owe(key: string, rate: number, dt: number): number {
    const owed = (this.owed.get(key) ?? 0) + rate * dt;
    const count = Math.floor(owed);
    this.owed.set(key, owed - count);
    return count;
  }

  private emit(source: Source, dt: number): void {
    const { motion } = source;
    const speed = Math.hypot(motion.vx, motion.vy);
    if (speed < emitSpeed) return;
    source.wheels.forEach((wheel, w) => {
      const gravel = wheel.surface === gravelSurface;
      if (!gravel && wheel.surface !== grassSurface) return;
      const key = `${source.key}:${String(w)}`;
      const share = gravel ? 1 : clippingShare;
      const stones = this.owe(
        key,
        (stoneRate + stoneRatePerSpeed * speed) * share,
        dt,
      );
      for (let k = 0; k < stones; k++)
        this.fling(throwFrom(wheel, motion, speed, gravel));
      const dust = this.owe(
        `${key}:dust`,
        (dustRate + dustRatePerSpeed * speed) * (gravel ? 1 : grassDustShare),
        dt,
      );
      for (let k = 0; k < dust; k++) this.puff(wheel, motion, gravel);
    });
  }

  private puff(wheel: WheelContact, motion: CarMotion, gravel: boolean): void {
    const puff = this.spec;
    const grade = this.desert && gravel ? sandPuff : plainPuff;
    puff.life = random(dustLifeLow, dustLifeHigh) * grade.life;
    puff.start = dustStart;
    puff.peak =
      random(dustPeakLow, dustPeakHigh) * (gravel ? 1 : 0.7) * grade.peak;
    puff.alpha = (gravel ? dustAlpha : grassDustAlpha) * grade.alpha;
    puff.x = wheel.x;
    puff.y = wheel.y;
    puff.z = wheel.z + 0.15;
    puff.ground = wheel.z;
    puff.vx = motion.vx * dustCarry + random(-dustDrift, dustDrift);
    puff.vy = motion.vy * dustCarry + random(-dustDrift, dustDrift);
    puff.vz = dustRise * random(0.5, 1.5) * grade.rise;
    puff.drag = grade.drag;
    puff.rise = grade.sink;
    const tint = gravel ? this.gravelTint : this.grassTint;
    puff.r = tint.r;
    puff.g = tint.g;
    puff.b = tint.b;
    this.cloud.emit(puff);
  }

  private advanceStones(dt: number): void {
    let alive = 0;
    this.flying.forEach((stone, i) => {
      if (!stone.live) return;
      const shrink = stoneScale(stone, dt);
      if (stone.rest < 0) flyStone(stone, dt);
      if (shrink <= 0) {
        this.stones.setMatrixAt(i, this.matrix.makeScale(0, 0, 0));
        return;
      }
      alive += 1;
      const size = stone.size * shrink;
      this.quaternion.setFromAxisAngle(stone.axis, stone.turn);
      this.matrix.compose(
        this.point.set(stone.x, stone.y, stone.z),
        this.quaternion,
        this.scale.set(size, size, size),
      );
      this.stones.setMatrixAt(i, this.matrix);
    });
    this.stones.visible = alive > 0;
    this.stones.instanceMatrix.needsUpdate = true;
  }

  remember(): Restore {
    const { stoneCursor, lastTime, cloud, stones, flying, owed } = this;
    return rememberFields(this, {
      stoneCursor,
      lastTime,
      cloud,
      stones,
      flying,
      owed,
    });
  }
}

function throwFrom(
  wheel: WheelContact,
  motion: CarMotion,
  speed: number,
  gravel: boolean,
): Fling {
  const sideX = -motion.fy;
  const sideY = motion.fx;
  const behind = random(0, contactBehind);
  const across = random(-contactSpread, contactSpread);
  const carry = random(carryLow, carryHigh);
  const thrown = Math.max(0, wheel.slip) * random(spinThrowLow, spinThrowHigh);
  const spread = random(-1, 1) * (sideSpread + sideSpreadPerSpeed * speed);
  const lift =
    random(liftLow, liftHigh) + liftPerSpeed * speed * Math.random() ** 2;
  const tones = gravel ? gravelTones : clippingTones;
  return {
    x: wheel.x - motion.fx * behind + sideX * across,
    y: wheel.y - motion.fy * behind + sideY * across,
    z: wheel.z + 0.02,
    ground: wheel.z,
    vx: motion.vx * carry - motion.fx * thrown + sideX * spread,
    vy: motion.vy * carry - motion.fy * thrown + sideY * spread,
    vz: lift * (gravel ? 1 : 0.6),
    size: random(stoneSizeLow, stoneSizeHigh) * (gravel ? 1 : clippingScale),
    tone: tones[Math.floor(Math.random() * tones.length)] ?? tones[0],
  };
}
