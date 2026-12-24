import * as THREE from "three/webgpu";
import {
  float,
  mix,
  mx_noise_float,
  positionLocal,
  sin,
  smoothstep,
  time,
  uv,
  vec2,
  vec3,
} from "three/tsl";
import { geometryOf } from "./street-shell.ts";
import { cityGlow } from "./street-city.ts";
import { keepMirrorMask } from "./mirror-mask.ts";

const nozzles = 83;
const span = 204;
const steps = 20;
const gravity = 9.81;

function spray() {
  const material = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    forceSinglePass: true,
  });
  keepMirrorMask(material, true);
  const travel = uv().y;
  const phase = positionLocal.z.mul(0.082);
  const wave = sin(phase.sub(time.mul(1.42)));
  const pulse = sin(time.mul(0.74).add(phase.mul(0.18)));
  const plume = wave.mul(0.48).add(0.52).mul(pulse.mul(0.36).add(0.64));
  const speed = plume.mul(17).add(14);
  const flight = travel.mul(speed).mul(2 / gravity);
  const rise = flight.mul(speed.sub(flight.mul(gravity / 2)));
  const lean = sin(phase.add(time.mul(0.64))).mul(flight);
  const width = travel.mul(2.2).add(0.16);
  material.positionNode = positionLocal.add(
    vec3(lean.mul(-1.8), rise, lean.mul(1.4).add(uv().x.mul(width))),
  );
  const noise = mx_noise_float(
    vec2(uv().x.mul(3), travel.mul(24).sub(time.mul(7))),
  );
  const edge = uv().x.add(noise.mul(0.23)).abs();
  const mist = smoothstep(1, 0.05, edge).mul(noise.mul(0.54).add(0.78));
  const core = smoothstep(0.34, 0, edge).mul(smoothstep(0.65, 0.16, travel));
  const colour = mix(
    vec3(0.55, 0.76, 1),
    vec3(1, 0.8, 0.52),
    wave.mul(0.5).add(0.5),
  );
  material.colorNode = colour.mul(cityGlow.mul(1.44).add(0.44));
  material.opacityNode = mist
    .mul(float(0.4).sub(travel.mul(0.32)))
    .add(core.mul(0.52));
  return material;
}

export function fountains(spot: {
  x: number;
  y: number;
  z: number;
}): THREE.Mesh {
  const positions: number[] = [];
  const uvs: number[] = [];
  const index: number[] = [];
  for (let i = 0; i < nozzles; i++) {
    const t = i / (nozzles - 1) - 0.5;
    const x = 14 * Math.cos(t * 3 * Math.PI);
    for (let k = 0; k <= steps; k++) {
      const base = positions.length / 3;
      for (const side of [-1, 1]) {
        positions.push(x, -1.8, t * span);
        uvs.push(side, k / steps);
      }
      if (k < steps)
        index.push(base, base + 1, base + 2, base + 2, base + 1, base + 3);
    }
  }
  const geometry = geometryOf(
    { position: [positions, 3], uv: [uvs, 2] },
    index,
  );
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 24, 0), 128);
  const mesh = new THREE.Mesh(geometry, spray());
  mesh.position.set(spot.x, spot.y, spot.z);
  mesh.name = "lake fountains";
  return mesh;
}
