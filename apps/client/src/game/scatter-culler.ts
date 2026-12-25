import * as THREE from "three/webgpu";
import type { SphereTest } from "./cell-set.ts";
import type { Restore } from "./session-state.ts";
import { welded } from "./weld.ts";

const nearMargin = 60;
const staleShare = 0.25;

const ahead = 1;
const behind = 2;
const both = ahead | behind;
const layout = [ahead, both, behind];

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
  mesh.geometry = welded(mesh.geometry);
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

interface Span {
  from: number;
  end: number;
}

type Ranged = THREE.Mesh & { firstInstance?: number };

export class ScatterCuller {
  private readonly mesh: Ranged;
  private readonly patches: Patch[] = [];
  private readonly columns: Column[];
  private readonly reach = new THREE.Sphere();
  private readonly main: Span;
  private readonly mirror: Span;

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
        zone: both,
        needed: both,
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
    this.main = { from: 0, end: count };
    this.mirror = { from: 0, end: count };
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
    this.show(mirror ? this.mirror : this.main);
  }

  update(forward: SphereTest, backward: SphereTest): void {
    if (!this.outgrown(forward, backward)) return;
    for (const patch of this.patches) {
      this.reach.copy(patch.sphere);
      this.reach.radius += nearMargin;
      patch.needed = zoneOf(this.reach, forward, backward);
    }
    this.lay();
    this.show(this.main);
  }

  remember(): Restore {
    return () => {
      for (const patch of this.patches) patch.needed = both;
      this.lay();
      this.show(this.main);
    };
  }

  private outgrown(forward: SphereTest, backward: SphereTest): boolean {
    let staleAhead = 0;
    let staleBehind = 0;
    for (const { sphere, zone, size } of this.patches) {
      const needed = zoneOf(sphere, forward, backward);
      if (needed & ~zone) return true;
      const spare = zone & ~needed;
      if (spare & ahead) staleAhead += size;
      if (spare & behind) staleBehind += size;
    }
    const { main, mirror } = this;
    return (
      staleAhead > (main.end - main.from) * staleShare ||
      staleBehind > (mirror.end - mirror.from) * staleShare
    );
  }

  private lay(): void {
    const changed = { from: Infinity, end: 0 };
    const ends = [0];
    for (const zone of layout)
      ends.push(this.place(zone, ends[ends.length - 1] ?? 0, changed));
    const [, onlyAhead = 0, shared = 0, total = 0] = ends;
    this.main.end = shared;
    this.mirror.from = onlyAhead;
    this.mirror.end = total;
    for (const patch of this.patches) patch.zone = patch.needed;
    if (changed.end <= changed.from) return;
    for (const { attribute } of this.columns) {
      const { itemSize } = attribute;
      attribute.addUpdateRange(
        changed.from * itemSize,
        (changed.end - changed.from) * itemSize,
      );
      attribute.needsUpdate = true;
    }
  }

  private place(zone: number, start: number, changed: Span): number {
    let at = start;
    for (const patch of this.patches) {
      if (patch.needed !== zone) continue;
      if (patch.zone === 0 || patch.at !== at) {
        this.copy(patch, at);
        changed.from = Math.min(changed.from, at);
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

  private show({ from, end }: Span): void {
    const { mesh } = this;
    const count = end - from;
    mesh.firstInstance = from;
    if (mesh instanceof THREE.InstancedMesh) mesh.count = count;
    else (mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = count;
    mesh.visible = count > 0;
  }
}

function zoneOf(
  sphere: THREE.Sphere,
  forward: SphereTest,
  backward: SphereTest,
): number {
  return (
    (forward.intersectsSphere(sphere) ? ahead : 0) |
    (backward.intersectsSphere(sphere) ? behind : 0)
  );
}
