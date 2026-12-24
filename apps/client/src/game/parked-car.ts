import { facet, shadeUnder } from "./facet.ts";
import { type Builder, up } from "./training-layout.ts";

type Point = [along: number, rise: number];
type Quad = [Point, Point, Point, Point];

interface Body {
  outline: Point[];
  side: Quad;
  front: [Point, Point];
  rear: [Point, Point];
  half: number;
  axle: [number, number];
  wheel: number;
}

const bodies: Body[] = [
  {
    outline: [
      [0, 0.24],
      [2.16, 0.26],
      [2.26, 0.58],
      [2.08, 0.79],
      [1.12, 0.97],
      [0.36, 1.42],
      [-0.94, 1.4],
      [-1.56, 1.02],
      [-2.12, 0.96],
      [-2.26, 0.62],
      [-2.18, 0.28],
    ],
    side: [
      [0.98, 0.98],
      [0.3, 1.34],
      [-0.86, 1.33],
      [-1.4, 1.02],
    ],
    front: [
      [1.05, 1.03],
      [0.44, 1.39],
    ],
    rear: [
      [-1.5, 1.07],
      [-1.02, 1.37],
    ],
    half: 0.9,
    axle: [1.36, -1.33],
    wheel: 0.32,
  },
  {
    outline: [
      [0, 0.24],
      [1.9, 0.26],
      [2.0, 0.6],
      [1.82, 0.84],
      [1.06, 1.0],
      [0.32, 1.49],
      [-1.5, 1.45],
      [-1.86, 1.06],
      [-1.98, 0.62],
      [-1.9, 0.28],
    ],
    side: [
      [0.92, 1.03],
      [0.27, 1.4],
      [-1.38, 1.37],
      [-1.6, 1.05],
    ],
    front: [
      [0.99, 1.07],
      [0.4, 1.46],
    ],
    rear: [
      [-1.84, 1.11],
      [-1.55, 1.42],
    ],
    half: 0.87,
    axle: [1.24, -1.24],
    wheel: 0.31,
  },
  {
    outline: [
      [0, 0.3],
      [2.14, 0.33],
      [2.26, 0.76],
      [2.1, 1.03],
      [1.06, 1.16],
      [0.4, 1.72],
      [-1.94, 1.68],
      [-2.2, 1.14],
      [-2.26, 0.72],
      [-2.16, 0.35],
    ],
    side: [
      [0.9, 1.19],
      [0.34, 1.62],
      [-1.8, 1.58],
      [-1.98, 1.17],
    ],
    front: [
      [1.0, 1.23],
      [0.48, 1.67],
    ],
    rear: [
      [-2.17, 1.2],
      [-1.98, 1.62],
    ],
    half: 0.93,
    axle: [1.38, -1.36],
    wheel: 0.37,
  },
];

export interface Parking {
  paint: Builder;
  dark: Builder;
  glass: Builder;
  shade: Builder;
}

export interface Bay {
  spot: number[];
  along: number[];
  across: number[];
}

const wheelSides = 9;
const proud = 0.012;

function girth(half: number, rise: number) {
  return half - 0.27 * Math.max(0, rise - 1);
}

export function parkedCar(
  { paint, dark, glass, shade }: Parking,
  { spot, along, across }: Bay,
  roll: number,
) {
  const body = bodies[Math.floor(roll * bodies.length)] ?? bodies[0];
  if (!body) return;
  const { outline, half } = body;
  const at = ([a, h]: Point, out: number) =>
    spot.map(
      (v, i) =>
        v + (along[i] ?? 0) * a + (across[i] ?? 0) * out + (up[i] ?? 0) * h,
    );
  const edge = (p: Point, side: number) => at(p, side * girth(half, p[1]));
  const own = (roll * 7.31) % 1;
  const coat = ([a, h]: Point, side: number) => [
    [h, own],
    [a, side * girth(half, h)],
  ];
  const facing = (a: number, h: number) =>
    along.map((v, i) => v * a + (up[i] ?? 0) * h);
  shadeUnder(shade, spot, [along, across], [2.85, half + 0.66]);
  for (let i = 1; i + 1 < outline.length; i++) {
    const p = outline[i],
      q = outline[i + 1];
    if (!p || !q) continue;
    const outward = facing((p[0] + q[0]) / 2, (p[1] + q[1]) / 2 - 0.55);
    facet(paint, [edge(p, -1), edge(q, -1), edge(q, 1), edge(p, 1)], outward, [
      coat(p, -1),
      coat(q, -1),
      coat(q, 1),
      coat(p, 1),
    ]);
  }
  for (const side of [-1, 1]) {
    const outward = across.map((v) => v * side);
    facet(
      paint,
      outline.map((p) => edge(p, side)),
      outward,
      outline.map((p) => coat(p, side)),
    );
    facet(
      glass,
      body.side.map((p) => at(p, side * (girth(half, p[1]) + proud))),
      outward,
    );
    for (const axle of body.axle)
      facet(
        dark,
        Array.from({ length: wheelSides }, (_, k): number[] => {
          const angle = (k / wheelSides) * Math.PI * 2;
          const a = axle + body.wheel * Math.cos(angle);
          const h = body.wheel * (1 + Math.sin(angle));
          return at([a, h], side * (girth(half, h) + proud));
        }),
        outward,
      );
  }
  for (const [[low, high], way] of [
    [body.front, 1],
    [body.rear, -1],
  ] as const) {
    const lifted = (p: Point): Point => [p[0] + way * proud, p[1] + proud];
    const [a, b] = [lifted(low), lifted(high)];
    const [wide, slim] = [girth(half, a[1]) - 0.1, girth(half, b[1]) - 0.09];
    facet(
      glass,
      [at(a, -wide), at(a, wide), at(b, slim), at(b, -slim)],
      facing(way, 0.7),
    );
  }
}
