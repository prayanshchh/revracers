import type * as THREE from "three/webgpu";
import {
  float,
  floor,
  fract,
  mix,
  mx_cell_noise_float,
  mx_noise_float,
  smoothstep,
  texture,
  uv,
  vec2,
  vec3,
} from "three/tsl";

const uvMetres = 2;
const poured = vec3(0.375, 0.352, 0.305);
const textureMean = 0.436;
const slabLong = 4.57;
const slabWide = 2.95;
const slabFrom = 20.35;
const jointHalf = 0.012;
const jointFade = 0.02;
const boxCentre = 22;
const wheelTrack = 0.82;
const wheelBlur = 0.34;

export function pitConcrete(map: THREE.Texture) {
  const at = uv().mul(uvMetres);
  const across = at.x.sub(slabFrom).div(slabWide);
  const along = at.y.div(slabLong);
  const slab = mx_cell_noise_float(vec2(floor(across), floor(along)));
  const grain = texture(map, at.div(3.1)).rgb.dot(vec3(1 / 3));
  const cloud = mx_noise_float(at.mul(vec2(0.42, 0.21)));
  const smear = mx_noise_float(at.mul(vec2(2.6, 0.09)));
  const edge = (cell: THREE.Node<"float">, size: number) =>
    fract(cell).sub(0.5).abs().oneMinus().sub(0.5).mul(size);
  const joint = smoothstep(
    jointHalf,
    jointHalf + jointFade,
    edge(across, slabWide).min(edge(along, slabLong)),
  );
  const wheel = at.x.sub(boxCentre).abs().sub(wheelTrack).abs();
  const rubber = smoothstep(0, wheelBlur, wheel)
    .oneMinus()
    .mul(smoothstep(-0.25, 0.55, smear))
    .mul(0.4);
  const tone = mix(float(0.93), float(1.05), slab)
    .add(cloud.mul(0.09))
    .add(smear.mul(0.05))
    .mul(grain.div(textureMean).sub(1).mul(0.38).add(1));
  return {
    colour: poured
      .mul(tone)
      .mul(mix(float(0.42), float(1), joint))
      .mul(rubber.oneMinus()),
    roughness: mix(float(0.88), float(0.7), rubber),
    relief: joint.mul(0.006),
  };
}
