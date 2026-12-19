import * as THREE from "three/webgpu";
import {
  exp,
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
  type Station,
  up,
} from "./training-layout.ts";

type Node = THREE.Node<"float">;
type Node3 = THREE.Node<"vec3">;

const dustLift = 0.0055;
const dustReach = 1.1;
const marbleReach = 2.6;
const sandTone = vec3(0.5, 0.41, 0.28);
const marbleTone = vec3(0.03, 0.03, 0.028);
const lineWidth = 1.1;
const lineDarkening = 0.4;
const tarTone = vec3(0.045, 0.045, 0.043);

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
          place(station, sign * (station.half - depth), dustLift),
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
    .mul(0.62);
  const clumps = mx_noise_float(world.mul(0.9).add(vec2(s.mul(0.001), 7.1)))
    .mul(0.5)
    .add(0.5);
  const grit = mx_noise_float(world.mul(23)).mul(0.5).add(0.5);
  const blur = fwidth(world.x.mul(23)).max(1e-4);
  const specks = mix(
    smoothstep(float(0.62).sub(blur), float(0.62).add(blur), grit),
    float(0.3),
    smoothstep(0.2, 0.8, blur),
  );
  const marbles = smoothstep(0.25, 0.9, depth)
    .mul(smoothstep(marbleReach, 1.5, depth))
    .mul(bend)
    .mul(smoothstep(0.3, 0.7, clumps))
    .mul(specks.mul(0.55).add(0.2));
  const alpha = max(sand, marbles);
  material.colorNode = mix(
    sandTone.mul(puffs.mul(0.2).add(0.9)),
    marbleTone,
    marbles.div(alpha.max(1e-3)),
  );
  material.opacityNode = alpha;
  material.roughnessNode = mix(float(0.95), float(0.7), marbles);
  return material;
}

function crack(field: Node, level: number, metres: number): Node {
  const world = positionWorld.xy;
  const pixel = fwidth(world.x).add(fwidth(world.y)).max(1e-5);
  const change = fwidth(field).max(1e-6);
  const band = change.div(pixel).mul(metres);
  return field
    .sub(level)
    .abs()
    .sub(band)
    .div(change)
    .negate()
    .add(0.5)
    .clamp(0, 1);
}

function tarSnakes(): Node {
  const world = positionWorld.xy;
  const warp = vec2(
    mx_noise_float(world.mul(0.6).add(1.3)),
    mx_noise_float(world.mul(0.6).add(8.9)),
  ).mul(0.9);
  const wander = mx_noise_float(world.add(warp).mul(0.11));
  const patchy = smoothstep(
    0.1,
    0.45,
    mx_noise_float(world.mul(0.045).add(3.3)),
  );
  return crack(wander, 0, 0.03).mul(patchy).mul(0.75);
}

function patchSeams(): { tone: Node; seam: Node } {
  const world = positionWorld.xy;
  const field = mx_noise_float(world.mul(vec2(0.021, 0.009)).add(11.7));
  const patch = smoothstep(0.33, 0.35, field);
  return {
    tone: float(1).sub(patch.mul(0.07)),
    seam: crack(field, 0.34, 0.04).mul(0.6),
  };
}

export function roadAge(colour: Node3): Node3 {
  const { tone, seam } = patchSeams();
  const tar = max(tarSnakes(), seam);
  return mix(colour.mul(tone), tarTone, tar);
}

export function racingLine(): Node {
  const line = uv(1);
  const band = exp(line.x.div(lineWidth).pow(2).negate()).mul(line.y);
  const scuffs = mx_noise_float(positionWorld.xy.mul(vec2(0.9, 0.9)))
    .mul(0.25)
    .add(0.75);
  return float(1).sub(band.mul(scuffs).mul(lineDarkening));
}
