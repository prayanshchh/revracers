import * as THREE from "three/webgpu";
import {
  float,
  fwidth,
  max,
  mix,
  mx_noise_float,
  positionWorld,
  smoothstep,
  uv,
  vec2,
  vec3,
} from "three/tsl";
import type { OasisSite } from "./oasis-site.ts";
import {
  Builder,
  closedRows,
  type Part,
  place,
  roadEdge,
  type Station,
  up,
} from "./training-layout.ts";

const dustLift = 0.0055;
const dustReach = 1.45;
const marbleReach = 3.15;
const sandTone = vec3(0.5, 0.41, 0.28);
const marbleTone = vec3(0.03, 0.03, 0.028);

function corner(station: Station): number {
  return Math.min(1, Math.max(0, (station.rubber - 0.45) / 0.55));
}

export function roadDust(site: OasisSite): Part {
  const mesh = new Builder(2);
  const rows = closedRows(site.list, site.track.length);
  for (const sign of [1, -1]) {
    const first = mesh.count;
    for (const station of rows) {
      const reach = dustReach + (marbleReach - dustReach) * corner(station);
      const inward = sign > 0 ? [reach, -0.05] : [-0.05, reach];
      for (const depth of inward)
        mesh.vertex(
          place(station, sign * (roadEdge(station, sign) - depth), dustLift),
          up,
          [
            [depth, station.s],
            [corner(station), reach],
          ],
        );
    }
    mesh.grid(rows.length, 2, first);
  }
  return mesh.part("road dust", "track oasis road dust");
}

export function roadDustMaterial(): THREE.MeshStandardNodeMaterial {
  const material = new THREE.MeshStandardNodeMaterial({
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 2,
  });
  const depth = uv().x;
  const s = uv().y;
  const bend = uv(1).x;
  const world = positionWorld.xy;
  const drift = mx_noise_float(world.mul(vec2(0.35, 0.35)))
    .mul(0.5)
    .add(0.5);
  const puffs = mx_noise_float(world.mul(2.1)).mul(0.5).add(0.5);
  const sand = smoothstep(dustReach * 0.9, 0, depth)
    .mul(drift.mul(0.7).add(0.3))
    .mul(smoothstep(0.25, 0.75, puffs.add(drift.mul(0.3))))
    .mul(0.38);
  const clumps = mx_noise_float(world.mul(0.9).add(vec2(s.mul(0.001), 7.1)))
    .mul(0.5)
    .add(0.5);
  const grit = mx_noise_float(world.mul(39)).mul(0.5).add(0.5);
  const blur = fwidth(world.x.mul(39)).max(1e-4);
  const specks = mix(
    smoothstep(float(0.62).sub(blur), float(0.62).add(blur), grit),
    float(0.3),
    smoothstep(0.2, 0.8, blur),
  );
  const marbles = smoothstep(0.25, 0.9, depth)
    .mul(smoothstep(marbleReach, 1.5, depth))
    .mul(bend)
    .mul(smoothstep(0.3, 0.7, clumps))
    .mul(specks.mul(0.64).add(0.045));
  const overspray = smoothstep(0.041, 0, depth.sub(0.25).abs())
    .mul(specks)
    .mul(0.48);
  const alpha = max(sand, marbles).max(overspray);
  material.colorNode = mix(
    mix(
      sandTone.mul(puffs.mul(0.2).add(0.9)),
      marbleTone,
      marbles.div(alpha.max(1e-3)),
    ),
    vec3(0.78, 0.77, 0.71),
    overspray.div(alpha.max(1e-3)),
  );
  material.opacityNode = alpha;
  material.roughnessNode = mix(float(0.95), float(0.7), marbles);
  return material;
}
