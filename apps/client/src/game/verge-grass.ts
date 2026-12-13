import * as THREE from "three/webgpu";
import {
  cameraViewMatrix,
  vec4,
  positionGeometry,
  vec3,
  mix,
  smoothstep,
} from "three/tsl";
import rows from "../../../../content/tracks/hill-country/textures/baked/grass.json";
import { turfTint } from "./scenery-look.ts";
import { SkyLitMaterial } from "./sky-ambient.ts";

function planted(u: number, v: number): boolean {
  const lateral = u * 120 - 60;
  const bin = Math.floor((Math.abs(lateral) - 7.5) * 2);
  if (bin < 0 || bin >= 24) return false;
  const row = (Math.round(v * rows.length * 0.5) * 2) % rows.length;
  const mask = rows[row + (lateral > 0 ? 0 : 1)] ?? 0;
  return (mask & (1 << bin)) !== 0;
}

function noise(key: number) {
  const v = Math.imul(key ^ (key >>> 16), 0x45d9f3b);
  return (Math.imul(v ^ (v >>> 16), 0x45d9f3b) >>> 0) / 4294967296;
}

function tuft() {
  const geom = new THREE.BufferGeometry();
  const vertices: number[] = [];
  for (let i = 0; i < 9; i++) {
    const angle = i * 2.4;
    const dx = Math.cos(angle),
      dz = Math.sin(angle);
    const reach = noise(i + 1) * 0.102;
    const x = dx * reach,
      z = dz * reach;
    vertices.push(
      x - dz * 0.011,
      -0.024,
      z + dx * 0.011,
      x + dz * 0.011,
      -0.024,
      z - dx * 0.011,
      x * 1.35 + dx * 0.014,
      0.046 + noise(i + 21) * 0.069,
      z * 1.35 + dz * 0.014,
    );
  }
  geom.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
  geom.computeVertexNormals();
  geom.computeBoundingSphere();
  return geom;
}

function roots(ground: THREE.BufferGeometry) {
  const p = ground.getAttribute("position");
  const at = ground.getAttribute("uv1");
  const index = ground.index;
  const points: number[] = [];
  if (!index) return points;
  for (let i = 0; i < index.count; i += 3) {
    const a = index.getX(i),
      b = index.getX(i + 1),
      c = index.getX(i + 2);
    const area =
      Math.abs(
        (p.getX(b) - p.getX(a)) * (p.getZ(c) - p.getZ(a)) -
          (p.getX(c) - p.getX(a)) * (p.getZ(b) - p.getZ(a)),
      ) * 0.5;
    const count = Math.min(12, Math.floor(area * 1.95 + noise(i)));
    for (let n = 0; n < count; n++) {
      const key = i * 31 + n * 2;
      const t = Math.sqrt(noise(key + 1));
      const r = noise(key + 2) * t;
      const sample = (x: number, y: number, z: number) =>
        (1 - t) * x + (t - r) * y + r * z;
      if (
        !planted(
          sample(at.getX(a), at.getX(b), at.getX(c)),
          sample(at.getY(a), at.getY(b), at.getY(c)),
        )
      )
        continue;
      points.push(
        sample(p.getX(a), p.getX(b), p.getX(c)),
        sample(p.getY(a), p.getY(b), p.getY(c)),
        sample(p.getZ(a), p.getZ(b), p.getZ(c)),
      );
    }
  }
  return points;
}

export function plantVerges(scene: THREE.Object3D) {
  const verge = scene.getObjectByName("verges");
  if (!(verge instanceof THREE.Mesh)) return;
  const points = roots(verge.geometry as THREE.BufferGeometry);
  if (!points.length) return;
  const leaf = new SkyLitMaterial({ side: THREE.DoubleSide, roughness: 1 });
  const tip = smoothstep(-0.01, 0.085, positionGeometry.y);
  leaf.normalNode = cameraViewMatrix.mul(vec4(0, 0, 1, 0)).xyz;
  leaf.colorNode = mix(
    vec3(0.085, 0.068, 0.026),
    vec3(0.395, 0.327, 0.131),
    tip,
  ).mul(turfTint);
  const grass = new THREE.InstancedMesh(tuft(), leaf, points.length / 3);
  const frame = new THREE.Matrix4();
  const scale = new THREE.Vector3();
  for (let i = 0; i < grass.count; i++) {
    const width = 0.63 + noise(i + 11) * 0.79;
    scale.set(width, 0.32 + noise(i + 27) * 0.66, width);
    frame.makeRotationY(noise(i + 23) * Math.PI * 2).scale(scale);
    frame.setPosition(
      points[i * 3] ?? 0,
      points[i * 3 + 1] ?? 0,
      points[i * 3 + 2] ?? 0,
    );
    grass.setMatrixAt(i, frame);
  }
  grass.receiveShadow = true;
  grass.name = "verge_grass";
  verge.add(grass);
}
