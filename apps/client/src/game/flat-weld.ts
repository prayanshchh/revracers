import * as THREE from "three/webgpu";
import { varying } from "three/tsl";

type Attributes = [string, THREE.BufferAttribute][];

interface Corner {
  place: string;
  face: string;
  source: number;
}

interface Vertex {
  source: number;
  face: string | null;
}

function rowKey(attributes: Attributes, vertex: number): string {
  return attributes
    .flatMap(([, { array, itemSize }]) =>
      Array.from(array.subarray(vertex * itemSize, (vertex + 1) * itemSize)),
    )
    .join();
}

function cornersOf(
  geometry: THREE.BufferGeometry,
  smooth: Attributes,
  flat: Attributes,
): Corner[] {
  const { index } = geometry;
  const count = index?.count ?? geometry.getAttribute("position").count;
  return Array.from({ length: count }, (_, i) => {
    const source = index ? index.getX(i) : i;
    return {
      place: rowKey(smooth, source),
      face: rowKey(flat, source),
      source,
    };
  });
}

class Welder {
  readonly vertices: Vertex[] = [];
  private readonly at = new Map<string, number[]>();
  private readonly uses = new Map<string, number>();

  constructor(private readonly corners: Corner[]) {
    for (const { place, face } of corners) {
      const key = `${place}|${face}`;
      this.uses.set(key, (this.uses.get(key) ?? 0) + 1);
    }
  }

  private held({ place }: Corner): number[] {
    const list = this.at.get(place) ?? [];
    this.at.set(place, list);
    return list;
  }

  private find(corner: Corner, face: string | null): number | undefined {
    return this.held(corner).find((id) => this.vertices[id]?.face === face);
  }

  private make(corner: Corner, face: string | null): number {
    const id = this.vertices.push({ source: corner.source, face }) - 1;
    this.held(corner).push(id);
    return id;
  }

  private lead(triangle: Corner[]): [number, number] {
    const order = triangle
      .map((corner, k) => ({
        corner,
        k,
        uses: this.uses.get(`${corner.place}|${corner.face}`) ?? 0,
      }))
      .sort((a, b) => b.uses - a.uses);
    for (const { corner, k } of order) {
      const id = this.find(corner, corner.face);
      if (id !== undefined) return [k, id];
    }
    for (const { corner, k } of order) {
      const id = this.find(corner, null);
      const vertex = id === undefined ? undefined : this.vertices[id];
      if (id === undefined || !vertex) continue;
      vertex.face = corner.face;
      vertex.source = corner.source;
      return [k, id];
    }
    const [first] = order;
    if (!first) throw new Error("a triangle has no corners");
    return [first.k, this.make(first.corner, first.corner.face)];
  }

  index(): number[] {
    for (const corner of this.corners)
      if (this.held(corner).length === 0) this.make(corner, null);
    const index: number[] = [];
    for (let i = 0; i < this.corners.length; i += 3) {
      const triangle = this.corners.slice(i, i + 3);
      const [k, id] = this.lead(triangle);
      index.push(id);
      for (const step of [1, 2]) {
        const corner = triangle[(k + step) % 3];
        if (corner) index.push(this.held(corner)[0] ?? 0);
      }
    }
    return index;
  }
}

export function flatWelded(
  geometry: THREE.BufferGeometry,
  perFace: string[],
): THREE.BufferGeometry {
  const named = (Object.entries(geometry.attributes) as Attributes).filter(
    ([name]) => name !== "normal",
  );
  const flat = named.filter(([name]) => perFace.includes(name));
  const smooth = named.filter(([name]) => !perFace.includes(name));
  const welder = new Welder(cornersOf(geometry, smooth, flat));
  const index = welder.index();
  const result = new THREE.BufferGeometry();
  for (const [name, { array, itemSize }] of named) {
    const values = new Float32Array(welder.vertices.length * itemSize);
    welder.vertices.forEach(({ source }, to) => {
      values.set(
        array.subarray(source * itemSize, (source + 1) * itemSize),
        to * itemSize,
      );
    });
    result.setAttribute(name, new THREE.BufferAttribute(values, itemSize));
  }
  result.setIndex(index);
  result.boundingSphere = geometry.boundingSphere;
  return result;
}

export function flatVarying(value: THREE.Node<"float">): THREE.Node<"float"> {
  return varying(value).setInterpolation(
    "flat",
  );
}
