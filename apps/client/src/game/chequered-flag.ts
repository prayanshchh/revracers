import * as THREE from "three/webgpu";
import {
  cos,
  floor,
  mix,
  mod,
  positionLocal,
  sin,
  uniform,
  uv,
  vec3,
} from "three/tsl";
import type { Spot } from "./replay.ts";

const width = 1.9;
const height = 1.35;
const squares = [8, 6] as const;
const poleLength = 2.5;
const poleFoot = 1.6;
const swingPerSecond = 4.2;

export class ChequeredFlag {
  readonly root = new THREE.Group();
  private readonly arm = new THREE.Group();
  private readonly clock = uniform(0);

  constructor(at: Spot, course: number) {
    this.arm.add(this.pole(), this.cloth());
    this.arm.position.z = poleFoot;
    this.root.add(this.arm);
    this.root.position.set(...at);
    this.root.rotation.z = course;
    this.root.visible = false;
  }

  private pole(): THREE.Mesh {
    const pole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.018, 0.022, poleLength, 10),
      new THREE.MeshStandardNodeMaterial({ color: 0xd8d8d8, roughness: 0.5 }),
    );
    pole.rotation.x = Math.PI / 2;
    pole.position.z = poleLength / 2;
    return pole;
  }

  private cloth(): THREE.Mesh {
    const material = new THREE.MeshStandardNodeMaterial({
      roughness: 0.92,
      side: THREE.DoubleSide,
    });
    const out = uv().x;
    const roll = out.mul(7.5).sub(this.clock.mul(11)).add(uv().y.mul(1.4));
    const loose = out.mul(1.6).min(1);
    material.positionNode = vec3(
      positionLocal.x,
      positionLocal.y.add(sin(roll).mul(0.17).mul(loose)),
      positionLocal.z.sub(out.mul(out).mul(0.16)),
    );
    const cell = floor(uv().x.mul(squares[0])).add(
      floor(uv().y.mul(squares[1])),
    );
    const fold = cos(roll).mul(0.2).mul(loose).add(0.85);
    material.colorNode = mix(vec3(0.015), vec3(0.9), mod(cell, 2)).mul(fold);
    const geometry = new THREE.PlaneGeometry(width, height, 26, 8);
    geometry.rotateX(Math.PI / 2);
    geometry.translate(width / 2, 0, poleLength - height / 2);
    const cloth = new THREE.Mesh(geometry, material);
    cloth.frustumCulled = false;
    return cloth;
  }

  wave(time: number): void {
    const swing = Math.sin(time * swingPerSecond);
    this.clock.value = time;
    this.arm.rotation.set(swing * 0.42, -0.28, 0);
    this.root.updateMatrixWorld();
  }

  dispose(): void {
    this.root.removeFromParent();
    this.root.traverse((part) => {
      if (!(part instanceof THREE.Mesh)) return;
      (part.geometry as THREE.BufferGeometry).dispose();
      (part.material as THREE.Material).dispose();
    });
  }
}
