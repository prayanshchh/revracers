import { Frame, type Point } from "./desert-frame.ts";
import { Builder } from "./training-layout.ts";

const sandstone = { colour: [0.49, 0.394, 0.308], glow: 0.017 };
const steel = { colour: [0.32, 0.36, 0.43], glow: 0.024 };
const ocean = { colour: [0.095, 0.19, 0.253], glow: 0.046 };
const gold = { colour: [1, 0.6, 0.26], glow: 1.45 };
const ice = { colour: [0.56, 0.79, 1], glow: 1.3 };

function block(frame: Frame, seed: number, height: number, width: number) {
  const finish = seed % 3 === 0 ? sandstone : steel;
  const light = seed % 4 === 0 ? ice : gold;
  const depth = width * 0.78;
  frame.bar(0, height / 2 - 0.5, 0, width, height + 1, depth, finish);
  frame.bar(0, height + 1, 0, width * 0.57, 2.4, depth * 0.7, steel);
  if (height < 28) return;
  frame.bar(
    0,
    height * 0.5,
    -depth / 2,
    width * 0.83,
    height * 0.96,
    1.6,
    ocean,
  );
  frame.bar(0, height - 1, 0, width + 0.5, 1.65, depth + 2, light);
  if (seed % 3 === 1) {
    frame.bar(
      width * 0.31,
      height * 0.55,
      0,
      width * 0.27,
      height * 1.1,
      depth + 2.1,
      ocean,
    );
    frame.bar(
      width * 0.4,
      height * 0.55,
      -depth / 2 - 1,
      1.5,
      height * 1.1,
      1.4,
      light,
    );
  }
  if (seed % 7 === 0) {
    frame.bar(0, height + 7, 0, 1.6, 14, 1.6, steel);
    frame.bar(0, height + 14, 0, 1.7, 1.7, 1.7, gold);
  }
}

function hotel(frame: Frame) {
  frame.bar(0, 6, 0, 174, 14, 49, sandstone);
  for (const side of [-1, 1]) {
    const edge = (v: number): Point => [
      side * (7 + 76 * Math.sin(v * 1.48)),
      12 + 119 * (1 - Math.cos(v * 1.48)),
      -18,
    ];
    for (let k = 0; k < 21; k++) {
      const a = edge(k / 21);
      const b = edge((k + 1) / 21);
      const x = side * (87 + 5 * Math.sin(k * 0.15));
      const h = b[1] - a[1];
      frame.bar(
        (a[0] + x) * 0.5,
        a[1] + h * 0.5,
        0,
        Math.abs(x - a[0]),
        h + 0.2,
        35,
        ocean,
      );
      frame.beam(a, b, 2.2, gold);
    }
  }
}

function district(
  mesh: Builder,
  x: number,
  z: number,
  angle: number,
  count: number,
  seed: number,
) {
  const dx = Math.cos(angle);
  const dz = Math.sin(angle);
  const row = new Frame(mesh, [x, 0, z], dx, dz);
  const roll = (k: number) => 0.5 + 0.5 * Math.sin((k + seed) * 472.78);
  for (let i = 0; i < count; i++) {
    const offset = (i - (count - 1) / 2) * 64;
    const tower = new Frame(
      mesh,
      row.at(offset, 0, roll(i + 14) * 106),
      dx,
      dz,
    );
    const height = 21 + roll(i) ** 2 * 76;
    block(tower, seed + i, height, 24 + roll(i + 31) * 15);
    const low = new Frame(
      mesh,
      row.at(offset + 23, 0, -120 - roll(i + 39) * 136),
      dx,
      dz,
    );
    block(low, i + 2, 8 + roll(i + 18) * 16, 37 + roll(i + 6) * 24);
  }
}

export function desertHorizon() {
  const mesh = new Builder(3);
  district(mesh, 2450, 1300, -1.13, 21, 42);
  district(mesh, 1370, 2400, -0.52, 18, 76);
  district(mesh, 47, 2680, -0.05, 16, 21);
  district(mesh, -1030, 2190, 0.38, 9, 58);
  hotel(new Frame(mesh, [1970, 0, 1960], 0.8, -0.6));
  const plaza = new Frame(mesh, [928, 0, 2710], 0.95, -0.31);
  for (const side of [-1, 1]) {
    for (const x of [48, 143]) {
      const profile = new Frame(
        mesh,
        plaza.at(x * side, 0, x === 48 ? 0 : -72),
        0.95,
        -0.31,
      );
      block(profile, x, x === 48 ? 175 : 125, 52);
    }
  }
  return mesh.part("Dune Bay skyline", "track dune skyline");
}
