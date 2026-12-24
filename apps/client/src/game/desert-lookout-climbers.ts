import { Vector2, Vector3 } from "three";
import {
  axesOf,
  type Finish,
  kinds,
  type Kit,
  pairsOf,
  type Rgb,
} from "./desert-lookout-kit.ts";
import { chance } from "./desert-lookout-plan.ts";

const sides = 6;
const every = 0.42;
const leaves = 4;
const greens: Rgb[] = [
  [0.036, 0.058, 0.022],
  [0.055, 0.082, 0.03],
  [0.084, 0.108, 0.045],
  [0.074, 0.064, 0.034],
];

function foliage(seed: number): Finish {
  const tint = greens[Math.floor(chance(seed) * greens.length)] ?? [0, 0, 0];
  const shade = 0.7 + chance(seed + 0.4) * 0.6;
  const [r, g, b] = tint;
  return { kind: kinds.plain, tint: [r * shade, g * shade, b * shade] };
}

export function leaf(
  kit: Kit,
  root: Vector3,
  way: Vector3,
  size: number,
  seed: number,
) {
  const [side, lift] = axesOf(way);
  const wide = side
    .multiplyScalar(size * 0.4)
    .addScaledVector(lift, (chance(seed + 0.2) - 0.5) * size * 0.6);
  const middle = root.clone().addScaledVector(way, size * 0.55);
  kit.quad(
    [
      root,
      middle.clone().add(wide),
      root.clone().addScaledVector(way, size),
      middle.clone().sub(wide),
    ],
    [],
    foliage(seed),
  );
}

export function climber(
  kit: Kit,
  from: Vector3,
  to: Vector3,
  radius: number,
  seed: number,
) {
  const way = to.clone().sub(from);
  const long = way.length();
  way.divideScalar(long);
  const [side, lift] = axesOf(way);
  const rows = Math.max(2, Math.ceil(long / every));
  const ringAt = (row: number) =>
    Array.from({ length: sides }, (_, k) => {
      const own = seed + row * 13.7 + k * 3.1;
      const turn = new Vector2(1, 0)
        .rotateAround(new Vector2(), (2 * Math.PI * k) / sides + row * 0.21)
        .multiplyScalar(radius * (0.76 + chance(own) * 0.42));
      return from
        .clone()
        .addScaledVector(way, ((row + chance(own + 0.6) * 0.5) * long) / rows)
        .addScaledVector(side, turn.x)
        .addScaledVector(lift, turn.y);
    });
  let ring = ringAt(0);
  for (let row = 1; row <= rows; row++) {
    const next = ringAt(row);
    for (const [a, b, k] of pairsOf(ring, true)) {
      const c = next[(k + 1) % sides] ?? b;
      const d = next[k] ?? a;
      kit.quad([a, b, c, d], [], foliage(seed + row * 7.9 + k));
    }
    for (let k = 0; k < leaves; k++) {
      const own = seed + row * 5.3 + k * 11.9;
      const root = ring[Math.floor(chance(own) * sides)] ?? from;
      const out = root.clone().sub(from);
      out.addScaledVector(way, -out.dot(way)).normalize();
      out.y -= chance(own + 0.3) * 1.1;
      out.x += chance(own + 0.7) - 0.5;
      leaf(kit, root, out.normalize(), 0.16 + chance(own + 0.9) * 0.19, own);
    }
    ring = next;
  }
}
