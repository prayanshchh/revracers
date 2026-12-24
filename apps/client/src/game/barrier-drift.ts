import {
  placeSeed,
  plus,
  roll,
  spread,
  straight,
  unit,
  type Vec,
  walker,
  type WallSpot,
} from "./barrier-kit.ts";
import type { Builder } from "./training-layout.ts";

export interface DriftLook {
  colour: Vec;
  litter: number;
  reach: [number, number];
  heap: [number, number];
  bare: number;
  broken: number;
}

export const drifts = {
  limestone: {
    colour: [0.27, 0.225, 0.14],
    litter: 0.5,
    reach: [0.2, 0.5],
    heap: [0.008, 0.035],
    bare: 0.3,
    broken: 0.2,
  },
  street: {
    colour: [0.05, 0.047, 0.043],
    litter: 0.35,
    reach: [0.14, 0.4],
    heap: [0.004, 0.018],
    bare: 0.18,
    broken: 0,
  },
  sand: {
    colour: [0.2, 0.158, 0.104],
    litter: 0.08,
    reach: [0.16, 0.48],
    heap: [0.008, 0.045],
    bare: 0.46,
    broken: 0,
  },
  leaves: {
    colour: [0.125, 0.092, 0.048],
    litter: 1,
    reach: [0.16, 0.5],
    heap: [0.012, 0.05],
    bare: 0.22,
    broken: 0.1,
  },
} satisfies Record<string, DriftLook>;

const step = 0.5;
const postEvery = 2;
const tail = 2.5;
const lift = 0.006;
const columns = [-1, -0.5, 0, 0.3, 0.65, 1];
const behind = 0.75;

function smoothRoll(d: number, scale: number, salt: number): number {
  const cell = d / scale;
  const t = cell - Math.floor(cell);
  const ease = t * t * (3 - 2 * t);
  const a = roll(Math.floor(cell), salt);
  return a + (roll(Math.floor(cell) + 1, salt) - a) * ease;
}

export function footDrift(
  builder: Builder,
  path: WallSpot[],
  look: DriftLook,
  open: (foot: Vec) => boolean = () => false,
): void {
  if (path.length < 2) return;
  const { length, at } = walker(path);
  const count = Math.max(1, Math.round(length / step));
  const salt = placeSeed(at(0).foot) % 997;
  const first = builder.count;
  const [r, g, b] = look.colour;
  let flip = false;
  for (let k = 0; k <= count; k++) {
    const d = (k * length) / count;
    const { foot, out, along } = at(d);
    flip = along[2] * out[0] - along[0] * out[2] > 0;
    const beside = Math.abs(d / postEvery - Math.round(d / postEvery)) * 2;
    const drifted = Math.min(
      1,
      smoothRoll(d, 7.3, salt) * 0.62 +
        smoothRoll(d, 1.7, salt + 1) * 0.28 +
        0.22 * (1 - beside) ** 2,
    );
    const lying = smoothRoll(d, 13, salt + 2) * 0.7 + drifted * 0.3;
    const loose = open(foot);
    const bare = look.bare + (loose ? look.broken : 0);
    const cover =
      Math.min(1, Math.max(0, (lying - bare) / 0.22)) *
      Math.min(1, d / tail, (length - d) / tail);
    const reach = spread(look.reach, drifted);
    const heap = spread(look.heap, drifted * drifted);
    for (const column of columns) {
      const share = Math.abs(column);
      const away = column < 0 ? (loose ? column * behind : 0) : column;
      const rise = lift + heap * (1 - share) ** 1.6;
      builder.vertex(
        plus(plus(foot, out, 0.012 - reach * away), straight, rise),
        unit(plus(straight, out, (-heap / reach) * 1.4)),
        [
          [cover, share],
          [r, g],
          [b, look.litter * (0.5 + drifted * 0.5)],
        ],
      );
    }
  }
  builder.grid(count + 1, columns.length, first, flip);
}
