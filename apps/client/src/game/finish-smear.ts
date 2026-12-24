import {
  floor,
  float,
  fract,
  fwidth,
  mix,
  mx_noise_float,
  sin,
  smoothstep,
  step,
  vec2,
} from "three/tsl";
import type { Value } from "./finish-coat.ts";
import { smearCell } from "./wall-hits.ts";

export function tyreSmear(mark: Value, height: Value, spread = 1): Value {
  const seed = floor(mark.div(smearCell));
  const ahead = mark.sub(seed.mul(smearCell)).sub(smearCell / 2);
  const trait = (salt: number) =>
    fract(sin(seed.mul(12.9898).add(salt * 78.233)).mul(43758.5453));
  const line = (late: Value, lift: Value, long: Value) => {
    const t = ahead.sub(late).div(long);
    const bow = mx_noise_float(vec2(ahead.mul(0.5), seed.mul(3.7))).mul(0.025);
    const middle = trait(2)
      .mul(0.24)
      .add(0.38)
      .add(lift)
      .add(ahead.mul(trait(3).sub(0.45).mul(0.05)))
      .add(bow);
    const wide = mix(0.115, 0.024, t.clamp(0, 1))
      .mul(trait(4).mul(0.5).add(0.75))
      .mul(spread);
    return smoothstep(wide, wide.mul(0.35), height.sub(middle).abs())
      .mul(smoothstep(-0.05, 0.03, t))
      .mul(t.clamp(0, 1).oneMinus().pow(1.5));
  };
  const long = trait(1).mul(3).add(2);
  const first = line(float(0), float(0), long);
  const second = line(
    trait(5).mul(0.9).add(0.5),
    trait(6).sub(0.5).mul(0.16),
    long.mul(0.6),
  ).mul(step(0.45, trait(7)).mul(0.6));
  const drag = mx_noise_float(
    vec2(ahead.mul(1.3).add(seed), height.mul(75)),
  ).mul(smoothstep(0.02, 0.005, fwidth(height)));
  return first
    .max(second)
    .mul(drag.mul(0.75).add(0.85))
    .mul(trait(8).mul(0.24).add(0.62))
    .mul(step(0.5, seed))
    .clamp(0, 0.86);
}
