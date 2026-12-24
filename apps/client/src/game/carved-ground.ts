import * as THREE from "three/webgpu";
import type { Part } from "./training-layout.ts";

type Point = [number, number];
export type Corner = number[];

interface Box {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

interface Edge extends Box {
  a: Point;
  b: Point;
}

const thin = 1e-6;

const boxOf = (spots: number[][], z: number): Box => {
  const box = {
    minX: Infinity,
    maxX: -Infinity,
    minZ: Infinity,
    maxZ: -Infinity,
  };
  for (const spot of spots) {
    const [across = 0, deep = 0] = [spot[0], spot[z]];
    box.minX = Math.min(box.minX, across);
    box.maxX = Math.max(box.maxX, across);
    box.minZ = Math.min(box.minZ, deep);
    box.maxZ = Math.max(box.maxZ, deep);
  }
  return box;
};

const apart = (one: Box, other: Box) =>
  one.maxX < other.minX ||
  one.minX > other.maxX ||
  one.maxZ < other.minZ ||
  one.minZ > other.maxZ;

const sideOf = ({ a, b }: { a: Point; b: Point }, x: number, z: number) =>
  (b[0] - a[0]) * (z - a[1]) - (b[1] - a[1]) * (x - a[0]);

function meets(piece: Corner[], edge: Edge): boolean {
  const along = (p: Point, q: Corner, r: Corner) => {
    const [qx = 0, , qz = 0] = q;
    const [rx = 0, , rz = 0] = r;
    return (rx - qx) * (p[1] - qz) - (rz - qz) * (p[0] - qx);
  };
  const within = (p: Point) => {
    const signs = piece.map((q, i) =>
      Math.sign(along(p, q, piece[(i + 1) % piece.length] ?? q)),
    );
    return signs.every((v) => v >= 0) || signs.every((v) => v <= 0);
  };
  if (within(edge.a) || within(edge.b)) return true;
  return piece.some((q, i) => {
    const r = piece[(i + 1) % piece.length] ?? q;
    const across =
      sideOf(edge, q[0] ?? 0, q[2] ?? 0) * sideOf(edge, r[0] ?? 0, r[2] ?? 0);
    return across < 0 && along(edge.a, q, r) * along(edge.b, q, r) < 0;
  });
}

function halved(piece: Corner[], edge: Edge): Corner[][] {
  const near: Corner[] = [];
  const far: Corner[] = [];
  const size = Math.hypot(edge.b[0] - edge.a[0], edge.b[1] - edge.a[1]);
  const gap = (q: Corner) => sideOf(edge, q[0] ?? 0, q[2] ?? 0) / size;
  piece.forEach((q, i) => {
    const r = piece[(i + 1) % piece.length] ?? q;
    const [a, b] = [gap(q), gap(r)];
    if (a >= -thin) near.push(q);
    if (a <= thin) far.push(q);
    if ((a > thin && b < -thin) || (a < -thin && b > thin)) {
      const t = a / (a - b);
      const cut = q.map((v, k) => v + ((r[k] ?? 0) - v) * t);
      near.push(cut);
      far.push(cut);
    }
  });
  return [near, far].filter((part) => part.length > 2);
}

export class Ring {
  readonly box: Box;
  private readonly edges: Edge[];

  constructor(points: Point[]) {
    this.box = boxOf(points, 1);
    this.edges = points.flatMap((a, i) => {
      const b = points[(i + 1) % points.length] ?? a;
      return Math.hypot(b[0] - a[0], b[1] - a[1]) > thin
        ? [{ a, b, ...boxOf([a, b], 1) }]
        : [];
    });
  }

  contains(x: number, z: number): boolean {
    let odd = false;
    for (const { a, b } of this.edges)
      if (
        a[1] > z !== b[1] > z &&
        x < a[0] + ((z - a[1]) * (b[0] - a[0])) / (b[1] - a[1])
      )
        odd = !odd;
    return odd;
  }

  split(piece: Corner[]): { within: Corner[][]; beyond: Corner[][] } {
    const box = boxOf(piece, 2);
    if (apart(box, this.box)) return { within: [], beyond: [piece] };
    let pieces = [piece];
    for (const edge of this.edges)
      if (!apart(edge, box))
        pieces = pieces.flatMap((part) =>
          meets(part, edge) ? halved(part, edge) : [part],
        );
    const within: Corner[][] = [];
    const beyond: Corner[][] = [];
    for (const part of pieces) {
      const mean = (k: number) =>
        part.reduce((sum, q) => sum + (q[k] ?? 0), 0) / part.length;
      (this.contains(mean(0), mean(2)) ? within : beyond).push(part);
    }
    return within.length === 0
      ? { within, beyond: [piece] }
      : { within, beyond };
  }
}

function layoutOf(geometry: THREE.BufferGeometry) {
  let from = 0;
  const names = Object.keys(geometry.attributes);
  return [...new Set(["position", ...names])].map((name) => {
    const attribute = geometry.getAttribute(name);
    const start = from;
    from += attribute.itemSize;
    return { name, attribute, start };
  });
}

function clear(position: Attribute, box: Box, face: number[]): boolean {
  let [minX, maxX, minZ, maxZ] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const v of face) {
    minX = Math.min(minX, position.getX(v));
    maxX = Math.max(maxX, position.getX(v));
    minZ = Math.min(minZ, position.getZ(v));
    maxZ = Math.max(maxZ, position.getZ(v));
  }
  return apart({ minX, maxX, minZ, maxZ }, box);
}

export function carve(geometry: THREE.BufferGeometry, ring: Ring): void {
  const index = geometry.getIndex();
  if (!index) return;
  const layout = layoutOf(geometry);
  const position = geometry.getAttribute("position");
  const corner = (v: number): Corner =>
    layout.flatMap(({ attribute }) =>
      Array.from({ length: attribute.itemSize }, (_, c) =>
        attribute.getComponent(v, c),
      ),
    );
  const triangles = Array.from(index.array);
  const extra: Corner[] = [];
  const added: number[] = [];
  for (let i = 0; i + 2 < triangles.length; i += 3) {
    const face = triangles.slice(i, i + 3);
    if (clear(position, ring.box, face)) continue;
    const { within, beyond } = ring.split(face.map(corner));
    if (within.length === 0) continue;
    triangles.fill(face[0] ?? 0, i, i + 3);
    for (const piece of beyond) {
      const first = position.count + extra.length;
      extra.push(...piece);
      for (let k = 2; k < piece.length; k++)
        added.push(first, first + k - 1, first + k);
    }
  }
  for (const { name, attribute, start } of layout) {
    const values = extra.flatMap((q) =>
      q.slice(start, start + attribute.itemSize),
    );
    geometry.setAttribute(name, lengthened(attribute, values));
  }
  geometry.setIndex(triangles.concat(added));
}

type Attribute = THREE.BufferAttribute | THREE.InterleavedBufferAttribute;

function lengthened(attribute: Attribute, values: ArrayLike<number>) {
  const { count, itemSize } = attribute;
  const array = new Float32Array(count * itemSize + values.length);
  if (
    attribute instanceof THREE.BufferAttribute &&
    attribute.array instanceof Float32Array
  )
    array.set(attribute.array);
  else
    for (let v = 0; v < count; v++)
      for (let c = 0; c < itemSize; c++)
        array[v * itemSize + c] = attribute.getComponent(v, c);
  array.set(values, count * itemSize);
  return new THREE.BufferAttribute(array, itemSize);
}

export function dropFaces(
  geometry: THREE.BufferGeometry,
  corners: number,
  gone: (x: number, z: number) => boolean,
): void {
  const index = geometry.getIndex();
  const position = geometry.getAttribute("position");
  if (!index) return;
  const lost = new Map<number, boolean>();
  const isLost = (face: number) => {
    const known = lost.get(face);
    if (known !== undefined) return known;
    let [x, z] = [0, 0];
    for (let k = 0; k < corners; k++) {
      x += position.getX(face * corners + k) / corners;
      z += position.getZ(face * corners + k) / corners;
    }
    const found = gone(x, z);
    lost.set(face, found);
    return found;
  };
  const kept: number[] = [];
  for (let i = 0; i + 2 < index.count; i += 3)
    if (!isLost(Math.floor(index.getX(i) / corners)))
      kept.push(index.getX(i), index.getX(i + 1), index.getX(i + 2));
  geometry.setIndex(kept);
}

export function emptyGeometry(): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  for (const [name, size] of [
    ["position", 3],
    ["normal", 3],
    ["uv", 2],
  ] as const)
    geometry.setAttribute(
      name,
      new THREE.BufferAttribute(new Float32Array(0), size),
    );
  return geometry;
}

export function joinPart(geometry: THREE.BufferGeometry, part: Part): void {
  const first = geometry.getAttribute("position").count;
  const index = geometry.getIndex();
  const sets: [string, Float32Array | undefined][] = [
    ["position", part.position],
    ["normal", part.normal],
    ...part.uvs.map((set, k): [string, Float32Array] => [
      k === 0 ? "uv" : `uv${String(k)}`,
      set,
    ]),
  ];
  for (const [name, values] of sets)
    if (values && name in geometry.attributes)
      geometry.setAttribute(
        name,
        lengthened(geometry.getAttribute(name), values),
      );
  geometry.setIndex([
    ...Array.from(index?.array ?? []),
    ...Array.from(part.index, (v) => v + first),
  ]);
  geometry.computeBoundingSphere();
  geometry.computeBoundingBox();
}
