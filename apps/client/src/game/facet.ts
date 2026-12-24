import { Vector3 } from "three";
import { type Builder, up } from "./training-layout.ts";

export function facet(
  mesh: Builder,
  points: number[][],
  outward: number[],
  uvs?: number[][][],
): void {
  const [a, b, c] = points.map((p) => new Vector3(...p));
  if (!a || !b || !c) return;
  const normal = b.sub(a).cross(c.sub(a)).normalize();
  const turned = normal.dot(new Vector3(...outward)) < 0;
  if (turned) normal.negate();
  const flat = normal.toArray();
  const blank = mesh.uvs.map(() => [0, 0]);
  const first = mesh.count;
  points.forEach((p, k) => {
    mesh.vertex(p, flat, uvs?.[k] ?? blank);
  });
  for (let k = 1; k + 1 < points.length; k++)
    if (turned) mesh.index.push(first, first + k + 1, first + k);
    else mesh.index.push(first, first + k, first + k + 1);
}

const corners = [
  [-1, -1],
  [1, -1],
  [1, 1],
  [-1, 1],
];

export function shadeUnder(
  mesh: Builder,
  centre: number[],
  [along = [], across = []]: number[][],
  [long, wide]: [number, number],
): void {
  facet(
    mesh,
    corners.map(([a = 0, c = 0]) =>
      centre.map(
        (v, i) =>
          v +
          (along[i] ?? 0) * a * long +
          (across[i] ?? 0) * c * wide +
          (up[i] ?? 0) * 0.03,
      ),
    ),
    up,
    corners.map((corner) => [corner]),
  );
}
