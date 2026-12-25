import * as THREE from "three/webgpu";
import { pebble } from "./gravel-spray.ts";
import { rememberFields, type Restore } from "./session-state.ts";

const gravity = 9.81;
const bounce = 0.25;
const roll = 7;
const settle = 0.4;
const airDrag = 0.2;
const flat = 0.55;
const fields = 9;
const rest = 0.005;

function read(values: Float32Array, i: number): number {
  return values[i] ?? 0;
}

export type GroundAt = (x: number, y: number) => number;

export class Marbles {
  readonly mesh: THREE.InstancedMesh;
  private readonly state: Float32Array;
  private readonly flying: Int32Array;
  private readonly sizes: Float32Array;
  private readonly matrix = new THREE.Matrix4();
  private readonly turn = new THREE.Quaternion();
  private readonly axis = new THREE.Vector3();
  private readonly point = new THREE.Vector3();
  private readonly scale = new THREE.Vector3();
  private airborne = 0;
  private cursor = 0;
  private placed = 0;
  private ground: GroundAt | null = null;

  constructor(readonly capacity = 3000) {
    const material = new THREE.MeshStandardNodeMaterial({
      color: new THREE.Color(0.022, 0.021, 0.02),
      roughness: 0.78,
    });
    this.mesh = new THREE.InstancedMesh(pebble, material, capacity);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = true;
    this.mesh.count = 0;
    this.mesh.visible = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.state = new Float32Array(capacity * fields);
    this.flying = new Int32Array(capacity);
    this.sizes = new Float32Array(capacity);
  }

  get resting(): number {
    return this.placed - this.airborne;
  }

  get inFlight(): number {
    return this.airborne;
  }

  setGround(ground: GroundAt): void {
    this.ground = ground;
  }

  fling(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    floor: number,
    size: number,
  ): void {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.capacity;
    this.placed = Math.min(this.capacity, this.placed + 1);
    this.mesh.count = this.placed;
    this.mesh.visible = true;
    const s = this.state;
    const o = i * fields;
    s[o] = x;
    s[o + 1] = y;
    s[o + 2] = z;
    s[o + 3] = vx;
    s[o + 4] = vy;
    s[o + 5] = vz;
    s[o + 6] = floor;
    s[o + 7] = Math.random() * Math.PI * 2;
    s[o + 8] = 1;
    this.sizes[i] = size;
    this.pose(i, o);
    this.mesh.instanceMatrix.needsUpdate = true;
    for (let k = 0; k < this.airborne; k++) if (this.flying[k] === i) return;
    if (this.airborne < this.capacity) this.flying[this.airborne++] = i;
  }

  clear(): void {
    for (let k = 0; k < this.airborne; k++) {
      const i = this.flying[k] ?? 0;
      this.mesh.setMatrixAt(i, this.matrix.makeScale(0, 0, 0));
      this.mesh.instanceMatrix.addUpdateRange(i * 16, 16);
    }
    this.airborne = 0;
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  update(dt: number): void {
    if (dt <= 0 || this.airborne === 0) return;
    const s = this.state;
    let k = 0;
    while (k < this.airborne) {
      const i = this.flying[k] ?? 0;
      const o = i * fields;
      const moving = this.step(o, dt);
      this.pose(i, o);
      if (moving) {
        k += 1;
        continue;
      }
      s[o + 8] = 0;
      this.flying[k] = this.flying[this.airborne - 1] ?? 0;
      this.airborne -= 1;
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  private step(o: number, dt: number): boolean {
    const s = this.state;
    const floor = read(s, o + 6);
    const airborne = read(s, o + 2) > floor + rest || read(s, o + 5) > 0;
    if (airborne) {
      const drag = 1 - airDrag * dt;
      s[o + 3] = read(s, o + 3) * drag;
      s[o + 4] = read(s, o + 4) * drag;
      s[o + 5] = read(s, o + 5) - gravity * dt;
    }
    s[o] = read(s, o) + read(s, o + 3) * dt;
    s[o + 1] = read(s, o + 1) + read(s, o + 4) * dt;
    s[o + 2] = read(s, o + 2) + read(s, o + 5) * dt;
    if (read(s, o + 2) <= floor) this.land(o, dt);
    const vx = read(s, o + 3);
    const vy = read(s, o + 4);
    const vz = read(s, o + 5);
    s[o + 7] = read(s, o + 7) + Math.hypot(vx, vy) * dt * 40;
    return (
      read(s, o + 2) > read(s, o + 6) + rest || Math.hypot(vx, vy, vz) > settle
    );
  }

  private land(o: number, dt: number): void {
    const s = this.state;
    const vz = read(s, o + 5);
    const floor =
      this.ground && vz !== 0
        ? this.ground(read(s, o), read(s, o + 1))
        : read(s, o + 6);
    s[o + 6] = floor;
    s[o + 2] = Math.max(read(s, o + 2), floor);
    s[o + 5] = Math.abs(vz) > 1 ? -vz * bounce : 0;
    const vx = read(s, o + 3);
    const vy = read(s, o + 4);
    const speed = Math.hypot(vx, vy);
    const keep = speed > 0 ? Math.max(0, speed - roll * dt) / speed : 0;
    s[o + 3] = vx * keep;
    s[o + 4] = vy * keep;
  }

  private pose(i: number, o: number): void {
    const s = this.state;
    const size = read(this.sizes, i);
    this.axis.set(Math.sin(i * 1.7), Math.cos(i * 2.3), 0.4).normalize();
    this.turn.setFromAxisAngle(this.axis, read(s, o + 7));
    this.point.set(read(s, o), read(s, o + 1), read(s, o + 2) + size * flat);
    this.matrix.compose(
      this.point,
      this.turn,
      this.scale.set(size, size, size * flat),
    );
    this.mesh.setMatrixAt(i, this.matrix);
    this.mesh.instanceMatrix.addUpdateRange(i * 16, 16);
  }

  remember(): Restore {
    const { airborne, cursor, placed, mesh, state, flying, sizes } = this;
    return rememberFields(this, {
      airborne,
      cursor,
      placed,
      mesh,
      state,
      flying,
      sizes,
    });
  }
}
