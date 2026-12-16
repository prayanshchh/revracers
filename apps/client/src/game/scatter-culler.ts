import * as THREE from "three/webgpu";

const nearMargin = 60;
const staleShare = 0.25;

interface SphereTest {
  intersectsSphere(sphere: THREE.Sphere): boolean;
}

const hidden = 0;
const behind = 1;
const ahead = 2;

interface Patch {
  sphere: THREE.Sphere;
  from: number;
  size: number;
  at: number;
  zone: number;
  needed: number;
}

interface Column {
  attribute: THREE.BufferAttribute;
  source: Float32Array;
}

export interface Scatter {
  mesh: THREE.Mesh;
  attributes: THREE.BufferAttribute[];
  cell: number;
  bound(instance: number, sphere: THREE.Sphere): void;
}

const placedAt = new THREE.Matrix4();

export function scatterOf(
  mesh: THREE.InstancedMesh,
  cell: number,
  tints: THREE.BufferAttribute[] = [],
): Scatter {
  if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
  const shape = mesh.geometry.boundingSphere as THREE.Sphere;
  return {
    mesh,
    attributes: [mesh.instanceMatrix, ...tints],
    cell,
    bound: (instance, sphere) => {
      mesh.getMatrixAt(instance, placedAt);
      sphere.copy(shape).applyMatrix4(placedAt);
    },
  };
}

interface Cell {
  instances: number[];
  box: THREE.Box3;
}

function cellsOf(scatter: Scatter, count: number): Cell[] {
  const cells = new Map<string, Cell>();
  const sphere = new THREE.Sphere();
  const box = new THREE.Box3();
  for (let i = 0; i < count; i++) {
    scatter.bound(i, sphere);
    const key = [sphere.center.x, sphere.center.z]
      .map((at) => Math.floor(at / scatter.cell))
      .join("|");
    const cell = cells.get(key) ?? { instances: [], box: new THREE.Box3() };
    cell.instances.push(i);
    cell.box.union(sphere.getBoundingBox(box));
    cells.set(key, cell);
  }
  return [...cells.values()];
}

export class ScatterCuller {
  private readonly mesh: THREE.Mesh;
  private readonly patches: Patch[] = [];
  private readonly columns: Column[];
  private readonly reach = new THREE.Sphere();
  private near: number;
  private total: number;

  constructor(scatter: Scatter) {
    const { mesh, attributes } = scatter;
    this.mesh = mesh;
    const count = attributes[0]?.count ?? 0;
    const order: number[] = [];
    for (const { instances, box } of cellsOf(scatter, count)) {
      this.patches.push({
        sphere: box.getBoundingSphere(new THREE.Sphere()),
        from: order.length,
        size: instances.length,
        at: order.length,
        zone: ahead,
        needed: ahead,
      });
      for (const instance of instances) order.push(instance);
    }
    this.columns = attributes.map((attribute) => {
      const { itemSize } = attribute;
      const array = attribute.array as Float32Array;
      const source = new Float32Array(array.length);
      order.forEach((instance, i) => {
        source.set(
          array.subarray(instance * itemSize, (instance + 1) * itemSize),
          i * itemSize,
        );
      });
      array.set(source);
      return { attribute, source };
    });
    this.near = count;
    this.total = count;
    mesh.frustumCulled = false;
  }

  bake(): void {
    for (const { sphere } of this.patches)
      sphere.applyMatrix4(this.mesh.matrixWorld);
  }

  keep(kept: Set<unknown>): void {
    for (const { attribute } of this.columns) kept.add(attribute);
  }

  focus(mirror: boolean): void {
    this.show(mirror ? this.total : this.near);
  }

  update(seen: SphereTest, forward: SphereTest): void {
    if (!this.outgrown(seen, forward)) return;
    for (const patch of this.patches) {
      this.reach.copy(patch.sphere);
      this.reach.radius += nearMargin;
      patch.needed = zoneOf(this.reach, seen, forward);
    }
    this.lay();
    this.show(this.near);
  }

  private outgrown(seen: SphereTest, forward: SphereTest): boolean {
    let stale = 0;
    for (const { sphere, zone, size } of this.patches) {
      const needed = zoneOf(sphere, seen, forward);
      if (needed > zone) return true;
      if (zone === ahead && needed < zone) stale += size;
    }
    return stale > this.near * staleShare;
  }

  private lay(): void {
    const changed = { first: Infinity, end: 0 };
    this.near = this.place(ahead, 0, changed);
    this.total = this.place(behind, this.near, changed);
    for (const patch of this.patches) patch.zone = patch.needed;
    if (changed.end <= changed.first) return;
    for (const { attribute } of this.columns) {
      const { itemSize } = attribute;
      attribute.addUpdateRange(
        changed.first * itemSize,
        (changed.end - changed.first) * itemSize,
      );
      attribute.needsUpdate = true;
    }
  }

  private place(
    zone: number,
    start: number,
    changed: { first: number; end: number },
  ): number {
    let at = start;
    for (const patch of this.patches) {
      if (patch.needed !== zone) continue;
      if (patch.zone === hidden || patch.at !== at) {
        this.copy(patch, at);
        changed.first = Math.min(changed.first, at);
        changed.end = Math.max(changed.end, at + patch.size);
      }
      patch.at = at;
      at += patch.size;
    }
    return at;
  }

  private copy(patch: Patch, at: number): void {
    for (const { attribute, source } of this.columns) {
      const { itemSize } = attribute;
      (attribute.array as Float32Array).set(
        source.subarray(
          patch.from * itemSize,
          (patch.from + patch.size) * itemSize,
        ),
        at * itemSize,
      );
    }
  }

  private show(count: number): void {
    const { mesh } = this;
    if (mesh instanceof THREE.InstancedMesh) mesh.count = count;
    else (mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = count;
    mesh.visible = count > 0;
  }
}

function zoneOf(
  sphere: THREE.Sphere,
  seen: SphereTest,
  forward: SphereTest,
): number {
  if (forward.intersectsSphere(sphere)) return ahead;
  return seen.intersectsSphere(sphere) ? behind : hidden;
}
