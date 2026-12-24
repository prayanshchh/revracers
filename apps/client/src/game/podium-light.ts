import * as THREE from "three/webgpu";
import {
  diffuseColor,
  dot,
  float,
  max,
  mix,
  normalWorld,
  positionWorld,
  reflectVector,
  smoothstep,
  step,
  uniform,
  vec3,
  vec4,
} from "three/tsl";
import type { V3 } from "./crew-motion.ts";

export interface Rig {
  key: V3;
  fill: V3;
  rim: V3;
}

export interface Backdrop {
  line: number;
  half: number;
  top: number;
}

const shadeEdge = 0.15;
const noBackdrop: Backdrop = { line: 0, half: 0, top: -1e3 };
const lampReach = 9;
const wrapShare = 0.25;
const sunShare = 0.85;
const colours = {
  key: new THREE.Color(1, 0.95, 0.88),
  fill: new THREE.Color(0.8, 0.88, 1),
  rim: new THREE.Color(0.85, 0.92, 1),
};
const strengths = { key: 1.15, fill: 0.5, rim: 0.95 };
const levels = { day: 0.4, dull: 0.34, night: 0.56 };
const whites = { least: 1.05, most: 2.2, beforeGlare: 1.45 };

type Lamp = keyof Rig;
const lampNames: Lamp[] = ["key", "fill", "rim"];

export class StageLight {
  private readonly level = uniform(0);
  private readonly power = uniform(1);
  private readonly glow = uniform(1);
  private readonly white = uniform(whites.least);
  private readonly sunny = uniform(0);
  private readonly sun = uniform(new THREE.Vector3(0, 0, 1));
  private readonly spots = {
    key: uniform(new THREE.Vector3()),
    fill: uniform(new THREE.Vector3()),
    rim: uniform(new THREE.Vector3()),
  };
  private readonly toStage = uniform(new THREE.Matrix4());
  private readonly backdrop = uniform(new THREE.Vector3());

  aim(
    rig: Rig,
    toWorld: THREE.Matrix4,
    power = 1,
    { line, half, top }: Backdrop = noBackdrop,
  ): void {
    this.power.value = power;
    this.toStage.value.copy(toWorld).invert();
    this.backdrop.value.set(line, half, top);
    for (const lamp of lampNames)
      this.spots[lamp].value.set(...rig[lamp]).applyMatrix4(toWorld);
  }

  set(night: number, dull: number, exposure: number, sun: THREE.Vector3): void {
    this.sun.value.copy(sun).normalize();
    this.sunny.value = sun.z > 0 ? sunShare * (1 - night) * (1 - dull) : 0;
    const shown = 1 / Math.max(exposure, 1e-3);
    this.level.value =
      (levels.day + levels.dull * dull + levels.night * night) * shown;
    this.glow.value = shown;
    this.white.value = Math.min(
      whites.most,
      Math.max(whites.least, whites.beforeGlare * exposure),
    );
  }

  private shaded(): THREE.Node<"float"> {
    const { toStage, backdrop } = this;
    const at = toStage.mul(vec4(positionWorld, 1)).xyz;
    const ray = toStage.mul(vec4(this.sun, 0)).xyz;
    const reach = backdrop.x.sub(at.y).div(max(ray.y, 1e-3));
    const { x, z } = at.add(ray.mul(reach));
    const under = (gap: THREE.Node<"float">) =>
      smoothstep(-shadeEdge, shadeEdge, gap);
    return under(backdrop.y.sub(x.abs()))
      .mul(under(backdrop.z.sub(z)))
      .mul(step(1e-3, ray.y));
  }

  private falling(): THREE.Node<"vec3"> {
    let sum: THREE.Node<"vec3"> = vec3(0);
    for (const lamp of lampNames) {
      const gap = this.spots[lamp].sub(positionWorld);
      const far = gap.length();
      const facing = dot(normalWorld, gap.div(far))
        .add(wrapShare)
        .div(1 + wrapShare);
      const { r, g, b } = colours[lamp];
      sum = sum.add(
        vec3(r, g, b)
          .mul(strengths[lamp])
          .mul(max(facing, 0))
          .div(far.div(lampReach).pow(2).add(0.6)),
      );
    }
    const facing = smoothstep(0, 0.5, dot(normalWorld, this.sun)).mul(
      this.shaded().oneMinus(),
    );
    return sum
      .mul(this.level)
      .mul(this.power)
      .mul(facing.mul(this.sunny).oneMinus());
  }

  lit<M extends THREE.MeshStandardNodeMaterial>(material: M): M {
    material.emissiveNode = diffuseColor.rgb.mul(this.falling());
    return material;
  }

  bright<M extends THREE.MeshStandardNodeMaterial>(
    material: M,
    own: number,
  ): M {
    material.emissiveNode = diffuseColor.rgb.mul(
      this.falling().add(this.glow.mul(own)),
    );
    return material;
  }

  sign(paint: THREE.Node<"vec3">, white: THREE.Node<"float">) {
    return this.screen(mix(paint, vec3(this.white), white), 1);
  }

  screen(
    picture: THREE.Node<"vec3">,
    strength: number,
  ): THREE.MeshBasicNodeMaterial {
    const material = new THREE.MeshBasicNodeMaterial({ fog: false });
    material.colorNode = picture.mul(this.glow).mul(strength);
    return material;
  }

  polished(colour: THREE.ColorRepresentation): THREE.MeshBasicNodeMaterial {
    const tint = new THREE.Color(colour);
    const { x, y, z } = reflectVector;
    const window = smoothstep(0.15, 0.55, z).mul(smoothstep(0.95, 0.6, z));
    const strip = smoothstep(0.55, 0.8, x.add(y.mul(0.4)).abs()).mul(
      smoothstep(-0.35, 0.1, z),
    );
    const sky = float(0.16).add(smoothstep(-0.1, 0.9, z).mul(0.4));
    const shine = sky.add(window.mul(0.75)).add(strip.mul(0.7));
    const material = new THREE.MeshBasicNodeMaterial();
    material.colorNode = vec3(tint.r, tint.g, tint.b)
      .mul(shine)
      .add(vec3(1).mul(shine.sub(0.95).max(0)))
      .mul(this.glow);
    return material;
  }
}
