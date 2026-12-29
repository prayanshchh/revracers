import type * as THREE from "three/webgpu";
import {
  exp2,
  float,
  floor,
  fract,
  fwidth,
  hash,
  mix,
  smoothstep,
  step,
  texture,
  vec2,
  vec3,
} from "three/tsl";
import { smearedSlopes } from "./nearby-blur.ts";
import { groundNoise } from "./ground-noise.ts";

type Value = THREE.Node<"float">;
type Plane = THREE.Node<"vec2">;

const patch = { across: 2.3, along: 17 };
const width = { least: 2.4, octaves: 1.5 };
const length = { least: 14, octaves: 2 };
const slant = 0.012;
const faintest = 0.35;
const middle = { g: 0.4943, a: 0.5087 };
const nearFootprint = 0.35;
const farFootprint = 1.7;

function corners(at: Plane) {
  const grid = vec2(at.x.sub(at.y.mul(0.57735)), at.y.mul(1.1547));
  const cell = floor(grid).toVar();
  const local = fract(grid).toVar();
  const upper = step(1, local.x.add(local.y)).toVar();
  const lower = upper.oneMinus();
  const pair = mix(local, local.oneMinus(), upper);
  return {
    first: cell.add(upper),
    second: cell.add(vec2(lower, upper)),
    third: cell.add(vec2(upper, lower)),
    weights: vec3(pair.x.add(pair.y).oneMinus(), pair),
  };
}

export function laidStreaks(lateral: Value, along: Value): Value {
  const spot = vec2(lateral, along).toVar();
  const [dx, dy] = smearedSlopes(spot);
  const { first, second, third, weights } = corners(
    spot.div(vec2(patch.across, patch.along)),
  );
  const shares = weights.mul(weights).toVar();
  const patchAt = (cell: Plane): Value => {
    const seed = hash(cell.x.add(65536))
      .mul(1048576)
      .add(cell.y)
      .add(65536)
      .toVar();
    const dice = (salt: number) => hash(seed.add(salt));
    const wide = exp2(dice(977).mul(width.octaves)).mul(width.least);
    const long = exp2(dice(1409).mul(length.octaves)).mul(length.least);
    const size = vec2(wide, long).reciprocal().toVar();
    const lean = dice(2203)
      .sub(0.5)
      .mul(2 * slant)
      .toVar();
    const shaped = (at: Plane) =>
      vec2(at.x.add(at.y.mul(lean)), at.y).mul(size);
    const noise = groundNoise(
      shaped(spot).add(vec2(dice(0), dice(431))),
      (map, at) => texture(map, at).grad(shaped(dx), shaped(dy)),
    ).toVar();
    return noise.g
      .sub(middle.g)
      .mul(1.7)
      .add(noise.a.sub(middle.a).mul(1.5))
      .mul(mix(float(faintest), float(1), dice(3011)));
  };
  const seen = smoothstep(
    float(farFootprint),
    float(nearFootprint),
    fwidth(along),
  );
  return vec3(patchAt(first), patchAt(second), patchAt(third))
    .dot(shares)
    .div(shares.length())
    .mul(seen);
}
