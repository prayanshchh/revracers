import { hash, type Kit, type Vec } from "./oasis-stands-kit.ts";
import { dark, galvanised } from "./oasis-stands-paint.ts";

export interface ScreenSpec {
  at: [number, number];
  face: [number, number];
  width: number;
  height: number;
  lift: number;
}

const picture = (u: number, v: number, k: number): [number, number, number] => {
  const n = 0.85 + 0.3 * hash(k);
  if (v < 0.12) return [0.05, 0.06, 0.1];
  if (v < 0.42) return [0.32 * n, 0.33 * n, 0.35 * n];
  if (v < 0.5) return [0.2 * n, 0.45 * n, 0.18 * n];
  if (v < 0.62 && Math.abs(u - 0.55) < 0.12) return [0.75 * n, 0.12, 0.1];
  return [0.35 * n, 0.55 * n, 0.85 * n];
};

export function screen(
  kit: Kit,
  spec: ScreenSpec,
  ground: (x: number, z: number) => number,
) {
  const [x, z] = spec.at;
  const [fx, fz] = spec.face;
  const side: [number, number] = [-fz, fx];
  const base = ground(x, z);
  const at = (s: number, h: number, t: number): Vec => [
    x + side[0] * s + fx * t,
    base + h,
    z + side[1] * s + fz * t,
  ];
  const half = spec.width / 2;
  const low = spec.lift;
  const high = spec.lift + spec.height;
  kit.block(
    at(0, (low + high) / 2, -0.45),
    [half + 0.25, (high - low) / 2 + 0.25, 0.45],
    [
      [side[0], 0, side[1]],
      [0, 1, 0],
      [fx, 0, fz],
    ],
    dark,
  );
  for (const s of [-half * 0.6, half * 0.6])
    for (const t of [-1.6, -0.6]) {
      kit.beam(at(s, -0.3, t), at(s, low, t), 0.22, galvanised);
      kit.beam(
        at(s - 0.6, 0.2, t),
        at(s + 0.6, low - 0.4, t),
        0.08,
        galvanised,
      );
    }
  const cols = 24;
  const rows = 14;
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      const u0 = c / cols;
      const v0 = r / rows;
      const colour = picture(u0, v0, r * 31 + c);
      const s0 = -half + spec.width * u0;
      const s1 = s0 + spec.width / cols;
      const h0 = low + spec.height * v0;
      const h1 = h0 + spec.height / rows;
      kit.face(
        [
          at(s1, h0, 0.02),
          at(s0, h0, 0.02),
          at(s0, h1, 0.02),
          at(s1, h1, 0.02),
        ],
        { colour, glow: 0.2, gloss: 0.12 },
      );
    }
}
