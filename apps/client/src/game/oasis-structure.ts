import { Vector3 } from "three";
import type { Point } from "./desert-frame.ts";
import { type Paint, painted } from "./street-pit.ts";
import type { Builder } from "./training-layout.ts";

export function sheet(
  mesh: Builder,
  point: (u: number, v: number) => Point,
  columns: number,
  rows: number,
  outer: Paint,
  inner: Paint,
) {
  const points = Array.from({ length: rows + 1 }, (_, r) =>
    Array.from(
      { length: columns + 1 },
      (_, c) => new Vector3(...point(c / columns, r / rows)),
    ),
  );
  const at = (c: number, r: number) => points[r]?.[c] ?? new Vector3();
  for (const [paint, sign] of [
    [outer, 1],
    [inner, -1],
  ] as const) {
    const first = mesh.count;
    const finish = painted(paint);
    points.forEach((row, r) => {
      row.forEach((p, c) => {
        const across = at(Math.min(columns, c + 1), r)
          .clone()
          .sub(at(Math.max(0, c - 1), r));
        const depth = at(c, Math.min(rows, r + 1))
          .clone()
          .sub(at(c, Math.max(0, r - 1)));
        const normal = depth.cross(across).normalize().multiplyScalar(sign);
        mesh.vertex(p.toArray(), normal.toArray(), finish);
      });
    });
    mesh.grid(rows + 1, columns + 1, first, sign < 0);
  }
}
