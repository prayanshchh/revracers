import { Vector2 } from "three";
import { inside } from "./street-shell.ts";

type Stop = [number, number, number];

export interface Way {
  finish: "stone" | "tile" | "road";
  line: Stop[];
}

export const terrace = 5;
const oval = {
  x: -128.6,
  z: -392.4,
  wide: 14.4,
  long: 19.9,
  turn: -0.62,
};
const landing = { x: -130.7, z: -419.9, radius: 9 };
export const basin = { x: -129.3, z: -392.4, radius: 6.6 };

const crest: Stop[] = [
  [-130.7, -419.9, 5],
  [-132.9, -409.6, 5],
  [-138.6, -400.8, 5],
  [-145.8, -395, 5],
  [-146, -392.5, 4.75],
  [-146.7, -383.3, 4.69],
  [-142, -360.5, 4.32],
  [-136.8, -340, 3.84],
  [-128.6, -317.3, 3.16],
  [-119.6, -298, 2.46],
  [-121.1, -290.5, 2.19],
  [-111.6, -283.8, 1.77],
  [-98.9, -269.9, 1.03],
  [-98.7, -262, 0.7],
  [-93, -248, -0.1],
];

export const edge: Stop[] = [
  [-130.95, -420.16, 5.05],
  [-122.9, -415.5, 4.75],
  [-115.3, -411.1, 4.35],
  [-109.5, -407.7, 4.2],
  [-104, -404.2, 4.05],
  [-99.3, -400.3, 3.8],
  [-95, -395.8, 3.5],
  [-90, -389.5, 3.2],
  [-85, -381, 2.7],
  [-80.5, -374, 2.4],
  [-78, -367, 2.1],
  [-75, -359.5, 2],
  [-70, -347, 1.7],
  [-66, -337, 1.45],
  [-62, -325, 1.15],
  [-56, -310, 0.7],
  [-50, -297, 0.2],
  [-46, -288, -0.02],
  [-58, -279.5, -0.02],
  [-66, -262, -0.02],
  [-68, -248, -0.1],
];

export const ways: Way[] = [
  {
    finish: "stone",
    line: [
      [-141, -386, 10.5],
      [-140.6, -381.4, 9.8],
      [-139.6, -373, 8],
      [-136.6, -356.2, 7.8],
      [-132.2, -340.2, 8.4],
      [-126.5, -324.2, 8.6],
      [-123, -315.8, 8.6],
      [-118.4, -307.4, 10],
      [-115, -299, 11],
    ],
  },
  {
    finish: "tile",
    line: [
      [-141, -386, 9],
      [-140.2, -379, 7.4],
      [-139, -371.5, 6],
      [-136.3, -356.2, 3.8],
      [-132.9, -340.2, 3.1],
      [-126.8, -324.2, 3],
      [-120, -307.4, 3.4],
      [-115.6, -299.2, 5.4],
    ],
  },
  {
    finish: "stone",
    line: [
      [-128.6, -375, 5.6],
      [-125.6, -367, 3.6],
      [-124.8, -357.9, 3.2],
      [-123.4, -347, 3],
      [-121.5, -340.2, 3.2],
      [-120, -332.6, 4.6],
      [-117.5, -324.2, 5.8],
      [-114.6, -315.8, 6.6],
      [-111.4, -307.4, 6.4],
      [-109.6, -300.5, 5],
    ],
  },
  {
    finish: "tile",
    line: [
      [-107.6, -288.4, 5],
      [-103.4, -282.6, 6.6],
      [-99.7, -278, 6.8],
      [-91.9, -270.5, 7],
      [-81.6, -262.9, 6.4],
      [-74.4, -254.5, 4.4],
    ],
  },
  {
    finish: "stone",
    line: [
      [-117.6, -366.4, 2.4],
      [-114.6, -353.6, 2.4],
      [-113.1, -341.6, 3],
      [-108.5, -330.1, 3.1],
      [-105.6, -324.2, 3],
      [-101.3, -315.8, 2.9],
      [-97.3, -306.4, 2.8],
      [-92.4, -299.4, 2.8],
      [-88.4, -295.4, 2.8],
    ],
  },
  {
    finish: "stone",
    line: [
      [-126.6, -374.4, 3.2],
      [-118.2, -366.2, 3.4],
      [-109.7, -358.2, 3.4],
      [-103, -350.3, 3.6],
      [-98.4, -341.9, 3.6],
      [-95.4, -332.6, 3.6],
      [-93.2, -324.2, 3.6],
      [-90.6, -314.2, 3.6],
      [-88, -303.2, 3.8],
      [-84.9, -290.6, 4.4],
      [-81.4, -278, 3.6],
      [-77.6, -268.8, 3.2],
    ],
  },
  {
    finish: "stone",
    line: [
      [-110.8, -381.6, 1.8],
      [-106.8, -371.5, 6.4],
      [-103, -363.4, 4.6],
      [-99.6, -356.6, 1.2],
    ],
  },
  {
    finish: "stone",
    line: [
      [-109.2, -391.4, 3.4],
      [-103.9, -379.9, 2.8],
      [-97.6, -367.1, 2.8],
      [-92.9, -357, 2.6],
      [-87.4, -345.3, 2.6],
      [-84.4, -334.3, 2.6],
      [-81.4, -322.6, 2.6],
      [-77.2, -311.4, 2.8],
      [-68.8, -300.5, 2.8],
      [-61, -293, 3],
      [-52.6, -290.9, 3],
      [-46.6, -292.8, 2.6],
    ],
  },
  {
    finish: "stone",
    line: [
      [-128, -414.6, 7],
      [-123, -410.6, 9],
      [-118, -405.2, 7],
      [-112.6, -396.4, 4.4],
      [-109.2, -390.4, 3],
    ],
  },
  {
    finish: "stone",
    line: [
      [-120.5, -412.4, 3.4],
      [-114.3, -408.7, 3.2],
      [-107.8, -404.6, 3],
      [-100.6, -399, 3],
      [-96.2, -394.6, 3],
      [-91.2, -388.2, 3],
      [-86.3, -380, 3],
      [-82, -372.6, 3],
      [-79.4, -365.8, 3],
      [-76.4, -358.6, 3],
      [-71.4, -346.2, 3],
      [-67.5, -336.4, 3],
      [-64.6, -325.6, 3.2],
      [-62.8, -314.6, 3],
    ],
  },
  {
    finish: "road",
    line: [
      [-113.6, -390.6, 4],
      [-110.6, -385.8, 4],
      [-105.6, -376.5, 4],
      [-100.6, -366, 4],
      [-96.6, -357, 5.4],
      [-92.9, -348, 7],
      [-89.9, -337, 7.4],
      [-87, -325, 7.4],
      [-84.6, -314, 7.4],
      [-82, -302, 7],
      [-79, -289, 6.2],
      [-76, -277, 6],
      [-72, -265.5, 6],
      [-68.5, -255.5, 5.6],
      [-66.3, -249.9, 5.5],
    ],
  },
  {
    finish: "road",
    line: [
      [-123, -376, 4],
      [-120.6, -373.4, 4],
      [-115.5, -369, 4],
      [-109.5, -363.6, 4],
      [-103.5, -357.5, 4.4],
      [-98.5, -351.5, 5],
      [-94, -345, 5.4],
    ],
  },
  {
    finish: "road",
    line: [
      [-83, -311, 6],
      [-78, -304, 6],
      [-72.5, -297.5, 6],
      [-66, -291.5, 6],
      [-59, -287.6, 6],
      [-51.6, -286.8, 5.8],
      [-44.4, -289, 5.5],
    ],
  },
];

export const plaza = { x: -113.2, z: -293.8, radius: 7.5 };

export const hedge: Stop[] = [
  [-131.5, -371.4, 3.2],
  [-130.2, -360, 2.6],
  [-127.4, -347, 2.3],
  [-124.2, -335.4, 2.2],
  [-120.6, -324.6, 2],
  [-117.4, -315.6, 1.4],
];

export const parasols: Stop[] = [
  [-109.6, -342.1, 15.1],
  [-113.8, -294.3, 14],
  [-43.2, -230.1, 12.4],
];

export const lanterns: [number, number][] = [
  [-122.3, -362.5],
  [-127.8, -352.4],
  [-127, -339.4],
  [-119.7, -334.9],
  [-122.3, -325.2],
  [-113.6, -322.4],
  [-117.1, -314.4],
  [-107.6, -302.8],
  [-99.4, -286],
];

export const bollards: [number, number][] = [
  [-111.4, -392.6],
  [-110.2, -379.4],
  [-119.1, -368],
  [-114.3, -363.6],
  [-109.6, -360.3],
  [-105.6, -355.7],
  [-102.6, -350.4],
  [-100.9, -345.8],
  [-98.9, -340.7],
  [-97.8, -334.6],
  [-96.4, -329.2],
  [-95.4, -321.2],
  [-94, -314.4],
  [-90.6, -299.8],
  [-88.2, -291.2],
  [-84.4, -281.4],
  [-81.4, -273.6],
  [-111.9, -352.2],
  [-107.2, -343.2],
  [-122.9, -291.6],
  [-129.8, -356.8],
  [-95.4, -388.8],
  [-87.3, -361.8],
  [-86.2, -353.2],
  [-81.6, -336.2],
  [-79.2, -329.6],
  [-72, -322.7],
  [-58.4, -304.2],
  [-78.2, -243.8],
  [-74.6, -237.6],
  [-70.6, -229.2],
  [-67.4, -219.4],
  [-64, -206.4],
  [-60.4, -194.4],
];

export const benches: Stop[] = [
  [-122.6, -339.6, 2.57],
  [-126.3, -355.4, 2.7],
  [-125.7, -370.1, 2.94],
  [-121.2, -288.6, 3.04],
];

export const saplings: Stop[] = [
  [-112.2, -378.9, 3.3],
  [-116.2, -374.6, 3],
  [-106.4, -390.2, 4.1],
  [-102.2, -383.7, 3.5],
  [-99.7, -377.1, 4.3],
  [-96.4, -370.4, 3.8],
  [-93.4, -363.5, 3.2],
  [-90.4, -357.1, 4.4],
  [-87.1, -350.9, 3.7],
  [-84.5, -343.7, 4],
  [-82.2, -337.1, 3.3],
  [-80.6, -329.8, 4.2],
  [-78.4, -323.2, 3.6],
  [-76.3, -315.7, 3.9],
  [-72.4, -309.6, 3.4],
  [-67.4, -304.2, 4],
  [-61.8, -303.4, 5.8],
  [-57.6, -301.2, 6.2],
  [-60.6, -297.4, 5.4],
  [-102.9, -300.2, 3.8],
  [-107.6, -318.8, 3.6],
  [-104.4, -339.4, 4.1],
];

export const grove: [number, number, number, number][] = [
  [-108.6, -264.4, 6.4, 0.9],
  [-104.2, -259.4, 6, 0.5],
  [-112.4, -268.4, 5.6, 0.8],
  [-97.6, -256.4, 5.8, 0.2],
  [-126.2, -303.4, 3.8, 2.2],
  [-129.4, -307.6, 4.4, 2.2],
  [-132.8, -311.6, 4.8, 2.2],
  [-136.2, -314.8, 4.2, 2],
  [-134, -319.6, 4, 2.6],
  [-36.4, -243.4, 5.6, 0],
  [-33, -225.4, 6, 0],
  [-37.6, -219.2, 4.6, 0],
  [-52.8, -258.2, 6.2, 0],
  [-50.6, -276.4, 5.8, 0],
];

const crown = 0.35;
const fullWidth = 24;
export const verge = 1.9;
const plateau = { from: 1.45, to: 1.05 };
const outline = [...crest, ...[...edge].reverse()].map(
  ([x, z]) => new Vector2(x, z),
);

interface Near {
  far: number;
  level: number;
}

interface Leg {
  x: number;
  z: number;
  level: number;
  dx: number;
  dz: number;
  climb: number;
  run: number;
}

interface Trace {
  legs: Leg[];
  box: [number, number, number, number];
}

function traceOf(line: Stop[], margin = 0): Trace {
  const legs = line.slice(1).map(([bx, bz, high], k): Leg => {
    const [x, z, level] = line[k] ?? [bx, bz, high];
    const dx = bx - x;
    const dz = bz - z;
    const run = dx * dx + dz * dz;
    return { x, z, level, dx, dz, climb: high - level, run };
  });
  const reach = Math.max(...line.map(([, , wide]) => wide)) / 2 + margin;
  const xs = line.map(([x]) => x);
  const zs = line.map(([, z]) => z);
  return {
    legs,
    box: [
      Math.min(...xs) - reach,
      Math.max(...xs) + reach,
      Math.min(...zs) - reach,
      Math.max(...zs) + reach,
    ],
  };
}

function nearest({ legs }: Trace, px: number, pz: number): Near {
  let far = Infinity;
  let level = 0;
  for (const leg of legs) {
    const x = px - leg.x;
    const z = pz - leg.z;
    const along = (x * leg.dx + z * leg.dz) / leg.run;
    const share = Math.min(1, Math.max(0, along));
    const off = (x - leg.dx * share) ** 2 + (z - leg.dz * share) ** 2;
    if (off >= far) continue;
    far = off;
    level = leg.level + leg.climb * share;
  }
  return { far: Math.sqrt(far), level };
}

const west = traceOf(crest);
const east = traceOf(edge);
const paths = ways.map(({ line }) => traceOf(line, verge));

function fromOval(x: number, z: number): number {
  const cos = Math.cos(oval.turn);
  const sin = Math.sin(oval.turn);
  const dx = x - oval.x;
  const dz = z - oval.z;
  return Math.hypot(
    (dx * cos + dz * sin) / oval.wide,
    (dz * cos - dx * sin) / oval.long,
  );
}

export function ovalAt(angle: number): Vector2 {
  const x = Math.cos(angle - oval.turn) * oval.wide;
  const z = Math.sin(angle - oval.turn) * oval.long;
  return new Vector2(x, z)
    .rotateAround(new Vector2(), oval.turn)
    .add(new Vector2(oval.x, oval.z));
}

export function rise(x: number, z: number): number {
  const left = nearest(west, x, z);
  const right = nearest(east, x, z);
  const share = left.far / (left.far + right.far + 1e-6);
  const slope = left.level * (1 - share) + right.level * share;
  const broad = Math.min(1, (left.far + right.far) / fullWidth) ** 2;
  const swell =
    crown * (left.level + right.level) * 2 * share * (1 - share) * broad;
  const near = (plateau.from - fromOval(x, z)) / (plateau.from - plateau.to);
  const flat = Math.min(1, Math.max(0, near));
  const ease = flat * flat * (3 - 2 * flat);
  return (slope + swell) * (1 - ease) + terrace * ease;
}

export function toPaving(x: number, z: number): number {
  let gap = Math.min(
    verge,
    (fromOval(x, z) - 1) * oval.wide,
    Math.hypot(x - plaza.x, z - plaza.z) - plaza.radius,
    Math.hypot(x - landing.x, z - landing.z) - landing.radius,
  );
  for (const path of paths) {
    const [left, right, top, bottom] = path.box;
    if (x < left || x > right || z < top || z > bottom) continue;
    const { far, level } = nearest(path, x, z);
    gap = Math.min(gap, far - level / 2);
  }
  return gap;
}

export function onHill(x: number, z: number): boolean {
  return inside(outline, new Vector2(x, z));
}

export function groundAt(x: number, z: number): number {
  return onHill(x, z) ? rise(x, z) : 0;
}

export function sidesOf(line: Stop[], every: number): [Vector2, Vector2][] {
  const stops = line.flatMap((stop, k): Stop[] => {
    const next = line[k + 1];
    if (!next) return [stop];
    const long = Math.hypot(next[0] - stop[0], next[1] - stop[1]);
    const count = Math.ceil(long / every);
    return Array.from({ length: count }, (_, i) => {
      const share = i / count;
      const [x, z, wide] = stop.map(
        (value, axis) => value + ((next[axis] ?? value) - value) * share,
      );
      return [x ?? 0, z ?? 0, wide ?? 0];
    });
  });
  return stops.map(([x, z, wide], k) => {
    const [ax, az] = stops[k - 1] ?? [x, z];
    const [bx, bz] = stops[k + 1] ?? [x, z];
    const side = new Vector2(az - bz, bx - ax).setLength(wide / 2);
    const middle = new Vector2(x, z);
    return [middle.clone().add(side), middle.clone().sub(side)];
  });
}
