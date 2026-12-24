import * as THREE from "three/webgpu";
import { Vector2 } from "three";

export type Rgb = [number, number, number];
export type Spot = [number, number];

export interface Finish {
  kind: number;
  tint: Rgb;
  glow?: number;
}

interface Course {
  loop?: boolean;
  base?: number;
  top?: number;
  from?: number;
}

export const kinds = {
  plain: 0,
  plinth: 1,
  slab: 2,
  floor: 3,
  soffit: 4,
  water: 5,
  paving: 6,
  lit: 7,
  road: 8,
};
export const white: Rgb = [1, 1, 1];
export const steel: Rgb = [0.63, 0.6, 0.55];
export const dark: Rgb = [0.035, 0.036, 0.04];
export const cream: Rgb = [0.52, 0.49, 0.43];
export const plain = (tint: Rgb, glow = 0): Finish => ({
  kind: kinds.plain,
  tint,
  glow,
});
export const washed = (tint: Rgb, glow: number): Finish => ({
  kind: kinds.lit,
  tint,
  glow,
});
const up = new THREE.Vector3(0, 1, 0);
const plinthSides = 128;
const halves = [
  [0, 1, 2],
  [0, 2, 3],
];

export function at(p: Vector2, y: number): THREE.Vector3 {
  return new THREE.Vector3(p.x, y, p.y);
}

export function pairsOf<T>(list: T[], closed: boolean): [T, T, number][] {
  const out: [T, T, number][] = [];
  list.forEach((a, i) => {
    const b = list[(i + 1) % list.length];
    if (b !== undefined && (closed || i + 1 < list.length)) out.push([a, b, i]);
  });
  return out;
}

export function axesOf(way: THREE.Vector3): [THREE.Vector3, THREE.Vector3] {
  const helper = Math.abs(way.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : up;
  const side = new THREE.Vector3().crossVectors(way, helper).normalize();
  return [side, new THREE.Vector3().crossVectors(side, way)];
}

export class Kit {
  private readonly position: number[] = [];
  private readonly normal: number[] = [];
  private readonly face: number[] = [];
  private readonly mark: number[] = [];
  private readonly tint: number[] = [];
  private readonly index: number[] = [];

  corner(p: THREE.Vector3, n: THREE.Vector3, spot: Spot, finish: Finish) {
    this.position.push(p.x, p.y, p.z);
    this.normal.push(n.x, n.y, n.z);
    this.face.push(...spot);
    this.mark.push(finish.kind, finish.glow ?? 0);
    this.tint.push(...finish.tint);
    return this.position.length / 3 - 1;
  }

  quad(
    corners: THREE.Vector3[],
    spots: Spot[],
    finish: Finish,
    normals?: THREE.Vector3[],
  ) {
    const [a, b, , d] = corners;
    if (!a || !b || !d) return;
    const flat = new THREE.Vector3()
      .crossVectors(b.clone().sub(a), d.clone().sub(a))
      .normalize();
    const [i = 0, j = 0, k = 0, l = 0] = corners.map((p, c) =>
      this.corner(p, normals?.[c] ?? flat, spots[c] ?? [0, 0], finish),
    );
    this.index.push(i, j, k, i, k, l);
  }

  wall(
    line: Vector2[],
    [low, high]: Spot,
    finish: Finish,
    { loop = true, base = low, top = high, from = 0 }: Course = {},
  ) {
    let walked = from;
    for (const [a, b] of pairsOf(line, loop)) {
      const next = walked + a.distanceTo(b);
      this.quad(
        [at(a, low), at(b, low), at(b, high), at(a, high)],
        [
          [walked, base],
          [next, base],
          [next, top],
          [walked, top],
        ],
        finish,
      );
      walked = next;
    }
  }

  flat(ring: Vector2[], y: number, facing: number, finish: Finish) {
    const n = up.clone().multiplyScalar(facing);
    const faces =
      ring.length === 4 ? halves : THREE.ShapeUtils.triangulateShape(ring, []);
    const first = this.position.length / 3;
    for (const p of ring) this.corner(at(p, y), n, [p.x, p.y], finish);
    for (const face of faces) {
      const [p, q, r] = face.map((k) => ring[k]);
      if (!p || !q || !r) continue;
      const turn = q.clone().sub(p).cross(r.clone().sub(p)) * facing;
      const order = turn < 0 ? face : face.toReversed();
      this.index.push(...order.map((k) => first + k));
    }
  }

  lip(outer: Vector2[], inner: Vector2[], y: number, finish: Finish) {
    const rings = pairsOf(inner, true);
    pairsOf(outer, true).forEach(([a, b], i) => {
      const [c, d] = rings[i] ?? [a, b];
      this.quad(
        [at(a, y), at(b, y), at(d, y), at(c, y)],
        [a, b, d, c].map((p): Spot => [p.x, p.y]),
        finish,
        [up, up, up, up],
      );
    });
  }

  beam(a: THREE.Vector3, b: THREE.Vector3, size: Spot, finish: Finish) {
    const way = b.clone().sub(a).normalize();
    const [side, lift] = axesOf(way);
    const long = a.distanceTo(b);
    const rim = [
      [1, 1],
      [-1, 1],
      [-1, -1],
      [1, -1],
    ].map(([s = 0, t = 0]) =>
      side
        .clone()
        .multiplyScalar((s * size[0]) / 2)
        .addScaledVector(lift, (t * size[1]) / 2),
    );
    for (const [p, q] of pairsOf(rim, true))
      this.quad(
        [
          a.clone().add(q),
          a.clone().add(p),
          b.clone().add(p),
          b.clone().add(q),
        ],
        [
          [0, 0],
          [0, 0.3],
          [long, 0.3],
          [long, 0],
        ],
        finish,
        [p, p, p, p].map(() => p.clone().add(q).normalize()),
      );
  }

  block(
    centre: THREE.Vector3,
    half: Spot,
    turn: number,
    tall: number,
    finish: Finish,
  ) {
    const run = new Vector2(Math.cos(turn), Math.sin(turn));
    const across = new Vector2(-run.y, run.x);
    const middle = new Vector2(centre.x, centre.z);
    const ring = [
      [-1, -1],
      [-1, 1],
      [1, 1],
      [1, -1],
    ].map(([s = 0, t = 0]) =>
      middle
        .clone()
        .addScaledVector(run, s * half[0])
        .addScaledVector(across, t * half[1]),
    );
    this.wall(ring, [centre.y, centre.y + tall], finish);
    this.flat(ring, centre.y + tall, 1, finish);
  }

  geometry(): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry();
    for (const [name, values, size] of [
      ["position", this.position, 3],
      ["normal", this.normal, 3],
      ["uv", this.face, 2],
      ["uv1", this.mark, 2],
      ["tint", this.tint, 3],
    ] as const)
      geometry.setAttribute(
        name,
        new THREE.Float32BufferAttribute(values, size),
      );
    geometry.setIndex(this.index);
    geometry.computeBoundingSphere();
    return geometry;
  }
}

export interface Lookout {
  centre: Vector2;
  radius: number;
  ring: Vector2[];
}

export function circle(centre: Vector2, radius: number, sides = plinthSides) {
  return Array.from({ length: sides }, (_, k) =>
    polar(centre, radius, (-2 * Math.PI * k) / sides),
  );
}

export function polar(centre: Vector2, radius: number, angle: number): Vector2 {
  return new Vector2(
    centre.x + Math.cos(angle) * radius,
    centre.y + Math.sin(angle) * radius,
  );
}

export function arc(centre: Vector2, radius: number, from: number, to: number) {
  const count = Math.max(2, Math.ceil((Math.abs(to - from) * radius) / 1.5));
  return Array.from({ length: count }, (_, k) =>
    polar(centre, radius, from + ((to - from) * k) / (count - 1)),
  );
}

export function spaced(
  line: Vector2[],
  every: number,
  loop: boolean,
): Vector2[] {
  return pairsOf(line, loop).flatMap(([a, b]) => {
    const count = Math.max(1, Math.round(a.distanceTo(b) / every));
    return Array.from({ length: count }, (_, k) =>
      a.clone().lerp(b, k / count),
    );
  });
}

export function rail(kit: Kit, feet: THREE.Vector3[], closed: boolean) {
  const raised = (p: THREE.Vector3) => p.clone().setY(p.y + 1.08);
  for (const [a, b] of pairsOf(feet, closed)) {
    kit.beam(a, raised(a), [0.055, 0.055], plain(dark));
    kit.beam(raised(a), raised(b), [0.035, 0.035], plain(steel));
  }
}

export function stepped(kit: Kit, foot: Vector2[], tops: number[]) {
  for (const [a, b, i] of pairsOf(foot, false)) {
    const top = tops[i] ?? 0;
    kit.wall(
      [b, a],
      [-0.2, top],
      { kind: kinds.slab, tint: white },
      { loop: false },
    );
    kit.beam(at(a, top), at(b, top), [0.3, 0.1], plain(cream));
  }
}
