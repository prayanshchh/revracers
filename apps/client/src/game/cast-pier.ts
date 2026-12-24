import {
  apart,
  chance,
  crossed,
  offset,
  seedAt,
  triple,
} from "./stand-members.ts";

export interface CastPier {
  foot: number[];
  axes: [number[], number[]];
  half: [number, number];
  tall: number;
  head: { half: [number, number]; deep: number; slope: number };
}

export interface CastFace {
  corners: number[][];
  normal: number[];
}

interface Level {
  h: number;
  half: [number, number];
  shift: [number, number];
}

const liftTall = 2.4;
const chamfer = 0.07;
const taper = 0.03;
const stepTall = 0.012;

function shaftLevels({ foot, half, tall, head }: CastPier): Level[] {
  const seed = seedAt(foot);
  const top = tall - head.deep - head.slope;
  const lifts = Math.max(1, Math.round(top / liftTall));
  const levels: Level[] = [];
  for (let k = 0; k < lifts; k++) {
    const wide = (h: number): [number, number] => [
      half[0] * (1 + taper * (1 - h / top)),
      half[1] * (1 + taper * (1 - h / top)),
    ];
    const shift: [number, number] = [
      k ? (chance(seed * 31 + k) - 0.5) * 0.018 : 0,
      k ? (chance(seed * 47 + k) - 0.5) * 0.018 : 0,
    ];
    const low = (top * k) / lifts + (k ? stepTall : 0);
    const high = (top * (k + 1)) / lifts;
    levels.push(
      { h: low, half: wide(low), shift },
      { h: high, half: wide(high), shift },
    );
  }
  levels.push(
    { h: tall - head.deep, half: head.half, shift: [0, 0] },
    { h: tall, half: head.half, shift: [0, 0] },
  );
  return levels;
}

function ring(pier: CastPier, { h, half: [a, b], shift }: Level): number[][] {
  const { foot, axes } = pier;
  const cut = Math.min(chamfer, a * 0.4, b * 0.4);
  const outline = [
    [a - cut, -b],
    [a, cut - b],
    [a, b - cut],
    [a - cut, b],
    [cut - a, b],
    [-a, b - cut],
    [-a, cut - b],
    [cut - a, -b],
  ] as const;
  return outline.map(([x, z]) =>
    offset(foot, [
      [axes[0], x + shift[0]],
      [axes[1], z + shift[1]],
      [[0, 1, 0], h],
    ]),
  );
}

function facing(corners: number[][]): number[] {
  const [a, b, c, d] = corners.map((p) => triple(p));
  if (!a || !b || !c || !d) return [0, 1, 0];
  const normal = crossed(apart(a, c), apart(b, d));
  const long = Math.hypot(...normal) || 1;
  return normal.map((v) => v / long);
}

export function castPier(pier: CastPier): CastFace[] {
  const rings = shaftLevels(pier).map((level) => ring(pier, level));
  const [[ax = 0, , az = 0], [bx = 0, , bz = 0]] = pier.axes;
  const mirrored = ax * bz - az * bx < 0;
  const face = (outline: number[][]) => {
    const corners = mirrored ? outline.reverse() : outline;
    return { corners, normal: facing(corners) };
  };
  const sides = rings.slice(1).flatMap((high, i) => {
    const low = rings[i] ?? high;
    return low.map((from, k) => {
      const next = (k + 1) % low.length;
      return face([
        from,
        high[k] ?? from,
        high[next] ?? from,
        low[next] ?? from,
      ]);
    });
  });
  const lid = rings[rings.length - 1] ?? [];
  const pick = (...list: number[]) => face(list.map((k) => lid[k] ?? []));
  return [...sides, pick(0, 7, 2, 1), pick(7, 6, 3, 2), pick(6, 5, 4, 3)];
}
