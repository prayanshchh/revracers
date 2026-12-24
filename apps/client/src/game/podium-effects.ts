import * as THREE from "three/webgpu";
import { mix, type V3 } from "./crew-motion.ts";
import type { StageLight } from "./podium-light.ts";
import { seeded } from "./random.ts";

const confettiCount = 1500;
const flutterFall = 1.25;
const paperDrag = 2.1;
const sway = 0.7;
const paperSize: [number, number] = [0.082, 0.038];
const paperGlow = 0.5;

interface Flake {
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  spin: THREE.Vector3;
  phase: number;
  lands: boolean;
  shown: boolean;
}

export interface Shower {
  centre: V3;
  area: [number, number];
  height: number;
  share: number;
}

export type Floor = (x: number, y: number) => number;

const gridSpan = 4096;

export function surveyed(exact: Floor): Floor {
  const known = new Map<number, number>();
  const corner = (i: number, j: number): number => {
    const key = i * gridSpan + j;
    const height = known.get(key) ?? exact(i, j);
    known.set(key, height);
    return height;
  };
  return (x, y) => {
    const i = Math.floor(x);
    const j = Math.floor(y);
    return mix(
      mix(corner(i, j), corner(i + 1, j), x - i),
      mix(corner(i, j + 1), corner(i + 1, j + 1), x - i),
      y - j,
    );
  };
}

const hidden = new THREE.Matrix4().makeScale(0, 0, 0);

export class Confetti {
  readonly mesh: THREE.InstancedMesh;
  private readonly flakes: Flake[] = [];
  private readonly random = seeded(29);
  private readonly matrix = new THREE.Matrix4();
  private readonly turn = new THREE.Quaternion();
  private readonly euler = new THREE.Euler();
  private readonly scale = new THREE.Vector3(1, 1, 1);
  private shower: Shower | null = null;
  private next = 0;
  private time = 0;

  constructor(
    light: StageLight,
    colours: string[],
    private readonly floor: Floor,
  ) {
    this.mesh = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(...paperSize),
      light.bright(
        new THREE.MeshStandardNodeMaterial({
          side: THREE.DoubleSide,
          roughness: 0.35,
          metalness: 0.2,
        }),
        paperGlow,
      ),
      confettiCount,
    );
    this.mesh.frustumCulled = false;
    const colour = new THREE.Color();
    for (let i = 0; i < confettiCount; i++) {
      colour.set(colours[i % colours.length] ?? "#ffffff");
      this.mesh.setColorAt(i, colour);
      this.flakes.push({
        position: new THREE.Vector3(),
        velocity: new THREE.Vector3(),
        spin: new THREE.Vector3(
          2 + this.random() * 7,
          2 + this.random() * 5,
          this.random() * 4,
        ),
        phase: this.random() * Math.PI * 2,
        lands: false,
        shown: false,
      });
      this.mesh.setMatrixAt(i, hidden);
    }
  }

  clear(): void {
    this.shower = null;
    this.flakes.forEach((flake, i) => {
      flake.shown = false;
      this.mesh.setMatrixAt(i, hidden);
    });
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  rain(shower: Shower): void {
    this.shower = shower;
    const count = Math.floor(confettiCount * shower.share);
    for (let i = 0; i < count; i++) {
      const flake = this.take();
      this.drop(flake, shower, this.random());
    }
  }

  burst(from: V3, towards: V3, count: number): void {
    for (let i = 0; i < count; i++) {
      const flake = this.take();
      flake.shown = true;
      flake.lands = true;
      flake.position.set(...from);
      const force = 0.55 + this.random() * 0.65;
      const loose = () => (this.random() - 0.5) * 5.2;
      flake.velocity.set(
        towards[0] * force + loose(),
        towards[1] * force + loose(),
        towards[2] * force + loose() * 0.6,
      );
    }
  }

  private take(): Flake {
    const flake = this.flakes[this.next % confettiCount];
    this.next += 1;
    if (!flake) throw new Error("no confetti");
    return flake;
  }

  private drop(flake: Flake, shower: Shower, height: number): void {
    const [x, y, z] = shower.centre;
    flake.shown = true;
    flake.lands = false;
    flake.velocity.set(0, 0, -flutterFall);
    flake.position.set(
      x + (this.random() - 0.5) * shower.area[0],
      y + (this.random() - 0.5) * shower.area[1],
      z + shower.height * height,
    );
  }

  private fall(flake: Flake, dt: number): boolean {
    const { position: p, velocity: v } = flake;
    const ease = Math.exp(-paperDrag * dt);
    v.x *= ease;
    v.y *= ease;
    v.z = -flutterFall + (v.z + flutterFall) * ease;
    const swing = this.time * 1.7 + flake.phase;
    p.x += (v.x + Math.sin(swing) * sway) * dt;
    p.y += (v.y + Math.cos(swing * 0.77) * sway) * dt;
    p.z += v.z * dt;
    const floor = this.floor(p.x, p.y) + 0.012;
    if (p.z > floor) return false;
    if (!flake.lands && this.shower) {
      this.drop(flake, this.shower, 0.85 + this.random() * 0.15);
      return false;
    }
    p.z = floor;
    return true;
  }

  update(dt: number): void {
    this.time += dt;
    this.flakes.forEach((flake, i) => {
      if (!flake.shown) return;
      const { spin, phase } = flake;
      if (this.fall(flake, dt)) this.euler.set(0, 0, phase);
      else
        this.euler.set(
          spin.x * this.time + phase,
          spin.y * this.time,
          spin.z * this.time,
        );
      this.turn.setFromEuler(this.euler);
      this.mesh.setMatrixAt(
        i,
        this.matrix.compose(flake.position, this.turn, this.scale),
      );
    });
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
