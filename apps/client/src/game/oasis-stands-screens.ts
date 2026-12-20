import type { Builder } from "./training-layout.ts";
import { type Kit, type Vec } from "./oasis-stands-kit.ts";
import { dark, galvanised } from "./oasis-stands-paint.ts";

export interface ScreenSpec {
  at: [number, number];
  face: [number, number];
  width: number;
  height: number;
  lift: number;
}

export function screen(
  kit: Kit,
  spec: ScreenSpec,
  ground: (x: number, z: number) => number,
  displays: Builder,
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
  kit.beam(at(-half, low, -0.98), at(half, low, -0.98), 0.11, galvanised);
  for (const sign of [-1, 1]) {
    kit.beam(
      at(sign * half, low, -1),
      at(-sign * half, high, -1),
      0.099,
      galvanised,
    );
    kit.beam(
      at(sign * half * 0.6, 0, -1.61),
      at(sign * half * 0.6, high, -0.98),
      0.125,
      galvanised,
    );
  }
  const first = displays.count;
  for (const [u, v] of [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ] as const)
    displays.vertex(
      at(half - spec.width * u, low + spec.height * v, 0.031),
      [fx, 0, fz],
      [[u, v]],
    );
  displays.quad(first, first + 1, first + 2, first + 3);
}
