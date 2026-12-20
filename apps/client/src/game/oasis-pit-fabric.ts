import { Vector3 } from "three";
import type { Point } from "./oasis-pit-plan.ts";
import type { Builder } from "./training-layout.ts";

export function fabricSheet(
  mesh: Builder,
  point: (perimeter: number, tip: number) => Point,
) {
  const panels = 40;
  const rings = 10;
  const rows = Array.from({ length: rings + 1 }, (_, row) =>
    Array.from(
      { length: panels + 1 },
      (_, column) => new Vector3(...point(column / panels, row / rings)),
    ),
  );
  const at = (row: number, column: number) =>
    rows[row]?.[(column + panels) % panels] ?? new Vector3();
  const first = mesh.count;
  rows.forEach((row, r) => {
    row.forEach((p, c) => {
      const run = at(r, c + 1)
        .clone()
        .sub(at(r, c - 1));
      const rise = at(Math.min(rings, r + 1), c)
        .clone()
        .sub(at(Math.max(0, r - 1), c));
      const normal = rise.cross(run).normalize();
      mesh.vertex(p.toArray(), normal.toArray(), [[c / panels, r / rings]]);
    });
  });
  mesh.grid(rings + 1, panels + 1, first);
}
