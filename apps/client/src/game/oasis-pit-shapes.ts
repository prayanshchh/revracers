import { Vector3 } from "three";
import type { Kit, Spot } from "./oasis-pit-kit.ts";
import type { Builder } from "./training-layout.ts";

type Finish = number[][];

function ring(
  out: Builder,
  centre: Vector3,
  [side, rise]: [Vector3, Vector3],
  radius: number,
  sides: number,
  uv: Finish,
) {
  for (let k = 0; k <= sides; k++) {
    const angle = (k / sides) * Math.PI * 2;
    const normal = side
      .clone()
      .multiplyScalar(Math.cos(angle))
      .addScaledVector(rise, Math.sin(angle));
    out.vertex(
      centre.clone().addScaledVector(normal, radius).toArray(),
      normal.toArray(),
      uv,
    );
  }
}

export function tube(
  kit: Kit,
  path: Spot[],
  radius: number,
  uv: Finish,
  sides = 6,
) {
  const points = path.map((spot) => new Vector3(...kit.point(spot)));
  const first = kit.out.count;
  let side = new Vector3();
  points.forEach((point, k) => {
    const before = points[Math.max(0, k - 1)] ?? point;
    const after = points[Math.min(points.length - 1, k + 1)] ?? point;
    const run = after.clone().sub(before).normalize();
    if (k === 0)
      side =
        new Vector3(0, 1, 0).cross(run).lengthSq() > 0.01
          ? new Vector3(0, 1, 0).cross(run).normalize()
          : new Vector3(1, 0, 0).cross(run).normalize();
    side.addScaledVector(run, -side.dot(run)).normalize();
    const rise = run.clone().cross(side);
    ring(kit.out, point, [side.clone(), rise], radius, sides, uv);
  });
  kit.out.grid(points.length, sides + 1, first, true);
}

export function disc(
  kit: Kit,
  [s, l, h]: Spot,
  [axisS, axisL]: [number, number],
  [radius, half]: [number, number],
  uv: Finish,
  sides = 12,
) {
  const a = new Vector3(...kit.point([s - axisS * half, l - axisL * half, h]));
  const b = new Vector3(...kit.point([s + axisS * half, l + axisL * half, h]));
  const run = b.clone().sub(a).normalize();
  const rise = new Vector3(0, 1, 0);
  const side = rise.clone().cross(run).normalize();
  const first = kit.out.count;
  for (const point of [a, b])
    ring(kit.out, point, [side, run.clone().cross(side)], radius, sides, uv);
  kit.out.grid(2, sides + 1, first, true);
  for (const [point, way] of [
    [a, -1],
    [b, 1],
  ] as const) {
    const normal = run.clone().multiplyScalar(way).toArray();
    const centre = kit.out.count;
    kit.out.vertex(point.toArray(), normal, uv);
    for (let k = 0; k <= sides; k++) {
      const angle = (k / sides) * Math.PI * 2;
      kit.out.vertex(
        point
          .clone()
          .addScaledVector(side, Math.cos(angle) * radius)
          .addScaledVector(run.clone().cross(side), Math.sin(angle) * radius)
          .toArray(),
        normal,
        uv,
      );
    }
    for (let k = 1; k <= sides; k++)
      if (way > 0) kit.out.index.push(centre, centre + k, centre + k + 1);
      else kit.out.index.push(centre, centre + k + 1, centre + k);
  }
}

export function prism(
  kit: Kit,
  [s0, s1]: [number, number],
  outline: [number, number][],
  uv: Finish,
) {
  const at = (s: number) =>
    outline.map(([l, h]) => new Vector3(...kit.point([s, l, h])));
  const near = at(s0);
  const far = at(s1);
  const middle = [...near, ...far]
    .reduce((sum, p) => sum.add(p), new Vector3())
    .divideScalar(near.length * 2);
  const face = (points: Vector3[]) => {
    const [a, b, c] = points;
    if (!a || !b || !c) return;
    const normal = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
    const centre = points
      .reduce((sum, p) => sum.add(p), new Vector3())
      .divideScalar(points.length);
    const outward = normal.dot(centre.sub(middle)) >= 0;
    const list = outward ? points : [...points].reverse();
    if (!outward) normal.negate();
    const first = kit.out.count;
    for (const p of list) kit.out.vertex(p.toArray(), normal.toArray(), uv);
    for (let k = 1; k + 1 < list.length; k++)
      kit.out.index.push(first, first + k, first + k + 1);
  };
  face(near);
  face(far);
  near.forEach((p, k) => {
    const n = (k + 1) % near.length;
    const q = near[n];
    const r = far[n];
    const o = far[k];
    if (q && r && o) face([p, q, r, o]);
  });
}
