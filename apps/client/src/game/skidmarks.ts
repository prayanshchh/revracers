import * as THREE from "three/webgpu";
import { attribute, float, mx_noise_float, vec2, vec3 } from "three/tsl";
import { keepMirrorMask } from "./mirror-mask.ts";
import { rememberFields, type Restore } from "./session-state.ts";

const capacity = 40000;
const segmentLength = 0.3;
const darkness = 0.75;
const lift = 0.012;
const treadStripes = 14;
const treadStretch = 0.09;
const treadShare = 0.35;
const rubber = vec3(0.012, 0.012, 0.014);
const trailFields = 8;

export class SkidMarks {
  readonly mesh: THREE.Mesh;
  private readonly positions: THREE.BufferAttribute;
  private readonly strengths: THREE.BufferAttribute;
  private readonly grains: THREE.BufferAttribute;
  private readonly trails: Float32Array;
  private readonly open: Uint8Array;
  private next = 0;
  private used = 0;

  constructor(slots = 4) {
    const geometry = new THREE.BufferGeometry();
    this.positions = new THREE.BufferAttribute(
      new Float32Array(capacity * 6 * 3),
      3,
    );
    this.strengths = new THREE.BufferAttribute(
      new Float32Array(capacity * 6),
      1,
    );
    this.grains = new THREE.BufferAttribute(
      new Float32Array(capacity * 6 * 2),
      2,
    );
    geometry.setAttribute("position", this.positions);
    geometry.setAttribute("strength", this.strengths);
    geometry.setAttribute("grain", this.grains);
    geometry.setDrawRange(0, 0);
    const material = new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      forceSinglePass: true,
      polygonOffset: true,
      polygonOffsetFactor: 3,
      polygonOffsetUnits: 12,
    });
    keepMirrorMask(material);
    const grain = attribute("grain", "vec2");
    const tread = mx_noise_float(
      vec2(grain.x.mul(treadStripes), grain.y.mul(treadStretch)),
    );
    material.colorNode = rubber;
    material.opacityNode = attribute("strength", "float")
      .mul(darkness)
      .mul(float(1 - treadShare).add(tread.mul(0.5).add(0.5).mul(treadShare)));
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.frustumCulled = false;
    this.trails = new Float32Array(slots * trailFields);
    this.open = new Uint8Array(slots);
  }

  get segments(): number {
    return this.used;
  }

  lift(slot: number): void {
    if (slot < this.open.length) this.open[slot] = 0;
  }

  lay(
    slot: number,
    x: number,
    y: number,
    z: number,
    sideX: number,
    sideY: number,
    sideZ: number,
    width: number,
    strength: number,
  ): void {
    if (slot >= this.open.length) return;
    const half = width / 2;
    const lx = x + sideX * half;
    const ly = y + sideY * half;
    const lz = z + sideZ * half + lift;
    const rx = x - sideX * half;
    const ry = y - sideY * half;
    const rz = z - sideZ * half + lift;
    const t = this.trails;
    const o = slot * trailFields;
    if (this.open[slot] === 0) {
      this.open[slot] = 1;
      this.keep(o, lx, ly, lz, rx, ry, rz, strength, t[o + 7] ?? 0);
      return;
    }
    const step = Math.hypot(
      lx - (t[o] ?? 0),
      ly - (t[o + 1] ?? 0),
      lz - (t[o + 2] ?? 0),
    );
    if (step < segmentLength) return;
    const along = (t[o + 7] ?? 0) + step;
    this.add(o, lx, ly, lz, rx, ry, rz, strength, along);
    this.keep(o, lx, ly, lz, rx, ry, rz, strength, along);
  }

  private keep(
    o: number,
    lx: number,
    ly: number,
    lz: number,
    rx: number,
    ry: number,
    rz: number,
    strength: number,
    along: number,
  ): void {
    const t = this.trails;
    t[o] = lx;
    t[o + 1] = ly;
    t[o + 2] = lz;
    t[o + 3] = rx;
    t[o + 4] = ry;
    t[o + 5] = rz;
    t[o + 6] = strength;
    t[o + 7] = along;
  }

  private corner(
    k: number,
    x: number,
    y: number,
    z: number,
    strength: number,
    across: number,
    along: number,
  ): void {
    this.positions.setXYZ(k, x, y, z);
    this.strengths.setX(k, strength);
    this.grains.setXY(k, across, along);
  }

  private add(
    o: number,
    lx: number,
    ly: number,
    lz: number,
    rx: number,
    ry: number,
    rz: number,
    strength: number,
    along: number,
  ): void {
    const t = this.trails;
    const fx = t[o] ?? 0;
    const fy = t[o + 1] ?? 0;
    const fz = t[o + 2] ?? 0;
    const gx = t[o + 3] ?? 0;
    const gy = t[o + 4] ?? 0;
    const gz = t[o + 5] ?? 0;
    const was = t[o + 6] ?? 0;
    const from = t[o + 7] ?? 0;
    const start = this.next * 6;
    this.corner(start, fx, fy, fz, was, 0, from);
    this.corner(start + 1, gx, gy, gz, was, 1, from);
    this.corner(start + 2, rx, ry, rz, strength, 1, along);
    this.corner(start + 3, fx, fy, fz, was, 0, from);
    this.corner(start + 4, rx, ry, rz, strength, 1, along);
    this.corner(start + 5, lx, ly, lz, strength, 0, along);
    this.positions.addUpdateRange(start * 3, 18);
    this.strengths.addUpdateRange(start, 6);
    this.grains.addUpdateRange(start * 2, 12);
    this.positions.needsUpdate = true;
    this.strengths.needsUpdate = true;
    this.grains.needsUpdate = true;
    this.next = (this.next + 1) % capacity;
    this.used = Math.min(capacity, this.used + 1);
    this.mesh.geometry.setDrawRange(0, this.used * 6);
  }

  remember(): Restore {
    const { trails, open } = this;
    const restore = rememberFields(this, { trails, open });
    return () => {
      restore();
      this.next = this.used = 0;
      this.mesh.geometry.setDrawRange(0, 0);
      for (const corners of [this.positions, this.strengths, this.grains]) {
        corners.array.fill(0);
        corners.clearUpdateRanges();
        corners.needsUpdate = true;
      }
    };
  }
}
