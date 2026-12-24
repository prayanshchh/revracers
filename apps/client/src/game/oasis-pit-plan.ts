import { Vector3 } from "three";
import plan from "../../../../content/tracks/pearl-oasis/pit.json";
import type { OasisSite } from "./oasis-site.ts";
import { pitSign } from "./street-layout.ts";
import {
  box,
  type Builder,
  place,
  type Station,
  wrap,
} from "./training-layout.ts";
import { markPiece } from "./wall-wear.ts";

type Plan = typeof plan;
export type PaintName = keyof Plan["paints"];
export type Point = [number, number, number];

const longest = 40;
const footing = 0.3;

export const kinds = {
  plain: 0,
  stone: 1,
  glass: 2,
  metal: 3,
  tower: 4,
  pavers: 5,
  leaves: 6,
  bark: 7,
  lawn: 8,
};

export function finish(name: PaintName, kind = kinds.plain): number[][] {
  const [r = 0, g = 0, b = 0, glow = 0] = plan.paints[name];
  return [
    [kind, 0],
    [r, g],
    [b, glow],
  ];
}

export class Block {
  constructor(
    readonly mesh: Builder,
    readonly origin: Point,
    readonly along: [number, number],
    readonly inward: [number, number],
  ) {}

  at(u: number, w: number, h: number): Point {
    const [ox, oy, oz] = this.origin;
    return [
      ox + this.along[0] * u + this.inward[0] * w,
      oy + h,
      oz + this.along[1] * u + this.inward[1] * w,
    ];
  }

  local(x: number, z: number): [number, number] {
    const dx = x - this.origin[0];
    const dz = z - this.origin[2];
    return [
      dx * this.along[0] + dz * this.along[1],
      dx * this.inward[0] + dz * this.inward[1],
    ];
  }

  axes(): number[][] {
    return [
      [this.along[0], 0, this.along[1]],
      [0, 1, 0],
      [this.inward[0], 0, this.inward[1]],
    ];
  }

  box(
    [u0, u1]: [number, number],
    [w0, w1]: [number, number],
    [h0, h1]: [number, number],
    paint: PaintName,
    kind = kinds.plain,
  ) {
    const along = Math.ceil(Math.abs(u1 - u0) / longest);
    const across = Math.ceil(Math.abs(w1 - w0) / longest);
    const du = (u1 - u0) / along;
    const dw = (w1 - w0) / across;
    for (let i = 0; i < along; i++)
      for (let j = 0; j < across; j++) {
        const first = this.mesh.count;
        box(
          this.mesh,
          this.at(u0 + du * (i + 0.5), w0 + dw * (j + 0.5), (h0 + h1) / 2),
          [Math.abs(du) / 2, Math.abs(h1 - h0) / 2, Math.abs(dw) / 2],
          this.axes(),
          finish(paint, kind),
        );
        markPiece(this.mesh, first, Math.min(h0, h1) < footing);
      }
  }

  beam(a: Point, b: Point, size: number, paint: PaintName, kind = kinds.plain) {
    const p = new Vector3(...this.at(...a));
    const q = new Vector3(...this.at(...b));
    const axis = q.clone().sub(p);
    const length = axis.length() || 1;
    axis.divideScalar(length);
    const side =
      Math.hypot(axis.x, axis.z) > 0.01
        ? new Vector3(-axis.z, 0, axis.x).normalize()
        : new Vector3(this.along[0], 0, this.along[1]);
    const rise = side.clone().cross(axis);
    box(
      this.mesh,
      p.clone().lerp(q, 0.5).toArray(),
      [length / 2, size / 2, size / 2],
      [axis.toArray(), rise.toArray(), side.toArray()],
      finish(paint, kind),
    );
  }

  drum(
    [u, w]: [number, number],
    [h0, h1]: [number, number],
    [r0, r1]: [number, number],
    paint: PaintName,
    kind = kinds.plain,
  ) {
    const sides = 8;
    const uvs = finish(paint, kind);
    const first = this.mesh.count;
    for (let k = 0; k <= sides; k++) {
      const angle = (k / sides) * Math.PI * 2;
      const cu = Math.cos(angle);
      const cw = Math.sin(angle);
      const normal = [
        this.along[0] * cu + this.inward[0] * cw,
        0,
        this.along[1] * cu + this.inward[1] * cw,
      ];
      this.mesh.vertex(this.at(u + cu * r0, w + cw * r0, h0), normal, uvs);
      this.mesh.vertex(this.at(u + cu * r1, w + cw * r1, h1), normal, uvs);
    }
    this.mesh.grid(sides + 1, 2, first, true);
  }

  quad(corners: Point[], paint: PaintName, kind = kinds.plain) {
    const points = corners.map((c) => this.at(...c));
    const [a, b, , d] = points.map((p) => new Vector3(...p));
    const normal =
      a && b && d
        ? b.clone().sub(a).cross(d.clone().sub(a)).normalize().toArray()
        : [0, 1, 0];
    const first = this.mesh.count;
    for (const p of points) this.mesh.vertex(p, normal, finish(paint, kind));
    this.mesh.quad(first, first + 1, first + 2, first + 3);
    const reverse = normal.map((v) => -v);
    const second = this.mesh.count;
    for (const p of points) this.mesh.vertex(p, reverse, finish(paint, kind));
    this.mesh.quad(second, second + 3, second + 2, second + 1);
    markPiece(this.mesh, first);
  }
}

export interface Span {
  u0: number;
  u1: number;
}

export interface Core extends Span {
  end: boolean;
}

interface Bay extends Span {
  index: number;
}

export type PitGround = Pick<OasisSite, "track" | "list" | "length" | "at">;

export interface PitPlan {
  site: PitGround;
  sign: number;
  front: number;
  length: number;
  cores: Core[];
  bays: Bay[];
  block: (mesh: Builder) => Block;
}

function nearestS(list: Station[], x: number, z: number): number {
  let best = list[0];
  let gap = Infinity;
  for (const station of list) {
    const d = Math.hypot(station.x - x, station.z - z);
    if (d < gap) {
      gap = d;
      best = station;
    }
  }
  if (!best) return 0;
  const ahead = (x - best.x) * best.lz - (z - best.z) * best.lx;
  return best.s - ahead;
}

function garageLine(site: PitGround) {
  const pit = site.track.pitLane;
  const count = Math.round(
    wrap(pit.garageEnd - pit.garageStart, site.length) / pit.baySpacing,
  );
  return {
    start: pit.garageStart,
    spacing: pit.baySpacing,
    count,
    front:
      (pit as typeof pit & { garageFront?: number }).garageFront ??
      plan.front.lateral,
  };
}

function grown(cores: Core[], first: number, last: number): Core[] {
  const inner = cores.filter((core) => !core.end);
  const ends = cores.filter((core) => core.end).sort((p, q) => p.u0 - q.u0);
  let south = ends[0] ?? { u0: -9, u1: 0, end: true };
  let north = ends[ends.length - 1] ?? { u0: 0, u1: 9, end: true };
  const width = 8.5;
  while (first < south.u1 + 1) {
    const middle = (south.u0 + south.u1) / 2;
    inner.push({ u0: middle - width / 2, u1: middle + width / 2, end: false });
    south = {
      u0: south.u0 - plan.module,
      u1: south.u1 - plan.module,
      end: true,
    };
  }
  while (last > north.u0 - 1) {
    const middle = (north.u0 + north.u1) / 2;
    inner.push({ u0: middle - width / 2, u1: middle + width / 2, end: false });
    north = {
      u0: north.u0 + plan.module,
      u1: north.u1 + plan.module,
      end: true,
    };
  }
  return [south, ...inner, north].sort((p, q) => p.u0 - q.u0);
}

function frameOf(site: PitGround, point: (s: number) => number[]) {
  const [nx, nz] = plan.front.north as [number, number];
  const [sx, sz] = plan.front.south as [number, number];
  const sSouth = nearestS(site.list, sx, sz);
  const span = wrap(nearestS(site.list, nx, nz) - sSouth, site.length);
  const [ax, , az] = point(sSouth) as Point;
  const [bx, , bz] = point(sSouth + span) as Point;
  const size = Math.hypot(bx - ax, bz - az) || 1;
  const along: [number, number] = [(bx - ax) / size, (bz - az) / size];
  const centre = site.at(sSouth);
  const away = (ax - centre.x) * -along[1] + (az - centre.z) * along[0];
  const inward: [number, number] =
    away >= 0 ? [-along[1], along[0]] : [along[1], -along[0]];
  const level = Math.min(
    ...[0, 0.5, 1].map((t) => site.at(wrap(sSouth + span * t, site.length)).y),
  );
  const origin: Point = [ax, level, az];
  const uOf = (p: number[]) =>
    ((p[0] ?? 0) - ax) * along[0] + ((p[2] ?? 0) - az) * along[1];
  return { size, along, inward, origin, uOf };
}

export function pitPlan(site: PitGround): PitPlan {
  const sign = pitSign(site.track);
  const garages = garageLine(site);
  const point = (s: number) =>
    place(site.at(wrap(s, site.length)), sign * garages.front);
  const { size, along, inward, origin, uOf } = frameOf(site, point);
  const [nx, nz] = plan.front.north as [number, number];
  const [sx, sz] = plan.front.south as [number, number];
  const real = plan.cores.map((core) => {
    const t = (core.z - nz) / (sz - nz);
    const u = uOf(point(nearestS(site.list, nx + (sx - nx) * t, core.z)));
    return {
      u0: u - core.along / 2,
      u1: u + core.along / 2,
      end: core.end === true,
    };
  });
  const bays = Array.from({ length: garages.count }, (_, index) => {
    const p = uOf(point(garages.start + index * garages.spacing));
    const q = uOf(point(garages.start + (index + 1) * garages.spacing));
    return { index, u0: Math.min(p, q), u1: Math.max(p, q) };
  });
  const first = Math.min(...bays.map((bay) => bay.u0), size);
  const last = Math.max(...bays.map((bay) => bay.u1), 0);
  return {
    site,
    sign,
    front: garages.front,
    length: size,
    cores: grown(real, first, last),
    bays,
    block: (mesh) => new Block(mesh, origin, along, inward),
  };
}

export { plan };
