import {
  float,
  floor,
  fract,
  fwidth,
  mix,
  smoothstep,
  vec2,
  vec3,
} from "three/tsl";
import { type Colour, type Pair, rolls, weatherAt } from "./facade-life.ts";

export interface GarageWall {
  face: (metres: Pair) => Colour;
  ink: [number, number, number];
  metal: number;
  glow: number;
}

const slabWide = 1.55;
const slabTall = 0.5;
const jointHalf = 0.006;
const travertine = vec3(0.8, 0.71, 0.585);
const honey = vec3(0.735, 0.615, 0.465);
const scuff = vec3(0.34, 0.31, 0.27);
const sand = vec3(0.6, 0.5, 0.37);

function slabs(metres: Pair): Colour {
  const soft = fwidth(metres.x).max(fwidth(metres.y));
  const near = smoothstep(0.3, 0.05, soft);
  const course = floor(metres.y.div(slabTall));
  const bond = fract(course.mul(0.5)).add(rolls(vec2(course, 5.3)).x.mul(0.16));
  const spot = vec2(metres.x.div(slabWide).add(bond), metres.y.div(slabTall));
  const own = rolls(floor(spot).add(vec2(8.1, 2.7)));
  const edge = fract(spot)
    .sub(0.5)
    .abs()
    .sub(0.5)
    .abs()
    .mul(vec2(slabWide, slabTall));
  const joint = smoothstep(
    soft.mul(0.75).add(jointHalf),
    soft.mul(0.25).add(jointHalf * 0.5),
    edge.x.min(edge.y),
  ).mul(near);
  const vein = weatherAt(
    vec2(metres.x.mul(0.055), metres.y.mul(0.62)).add(own.zw),
  );
  const soil = weatherAt(metres.mul(vec2(0.083, 0.037)));
  const foot = metres.y.mul(-2.1).exp().mul(soil.a.mul(0.7).add(0.3));
  const face = mix(travertine, honey, own.y.mul(0.75))
    .mul(own.x.mul(0.17).add(0.91))
    .mul(vein.r.sub(0.5).mul(0.3).mul(near).add(1))
    .mul(soil.r.mul(0.2).add(0.9));
  const dusty = mix(face, sand, smoothstep(0.5, 0.85, soil.g).mul(0.35));
  return mix(dusty, scuff, foot.mul(0.55).clamp(0, 0.55)).mul(
    float(1).sub(joint.mul(0.72)),
  );
}

export const stoneWall: GarageWall = {
  face: slabs,
  ink: [0.035, 0.036, 0.04],
  metal: 0,
  glow: 0.16,
};
