import { Vector3 } from "three";
import type { Builder } from "./training-layout.ts";

export function roller(
  mesh: Builder,
  centre: number[],
  axis: number[],
  [radius, half]: [radius: number, half: number],
  sides = 18,
): void {
  const along = new Vector3(...axis).normalize();
  const lean = Math.abs(along.y) > 0.9 ? [1, 0, 0] : [0, 1, 0];
  const u = new Vector3(...lean).cross(along).normalize();
  const v = along.clone().cross(u);
  const blank = mesh.uvs.map(() => [0, 0]);
  const middle = new Vector3(...centre);
  const spoke = (k: number) => {
    const angle = (k / sides) * Math.PI * 2;
    return u
      .clone()
      .multiplyScalar(Math.cos(angle))
      .addScaledVector(v, Math.sin(angle));
  };
  const first = mesh.count;
  for (let k = 0; k <= sides; k++)
    for (const end of [-half, half])
      mesh.vertex(
        middle
          .clone()
          .addScaledVector(spoke(k), radius)
          .addScaledVector(along, end)
          .toArray(),
        spoke(k).toArray(),
        blank,
      );
  for (let k = 0; k < sides; k++) {
    const a = first + 2 * k;
    mesh.quad(a, a + 2, a + 3, a + 1);
  }
  for (const end of [-1, 1]) {
    const face = along.clone().multiplyScalar(end).toArray();
    const hub = mesh.count;
    const rim = middle.clone().addScaledVector(along, end * half);
    mesh.vertex(rim.toArray(), face, blank);
    for (let k = 0; k <= sides; k++)
      mesh.vertex(
        rim.clone().addScaledVector(spoke(k), radius).toArray(),
        face,
        blank,
      );
    for (let k = 0; k < sides; k++)
      if (end > 0) mesh.index.push(hub, hub + 1 + k, hub + 2 + k);
      else mesh.index.push(hub, hub + 2 + k, hub + 1 + k);
  }
}

export function tyre(
  dark: Builder,
  rim: Builder,
  centre: number[],
  axis: number[],
  [radius, half]: [radius: number, half: number],
): void {
  roller(dark, centre, axis, [radius, half], 20);
  roller(rim, centre, axis, [radius * 0.55, half * 1.04], 14);
  roller(dark, centre, axis, [radius * 0.2, half * 1.16], 8);
}
