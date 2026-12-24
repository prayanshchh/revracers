import { Vector3 } from "three";
import { Frame, type Point } from "./desert-frame.ts";
import { type Paint, painted } from "./street-pit.ts";
import {
  type Part,
  Builder,
  type Station,
  stationAt,
} from "./training-layout.ts";
import type { StreetTrack } from "./street-layout.ts";
import { wrapV } from "./trackside-plan.ts";
import { markPiece } from "./wall-wear.ts";

type BarSpec = Parameters<Frame["bar"]>;
type BeamSpec = Parameters<Frame["beam"]>;

export const white = { colour: [0.78, 0.8, 0.79], glow: 0.035 };
export const steel = { colour: [0.32, 0.36, 0.38], glow: 0.01 };
export const charcoal = { colour: [0.034, 0.044, 0.057], glow: 0.006 };
export const black = { colour: [0.011, 0.015, 0.019], glow: 0 };
export const scarlet = { colour: [0.68, 0.009, 0.023], glow: 0.06 };
export const green = { colour: [0.005, 0.25, 0.093], glow: 0.03 };
export const tricolore = [green, white, scarlet];
export const lamp = { colour: [1, 0.88, 0.65], glow: 2.6 };

export const print = {
  monza: 0,
  italia: 1,
  podium: 2,
  clock: 3,
  tifosi: 4,
  rettifilo: 5,
  roggia: 6,
  lesmo: 7,
  ascari: 8,
  parabolica: 9,
  speed: 10,
  chevrons: 11,
  timing: 12,
  race: 13,
  serraglio: 14,
  red: 15,
  rail: 16,
};

const footing = 0.35;

class WornFrame extends Frame {
  constructor(
    private readonly worn: Builder,
    ...[origin, dx, dz]: [Point, number, number]
  ) {
    super(worn, origin, dx, dz);
  }

  override bar(...[x, h, z, width, height, depth, paint]: BarSpec) {
    const first = this.worn.count;
    super.bar(x, h, z, width, height, depth, paint);
    markPiece(this.worn, first, h - height / 2 < footing);
  }

  override beam(...spec: BeamSpec) {
    const first = this.worn.count;
    super.beam(...spec);
    markPiece(this.worn, first);
  }
}

export class MonzaKit {
  readonly metal = new Builder(3);
  readonly glass = new Builder(3);
  readonly signs = new Builder(1);
  readonly stone = new Builder(1);
  readonly plaster = new Builder(1);
  readonly cloth = new Builder(3);
  constructor(
    readonly list: Station[],
    readonly track: StreetTrack,
  ) {}
  at(s: number) {
    return stationAt(this.list, this.track.length, s);
  }
  frame(s: number, mesh = this.metal) {
    const { x, y, z, lx, lz } = this.at(s);
    return this.plot([x, y, z], [-lz, lx], mesh);
  }
  plot(origin: Point, [dx, dz]: [number, number], mesh = this.metal) {
    return new WornFrame(mesh, origin, dx, dz);
  }
  parts() {
    return [
      this.metal.part("paddock detailing", "monza fittings"),
      this.glass.part("paddock windows", "monza glass"),
      this.stone.part("gantry banking", "monza concrete"),
      this.plaster.part("paddock plaster", "monza plaster"),
      this.signs.part("billboard lettering", "monza aged signs"),
      this.cloth.part("tifosi flags", "track pit kit"),
    ];
  }
}

export function panel(
  builder: Builder,
  a: Point,
  b: Point,
  c: Point,
  d: Point,
  uvs: number[][][],
) {
  const ab = new Vector3().subVectors(new Vector3(...b), new Vector3(...a));
  const ad = new Vector3().subVectors(new Vector3(...d), new Vector3(...a));
  const n = ab.cross(ad).normalize().toArray();
  const first = builder.count;
  [a, b, c, d].forEach((p, i) => {
    builder.vertex(p, n, uvs[i] ?? []);
  });
  builder.quad(first, first + 1, first + 2, first + 3);
}

export function sign(
  kit: MonzaKit,
  a: Point,
  b: Point,
  h: number,
  row: number,
  u0 = 0,
  u1 = 1,
) {
  const top = (p: Point): Point => [p[0], p[1] + h, p[2]];
  const lo = wrapV(row, 0),
    hi = wrapV(row, 1);
  panel(kit.signs, a, b, top(b), top(a), [
    [[u0, lo]],
    [[u1, lo]],
    [[u1, hi]],
    [[u0, hi]],
  ]);
}

export function flag(
  kit: MonzaKit,
  f: Frame,
  x: number,
  h: number,
  z: number,
  size: number,
  phase: number,
  solid?: Paint,
) {
  const pole = size * 2.55;
  f.bar(x, h + pole / 2, z, 0.066, pole, 0.066, steel);
  const edge = (t: number, rise: number) =>
    f.at(
      x + size * t * 1.48,
      h +
        pole -
        size * (0.06 + rise + 0.13 * t + 0.054 * t * Math.sin(phase + t * 8)),
      z + size * t * (0.33 + 0.21 * Math.sin(phase + t * 9)),
    );
  for (let i = 0; i < 9; i++) {
    const finish = painted(solid ?? tricolore[Math.floor(i / 3)] ?? white);
    const a = i / 9,
      b = (i + 1) / 9;
    panel(kit.cloth, edge(a, 1), edge(b, 1), edge(b, 0), edge(a, 0), [
      finish,
      finish,
      finish,
      finish,
    ]);
  }
}

export function orientFaces(part: Part) {
  const { index, position, normal } = part;
  const a = new Vector3(),
    ab = new Vector3(),
    ac = new Vector3();
  const n = new Vector3(),
    sum = new Vector3();
  let write = 0;
  for (let i = 0; i < index.length; i += 3) {
    const ia = index[i] ?? 0,
      ib = index[i + 1] ?? 0,
      ic = index[i + 2] ?? 0;
    a.fromArray(position, 3 * ia);
    ab.fromArray(position, 3 * ib).sub(a);
    ac.fromArray(position, 3 * ic).sub(a);
    const face = ab.cross(ac);
    if (face.lengthSq() < 1e-16) continue;
    sum
      .fromArray(normal, 3 * ia)
      .add(n.fromArray(normal, 3 * ib))
      .add(n.fromArray(normal, 3 * ic));
    const flip = face.dot(sum) < 0;
    index[write++] = ia;
    index[write++] = flip ? ic : ib;
    index[write++] = flip ? ib : ic;
  }
  if (write < index.length) part.index = index.slice(0, write);
}
