import type * as THREE from "three/webgpu";
import {
  float,
  mix,
  mx_noise_float,
  smoothstep,
  texture,
  vec2,
} from "three/tsl";
import type { Value } from "./finish-coat.ts";
import { paintedFinish } from "./pavement.ts";

const tyreGap = 1.5;

export function tyreMarks(
  map: THREE.Texture,
  along: Value,
  across: Value,
): Value {
  const drift = mx_noise_float(along.mul(0.021).add(3.1)).mul(2.6);
  const path = across.add(drift);
  const tread = texture(map, vec2(path.mul(0.21), along.mul(0.011)));
  const left = smoothstep(0.17, 0.05, path.sub(3.1).abs());
  const right = smoothstep(0.17, 0.05, path.sub(3.1 + tyreGap).abs());
  const lifted = smoothstep(
    -0.1,
    0.35,
    mx_noise_float(vec2(along.mul(0.06), 8.7)),
  );
  return smoothstep(0.16, 0.6, tread.b)
    .mul(0.4)
    .add(left.add(right).mul(lifted).mul(0.42))
    .min(0.62);
}

export function wornPaint(
  map: THREE.Texture,
  along: Value,
  across: Value,
  sand?: THREE.Node<"vec3">,
): {
  paint: (colour: THREE.Node<"vec3">) => THREE.Node<"vec3">;
  relief: Value;
} {
  const finish = paintedFinish(map);
  const marks = tyreMarks(map, along, across);
  const driven = smoothstep(3.2, 0, across).mul(0.16);
  const shade = float(1).sub(marks).sub(driven);
  const film = smoothstep(
    -0.25,
    0.55,
    mx_noise_float(vec2(along.mul(0.16), across.mul(0.34))),
  );
  const lost = finish.chips.mul(0.5).add(film.mul(0.2)).add(0.05);
  return {
    paint: (colour) => {
      const worn = mix(colour.mul(0.9), finish.paint(colour), 0.68).mul(shade);
      return sand ? mix(worn, sand, lost) : worn;
    },
    relief: finish.relief,
  };
}
