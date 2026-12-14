import type { Marquee } from "./street-marquee.ts";
import {
  basalt,
  brass,
  facade,
  type Frame,
  honey,
  Ornaments,
  pearl,
  type Tint,
} from "./street-ornaments.ts";
import type { Sign } from "./street-screens.ts";

const pink: Tint = [2.8, 0.02, 0.27];
const blue: Tint = [0.028, 0.32, 2.35];
const red: Tint = [2.26, 0.053, 0.026];
const teal: Tint = [0.026, 1.74, 1.61];
const purple: Tint = [0.59, 0.074, 2.25];

const pylons: [
  name: number,
  x: number,
  z: number,
  base: number,
  facing: number,
  width: number,
  height: number,
  seed: number,
  tint: Tint,
][] = [
  [0, -626, -1753, 0, 1.94, 22, 25, 0.32, honey],
  [4, -783, -1620, 0.8, 0.7, 20, 27, 0.12, red],
  [21, -771, -1513, 2.4, 1.93, 23, 31, 0.46, honey],
  [6, -851, -1263, 4.4, 2.26, 16, 22, 0.58, purple],
  [3, -884, -1112, 5.6, 2.6, 18, 25, 0.13, teal],
  [12, -983, -800, 7.1, 0.92, 25, 31, 0.77, red],
  [8, -883, -638, 7.1, 2.37, 23, 31, 0.14, blue],
  [14, -987, -244, 7.8, 0.7, 19, 26, 0.04, blue],
  [10, -910, -57, 8.7, 2.3, 31, 37, 0.87, purple],
];

function lettering(
  list: Marquee[],
  at: Frame,
  name: number,
  y: number,
  depth: number,
  width: number,
  height: number,
  facing: number,
) {
  const p = at(0, y, depth);
  list.push({ x: p.x, y: p.y, z: p.z, name, width, height, facing });
}

function bulbs(
  m: Ornaments,
  at: Frame,
  width: number,
  y: number,
  depth: number,
  tint: Tint,
) {
  const count = Math.ceil(width / 0.76);
  for (let i = 0; i < count; i++)
    m.panel(
      at,
      ((i + 0.5) / count - 0.5) * width,
      y,
      0.27,
      0.31,
      depth,
      tint,
      i * 1.35,
    );
}

function showBoards(m: Ornaments, signs: Sign[], letters: Marquee[]) {
  for (const [name, x, z, y, facing, width, height, seed, tint] of pylons) {
    const at = facade(x, y, z, facing);
    const top = height + 8;
    signs.push({ x, y, z, facing, width, height, seed, lift: 8 });
    for (const s of [-1, 1]) {
      const u = s * (width / 2 + 0.8);
      m.tube(at(u, 0), at(u, top + 7), 1.85, brass);
      m.tube(at(u, 1, 1), at(u, top + 7, 1), 0.41, tint);
      m.tube(at(u, top + 6.9), at(0, top + 10), 0.47, honey);
    }
    m.panel(at, 0, top + 3.5, width + 1.5, 7.3, 0.11, basalt);
    m.panel(at, 0, top + 6.7, width + 1.5, 0.47, 0.29, tint);
    m.panel(at, 0, 7.5, width + 1.5, 0.7, 0.29, tint);
    lettering(letters, at, name, top + 3.3, 0.54, width, 5.85, facing);
    bulbs(m, at, width, top + 0.53, 0.62, pearl);
  }
}

function fan(
  m: Ornaments,
  letters: Marquee[],
  x: number,
  z: number,
  y: number,
  facing: number,
) {
  const at = facade(x, y, z, facing);
  for (let i = -2; i <= 2; i++) {
    const angle = i * 0.53;
    const depth = 1.9 - 0.35 * Math.abs(i);
    const petal = (t: number, s: number) => {
      const u = 5.9 * Math.sin(Math.PI * t) * s;
      const v = t * (20 - 2 * Math.abs(i));
      return at(
        u * Math.cos(angle) + v * Math.sin(angle),
        v * Math.cos(angle) - u * Math.sin(angle),
        depth + 0.62 * Math.sin(t * Math.PI),
      );
    };
    for (let k = 0; k < 16; k++) {
      const t = k / 16,
        next = (k + 1) / 16;
      m.quad(
        petal(t, -1),
        petal(next, -1),
        petal(next, 1),
        petal(t, 1),
        [0.42, 0.007, 0.048],
      );
    }
    for (const s of [-1, -0.68, 0, 0.68, 1])
      m.curve(
        16,
        (t) => petal(t, s),
        Math.abs(s) === 1 ? 0.51 : 0.31,
        Math.abs(s) < 1 ? pink : honey,
        i * 1.6,
      );
  }
  m.panel(at, 0, -1, 37, 4.9, 2, basalt);
  for (const h of [-3.45, -2.77, 1.42]) m.panel(at, 0, h, 38, 0.36, 2.2, pink);
  bulbs(m, at, 36, -1.27, 2.25, honey);
  bulbs(m, at, 36, -0.47, 2.25, pearl);
  lettering(letters, at, 7, 21.2, 2.22, 29, 8.1, facing);
}

function cinema(m: Ornaments, letters: Marquee[]) {
  const at = facade(-907, 7, -181, Math.PI);
  for (const radius of [9, 10.5, 11.8]) {
    m.curve(
      56,
      (t) =>
        at(
          radius * Math.cos(t * 2 * Math.PI),
          26 + radius * Math.sin(t * 2 * Math.PI),
          1,
        ),
      0.58,
      radius === 9 ? pink : blue,
      radius,
    );
  }
  for (let k = 0; k < 16; k++) {
    const a = (k * Math.PI) / 8;
    const x = Math.cos(a),
      y = Math.sin(a);
    m.tube(at(12 * x, 26 + 12 * y), at(15 * x, 26 + 15 * y), 0.39, pearl, k);
  }
  m.panel(at, 0, 26, 42, 7, 1.53, basalt);
  lettering(letters, at, 10, 26, 1.81, 40, 8.5, Math.PI);
  for (const h of [22.52, 29.48]) bulbs(m, at, 41, h, 1.84, honey);
}

export function frontages(m: Ornaments, boards: Sign[], marquees: Marquee[]) {
  const signs = [...boards];
  const letters = [...marquees];
  for (const sign of marquees) {
    if (sign.y < 55 || sign.name === 1 || sign.name === 22) continue;
    const at = facade(sign.x, sign.y, sign.z, sign.facing);
    for (let k = 0; k <= 6; k++) {
      const x = sign.width * (k / 6 - 0.5);
      m.tube(
        at(x, -sign.height / 2 - 3),
        at(x, sign.height * 0.21),
        0.27,
        basalt,
      );
    }
    m.tube(
      at(-sign.width / 2, -sign.height * 0.28),
      at(sign.width / 2, -sign.height * 0.28),
      0.26,
      brass,
    );
  }
  showBoards(m, signs, letters);
  fan(m, letters, -909, -885, 29.5, 2.86);
  fan(m, letters, -903, -791, 20.5, 2.56);
  cinema(m, letters);
  return { signs, letters };
}
