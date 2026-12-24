import * as THREE from "three/webgpu";
import {
  clamp,
  cross,
  dFdx,
  dFdy,
  float,
  floor,
  Fn,
  fract,
  fwidth,
  If,
  mix,
  normalize,
  positionView,
  select,
  sin,
  smoothstep,
  step,
  texture,
  vec2,
  vec3,
  vec4,
} from "three/tsl";

export type Value = THREE.Node<"float">;
export type Pair = THREE.Node<"vec2">;
export type Colour = THREE.Node<"vec3">;

const mapSize = 128;
const grazing = 0.22;
const slideLimit = 3;
const lampWarm = [1, 0.63, 0.31] as const;
const lampCool = [0.7, 0.83, 1] as const;

function lattice(cells: number, rows: number, salt: number) {
  const at = (i: number, j: number) => {
    const x =
      Math.sin((i % cells) * 127.1 + (j % rows) * 311.7 + salt * 74.7) *
      43758.5453;
    return x - Math.floor(x);
  };
  const ease = (t: number) => t * t * (3 - 2 * t);
  return (u: number, v: number) => {
    const x = u * cells;
    const y = v * rows;
    const i = Math.floor(x);
    const j = Math.floor(y);
    const s = ease(x - i);
    const t = ease(y - j);
    const low = at(i, j) * (1 - s) + at(i + 1, j) * s;
    const high = at(i, j + 1) * (1 - s) + at(i + 1, j + 1) * s;
    return low * (1 - t) + high * t;
  };
}

function octaves(layers: [number, number, number][], salt: number) {
  const made = layers.map(
    ([cells, rows, weight], k) =>
      [lattice(cells, rows, salt + k * 3.7), weight] as const,
  );
  const total = made.reduce((sum, [, weight]) => sum + weight, 0);
  return (u: number, v: number) =>
    made.reduce((sum, [noise, weight]) => sum + noise(u, v) * weight, 0) /
    total;
}

let shared: THREE.DataTexture | null = null;

function weatherMap(): THREE.DataTexture {
  if (shared) return shared;
  const channels = [
    octaves(
      [
        [4, 4, 1],
        [9, 9, 0.6],
        [21, 21, 0.35],
      ],
      1,
    ),
    octaves(
      [
        [19, 2, 0.8],
        [43, 3, 1],
        [64, 7, 0.45],
      ],
      17,
    ),
    octaves(
      [
        [47, 47, 1],
        [64, 64, 0.8],
      ],
      31,
    ),
    octaves(
      [
        [6, 5, 1],
        [13, 11, 0.7],
        [29, 27, 0.4],
      ],
      53,
    ),
  ];
  const data = new Uint8Array(mapSize * mapSize * 4);
  for (let j = 0; j < mapSize; j++)
    for (let i = 0; i < mapSize; i++)
      channels.forEach((noise, k) => {
        const value = noise(i / mapSize, j / mapSize);
        data[(j * mapSize + i) * 4 + k] = Math.round(
          255 * Math.min(1, Math.max(0, (value - 0.5) * 1.5 + 0.5)),
        );
      });
  const map = new THREE.DataTexture(data, mapSize, mapSize, THREE.RGBAFormat);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.generateMipmaps = true;
  map.anisotropy = 4;
  map.needsUpdate = true;
  shared = map;
  return map;
}

export function weatherAt(at: Pair): THREE.Node<"vec4"> {
  return texture(weatherMap(), at);
}

export function rolls(key: Pair): THREE.Node<"vec4"> {
  return fract(
    sin(key.dot(vec2(127.1, 311.7))).mul(
      vec4(43758.5453, 24634.6345, 15731.743, 37199.521),
    ),
  );
}

export function onlyWhere<T extends readonly Value[]>(
  wanted: Value,
  inputs: readonly [...T],
  draw: (...held: T) => THREE.Node<"vec4">,
): THREE.Node<"vec4"> {
  return Fn(() => {
    const held = inputs.map((input) => input.toVar()) as unknown as T;
    const go = wanted.toVar();
    const shown = vec4(0).toVar();
    If(go.greaterThan(0.001), () => {
      shown.assign(draw(...held));
    });
    return shown;
  })().toVar();
}

export interface Pane {
  key: Pair;
  cloth: Pair;
  room: Pair;
  share: Value;
  warmth: Value;
}

export interface Lodger {
  light: Colour;
  fabric: Colour;
  covered: Value;
  on: Value;
  tilt: Pair;
}

export function lodger({ key, cloth, room, share, warmth }: Pane): Lodger {
  const who = rolls(key).toVar();
  const habit = rolls(key.add(vec2(7.3, 13.1))).toVar();
  const on = step(who.x, share);
  const power = who.y.mul(who.y).mul(1.15).add(0.1);
  const tone = mix(
    vec3(...lampCool),
    vec3(...lampWarm),
    clamp(warmth.add(who.z.sub(0.5).mul(0.8)), 0, 1),
  );
  const left = habit.x.mul(habit.x).mul(0.44).add(0.03);
  const right = habit.y.mul(habit.y).mul(0.44).add(0.03);
  const sway = sin(cloth.y.mul(4.1).add(habit.w.mul(21))).mul(0.008);
  const drape = smoothstep(left.add(0.012), left, cloth.x.add(sway)).max(
    smoothstep(right.add(0.012), right, cloth.x.oneMinus().sub(sway)),
  );
  const drop = habit.z.sub(0.45).max(0).mul(1.35);
  const blind = step(drop.oneMinus(), cloth.y).mul(step(0.45, habit.z));
  const sheer = step(habit.w, 0.2);
  const folds = sin(cloth.x.mul(34).add(who.w.mul(40)))
    .mul(0.13)
    .add(0.87);
  const covered = drape.max(blind).max(sheer);
  const lamp = room
    .sub(vec2(who.w.mul(0.6).add(0.2), 0.42))
    .mul(vec2(1.7, 2.1))
    .length();
  const pool = lamp.mul(lamp).mul(3).add(0.32).reciprocal();
  const wall = smoothstep(-0.05, 0.42, room.y)
    .mul(0.3)
    .add(0.14)
    .add(smoothstep(0.86, 1, room.y).mul(0.22));
  const inside = wall.add(pool.mul(0.34));
  const through = folds.mul(pool.mul(0.11).add(0.2));
  return {
    light: tone
      .mul(on)
      .mul(power)
      .mul(mix(inside, through, covered)),
    fabric: mix(vec3(0.34, 0.31, 0.26), vec3(0.2, 0.215, 0.23), who.w).mul(
      folds,
    ),
    covered,
    on,
    tilt: habit.xy.sub(0.5),
  };
}

export function quietFloor(level: Value, seed: Value, share: number): Value {
  return step(share, rolls(vec2(level.mul(1.31), seed.mul(61.7))).x);
}

export function calmed(light: Colour, knee: number): Colour {
  const peak = light.r.max(light.g).max(light.b);
  return light.div(peak.mul(knee).add(1));
}

export interface Relief {
  slide: Pair;
  along: Colour;
  up: Colour;
}

export function depthBehind(u: Value, h: Value): Relief {
  const acrossX = dFdx(positionView);
  const acrossY = dFdy(positionView);
  const du = vec2(dFdx(u), dFdy(u));
  const dh = vec2(dFdx(h), dFdy(h));
  const turn = du.x.mul(dh.y).sub(du.y.mul(dh.x));
  const safe = select(turn.abs().lessThan(1e-9), float(1), turn);
  const along = acrossX.mul(dh.y).sub(acrossY.mul(dh.x)).div(safe).toVar();
  const up = acrossY.mul(du.x).sub(acrossX.mul(du.y)).div(safe).toVar();
  const view = normalize(positionView);
  const facing = view.dot(normalize(cross(along, up))).abs();
  return {
    slide: vec2(view.dot(along), view.dot(up))
      .div(facing.max(grazing))
      .clamp(-slideLimit, slideLimit),
    along,
    up,
  };
}

export interface Panelled {
  tone: Value;
  joint: Value;
  drip: Value;
}

export function panelled(
  at: Pair,
  wide: number,
  tall: number,
  upright: Value = float(1),
): Panelled {
  const spot = at.div(vec2(wide, tall)).toVar();
  const soft = fwidth(at.x).max(fwidth(at.y));
  const near = smoothstep(0.4, 0.08, soft);
  const own = rolls(floor(spot).add(vec2(3.7, 11.9)));
  const gap = fract(spot).sub(0.5).abs().sub(0.5).abs().mul(vec2(wide, tall));
  const joint = smoothstep(
    soft.add(0.016),
    soft.mul(0.4),
    gap.x.min(gap.y),
  ).mul(near);
  const soil = weatherAt(at.mul(vec2(0.107, 0.027)));
  const below = fract(spot.y).oneMinus().mul(tall);
  const drip = smoothstep(0.42, 0.8, soil.g)
    .mul(smoothstep(0.38, 0.95, own.y).mul(1.35))
    .mul(below.mul(own.z.mul(1.6).add(0.45)).negate().exp().mul(0.8).add(0.12))
    .mul(near)
    .mul(upright);
  return {
    tone: own.x
      .sub(0.5)
      .mul(0.18)
      .add(1)
      .mul(joint.mul(0.55).oneMinus())
      .mul(drip.mul(0.38).oneMinus())
      .mul(soil.r.mul(0.3).add(0.85)),
    joint,
    drip,
  };
}
