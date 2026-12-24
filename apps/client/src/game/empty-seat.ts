import * as THREE from "three/webgpu";

const seat = new THREE.Box3(
  new THREE.Vector3(-0.15, 0.56, -0.08),
  new THREE.Vector3(0.15, 0.9, 0.23),
);

function seatless(source: THREE.BufferGeometry): THREE.BufferGeometry {
  const position = source.getAttribute("position");
  const index = source.index;
  const count = index ? index.count : position.count;
  const vertex = (i: number) => (index ? index.getX(i) : i);
  const corner = new THREE.Vector3();
  const middle = new THREE.Vector3();
  const kept: number[] = [];
  for (let i = 0; i < count; i += 3) {
    const triangle = [vertex(i), vertex(i + 1), vertex(i + 2)];
    middle.set(0, 0, 0);
    for (const v of triangle)
      middle.addScaledVector(corner.fromBufferAttribute(position, v), 1 / 3);
    if (!seat.containsPoint(middle)) kept.push(...triangle);
  }
  const geometry = new THREE.BufferGeometry();
  for (const [name, attribute] of Object.entries(source.attributes))
    geometry.setAttribute(name, attribute);
  geometry.setIndex(kept);
  geometry.boundingSphere = source.boundingSphere;
  geometry.boundingBox = source.boundingBox;
  return geometry;
}

function atlasMeshes(body: THREE.Object3D): THREE.Mesh[] {
  const found: THREE.Mesh[] = [];
  body.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const mesh = object as THREE.Mesh;
    if ((mesh.material as THREE.Material).name.endsWith("atlas"))
      found.push(mesh);
  });
  return found;
}

export class EmptySeats {
  private readonly full = new Map<THREE.Mesh, THREE.BufferGeometry>();
  private readonly emptied = new WeakMap<
    THREE.BufferGeometry,
    THREE.BufferGeometry
  >();

  private without(source: THREE.BufferGeometry): THREE.BufferGeometry {
    const made = this.emptied.get(source) ?? seatless(source);
    this.emptied.set(source, made);
    return made;
  }

  clear(bodies: THREE.Object3D[]): void {
    for (const mesh of bodies.flatMap(atlasMeshes)) {
      if (this.full.has(mesh)) continue;
      this.full.set(mesh, mesh.geometry);
      mesh.geometry = this.without(mesh.geometry);
    }
  }

  restore(): void {
    for (const [mesh, geometry] of this.full) mesh.geometry = geometry;
    this.full.clear();
  }
}
