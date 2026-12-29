import type * as THREE from "three/webgpu";
import { float, fwidth, smoothstep, vec2 } from "three/tsl";
import { smearedTexture } from "./nearby-blur.ts";
import { groundNoise } from "./ground-noise.ts";

type Value = THREE.Node<"float">;

const narrow = { across: 3.1, along: 23 };
const broad = { across: 7.3, along: 61, lean: 0.0043 };
const middle = { g: 0.4943, a: 0.5087 };
const nearFootprint = 0.35;
const farFootprint = 1.7;

export function laidStreaks(lateral: Value, along: Value): Value {
  const fine = groundNoise(
    vec2(lateral.div(narrow.across), along.div(narrow.along)),
    smearedTexture,
  ).toVar();
  const wide = groundNoise(
    vec2(
      lateral.div(broad.across).add(along.mul(broad.lean)),
      along.div(broad.along),
    ),
    smearedTexture,
  ).toVar();
  const seen = smoothstep(
    float(farFootprint),
    float(nearFootprint),
    fwidth(along),
  );
  return fine.g
    .sub(middle.g)
    .mul(0.8)
    .add(fine.a.sub(middle.a).mul(0.7))
    .add(wide.g.sub(middle.g).mul(0.8))
    .add(wide.a.sub(middle.a).mul(0.7))
    .mul(seen);
}
