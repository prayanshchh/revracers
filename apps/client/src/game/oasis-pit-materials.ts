import * as THREE from "three/webgpu";
import {
  abs,
  cameraPosition,
  float,
  fract,
  mix,
  normalWorld,
  positionLocal,
  positionWorld,
  sin,
  smoothstep,
  step,
  uv,
  vec3,
} from "three/tsl";
import type { AreaMaterials } from "./oasis-site.ts";
import { SkyLitMaterial } from "./sky-ambient.ts";
import { cityGlow } from "./street-city.ts";

const look = {
  grain: 0.07,
  paver: 7.07,
  floor: 0,
  stain: 0.09,
  glassTint: vec3(0.2, 0.34, 0.44),
  roomWarm: vec3(1, 0.7, 0.42),
  roomCool: vec3(0.62, 0.74, 0.86),
  towerNight: vec3(0.78, 0.16, 0.95),
  membraneNight: vec3(1, 0.9, 0.74),
  membraneDay: 0.08,
};

function kindIs(value: number) {
  const kind = uv().x;
  return step(value - 0.5, kind).mul(step(kind, value + 0.5));
}

function hashed(scale: number) {
  const p = positionLocal.mul(scale);
  return fract(
    sin(p.x.mul(12.9898).add(p.y.mul(78.233)).add(p.z.mul(37.719))).mul(
      43758.5453,
    ),
  );
}

function paint() {
  const material = new SkyLitMaterial();
  const colour = vec3(uv(1).x, uv(1).y, uv(2).x);
  const glow = uv(2).y;
  const stone = kindIs(1);
  const glass = kindIs(2);
  const metal = kindIs(3);
  const tower = kindIs(4);
  const grain = hashed(9).sub(0.5).mul(look.grain);
  const band = sin(positionLocal.y.mul(0.9).add(positionLocal.x.mul(0.13)))
    .mul(0.5)
    .add(0.5);
  const stain = smoothstep(0.6, 0, positionLocal.y.sub(look.floor).mul(0.35))
    .mul(look.stain)
    .add(band.mul(0.025));
  const stoneColour = colour.mul(float(1).add(grain).sub(stain));
  const ray = cameraPosition.sub(positionWorld).normalize();
  const edge = float(1)
    .sub(abs(normalWorld.dot(ray)))
    .pow(3);
  const lit = step(0.5, glow);
  const reflect = look.glassTint.mul(edge.mul(0.55).add(0.06));
  const pavers = kindIs(5);
  const q = vec3(
    positionLocal.x.add(positionLocal.z).mul(look.paver),
    0,
    positionLocal.z.sub(positionLocal.x).mul(look.paver),
  );
  const row = q.z.floor();
  const shifted = q.x.add(row.mul(0.5)).mul(0.5);
  const brick = fract(
    sin(row.mul(91.7).add(shifted.floor().mul(17.3))).mul(4375.5),
  );
  const joint = smoothstep(0.06, 0, fract(q.z).min(fract(shifted).mul(2)));
  const paved = colour
    .mul(brick.sub(0.5).mul(0.12).add(1))
    .mul(float(1).sub(joint.mul(0.28)));
  const base = mix(mix(colour, stoneColour, stone), paved, pavers);
  material.colorNode = mix(base, colour.add(reflect.mul(0.4)), glass);
  material.roughnessNode = mix(float(0.82), float(0.08), glass).sub(
    metal.mul(0.4),
  );
  material.metalnessNode = metal.mul(0.55);
  const room = mix(look.roomCool, look.roomWarm, step(0.15, colour.x));
  material.emissiveNode = colour
    .mul(glow)
    .mul(float(1).sub(glass).sub(tower))
    .add(room.mul(glow).mul(glass).mul(lit.mul(0.7).add(0.15)))
    .add(look.towerNight.mul(glow).mul(tower))
    .mul(cityGlow)
    .add(reflect.mul(glass).mul(0.25));
  return material;
}

function membrane() {
  const material = new SkyLitMaterial({ side: THREE.DoubleSide });
  const colour = vec3(uv(1).x, uv(1).y, uv(2).x);
  const glow = uv(2).y;
  const seam = smoothstep(
    0.035,
    0,
    abs(fract(uv().y.mul(6)).sub(0.5)).sub(0.46),
  );
  material.colorNode = colour.mul(float(1).sub(seam.mul(0.06)));
  material.roughnessNode = float(0.9);
  const under = step(normalWorld.y, 0);
  material.emissiveNode = look.membraneNight
    .mul(glow)
    .mul(under.mul(0.6).add(0.4))
    .mul(cityGlow)
    .add(colour.mul(look.membraneDay).mul(float(1).sub(cityGlow)));
  return material;
}

export function oasisPitMaterials(): AreaMaterials {
  return {
    special: {
      "track oasis pit paint": paint(),
      "track oasis pit membrane": membrane(),
    },
  };
}
