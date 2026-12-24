import * as THREE from "three/webgpu";
import {
  floor,
  fract,
  fwidth,
  mix,
  normalLocal,
  positionLocal,
  round,
  sin,
  smoothstep,
  step,
  texture,
  uv,
  vec2,
  vec3,
} from "three/tsl";
import { type Colour, dampness, type Value } from "./finish-coat.ts";
import type { Builder } from "./training-layout.ts";

const span = 256;
const hung = 128;
const inset = 0.5;
const grades = 64;
const tall = 100;
const tallest = 45;
const thinnest = 0.012;
const mapSize = 512;
const mapAcross = 9;
const mapDown = 4.5;

function chance(value: number): number {
  const x = Math.sin(value) * 43758.5453;
  return x - Math.floor(x);
}

function extent(position: number[], first: number, count: number) {
  let low = Infinity;
  let high = -Infinity;
  let place = 0;
  for (let i = first; i < count; i++) {
    const [x = 0, y = 0, z = 0] = position.slice(3 * i, 3 * i + 3);
    low = Math.min(low, y);
    high = Math.max(high, y);
    place += x * 12.9898 + y * 4.1414 + z * 78.233;
  }
  return { low, high, place: place / (count - first) };
}

export function markPiece(
  mesh: Builder,
  first: number,
  grounded = false,
): void {
  const marks = mesh.uvs[0];
  if (!marks || mesh.count === first) return;
  const { low, high, place } = extent(mesh.position, first, mesh.count);
  if (high - low < thinnest) return;
  const roll = chance(Math.round(place * 20) / 20);
  const start =
    Math.floor(roll * grades) * span + (grounded ? 0 : hung) + inset;
  const height = Math.min(tallest, high - low) / tall;
  for (let i = first; i < mesh.count; i++) {
    marks[2 * i] = Math.round(marks[2 * i] ?? 0) + height;
    marks[2 * i + 1] = start + (mesh.position[3 * i + 1] ?? 0) - low;
  }
}

export interface Wall {
  seed: Value;
  rise: Value;
  below: Value;
  along: Value;
  grounded: Value;
  upright: Value;
  flat: Value;
}

export function alongWall(): Value {
  const across = vec2(normalLocal.z.negate(), normalLocal.x);
  return positionLocal.xz.dot(across.div(across.length().max(0.01)));
}

export function wallPiece(): Wall {
  const kind = uv().x;
  const mark = uv().y;
  const known = step(0.25, mark);
  const index = floor(mark.div(span));
  const local = mark.sub(index.mul(span));
  const lifted = step(hung, local);
  const rise = local.sub(lifted.mul(hung)).sub(inset).max(0);
  const height = kind.sub(round(kind)).mul(tall);
  return {
    seed: mix(0.5, index.add(0.5).div(grades), known),
    rise,
    below: mix(40, height.sub(rise).max(0), known),
    along: alongWall(),
    grounded: known.mul(lifted.oneMinus()),
    upright: smoothstep(0.75, 0.4, normalLocal.y.abs()).mul(known),
    flat: smoothstep(0.55, 0.85, normalLocal.y).mul(known),
  };
}

export function chanceOf(value: Value, salt: number): Value {
  return fract(sin(value.mul(12.9898).add(salt)).mul(4375.85));
}

export interface Climate {
  run: [number, number, number];
  dust: [number, number, number];
  damp: [number, number, number];
  runs: number;
  foot: number;
  settled: number;
  growth: number;
}

export const desert: Climate = {
  run: [0.36, 0.26, 0.165],
  dust: [0.6, 0.475, 0.315],
  damp: [0.4, 0.3, 0.2],
  runs: 0.5,
  foot: 0.6,
  settled: 0.5,
  growth: 0,
};

export const parkland: Climate = {
  run: [0.09, 0.092, 0.08],
  dust: [0.2, 0.18, 0.14],
  damp: [0.075, 0.095, 0.045],
  runs: 0.66,
  foot: 0.75,
  settled: 0.35,
  growth: 0.6,
};

export const limestone: Climate = {
  run: [0.26, 0.22, 0.17],
  dust: [0.58, 0.51, 0.4],
  damp: [0.24, 0.21, 0.16],
  runs: 0.5,
  foot: 0.55,
  settled: 0.45,
  growth: 0,
};

export function wallStains(wall: Wall) {
  const map = stainMap();
  const drawn = texture(
    map,
    vec2(
      wall.along.div(mapAcross).add(wall.seed.mul(7.3)),
      wall.below.div(mapDown).min(0.985),
    ),
  );
  const broad = texture(
    map,
    vec2(
      wall.along.div(17).add(wall.seed.mul(3.7)),
      wall.rise.div(11).add(wall.seed.mul(5.1)),
    ),
  );
  return {
    run: drawn.r.mul(wall.upright),
    blotch: broad.g.sub(0.5),
    fine: drawn.b.sub(0.5),
    fringe: broad.b,
  };
}

export type Stains = ReturnType<typeof wallStains>;

export function agedWall(
  clean: Colour,
  wall: Wall,
  { run, blotch, fine, fringe }: Stains,
  climate: Climate,
): Colour {
  const tone = wall.seed
    .sub(0.5)
    .mul(0.11)
    .add(blotch.mul(0.2))
    .add(fine.mul(0.1))
    .add(1);
  const streaked = mix(
    clean.mul(tone),
    clean.mul(vec3(...climate.run)).mul(1.35),
    run.mul(climate.runs),
  );
  const foot = smoothstep(fringe.mul(0.95).add(0.12), 0.02, wall.rise)
    .mul(wall.grounded)
    .mul(wall.upright)
    .mul(climate.foot);
  const settled = wall.flat
    .mul(fringe.mul(0.8).add(0.35))
    .min(1)
    .mul(climate.settled);
  const dusty = mix(streaked, vec3(...climate.dust), foot.max(settled));
  if (climate.growth === 0) return dusty;
  const green = smoothstep(fringe.mul(2.6).add(0.2), 0, wall.rise)
    .mul(wall.grounded)
    .mul(wall.upright)
    .max(run.mul(smoothstep(0.02, 0.22, blotch)))
    .mul(climate.growth);
  return mix(dusty, vec3(...climate.damp), green);
}

export function dampWall(dry: Colour, rough: Value, porous: Value) {
  const exposure = normalLocal.y.mul(0.5).add(0.56).clamp(0, 1);
  const wet = dampness.mul(exposure);
  return {
    colour: dry.mul(wet.mul(porous.mul(0.24).add(0.1)).oneMinus()),
    rough: mix(rough, rough.min(porous.mul(0.2).add(0.16)), wet),
  };
}

export function seam(cell: Value, half: Value): Value {
  const pixel = fwidth(cell).mul(0.75).add(1e-4);
  const reach = pixel.add(half);
  const gap = fract(cell.add(0.5)).sub(0.5).abs();
  return smoothstep(reach, pixel.mul(0.2), gap).mul(half.div(reach).min(1));
}

function wrapped(size: number, value: number): number {
  return ((value % size) + size) % size;
}

function lattice(cells: number, salt: number) {
  const values = Array.from({ length: cells * cells }, (_, i) =>
    chance(i * 17.17 + salt),
  );
  return (u: number, v: number) => {
    const x = u * cells;
    const y = v * cells;
    const i = Math.floor(x);
    const j = Math.floor(y);
    const fx = x - i;
    const fy = y - j;
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    const at = (a: number, b: number) =>
      values[wrapped(cells, b) * cells + wrapped(cells, a)] ?? 0;
    const top = at(i, j) * (1 - sx) + at(i + 1, j) * sx;
    const low = at(i, j + 1) * (1 - sx) + at(i + 1, j + 1) * sx;
    return top * (1 - sy) + low * sy;
  };
}

function runs(): Float32Array {
  const field = new Float32Array(mapSize * mapSize);
  for (let k = 0; k < 150; k++) {
    const roll = (salt: number) => chance(k * 7.31 + salt);
    const centre = roll(1.3) * mapSize;
    const wide = roll(2.1) ** 3;
    const half = 1 + wide * 11;
    const length = (0.08 + 0.85 * roll(3.7) ** 2) * mapSize;
    const strength = (0.25 + 0.75 * roll(5.9)) * (1 - wide * 0.55);
    const sway = roll(8.3) * 6;
    for (let y = 0; y < length; y++) {
      const t = y / length;
      const shift = Math.sin(y * 0.021 + sway) * 1.3 * t;
      const reach = half * (1 - 0.45 * t);
      const depth = strength * (1 - t) ** 0.8;
      for (let d = -Math.ceil(reach); d <= Math.ceil(reach); d++) {
        const x = wrapped(mapSize, Math.round(centre + shift) + d);
        const edge = Math.max(0, 1 - (Math.abs(d) / reach) ** 2);
        const at = y * mapSize + x;
        field[at] = 1 - (1 - (field[at] ?? 0)) * (1 - depth * edge * 0.8);
      }
    }
  }
  return field;
}

let shared: THREE.DataTexture | null = null;

export function stainMap(): THREE.DataTexture {
  if (shared) return shared;
  const drawn = runs();
  const [coarse, middle, small, streaky, speck] = [
    lattice(4, 3.1),
    lattice(9, 7.7),
    lattice(21, 1.9),
    lattice(64, 5.3),
    lattice(128, 9.1),
  ];
  const pixels = new Uint8Array(mapSize * mapSize * 4);
  for (let y = 0; y < mapSize; y++)
    for (let x = 0; x < mapSize; x++) {
      const u = x / mapSize;
      const v = y / mapSize;
      const cloud =
        coarse(u, v) * 0.5 + middle(u, v) * 0.32 + small(u, v) * 0.18;
      const grain = speck(u, v);
      const at = 4 * (y * mapSize + x);
      const run = (drawn[y * mapSize + x] ?? 0) * (0.72 + 0.56 * streaky(u, v));
      pixels[at] = 255 * Math.min(1, run);
      pixels[at + 1] =
        255 * Math.min(1, Math.max(0, (cloud - 0.5) * 1.9 + 0.5));
      pixels[at + 2] =
        255 * (streaky(u, v / 4) * 0.45 + middle(v, u) * 0.3 + grain * 0.25);
      pixels[at + 3] = 255;
    }
  const map = new THREE.DataTexture(pixels, mapSize, mapSize);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.anisotropy = 8;
  map.needsUpdate = true;
  shared = map;
  return map;
}
