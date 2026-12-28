import * as THREE from "three/webgpu";
import {
  attribute,
  cross,
  float,
  floor,
  fract,
  hash,
  length,
  normalize,
  smoothstep,
  uniform,
  uv,
  varying,
  vec2,
  vec3,
  vec4,
} from "three/tsl";
import { keepMirrorMask } from "./mirror-mask.ts";

const capacity = 5200;
const span = 22;
const lifeRate = 5.2;
const heightFrom = 0.014;
const heightMore = 0.034;
const brightness = 1.15;
const leastRain = 0.12;

function splashGeometry(): THREE.BufferGeometry {
  const seeds = new Float32Array(capacity * 4 * 3);
  const corners = new Float32Array(capacity * 4 * 2);
  const index = new Uint32Array(capacity * 6);
  for (let i = 0; i < capacity; i++) {
    const seed = [Math.random(), Math.random(), Math.random()];
    [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ].forEach((corner, k) => {
      seeds.set(seed, (i * 4 + k) * 3);
      corners.set(corner, (i * 4 + k) * 2);
    });
    const at = i * 4;
    index.set([at, at + 1, at + 2, at, at + 2, at + 3], i * 6);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(seeds, 3));
  geometry.setAttribute("uv", new THREE.BufferAttribute(corners, 2));
  geometry.setIndex(new THREE.BufferAttribute(index, 1));
  return geometry;
}

export class RainSplashes {
  readonly mesh: THREE.Mesh;
  private readonly time = uniform(0);
  private readonly eye = uniform(new THREE.Vector3());
  private readonly origin = uniform(new THREE.Vector3());
  private readonly up = uniform(new THREE.Vector3(0, 0, 1));
  private readonly light = uniform(new THREE.Color());

  constructor() {
    const material = new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
    });
    keepMirrorMask(material, true);
    const seed = attribute<"vec3">("position", "vec3");
    const clock = this.time.mul(seed.z.mul(0.5).add(0.75)).mul(lifeRate);
    const life = clock.add(seed.z.mul(31));
    const turn = floor(life);
    const age = fract(life);
    const jump = vec2(
      hash(turn.mul(17).add(seed.x.mul(9973))),
      hash(turn.mul(29).add(seed.y.mul(7919))),
    );
    const local = fract(seed.xy.add(jump).sub(this.eye.xy.div(span)))
      .sub(0.5)
      .mul(span);
    const place = this.eye.xy.add(local);
    const offset = place.sub(this.origin.xy);
    const level = this.origin.z.sub(
      offset.dot(this.up.xy).div(this.up.z.max(0.5)),
    );
    const base = vec3(place, level.add(0.004));
    const toEye = this.eye.sub(base);
    const range = length(toEye);
    const side = normalize(cross(vec3(0, 0, 1), toEye));
    const size = hash(seed.x.mul(5381).add(turn))
      .mul(heightMore)
      .add(heightFrom);
    const open = age.mul(0.9).add(0.35);
    const corner = uv();
    material.positionNode = base
      .add(side.mul(corner.x.sub(0.5).mul(2.4).mul(size).mul(open)))
      .add(vec3(0, 0, corner.y.mul(size).mul(float(1).sub(age.mul(0.45)))));
    const across = corner.x.sub(0.5).mul(2);
    const crown = corner.y.mul(0.34).add(0.42);
    const sheet = smoothstep(0.42, 0, across.abs().sub(crown).abs()).mul(
      smoothstep(1, 0.1, corner.y),
    );
    const foot = smoothstep(1, 0.2, across.abs()).mul(
      smoothstep(0.42, 0, corner.y),
    );
    const strength = varying(
      smoothstep(0, 0.12, age)
        .mul(smoothstep(1, 0.4, age))
        .mul(smoothstep(span * 0.5, span * 0.3, range))
        .mul(smoothstep(0.5, 1.4, range)),
    );
    material.colorNode = vec4(this.light, 1);
    material.opacityNode = sheet
      .mul(0.32)
      .add(foot.mul(0.8))
      .min(1)
      .mul(strength)
      .mul(0.42);
    this.mesh = new THREE.Mesh(splashGeometry(), material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    this.mesh.visible = false;
  }

  update(
    rain: number,
    eye: THREE.Vector3,
    ground: THREE.Matrix4,
    time: number,
    light: THREE.Color,
  ): void {
    this.mesh.visible = rain > leastRain;
    if (!this.mesh.visible) return;
    this.mesh.geometry.setDrawRange(
      0,
      Math.round(capacity * Math.min(1, rain ** 1.3)) * 6,
    );
    this.time.value = time % 3600;
    this.eye.value.copy(eye);
    this.origin.value.setFromMatrixPosition(ground);
    this.up.value.setFromMatrixColumn(ground, 2);
    if (this.up.value.z < 0) this.up.value.negate();
    this.light.value.copy(light).multiplyScalar(brightness);
  }
}
