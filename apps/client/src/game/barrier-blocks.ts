import {
  dot,
  placeSeed,
  plus,
  roll,
  type Spot,
  straight,
  unit,
  type Vec,
  walker,
  type WallSpot,
} from "./barrier-kit.ts";
import type { Builder } from "./training-layout.ts";

export const blockLength = 4;
const gap = 0.022;
const bevel = 0.028;
const settle = 0.017;
const nudge = 0.009;
const thinnest = 0.04;
const besideBlock = 1.5;
const sameWay = 0.8;

export interface BlockShape {
  thick: number;
  high: number;
  back: boolean;
  climate: number;
}

export function blockShift(seed: number): [number, number] {
  return [(roll(seed, 1) - 0.5) * 2 * nudge, -settle * roll(seed, 2)];
}

function squared(head: Spot, tail: Spot): { out: Vec; along: Vec } {
  const along = unit(plus(tail.foot, head.foot, -1));
  const across = unit([along[2], 0, -along[0]]);
  const way = dot(across, plus(head.out, tail.out, 1)) < 0 ? -1 : 1;
  return { along, out: plus([0, 0, 0], across, way) };
}

function roomBehind(
  path: WallSpot[],
  ends: [Vec, Vec],
  out: Vec,
  thick: number,
): number {
  const [a, b] = ends;
  const along = unit(plus(b, a, -1));
  const size = Math.hypot(b[0] - a[0], b[2] - a[2]);
  let room = thick;
  for (const { foot } of path) {
    const x = (foot[0] ?? 0) - a[0];
    const z = (foot[2] ?? 0) - a[2];
    if (Math.abs(x) + Math.abs(z) > size * 2 + thick) continue;
    const beside = x * along[0] + z * along[2];
    const behind = x * out[0] + z * out[2];
    if (beside < -besideBlock || beside > size + besideBlock) continue;
    if (behind > 0.1 && behind < room) room = behind;
  }
  return Math.max(thinnest, room - thinnest / 2);
}

interface Face {
  foot: Vec;
  size: number;
  along: Vec;
  front: Vec;
}

function facesOf(path: WallSpot[]): Face[] {
  return path.slice(1).flatMap(({ foot: next }, i) => {
    const { foot, out } = path[i] as WallSpot;
    const run = plus(next as Vec, foot as Vec, -1);
    const size = Math.hypot(run[0], run[2]);
    if (size < 0.02) return [];
    const along: Vec = [run[0] / size, 0, run[2] / size];
    const across: Vec = [along[2], 0, -along[0]];
    const back = dot(across, out as Vec) > 0 ? 1 : -1;
    const front = plus([0, 0, 0], across, -back);
    return [{ foot: foot as Vec, size, along, front }];
  });
}

function crossesFace(faces: Face[], block: Vec[], out: Vec): boolean {
  const [near = straight] = block;
  return faces.some(({ foot, size, along, front }) => {
    const apart = Math.abs(foot[0] - near[0]) + Math.abs(foot[2] - near[2]);
    if (apart > blockLength * 6 || -dot(front, out) > sameWay) return false;
    return block.some((corner) => {
      const from: Vec = [corner[0] - foot[0], 0, corner[2] - foot[2]];
      const beside = dot(from, along);
      const ahead = dot(from, front);
      return beside > 0 && beside < size && ahead > 0.005 && ahead < 1;
    });
  });
}

export function wallBlocks(
  builder: Builder,
  path: WallSpot[],
  shape: BlockShape,
): void {
  if (path.length < 2) return;
  const { length, at, bends } = walker(path);
  const count = Math.max(1, Math.round(length / blockLength));
  const size = length / count;
  const faces = facesOf(path);
  const { high, climate } = shape;
  const deepest = shape.back ? shape.thick : shape.thick - nudge * 2;
  for (let k = 0; k < count; k++) {
    const start = k * size + gap / 2;
    const end = start + size - gap;
    const head = at(start);
    const seed = placeSeed(head.foot);
    const [aside, sunk] = blockShift(seed);
    const twist = (roll(seed, 3) - 0.5) * 2 * nudge;
    const stops = [start, ...bends(start, end), end];
    const { out, along } = squared(head, at(end));
    const thick = roomBehind(path, [head.foot, at(end).foot], out, deepest);
    const spots = stops.map((d) => {
      const { foot } = at(d);
      const lean = aside + twist * ((d - start) / size - 0.5);
      return plus(foot, out, Math.max(0, lean));
    });
    const corners = spots.flatMap((spot) => [spot, plus(spot, out, thick)]);
    if (crossesFace(faces, corners, out)) continue;
    const point = (i: number, deep: number, rise: number): Vec =>
      plus(
        plus(spots[i] ?? head.foot, out, deep),
        straight,
        rise + (rise > 0 ? sunk : 0),
      );
    const vertex = (
      i: number,
      spec: [number, number, number],
      normal: number[],
    ) => {
      const [deep, rise, corner] = spec;
      const s = ((stops[i] ?? 0) / size) * blockLength;
      builder.vertex(point(i, deep, rise), normal, [
        [s / 2, (deep + rise) / 2],
        [s, rise],
        [corner, climate],
      ]);
    };
    const strips: [
      [number, number, number],
      [number, number, number],
      number[],
    ][] = [
      [[0, high, thick], [thick - bevel, high, bevel], straight],
      [
        [thick - bevel, high, 0],
        [thick, high - bevel, 0],
        unit(plus(straight, out, 1)),
      ],
    ];
    if (shape.back)
      strips.push([[thick, high - bevel, 0], [thick, 0, high], out]);
    const flip = along[2] * out[0] - along[0] * out[2] < 0;
    for (const [near, far, normal] of strips) {
      const first = builder.count;
      stops.forEach((_, i) => {
        vertex(i, near, normal);
        vertex(i, far, normal);
      });
      builder.grid(stops.length, 2, first, flip);
    }
    for (const [i, way] of [
      [0, -1],
      [stops.length - 1, 1],
    ] as const) {
      const first = builder.count;
      const normal = along.map((v) => v * way);
      for (const spec of [
        [0, 0, thick],
        [thick, 0, 0],
        [thick, high, 0],
        [0, high, thick],
      ] as const)
        vertex(i, [...spec], normal);
      if (way > 0 !== flip)
        builder.quad(first, first + 1, first + 2, first + 3);
      else builder.quad(first, first + 3, first + 2, first + 1);
    }
  }
}
