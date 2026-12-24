import * as THREE from "three/webgpu";
import {
  attribute,
  float,
  instancedBufferAttribute,
  mix,
  vec3,
} from "three/tsl";
import { fillLight } from "./crowd-near.ts";
import type { PropSpot } from "./crowd-placing.ts";
import { type Scatter, scatterOf } from "./scatter-culler.ts";
import { SkyLitMaterial } from "./sky-ambient.ts";

const patchSize = 80;
const chairSeat = 0.42;
const chairColours: [string, number][] = [
  ["#1a2a5c", 5],
  ["#16161a", 5],
  ["#2f6a3a", 2],
  ["#a3242a", 3],
  ["#4c5560", 3],
  ["#1f6fa8", 2],
];
const umbrellaRibs = 8;
const umbrellaHeight = 1.95;
const umbrellaRadius = [0.55, 0.85] as const;
const umbrellaDome = 0.36;
const umbrellaTilt = 0.32;
const umbrellaColours: [string, number][] = [
  ["#16161a", 32],
  ["#f0efea", 14],
  ["#c42a2e", 12],
  ["#1d3f8a", 7],
  ["#4fb8d8", 4],
  ["#ee6a1f", 5],
  ["#e05a8a", 4],
  ["#7a3fa0", 2],
  ["#1c6e4a", 3],
  ["#f2c12e", 3],
  ["#6a6d72", 5],
];

function pickWeighted(roll: number, colours: [string, number][]): THREE.Color {
  const total = colours.reduce((sum, [, weight]) => sum + weight, 0);
  let left = roll * total;
  for (const [colour, weight] of colours) {
    left -= weight;
    if (left <= 0) return new THREE.Color(colour);
  }
  return new THREE.Color(colours[0]?.[0] ?? "#ffffff");
}

const roll = (seed: number, salt: number): number => {
  const value = Math.sin(seed * 913.7 + salt * 78.233) * 43758.5453;
  return value - Math.floor(value);
};

function umbrellaGeometry(): THREE.BufferGeometry {
  const position: number[] = [];
  const shade: number[] = [];
  const segments = umbrellaRibs * 2;
  const corner = (k: number, ring: number): number[] => {
    const angle = (k / segments) * Math.PI * 2;
    const slack = k % 2 === 0 ? 0 : 0.035 * ring;
    const reach = ring * (1 - slack * 2);
    return [
      Math.cos(angle) * reach,
      umbrellaDome * (1 - ring ** 2) + slack,
      Math.sin(angle) * reach,
    ];
  };
  const rings = [0, 0.55, 1];
  for (let k = 0; k < segments; k++)
    for (const [i, ring] of rings.slice(1).entries()) {
      const inner = rings[i] ?? 0;
      const [a, b] = [corner(k, ring), corner(k + 1, ring)];
      const [c, d] = [corner(k, inner), corner(k + 1, inner)];
      position.push(...c, ...b, ...a);
      if (inner > 0) position.push(...c, ...d, ...b);
    }
  while (shade.length < position.length / 3) shade.push(1);
  const pole = 0.018;
  const low = -umbrellaHeight * 0.55;
  for (const [x, z] of [
    [pole, 0],
    [0, pole],
  ] as const)
    position.push(
      -x,
      low,
      -z,
      x,
      low,
      z,
      x,
      umbrellaDome,
      z,
      -x,
      low,
      -z,
      x,
      umbrellaDome,
      z,
      -x,
      umbrellaDome,
      -z,
    );
  while (shade.length < position.length / 3) shade.push(0);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.BufferAttribute(new Float32Array(position), 3),
  );
  geometry.setAttribute(
    "canopy",
    new THREE.BufferAttribute(new Float32Array(shade), 1),
  );
  geometry.computeVertexNormals();
  return geometry;
}

function clothMaterial(tint: THREE.InstancedBufferAttribute, solid: boolean) {
  const result = new SkyLitMaterial({
    side: THREE.DoubleSide,
    roughness: 0.8,
    metalness: 0,
  });
  const canopy = solid ? float(1) : attribute<"float">("canopy", "float");
  const fabric = vec3(
    instancedBufferAttribute(tint) as ReturnType<typeof vec3>,
  );
  const colour = mix(vec3(0.05, 0.05, 0.05), fabric, canopy);
  result.colorNode = colour;
  result.emissiveNode = colour.mul(fillLight());
  return result;
}

function chairGeometry(): THREE.BufferGeometry {
  const quads: number[][][] = [
    [
      [-0.25, chairSeat, -0.22],
      [0.25, chairSeat, -0.22],
      [0.25, chairSeat - 0.06, 0.2],
      [-0.25, chairSeat - 0.06, 0.2],
    ],
    [
      [-0.25, chairSeat - 0.06, 0.2],
      [0.25, chairSeat - 0.06, 0.2],
      [0.27, chairSeat + 0.5, 0.32],
      [-0.27, chairSeat + 0.5, 0.32],
    ],
  ];
  for (const side of [-1, 1])
    quads.push([
      [-0.24, 0, side * 0.2],
      [0.24, 0, side * 0.2],
      [0.24, chairSeat, -side * 0.2],
      [-0.24, chairSeat, -side * 0.2],
    ]);
  const position = quads.flatMap(([a = [], b = [], c = [], d = []]) => [
    ...a,
    ...b,
    ...c,
    ...a,
    ...c,
    ...d,
  ]);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.BufferAttribute(new Float32Array(position), 3),
  );
  geometry.computeVertexNormals();
  return geometry;
}

function scattered(
  geometry: THREE.BufferGeometry,
  spots: PropSpot[],
  palette: [string, number][],
  solid: boolean,
  settle: (spot: PropSpot, matrix: THREE.Matrix4) => void,
): Scatter | null {
  if (spots.length === 0) return null;
  const tint = new THREE.InstancedBufferAttribute(
    new Float32Array(spots.length * 3),
    3,
  );
  const mesh = new THREE.InstancedMesh(
    geometry,
    clothMaterial(tint, solid),
    spots.length,
  );
  const matrix = new THREE.Matrix4();
  spots.forEach((spot, i) => {
    settle(spot, matrix);
    mesh.setMatrixAt(i, matrix);
    pickWeighted(roll(spot.seed, 23), palette).toArray(tint.array, i * 3);
  });
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  return scatterOf(mesh, patchSize, [tint]);
}

const turn = new THREE.Quaternion();
const tilt = new THREE.Euler();
const size = new THREE.Vector3();
const at = new THREE.Vector3();

export function campChairs(spots: PropSpot[]): Scatter | null {
  return scattered(
    chairGeometry(),
    spots,
    chairColours,
    true,
    ({ x, y, z, heading }, matrix) => {
      turn.setFromEuler(tilt.set(0, heading + Math.PI, 0));
      matrix.compose(at.set(x, y, z), turn, size.setScalar(1));
    },
  );
}

export function sunUmbrellas(spots: PropSpot[]): Scatter | null {
  return scattered(
    umbrellaGeometry(),
    spots,
    umbrellaColours,
    false,
    ({ x, y, z, seed }, matrix) => {
      const [least, most] = umbrellaRadius;
      turn.setFromEuler(
        tilt.set(
          (roll(seed, 13) - 0.5) * umbrellaTilt,
          roll(seed, 14) * Math.PI * 2,
          (roll(seed, 15) - 0.5) * umbrellaTilt,
        ),
      );
      size.setScalar(least + (most - least) * roll(seed, 12));
      at.set(x, y + umbrellaHeight * (0.95 + 0.1 * roll(seed, 16)), z);
      matrix.compose(at, turn, size);
    },
  );
}
