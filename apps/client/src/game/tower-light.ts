import { float, floor, mix, smoothstep, vec3 } from "three/tsl";
import type { Value } from "./finish-coat.ts";
import type { Builder } from "./training-layout.ts";

interface LitTower {
  axis: [x: number, z: number];
  foot: number;
  top: number;
  slot: [set: number, item: 0 | 1];
}

const sideStep = 4;

function sideOf(normal: number[], inward: [number, number]): number {
  const [x = 0, y = 0, z = 0] = normal;
  if (y > 0.5) return 0;
  if (y < -0.5) return 2;
  const size = Math.hypot(...inward) || 1;
  const facing = (x * inward[0] + z * inward[1]) / size;
  if (facing > 0.4) return 2;
  return facing < -0.4 ? 0 : 1;
}

export function litFromWithin(
  mesh: Builder,
  first: number,
  { axis, foot, top, slot: [set, item] }: LitTower,
): void {
  const codes = mesh.uvs[set];
  if (!codes) return;
  for (let v = first; v < mesh.count; v++) {
    const at = (list: number[], k: number) => list[v * 3 + k] ?? 0;
    const lift = (at(mesh.position, 1) - foot) / (top - foot);
    const side = sideOf(
      [at(mesh.normal, 0), at(mesh.normal, 1), at(mesh.normal, 2)],
      [axis[0] - at(mesh.position, 0), axis[1] - at(mesh.position, 2)],
    );
    codes[v * 2 + item] = side * sideStep + 1 + lift;
  }
}

export function towerGlow(code: Value) {
  const side = floor(code.div(sideStep));
  const lift = code.sub(side.mul(sideStep)).sub(1);
  const lamp = smoothstep(-0.02, 0.16, lift).mul(
    mix(float(1), float(0.3), smoothstep(0.35, 1.05, lift)),
  );
  const hue = mix(
    vec3(1, 0.74, 0.42),
    vec3(0.93, 0.13, 0.9),
    smoothstep(0.08, 0.34, lift),
  );
  return hue.mul(lamp).mul(side.mul(0.42).add(0.16));
}
