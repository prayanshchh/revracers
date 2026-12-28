import * as THREE from "three/webgpu";
import {
  cameraPosition,
  float,
  fract,
  mix,
  modelWorldMatrixInverse,
  mx_noise_float,
  normalize,
  positionLocal,
  sin,
  smoothstep,
  time,
  uv as geometryUv,
  vec2,
  vec3,
  vec4,
} from "three/tsl";
import { fountainReflection, nozzleDistance } from "./street-fountains.ts";
import { type Ground, pavementHeight } from "./street-roads.ts";
import { geometryOf } from "./street-shell.ts";

type Scalar = THREE.Node<"float">;
type Vector = THREE.Node<"vec3">;

const deep = vec3(0.0035, 0.0075, 0.0105);
const nightSky = vec3(0.011, 0.009, 0.019);
const daySky = vec3(0.26, 0.3, 0.345);
const dayDeep = vec3(0.014, 0.032, 0.036);
const frontX = -1176;
const railHeight = 0.95;
const railHalf = 0.22;
const railSink = 0.7;
const railedPonds = 2;

function hotels(point: THREE.Node<"vec2">, toward: Vector): Vector {
  const away = toward.x.negate();
  const distance = point.x.sub(frontX).max(1).div(away.max(0.02));
  const z = point.y.add(toward.z.mul(distance));
  const height = toward.y.mul(distance);
  const warm = smoothstep(-336, -372, z);
  const top = mix(float(150), float(104), warm);
  const face = smoothstep(top.add(34), top.sub(26), height);
  const bay = sin(z.mul(0.62)).mul(0.5).add(0.5);
  const floors = sin(height.mul(0.75)).mul(0.25).add(0.75);
  const windows = bay.mul(floors);
  const crown = smoothstep(30, 0, height.sub(top.sub(5)).abs());
  const arcade = smoothstep(27, 1, height).mul(
    sin(z.mul(0.7)).mul(0.24).add(0.72),
  );
  const golden = vec3(1, 0.56, 0.2).mul(
    windows.mul(0.09).add(crown.mul(0.2)).add(arcade.mul(0.62)).add(0.035),
  );
  const cool = vec3(0.1, 0.24, 0.95).mul(
    windows.mul(0.17).add(crown.mul(0.26)).add(0.03),
  );
  return mix(cool, golden, warm)
    .mul(face)
    .mul(smoothstep(0.02, 0.1, away));
}

function ripples(at: THREE.Node<"vec2">, range: Scalar) {
  const wave = (scale: number, speed: number, shift: number) =>
    mx_noise_float(vec3(at.mul(scale).add(shift), time.mul(speed)));
  const swell = vec2(wave(0.16, 0.34, 3.7), wave(0.16, 0.34, 61.3));
  const chop = vec2(wave(0.75, 0.95, 17.1), wave(0.75, 0.95, 83.9)).mul(
    smoothstep(190, 25, range),
  );
  const fine = wave(2.9, 1.9, 7.7).mul(smoothstep(60, 8, range));
  return swell.mul(0.042).add(chop.mul(0.05)).add(fine.mul(0.022));
}

export function lakeMaterial(glow: Scalar): THREE.MeshBasicNodeMaterial {
  const material = new THREE.MeshBasicNodeMaterial({
    polygonOffset: true,
    polygonOffsetFactor: 2,
    polygonOffsetUnits: 8,
  });
  const point = positionLocal;
  const eye = modelWorldMatrixInverse.mul(vec4(cameraPosition, 1)).xyz;
  const gaze = point.sub(eye).toVar();
  const range = gaze.length().toVar();
  const near = nozzleDistance(point.xz);
  const boil = smoothstep(13, 1, near).toVar();
  const tilt = ripples(point.xz, range).mul(boil.mul(2.4).add(1)).toVar();
  const up = normalize(vec3(tilt.x, 1, tilt.y));
  const bounced = normalize(gaze).reflect(up).toVar();
  const toward = normalize(
    vec3(bounced.x, bounced.y.abs().max(0.012), bounced.z),
  ).toVar();
  const facing = up.dot(normalize(gaze).negate()).clamp(0, 1).oneMinus();
  const fresnel = facing.pow(5).mul(0.98).add(0.02);
  const night = glow.clamp(0, 1);
  const city = nightSky
    .mul(toward.y.oneMinus().mul(0.8).add(0.5))
    .add(hotels(point.xz, toward))
    .add(fountainReflection(point.xz, toward).mul(0.52));
  const day = daySky.add(fountainReflection(point.xz, toward).mul(0.22));
  const churn = mx_noise_float(vec3(point.xz.mul(0.9), time.mul(1.7)))
    .mul(0.5)
    .add(0.5);
  const foam = boil
    .mul(boil)
    .mul(smoothstep(0.25, 0.85, churn.add(boil.mul(0.35))));
  const lampGlow = smoothstep(26, 0, near).pow(3).mul(night);
  material.colorNode = mix(dayDeep, deep, night)
    .add(vec3(0.05, 0.1, 0.1).mul(lampGlow))
    .mul(fresnel.oneMinus())
    .add(mix(day, city, night).mul(fresnel.add(0.05)))
    .add(
      vec3(0.95, 0.95, 0.9)
        .mul(foam)
        .mul(mix(float(0.36), float(0.3), night)),
    );
  return material;
}

interface RailPoint {
  x: number;
  y: number;
  z: number;
  nx: number;
  nz: number;
}

function railLine(ring: number[], ground: Ground): RailPoint[] {
  const count = ring.length / 2;
  const at = (i: number): [number, number] => {
    const k = ((i % count) + count) % count;
    return [ring[k * 2] ?? 0, ring[k * 2 + 1] ?? 0];
  };
  return Array.from({ length: count + 1 }, (_, i) => {
    const [x, z] = at(i);
    const [ax, az] = at(i - 1);
    const [bx, bz] = at(i + 1);
    const long = Math.hypot(bx - ax, bz - az) || 1;
    return {
      x,
      y: pavementHeight(ground, x, z, 0),
      z,
      nx: (bz - az) / long,
      nz: -(bx - ax) / long,
    };
  });
}

export function lakeRail(
  ponds: number[][],
  ground: Ground,
  glow: Scalar,
): THREE.Mesh {
  const position: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  const profile = [
    [-railHalf, -railSink],
    [-railHalf, railHeight],
    [railHalf, railHeight],
    [railHalf, -railSink],
  ] as const;
  for (const ring of ponds.slice(0, railedPonds)) {
    let run = 0;
    let last: RailPoint | null = null;
    for (const point of railLine(ring, ground)) {
      if (last) run += Math.hypot(point.x - last.x, point.z - last.z);
      const base = position.length / 3;
      for (const [out, high] of profile) {
        position.push(
          point.x + point.nx * out,
          point.y + high,
          point.z + point.nz * out,
        );
        uv.push(run, high);
      }
      if (last)
        for (let k = 0; k < 3; k++) {
          const a = base - 4 + k;
          index.push(a, a + 1, a + 4, a + 4, a + 1, a + 5);
        }
      last = point;
    }
  }
  const geometry = geometryOf({ position: [position, 3], uv: [uv, 2] }, index);
  geometry.computeVertexNormals();
  const material = new THREE.MeshStandardNodeMaterial({
    side: THREE.DoubleSide,
    roughness: 0.82,
  });
  const plane = geometryUv();
  const grain = mx_noise_float(vec2(plane.x.mul(1.3), plane.y.mul(2.1)));
  const baluster = smoothstep(0.5, 0.3, fract(plane.x.mul(2.6)).sub(0.5).abs());
  const open = smoothstep(0.12, 0.2, plane.y).mul(
    smoothstep(0.76, 0.68, plane.y),
  );
  const stone = vec3(0.46, 0.4, 0.32)
    .mul(grain.mul(0.16).add(0.92))
    .mul(mix(float(1), baluster.mul(0.8).add(0.14), open));
  material.colorNode = stone;
  material.emissiveNode = stone
    .mul(vec3(1, 0.72, 0.42))
    .mul(glow.clamp(0, 1))
    .mul(0.16);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = "lake balustrade";
  mesh.receiveShadow = true;
  return mesh;
}
