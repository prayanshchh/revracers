import { Vector2 } from "three";
import { chance } from "./desert-lookout-plan.ts";

export interface Branch {
  from: Vector2;
  to: Vector2;
}

interface Twig {
  root: Vector2;
  tip: Vector2;
  seed: number;
}

const coarse = 4.5;
const wander = 0.62;
const spokeReach = 0.78;

type Grid = (column: number, row: number) => Vector2;

const gridOf =
  (cell: number, first: number): Grid =>
  (column, row) => {
    const high = (column + row) % 2 !== 0;
    const seed = first + column * 57.3 + row * 131.9;
    return new Vector2(
      column * cell * 0.866 + (chance(seed) - 0.5) * cell * wander,
      row * cell * 1.5 +
        (high ? cell / 4 : -cell / 4) +
        (chance(seed + 0.5) - 0.5) * cell * wander,
    );
  };

function clipped(from: Vector2, to: Vector2, radius: number): Branch | null {
  if (from.length() > radius && to.length() > radius) return null;
  const [inside, outside] = from.length() <= radius ? [from, to] : [to, from];
  if (outside.length() <= radius) return { from: inside, to: outside };
  const way = outside.clone().sub(inside).normalize();
  const middle = inside.dot(way);
  const reach =
    Math.sqrt(middle * middle + radius * radius - inside.lengthSq()) - middle;
  return { from: inside, to: inside.clone().addScaledVector(way, reach) };
}

function spokes(nodeAt: Grid, column: number, row: number): Branch[] {
  const from = nodeAt(column, row);
  return [
    nodeAt(column - 1, row),
    nodeAt(column + 1, row),
    nodeAt(column, row + 1),
  ].map((other) => ({
    from,
    to: from.clone().addScaledVector(other.sub(from), -spokeReach),
  }));
}

export function webOf(radius: number, cell = coarse, seed = 0): Branch[] {
  const nodeAt = gridOf(cell, seed);
  const branches: Branch[] = [];
  const columns = Math.ceil(radius / (cell * 0.866)) + 1;
  const rows = Math.ceil(radius / (cell * 1.5)) + 1;
  for (let i = -columns; i <= columns; i++)
    for (let j = -rows; j <= rows; j++) {
      const from = nodeAt(i, j);
      const lines = [{ from, to: nodeAt(i + 1, j) }];
      if ((i + j) % 2 !== 0)
        lines.push({ from, to: nodeAt(i, j + 1) }, ...spokes(nodeAt, i, j));
      for (const line of lines) {
        const branch = clipped(line.from, line.to, radius);
        if (branch) branches.push(branch);
      }
    }
  return branches;
}

export function twigsOf(
  { from, to }: Branch,
  i: number,
  every = 0.4,
  size = 1,
): Twig[] {
  const run = to.clone().sub(from);
  const long = run.length();
  const way = run.divideScalar(Math.max(long, 1e-3));
  const across = new Vector2(-way.y, way.x);
  const count = Math.floor(long / every);
  return Array.from({ length: count }, (_, k) => {
    const seed = i * 31.7 + k;
    const root = from
      .clone()
      .addScaledVector(way, (k + 0.4 + chance(seed) * 0.4) * (long / count));
    const lean = 0.75 + chance(seed + 0.3) * 0.5;
    const side = k % 2 ? 1 : -1;
    const reach = (0.8 + chance(seed + 0.6) * 1.9) * size;
    const tip = root
      .clone()
      .addScaledVector(way, Math.cos(lean) * reach)
      .addScaledVector(across, side * Math.sin(lean) * reach);
    return { root, tip, seed };
  });
}
