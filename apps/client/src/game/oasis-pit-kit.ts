import lane from "../../../../content/tracks/pearl-oasis/pit-lane.json";
import { finish, type PaintName } from "./oasis-pit-plan.ts";
import {
  axesOf,
  firstTeamBay,
  type PitSide,
  teamColour,
  teamOfBay,
} from "./street-pit.ts";
import {
  box,
  Builder,
  place,
  sided,
  type Station,
  stationAt,
  wrap,
} from "./training-layout.ts";
import { markPiece } from "./wall-wear.ts";

export type Spot = [number, number, number];
const flatPaint = 0.12;
type Finish = number[][];

export function teamFinish(bay: number, glow = 0.2): Finish {
  const [r = 0, g = 0, b = 0] = teamColour(bay).map((v) => v ** 2.2);
  return [
    [0, 0],
    [r, g],
    [b, glow],
  ];
}

export function teamStops(side: PitSide): { bay: number; centre: number }[] {
  const count = Math.round((side.to - side.from) / side.bay);
  const out: { bay: number; centre: number }[] = [];
  for (let bay = firstTeamBay; bay < count; bay += 2)
    if (teamOfBay(bay))
      out.push({ bay, centre: side.from + (bay + 1) * side.bay });
  return out;
}

export class Kit {
  readonly out = new Builder(3);

  constructor(
    private readonly list: Station[],
    private readonly length: number,
    private readonly sign: number,
  ) {}

  at(s: number): Station {
    return sided(
      stationAt(this.list, this.length, wrap(s, this.length)),
      this.sign,
    );
  }

  point([s, lateral, h]: Spot): [number, number, number] {
    const [x = 0, y = 0, z = 0] = place(this.at(s), lateral, h);
    return [x, y, z];
  }

  slab(
    [s0, s1]: [number, number],
    [l0, l1]: [number, number],
    [h0, h1]: [number, number],
    paint: PaintName | Finish,
  ) {
    const station = this.at((s0 + s1) / 2);
    const first = this.out.count;
    box(
      this.out,
      place(station, (l0 + l1) / 2, (h0 + h1) / 2),
      [Math.abs(s1 - s0) / 2, Math.abs(h1 - h0) / 2, Math.abs(l1 - l0) / 2],
      axesOf(station),
      typeof paint === "string" ? finish(paint, kindOf(paint)) : paint,
    );
    if (Math.abs(h1 - h0) > flatPaint)
      markPiece(this.out, first, Math.min(h0, h1) < flatPaint);
  }

  beam(a: Spot, b: Spot, size: number, paint: PaintName | Finish) {
    const p = this.point(a);
    const q = this.point(b);
    const d = [0, 1, 2].map((i) => (q[i] ?? 0) - (p[i] ?? 0));
    const span = Math.hypot(d[0] ?? 0, d[1] ?? 0, d[2] ?? 0);
    if (span < 1e-4) return;
    const ax = d.map((v) => v / span);
    const up = Math.abs(ax[1] ?? 0) > 0.9 ? [1, 0, 0] : [0, 1, 0];
    const az = unit(cross(ax, up));
    const ay = cross(az, ax);
    box(
      this.out,
      p.map((v, i) => v + (d[i] ?? 0) / 2),
      [span / 2, size / 2, size / 2],
      [ax, ay, az],
      typeof paint === "string" ? finish(paint, kindOf(paint)) : paint,
    );
  }

  peak(
    [s0, s1]: [number, number],
    [l0, l1]: [number, number],
    base: number,
    top: number,
    paint: PaintName,
  ) {
    const corners: Spot[] = [
      [s0, l0, base],
      [s1, l0, base],
      [s1, l1, base],
      [s0, l1, base],
    ];
    const apex = this.point([(s0 + s1) / 2, (l0 + l1) / 2, top]);
    const uv = finish(paint);
    for (let k = 0; k < 4; k++) {
      const a = this.point(corners[k] ?? [0, 0, 0]);
      const b = this.point(corners[(k + 1) % 4] ?? [0, 0, 0]);
      const n = unit(cross(sub(b, a), sub(apex, a)));
      for (const side of [1, -1]) {
        const first = this.out.count;
        const normal = n.map((v) => v * side);
        for (const p of side > 0 ? [a, b, apex] : [b, a, apex])
          this.out.vertex(p, normal, uv);
        this.out.index.push(first, first + 1, first + 2);
      }
    }
  }
}

function kindOf(paint: PaintName): number {
  if (paint === "glass") return 2;
  if (paint === "steel" || paint === "rail" || paint === "mullion") return 3;
  return 0;
}

function sub(a: number[], b: number[]): number[] {
  return a.map((v, i) => v - (b[i] ?? 0));
}

function cross(a: number[], b: number[]): number[] {
  const [a0 = 0, a1 = 0, a2 = 0] = a;
  const [b0 = 0, b1 = 0, b2 = 0] = b;
  return [a1 * b2 - a2 * b1, a2 * b0 - a0 * b2, a0 * b1 - a1 * b0];
}

function unit(v: number[]): number[] {
  const n = Math.hypot(v[0] ?? 0, v[1] ?? 0, v[2] ?? 0) || 1;
  return v.map((x) => x / n);
}

export { lane };
