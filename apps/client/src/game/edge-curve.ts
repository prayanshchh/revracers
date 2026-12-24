export interface EdgedPoint {
  width: number;
  left?: number;
  right?: number;
}

export type EdgeSide = "left" | "right";

export function catmull(
  a: number,
  b: number,
  c: number,
  d: number,
  t: number,
): number {
  return (
    0.5 *
    (2 * b +
      (-a + c) * t +
      (2 * a - 5 * b + 4 * c - d) * t * t +
      (-a + 3 * b - 3 * c + d) * t * t * t)
  );
}

export function edgeBetween(
  points: EdgedPoint[],
  i: number,
  t: number,
  side: EdgeSide,
): number {
  const count = points.length;
  const at = (k: number) => points[(((i + k) % count) + count) % count];
  const edge = (k: number) => at(k)?.[side] ?? (at(k)?.width ?? 0) / 2;
  const [from, to] = [edge(0), edge(1)];
  if (at(0)?.[side] === undefined || at(1)?.[side] === undefined)
    return from + (to - from) * t;
  return catmull(edge(-1), from, to, edge(2), t);
}
