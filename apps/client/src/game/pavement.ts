import type * as THREE from "three/webgpu";
import {
  Fn,
  If,
  dFdx,
  dFdy,
  float,
  floor,
  fract,
  hash,
  mx_noise_float,
  step,
  mix,
  smoothstep,
  texture,
  positionWorld,
  uv,
  vec2,
  vec3,
  vec4,
} from "three/tsl";

type Plane = THREE.Node<"vec2">;

const faintest = 1 / 256;

function offset(cell: Plane) {
  const seed = hash(cell.x.add(65536)).mul(1048576).add(cell.y).add(65536);
  return vec2(hash(seed), hash(seed.add(431))).toVar();
}

export function pavementSamples(at: Plane) {
  const grid = vec2(at.x.sub(at.y.mul(0.57735)), at.y.mul(1.1547)).mul(1.45);
  const cell = floor(grid);
  const local = fract(grid);
  const upper = step(1, local.x.add(local.y));
  const lower = upper.oneMinus();
  const pair = mix(local, local.oneMinus(), upper);
  const barycentric = vec3(pair.x.add(pair.y).oneMinus(), pair);
  const blend = barycentric.mul(barycentric);
  const heard = blend.mul(step(blend.dot(vec3(1)).mul(faintest), blend));
  const weights = heard.div(heard.dot(vec3(1)));
  const places = [
    offset(cell.add(upper)),
    offset(cell.add(vec2(lower, upper))),
    offset(cell.add(vec2(upper, lower))),
  ].map((shift) => at.add(shift));
  const across = dFdx(at);
  const along = dFdy(at);
  return (map: THREE.Texture): THREE.Node<"vec4"> =>
    Fn(() => {
      const share = weights.toVar();
      const parts = [share.x, share.y, share.z];
      const held = places.map((place) => place.toVar());
      const dx = across.toVar();
      const dy = along.toVar();
      const sum = vec4(0).toVar();
      held.forEach((place, i) => {
        const weight = parts[i] ?? float(0);
        If(weight.greaterThan(0), () => {
          sum.addAssign(texture(map, place).grad(dx, dy).mul(weight));
        });
      });
      return sum;
    })();
}

export function roadWear(map: THREE.Texture) {
  const line = uv(1);
  const metres = uv().mul(2);
  const skin = pavementSamples(metres.mul(0.32))(map);
  const drift = mx_noise_float(metres.mul(vec2(0.132, 0.033)).add(3.57));
  const wide = vec2(
    metres.x.add(drift.mul(0.43)).mul(0.205),
    metres.y.mul(0.041),
  );
  const tread = pavementSamples(wide)(map);
  const braking = smoothstep(0.24, 0.93, line.y);
  const edge = smoothstep(2.15, 4.95, line.x.abs());
  const marbles = smoothstep(0.19, 0.78, skin.b).mul(edge.mul(0.64).add(0.055));
  const track = line.x.add(drift.mul(0.44)).abs().sub(0.86).abs();
  const polish = smoothstep(0.61, 0.065, track).mul(braking);
  const marks = tread.b.mul(0.13).add(tread.g.sub(0.5).mul(0.19));
  const dark = marks
    .mul(polish.mul(0.93).add(0.28))
    .add(marbles.mul(0.46))
    .add(polish.mul(0.092));
  const chips = skin.r.sub(0.5);
  const tone = chips
    .mul(0.34)
    .add(drift.mul(0.055))
    .add(1)
    .mul(dark.oneMinus().max(0.42));
  return {
    tone,
    relief: chips.mul(0.026).add(marbles.mul(0.048)),
    roughness: chips.mul(0.17).add(1).sub(polish.mul(0.19)),
  };
}

export function paintedFinish(map: THREE.Texture) {
  const plane = positionWorld.xy;
  const stone = texture(map, plane.div(4));
  const rubbed = texture(
    map,
    vec2(plane.x.add(plane.y.mul(0.56)).mul(0.14), plane.y.mul(0.057)),
  );
  const chips = smoothstep(0.27, 0.078, stone.g);
  const flecks = smoothstep(0.15, 0.57, stone.b);
  const stain = rubbed.b.mul(0.81).add(flecks.mul(0.68)).min(0.83);
  const grain = stone.r.sub(0.5).mul(0.74).add(stone.g.sub(0.5).mul(0.44));
  const pigment = rubbed.g.sub(0.5).mul(0.39).add(1);
  const tone = pigment.add(grain).mul(stain.oneMinus());
  return {
    tone,
    chips,
    relief: stone.r.mul(0.089).add(flecks.mul(0.14)).sub(chips.mul(0.09)),
    paint: (colour: THREE.Node<"vec3">) =>
      mix(colour, vec3(0.22, 0.208, 0.19), chips.mul(0.73)).mul(tone),
  };
}

export function floodSheen(map: THREE.Texture) {
  const metres = uv().mul(2);
  const light = pavementSamples(metres.mul(vec2(0.136, 0.042)))(map);
  const breakup = light.g
    .sub(0.5)
    .mul(0.53)
    .add(light.r.sub(0.5).mul(0.29))
    .add(1);
  const band = smoothstep(7.8, 2.2, metres.x.abs());
  return breakup.mul(mix(float(0.55), float(1), band));
}
