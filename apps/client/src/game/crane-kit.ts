import { roller, tyre } from "./roller.ts";
import { beam } from "./street-layout.ts";
import { box, Builder, type Part, up } from "./training-layout.ts";

type Spot = [forward: number, rise: number, left: number];
type Half = [number, number, number];

export interface CraneMeshes {
  body: Builder;
  dark: Builder;
  pale: Builder;
  glass: Builder;
}

export function craneMeshes(): CraneMeshes {
  return {
    body: new Builder(1),
    dark: new Builder(1),
    pale: new Builder(1),
    glass: new Builder(2),
  };
}

export function craneSolid({ body, dark, pale, glass }: CraneMeshes): Part[] {
  return [
    body.part("crane body", "track prop crane"),
    dark.part("crane dark", "track prop dark"),
    pale.part("crane pale", "track cabin steel"),
    glass.part("crane glass", "track cabin glass"),
  ];
}

class Rig {
  constructor(
    private readonly base: number[],
    readonly heading: number[],
    readonly side: number[],
  ) {}

  at(...[forward, rise, left]: Spot): number[] {
    return this.base.map(
      (value, axis) =>
        value +
        (this.heading[axis] ?? 0) * forward +
        (up[axis] ?? 0) * rise +
        (this.side[axis] ?? 0) * left,
    );
  }

  solid(mesh: Builder, spot: Spot, half: Half) {
    box(mesh, this.at(...spot), half, [this.heading, up, this.side]);
  }

  pane(mesh: Builder, spots: [Spot, Spot, Spot, Spot], facing: Spot) {
    const first = mesh.count;
    const flat = this.at(...facing).map((v, i) => v - (this.base[i] ?? 0));
    spots.forEach((spot, k) => {
      const corner = [k === 1 || k === 2 ? 1 : 0, k > 1 ? 1 : 0];
      mesh.vertex(this.at(...spot), flat, [[0, 0], corner]);
    });
    mesh.quad(first, first + 1, first + 2, first + 3);
    mesh.quad(first, first + 3, first + 2, first + 1);
  }

  turned(at: Spot, turn: number): Rig {
    const [c, s] = [Math.cos(turn), Math.sin(turn)];
    const mixed = (a: number, b: number) =>
      this.heading.map((v, i) => v * a + (this.side[i] ?? 0) * b);
    return new Rig(this.at(...at), mixed(c, s), mixed(-s, c));
  }
}

const pivot = -1.7;
const boomRise = 1.08;
const boomLength = 27;
const axles = [4.1, 2.45, -2.55, -4.2];
const wheel: [number, number] = [0.62, 0.2];
const sections = [
  { from: 0, to: 9.4, size: 0.86 },
  { from: 8.6, to: 15.6, size: 0.71 },
  { from: 14.9, to: 21.6, size: 0.57 },
  { from: 20.9, to: 26.6, size: 0.44 },
];

function chassis(kit: CraneMeshes, rig: Rig) {
  const { body, dark, pale } = kit;
  rig.solid(dark, [0, 0.86, 0], [5.3, 0.17, 0.62]);
  rig.solid(body, [-1.05, 1.27, 0], [4.35, 0.13, 1.32]);
  rig.solid(dark, [-1.05, 1.42, 0], [4.25, 0.02, 1.24]);
  for (const side of [-1, 1]) {
    rig.solid(body, [0, 0.93, side * 1.15], [1.05, 0.23, 0.2]);
    rig.solid(dark, [-0.3, 0.92, side * 1.36], [0.32, 0.17, 0.02]);
    rig.solid(pale, [0.62, 0.92, side * 1.34], [0.26, 0.2, 0.04]);
    for (const middle of [3.28, -3.38])
      rig.solid(dark, [middle, 1.33, side * 1.12], [1.62, 0.04, 0.27]);
    for (const at of [-5.3, 5.62])
      rig.solid(dark, [at, 1.05, side * 0.95], [0.05, 0.1, 0.24]);
    for (const h of [0.45, 0.78, 1.1])
      rig.solid(dark, [1.35, h, side * 1.4], [0.24, 0.02, 0.06]);
  }
  for (const at of axles) {
    roller(dark, rig.at(at, 0.62, 0), rig.side, [0.11, 1.1], 8);
    for (const side of [-1.14, 1.14])
      tyre(dark, pale, rig.at(at, 0.62, side), rig.side, wheel);
  }
  rig.solid(body, [-5.32, 0.98, 0], [0.07, 0.16, 1.3]);
  for (let k = -3; k <= 3; k += 2)
    rig.solid(dark, [-5.4, 0.98, k * 0.36], [0.02, 0.15, 0.17]);
}

function driverCab({ body, dark, glass, pale }: CraneMeshes, rig: Rig) {
  rig.solid(body, [4.62, 1.42, 0], [0.98, 0.48, 1.28]);
  rig.solid(body, [4.42, 2.7, 0], [0.76, 0.05, 1.22]);
  for (const side of [-1, 1]) {
    for (const [low, high] of [
      [5.55, 5.13],
      [4.42, 4.42],
      [3.7, 3.7],
    ] as const)
      beam(
        body,
        rig.at(low, 1.86, side * 1.22),
        rig.at(high, 2.7, side * 1.18),
        0.09,
      );
    rig.pane(
      glass,
      [
        [3.72, 1.9, side * 1.21],
        [5.5, 1.9, side * 1.21],
        [5.14, 2.65, side * 1.18],
        [3.72, 2.65, side * 1.18],
      ],
      [0, 0, side],
    );
    rig.solid(dark, [5.45, 2.2, side * 1.52], [0.05, 0.22, 0.1]);
    rig.solid(pale, [5.62, 1.24, side * 0.98], [0.02, 0.1, 0.17]);
    rig.solid(dark, [4.4, 1.62, side * 1.29], [0.09, 0.02, 0.02]);
    rig.solid(dark, [3.94, 1.42, side * 1.285], [0.008, 0.42, 0.01]);
  }
  rig.pane(
    glass,
    [
      [5.58, 1.9, -1.18],
      [5.58, 1.9, 1.18],
      [5.17, 2.66, 1.14],
      [5.17, 2.66, -1.14],
    ],
    [0.88, 0.47, 0],
  );
  rig.solid(body, [3.68, 2.3, 0], [0.04, 0.42, 1.2]);
  rig.solid(dark, [5.62, 1.52, 0], [0.02, 0.12, 0.72]);
  rig.solid(dark, [5.63, 1.02, 0], [0.09, 0.17, 1.27]);
}

function outriggers({ body, dark, pale }: CraneMeshes, rig: Rig) {
  for (const reach of [-4.85, 1.02])
    for (const side of [-1, 1]) {
      const foot = side * 3.15;
      beam(body, rig.at(reach, 0.94, 0), rig.at(reach, 0.94, side * 2.2), 0.3);
      beam(
        pale,
        rig.at(reach, 0.94, side * 2),
        rig.at(reach, 0.94, foot),
        0.22,
      );
      roller(body, rig.at(reach, 0.86, foot), up, [0.13, 0.42], 12);
      roller(pale, rig.at(reach, 0.36, foot), up, [0.075, 0.24], 10);
      roller(dark, rig.at(reach, 0.15, foot), up, [0.3, 0.045], 14);
      rig.solid(pale, [reach, 0.03, foot], [0.56, 0.09, 0.56]);
    }
}

function superstructure(kit: CraneMeshes, rig: Rig) {
  const { body, dark, glass, pale } = kit;
  roller(dark, rig.at(0, 1.52, 0), up, [0.98, 0.12], 24);
  rig.solid(body, [-0.5, 1.78, 0], [1.85, 0.15, 0.92]);
  for (const side of [-1, 1])
    rig.solid(body, [-0.95, 2.42, side * 0.5], [0.95, 0.52, 0.07]);
  for (const [mesh, low, high] of [
    [dark, 1.72, 0.3],
    [body, 2.32, 0.27],
    [dark, 2.86, 0.23],
  ] as const)
    rig.solid(mesh, [-2.75, low + high, 0], [0.55, high - 0.015, 1.24]);
  rig.solid(body, [-1.45, 2.2, -0.92], [0.62, 0.42, 0.34]);
  for (let k = 0; k < 5; k++)
    rig.solid(dark, [-1.45, 1.95 + 0.12 * k, -1.27], [0.48, 0.03, 0.02]);
  roller(pale, rig.at(-1.75, 2.95, 0), rig.side, [0.3, 0.38], 16);
  rig.solid(body, [0.72, 1.72, 0.98], [0.86, 0.13, 0.42]);
  rig.solid(body, [0.62, 3.2, 0.98], [0.76, 0.05, 0.42]);
  rig.solid(body, [-0.12, 2.5, 0.98], [0.05, 0.68, 0.42]);
  for (const side of [0.57, 1.39]) {
    beam(body, rig.at(1.54, 1.85, side), rig.at(1.34, 3.2, side), 0.075);
    rig.pane(
      glass,
      [
        [-0.07, 1.86, side],
        [1.52, 1.86, side],
        [1.33, 3.16, side],
        [-0.07, 3.16, side],
      ],
      [0, 0, side < 1 ? -1 : 1],
    );
  }
  rig.pane(
    glass,
    [
      [1.56, 1.86, 0.59],
      [1.56, 1.86, 1.37],
      [1.36, 3.16, 1.37],
      [1.36, 3.16, 0.59],
    ],
    [0.99, 0.15, 0],
  );
}

function boom({ body, dark, pale }: CraneMeshes, rig: Rig) {
  const lean: Spot = [-Math.sin(boomRise), Math.cos(boomRise), 0];
  const along = (reach: number, off = 0, left = 0) =>
    rig.at(
      -1.35 + Math.cos(boomRise) * reach + lean[0] * off,
      2.72 + Math.sin(boomRise) * reach + lean[1] * off,
      left,
    );
  for (const { from, to, size } of sections) {
    beam(body, along(from), along(to), size);
    beam(dark, along(to - 0.22), along(to - 0.02), size + 0.09);
    beam(pale, along(to - 0.5), along(to - 0.36), size + 0.04);
  }
  roller(dark, along(0), rig.side, [0.2, 0.62], 12);
  for (const side of [-0.2, 0.2]) {
    const foot = rig.at(1.12, 1.9, side);
    const head = along(6.6, -0.48, side);
    const reach = (t: number) =>
      foot.map((v, i) => v + ((head[i] ?? 0) - v) * t);
    beam(body, foot, reach(0.58), 0.27);
    beam(pale, reach(0.55), head, 0.16);
  }
  const tip = along(boomLength, -0.12);
  beam(body, along(boomLength - 0.5), along(boomLength + 0.3), 0.36);
  for (const reach of [boomLength - 0.15, boomLength + 0.28])
    roller(dark, along(reach, 0.2), rig.side, [0.21, 0.16], 14);
  beam(dark, along(1.4, 0.62), along(boomLength - 0.2, 0.4), 0.035);
  const drop = tip.map((v, i) => v - (up[i] ?? 0) * 3.1);
  const aside = (from: number[], left: number) =>
    from.map((v, i) => v + (rig.side[i] ?? 0) * left);
  for (const left of [-0.12, 0.12])
    beam(dark, aside(tip, left), aside(drop, left), 0.035);
  box(body, drop, [0.2, 0.32, 0.17], [rig.heading, up, rig.side]);
  box(dark, drop, [0.205, 0.07, 0.175], [rig.heading, up, rig.side]);
  const eye = drop.map((v, i) => v - (up[i] ?? 0) * 0.5);
  beam(dark, drop, eye, 0.08);
  roller(dark, eye, rig.side, [0.15, 0.045], 12);
}

export function mobileCrane(
  kit: CraneMeshes,
  base: number[],
  [heading, side]: [number[], number[]],
  turn: number,
) {
  const rig = new Rig(base, heading, side);
  chassis(kit, rig);
  driverCab(kit, rig);
  outriggers(kit, rig);
  const upper = rig.turned([pivot, 0, 0], turn);
  superstructure(kit, upper);
  boom(kit, upper);
}
