import { type Role, roles } from "./crowd-acts.ts";

export const placedStride = 8;
export const rowLevel = 0.06;
const rowNear = 1.35;

type Triple = [number, number, number];

export const tripleAt = (list: ArrayLike<number>, i: number): Triple => [
  list[i] as number,
  list[i + 1] as number,
  list[i + 2] as number,
];

export interface Spots {
  seats?: number[];
  stands?: number[];
  banks?: number[];
  stewards?: number[];
  guests?: number[];
}

const roleOf: Record<keyof Spots, Role> = {
  seats: "seat",
  stands: "stand",
  banks: "grass",
  stewards: "steward",
  guests: "guest",
};

function rowFacing(spots: number[], i: number): [number, number] {
  const [x, y, z] = tripleAt(spots, i);
  for (const at of [i + 3, i - 3]) {
    if (at < 0 || at + 2 >= spots.length) continue;
    const [nx, ny, nz] = tripleAt(spots, at);
    const away = Math.hypot(nx - x, nz - z);
    if (away < 0.2 || away > rowNear || Math.abs(ny - y) > rowLevel) continue;
    return [(nz - z) / away, (x - nx) / away];
  }
  return [0, 0];
}

export function placedCrowd(spots: Spots): Float32Array {
  const values: number[] = [];
  for (const [name, list] of Object.entries(spots) as [keyof Spots, number[]][])
    for (let i = 0; i + 2 < list.length; i += 3) {
      const [x, y, z] = tripleAt(list, i);
      const [fx, fz] = name === "seats" ? rowFacing(list, i) : [0, 0];
      values.push(x, -z, y, roles[roleOf[name]], 0, fx, -fz, 0);
    }
  return Float32Array.from(values);
}
