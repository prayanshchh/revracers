import * as THREE from "three/webgpu";
import { positionView, uv, vec4 } from "three/tsl";

const coats: [string, [number, number, number], number][] = [
  ["track vehicle white", [0.74, 0.75, 0.75], 0],
  ["track vehicle silver", [0.36, 0.375, 0.39], 0.45],
  ["track vehicle black", [0.022, 0.023, 0.026], 0.1],
  ["track vehicle blue", [0.035, 0.085, 0.21], 0.2],
];

export function vehicleSources(): Record<string, THREE.MeshStandardMaterial> {
  return Object.fromEntries(
    coats.map(([name, colour, metalness]) => [
      name,
      new THREE.MeshStandardMaterial({
        name,
        color: new THREE.Color(...colour),
        roughness: 0.3,
        metalness,
      }),
    ]),
  );
}

export function vehicleShade(): THREE.MeshBasicNodeMaterial {
  const material = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  material.name = "vehicle shade";
  material.fog = false;
  const edge = uv().abs().smoothstep(1, 0.5);
  const near = positionView.z.negate().smoothstep(420, 160);
  material.colorNode = vec4(0, 0, 0, edge.x.mul(edge.y).mul(near).mul(0.8));
  return material;
}
