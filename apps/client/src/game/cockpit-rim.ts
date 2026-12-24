import type * as THREE from "three/webgpu";
import {
  abs,
  float,
  mix,
  normalGeometry,
  positionGeometry,
  smoothstep,
  step,
  vec2,
  vec3,
} from "three/tsl";

type Value = THREE.Node<"float">;
type Colour = THREE.Node<"vec3">;

export interface Paint {
  albedo: Colour;
  roughness: Value;
  carbon: Value;
}

const seat = vec2(0, 0.28);
const padEnd = 0.36;
const padHalf = 0.2;
const rimEnd = 0.76;
const rimFoot = 0.55;
const rimTop = 0.7;
const pillarBack = 0.67;
const pillarFoot = 0.662;
const bareCarbon = vec3(0.021, 0.02, 0.02);
const bareRoughness = 0.44;

function insideRim(): Value {
  const p = positionGeometry;
  const n = normalGeometry;
  const inward = seat.sub(p.xz).normalize().dot(n.xz);
  const beside = step(padHalf, abs(p.x)).max(step(padEnd, p.z));
  const belowPillar = step(p.z, pillarBack).max(step(p.y, pillarFoot));
  return smoothstep(0.12, 0.2, inward)
    .mul(beside)
    .mul(belowPillar)
    .mul(step(0, p.z))
    .mul(step(p.z, rimEnd))
    .mul(step(rimFoot, p.y))
    .mul(step(p.y, rimTop));
}

export function bareRim(paint: Paint): Paint {
  const bare = insideRim();
  return {
    albedo: mix(paint.albedo, bareCarbon, bare),
    roughness: mix(paint.roughness, float(bareRoughness), bare),
    carbon: paint.carbon.max(bare),
  };
}
