import { drape } from "./monza-canvas.ts";
import { steel, white } from "./monza-kit.ts";
import type { Plot } from "./monza-tents.ts";

type Spot = [number, number];

const tint = { colour: [0.05, 0.075, 0.08], glow: 0.5 };
const plinth = { colour: [0.42, 0.41, 0.38], glow: 0 };
const foot = 0.7;
const inset = 0.06;
const sill = 0.8;
const under = 0.14;
const pinch = 3.3;
const saddle = 0.4;

function arch(t: number) {
  return 4 * t * (1 - t);
}

function valley(u: number, v: number) {
  const near = Math.max(0, 1 - Math.abs(u - v) / saddle);
  return pinch * arch(u) * arch(v) * near ** 2;
}

export function membraneHall(plot: Plot) {
  const { tent, frame, glass, long, low } = plot;
  const { eave, rise } = tent;
  const at = (u: number, v: number): Spot => [
    long * u + (tent.skew ?? 0) * v,
    tent.deep * v,
  ];
  const height = (u: number, v: number) => {
    const across = arch(u);
    const along = arch(v);
    const dome = (rise - 2 * eave) * across * along;
    return foot + eave * (across + along) + dome - valley(u, v);
  };
  drape(plot.canvas(1, 0.5), {
    columns: 28,
    rows: 28,
    gores: 14,
    facing: () => [0, 1, 0],
    drop: (u, v) => 26 * Math.min(u, v, 1 - u, 1 - v),
    at: (u, v) => {
      const [x, z] = at(u, v);
      return [x, height(u, v), z];
    },
  });
  const edges = [
    (t: number, k: number): Spot => [t, k],
    (t: number, k: number): Spot => [1 - k, t],
    (t: number, k: number): Spot => [1 - t, 1 - k],
    (t: number, k: number): Spot => [k, 1 - t],
  ];
  const cells = 14;
  for (const edge of edges)
    for (let i = 0; i < cells; i++) {
      const [t0, t1] = [i / cells, (i + 1) / cells];
      const post = (
        t: number,
        k: number,
        h: number,
      ): [number, number, number] => {
        const [x, z] = at(...edge(t, k));
        return [x, h, z];
      };
      const rim = (t: number, k: number) => height(...edge(t, k));
      frame.beam(
        post(t0, 0, rim(t0, 0) - 0.12),
        post(t1, 0, rim(t1, 0) - 0.12),
        0.3,
        white,
      );
      const top = Math.min(rim(t0, inset), rim(t1, inset)) - 0.25;
      frame.beam(
        post(t0, inset, low + 0.3),
        post(t1, inset, low + 0.3),
        0.3,
        plinth,
        1.1,
      );
      if (top < 1.2) continue;
      const a = post(t0, inset, (top + low + sill) / 2);
      const b = post(t1, inset, (top + low + sill) / 2);
      glass.beam(a, b, 0.06, tint, top - low - sill);
      const [x, , z] = a;
      const tall = rim(t0, inset) - under - low;
      frame.bar(x, low + tall / 2, z, 0.12, tall, 0.12, steel);
    }
  for (const edge of edges) {
    const [x, z] = at(...edge(0, 0));
    frame.bar(x, (low + foot) / 2, z, 1.3, foot - low + 0.2, 1.3, plinth);
  }
}
