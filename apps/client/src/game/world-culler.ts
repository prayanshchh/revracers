import * as THREE from "three/webgpu";
import { type Caster, CasterField, plainCaster } from "./caster-field.ts";
import {
  addRun,
  boundCell,
  type Cell,
  cellKey,
  CellSet,
  pointsOf,
  type Position,
  type SphereTest,
} from "./cell-set.ts";
import { type Scatter, ScatterCuller, scatterOf } from "./scatter-culler.ts";
import { rememberFields, type Restore } from "./session-state.ts";

const minTriangles = 5000;
const compactTriangles = 15000;
const aheadMargin = 60;
const smallMeshRadius = 300;
const smallCell = 60;
const largeCell = 80;
const cellsAcross = 96;
const scatterCell = 80;

export interface ShadowView extends SphereTest {
  needsUpdate?(): boolean;
}

export function frustumContains(
  frustum: THREE.Frustum,
  sphere: THREE.Sphere,
): boolean {
  for (const plane of frustum.planes)
    if (plane.distanceToPoint(sphere.center) < sphere.radius) return false;
  return true;
}

export interface Follower {
  bake(): void;
  cull(forward: SphereTest): void;
  focus(mirror: boolean): void;
}

const viewGroups = 6;
const splitGap = 12000;
const narrowCellLimit = 4096;

function seenSpans(cells: Cell[], stamp: number): [number, number][] {
  const spans: [number, number][] = [];
  for (const cell of cells) {
    if (cell.seen !== stamp) continue;
    const { first: start, end } = cell;
    const last = spans[spans.length - 1];
    if (last && start <= last[1]) last[1] = Math.max(last[1], end);
    else spans.push([start, end]);
  }
  return spans;
}

function gapBefore(spans: [number, number][], i: number): number {
  return (spans[i]?.[0] ?? 0) - (spans[i - 1]?.[1] ?? 0);
}

function capped(merged: [number, number][]): [number, number][] {
  const extra = merged.length - viewGroups;
  if (extra <= 0) return merged;
  const closed = new Set(
    merged
      .map((_, i) => i)
      .slice(1)
      .sort((a, b) => gapBefore(merged, a) - gapBefore(merged, b))
      .slice(0, extra),
  );
  const result: [number, number][] = [];
  merged.forEach(([start, end], i) => {
    const last = result[result.length - 1];
    if (last && closed.has(i)) last[1] = end;
    else result.push([start, end]);
  });
  return result;
}

function selectedSpans(set: CellSet): [number, number][] {
  const { cells, spans } = set;
  for (const cell of cells) cell.shown = cell.visible;
  const selected: [number, number][] = [];
  for (let i = 0; i + 2 < spans.length; i += 2) {
    const cell = cells[Number(spans[i + 1])] as Cell;
    if (!cell.shown) continue;
    const first = Number(spans[i]);
    const end = Number(spans[i + 2]);
    const last = selected[selected.length - 1];
    if (last && first - last[1] < splitGap) last[1] = end;
    else selected.push([first, end]);
  }
  return capped(selected);
}

function markUpload(
  index: THREE.BufferAttribute,
  start: number,
  count: number,
): void {
  const align = 4 / index.array.BYTES_PER_ELEMENT;
  const first = start - (start % align);
  const end = Math.ceil((start + count) / align) * align;
  index.addUpdateRange(first, Math.min(end, index.array.length) - first);
}

function flipCells(
  cells: Cell[],
  source: Uint16Array | Uint32Array | Float32Array,
  target: THREE.TypedArray,
  upload: (start: number, count: number) => void,
): [number, number] {
  let first = source.length;
  let end = 0;
  for (const cell of cells) {
    if (cell.visible !== cell.shown) {
      for (let r = 0; r < cell.runs.length; r += 2) {
        const start = cell.runs[r] ?? 0;
        const count = cell.runs[r + 1] ?? 0;
        if (cell.visible)
          target.set(source.subarray(start, start + count), start);
        else target.fill(0, start, start + count);
        upload(start, count);
      }
      cell.shown = cell.visible;
    }
    if (cell.shown) {
      first = Math.min(first, cell.first);
      end = Math.max(end, cell.end);
    }
  }
  return [Math.min(first, end), end];
}

function meanOf(
  array: ArrayLike<number>,
  corners: [number, number, number],
  axis: number,
): number {
  const [a, b, c] = corners;
  return (
    ((array[a + axis] ?? 0) + (array[b + axis] ?? 0) + (array[c + axis] ?? 0)) /
    3
  );
}

function binned(
  position: Position,
  source: Uint16Array | Uint32Array,
  cellSize: number,
): CellSet {
  const points = pointsOf(position);
  const { array, stride, offset } = points;
  const at = (i: number) => (source[i] ?? 0) * stride + offset;
  const set = new CellSet();
  const spans: number[] = [];
  let last: Cell | null = null;
  for (let i = 0; i < source.length; i += 3) {
    const corners: [number, number, number] = [at(i), at(i + 1), at(i + 2)];
    const cell = set.slot(
      cellKey(meanOf(array, corners, 0), meanOf(array, corners, 2), cellSize),
    );
    if (cell !== last) spans.push(i, cell.id);
    last = cell;
    addRun(cell, i, 3);
  }
  spans.push(source.length);
  set.spans = Uint32Array.from(spans);
  for (const cell of set.cells) boundCell(cell, points, source);
  return set;
}

function moved(cell: Cell, count: number, previous: number): boolean {
  return cell.visible && (!cell.shown || count !== previous);
}

function appendSpan(cell: Cell, count: number, size: number): number {
  if (!cell.visible) return count;
  cell.first = Math.min(cell.first, count);
  cell.end = count + size;
  return cell.end;
}

export class CulledMesh {
  private readonly set: CellSet;
  private source: Uint16Array | Uint32Array;
  private readonly index: THREE.BufferAttribute;
  private narrow: THREE.Mesh | null = null;
  private grouped = false;
  private stamp = 0;
  private shown = true;

  constructor(
    private readonly mesh: THREE.Mesh,
    cellSize: number,
    private readonly inPlace: boolean,
  ) {
    this.index = mesh.geometry.index as THREE.BufferAttribute;
    this.source = (this.index.array as Uint16Array | Uint32Array).slice();
    this.set = binned(
      mesh.geometry.getAttribute("position"),
      this.source,
      cellSize,
    );
    mesh.frustumCulled = false;
  }

  bake(): void {
    this.set.bake(this.mesh.matrixWorld);
  }

  keep(kept: Set<unknown>): void {
    if (!this.grouped) kept.add(this.index);
  }

  addNarrowView(): void {
    if (this.set.cellCount > narrowCellLimit) return;
    const geometry = new THREE.BufferGeometry();
    for (const [name, attribute] of Object.entries(
      this.mesh.geometry.attributes,
    ))
      geometry.setAttribute(name, attribute);
    geometry.setIndex(this.index);
    geometry.boundingSphere = this.mesh.geometry.boundingSphere;
    const copy = new THREE.Mesh(geometry, [
      this.mesh.material as THREE.Material,
    ]);
    copyPlacement(this.mesh, copy);
    copy.castShadow = false;
    copy.frustumCulled = false;
    copy.visible = false;
    this.mesh.parent?.add(copy);
    this.narrow = copy;
    const { material } = this.mesh;
    if (Array.isArray(material) || material.transparent) return;
    this.grouped = true;
    this.source = new Uint16Array();
    this.set.arrange(this.index.array as Uint16Array | Uint32Array);
    this.mesh.material = [material];
    this.mesh.geometry.clearGroups();
    this.mesh.geometry.addGroup(0, this.index.count, 0);
  }

  focus(view: SphereTest | null): void {
    const narrow = this.narrow;
    if (!narrow) return;
    if (!view) {
      narrow.visible = false;
      this.mesh.visible = this.shown;
      return;
    }
    this.stamp += 1;
    this.set.gather(view, this.stamp, this.grouped);
    const { geometry } = narrow;
    geometry.clearGroups();
    for (const [start, end] of capped(seenSpans(this.set.cells, this.stamp)))
      geometry.addGroup(start, end - start, 0);
    this.shown = this.mesh.visible;
    this.mesh.visible = false;
    narrow.visible = geometry.groups.length > 0;
  }

  private collapse(): [number, number] {
    return flipCells(
      this.set.cells,
      this.source,
      this.index.array,
      (start, count) => {
        markUpload(this.index, start, count);
      },
    );
  }

  private compact(): [number, number] {
    const target = this.index.array;
    const { source } = this;
    const { cells, spans } = this.set;
    for (const cell of cells) cell.first = Infinity;
    let count = 0;
    let oldCount = 0;
    let start = -1;
    let first = Infinity;
    let end = 0;
    for (let i = 0; i < spans.length - 1; i += 2) {
      const at = Number(spans[i]);
      const size = Number(spans[i + 2]) - at;
      const cell = cells[Number(spans[i + 1])] as Cell;
      if (moved(cell, count, oldCount)) {
        if (start < 0) start = at;
        first = Math.min(first, count);
        end = count + size;
      } else if (start >= 0) {
        target.set(source.subarray(start, at), count - (at - start));
        start = -1;
      }
      if (cell.shown) oldCount += size;
      count = appendSpan(cell, count, size);
    }
    if (start >= 0)
      target.set(source.subarray(start), count - (source.length - start));
    for (const cell of cells) cell.shown = cell.visible;
    if (end > first) markUpload(this.index, first, end - first);
    return [0, count];
  }

  private regroup(): void {
    const { geometry } = this.mesh;
    geometry.clearGroups();
    for (const [start, end] of selectedSpans(this.set))
      geometry.addGroup(start, end - start, 0);
    this.mesh.visible = geometry.groups.length > 0;
  }

  remember(): Restore {
    const { visible, geometry } = this.mesh;
    const { start, count } = geometry.drawRange;
    const groups = geometry.groups.map((group) => ({ ...group }));
    return () => {
      this.set.showAll();
      if (this.grouped) for (const cell of this.set.cells) cell.shown = true;
      else if (this.inPlace) this.collapse();
      else this.compact();
      if (this.index.updateRanges.length) this.index.needsUpdate = true;
      geometry.setDrawRange(start, count);
      geometry.groups = groups.map((group) => ({ ...group }));
      this.mesh.visible = visible;
      this.shown = true;
    };
  }

  update(frustum: SphereTest, forward = frustum): void {
    if (this.grouped) {
      if (this.set.look(forward)) this.regroup();
      return;
    }
    const margin = this.narrow && !this.inPlace ? aheadMargin : 0;
    if (!this.set.look(frustum, margin)) return;
    const [first, end] = this.inPlace ? this.collapse() : this.compact();
    if (this.index.updateRanges.length) this.index.needsUpdate = true;
    this.mesh.geometry.setDrawRange(first, end - first);
    this.mesh.visible = end > first;
  }
}

function copyPlacement(from: THREE.Mesh, to: THREE.Mesh): void {
  to.name = from.name;
  to.position.copy(from.position);
  to.quaternion.copy(from.quaternion);
  to.scale.copy(from.scale);
  to.renderOrder = from.renderOrder;
  to.receiveShadow = from.receiveShadow;
}

function cellFor({ geometry }: THREE.Mesh): number | null {
  const { index, boundingSphere } = geometry;
  if (!index || index.count / 3 < minTriangles) return null;
  const radius = boundingSphere?.radius ?? 0;
  const cell =
    radius < smallMeshRadius
      ? smallCell
      : Math.max(largeCell, (radius * 2) / cellsAcross);
  return radius < cell ? null : cell;
}

function casterFields(
  root: THREE.Object3D,
  meshes: THREE.Mesh[],
  layers: number[],
  reachOf: (mesh: THREE.Mesh) => number,
): CasterField[] {
  const sides = new Map<THREE.Side, Caster[]>();
  for (const mesh of meshes.filter(plainCaster)) {
    const { side } = mesh.material as THREE.Material;
    const cascades = cellFor(mesh) === null ? layers.length : reachOf(mesh);
    sides.set(side, [...(sides.get(side) ?? []), { mesh, cascades }]);
  }
  return Array.from(
    sides,
    ([side, casters]) => new CasterField(root, side, casters, layers),
  );
}

export class WorldCuller {
  private readonly seen: CulledMesh[] = [];
  private readonly scattered: ScatterCuller[] = [];
  private readonly casters: CasterField[];
  private readonly followers: Follower[] = [];

  constructor(
    root: THREE.Object3D,
    casterLayers: number[],
    nearCaster: (mesh: THREE.Mesh) => number = () => casterLayers.length,
  ) {
    const meshes: THREE.Mesh[] = [];
    root.traverse((object) => {
      if (object instanceof THREE.Mesh) meshes.push(object as THREE.Mesh);
    });
    this.casters = casterFields(root, meshes, casterLayers, nearCaster);
    for (const mesh of meshes) this.add(mesh);
  }

  add(mesh: THREE.Mesh): void {
    if (mesh instanceof THREE.InstancedMesh) {
      this.scatter([scatterOf(mesh as THREE.InstancedMesh, scatterCell)]);
      return;
    }
    const cell = cellFor(mesh);
    if (cell === null || mesh.castShadow) return;
    const { index } = mesh.geometry;
    const inPlace = (index?.count ?? 0) < compactTriangles * 3;
    this.seen.push(new CulledMesh(mesh, cell, inPlace));
  }

  scatter(scattered: Scatter[]): void {
    for (const item of scattered) this.scattered.push(new ScatterCuller(item));
  }

  follow(follower: Follower): void {
    this.followers.push(follower);
  }

  bake(): void {
    for (const item of [
      ...this.seen,
      ...this.casters,
      ...this.scattered,
      ...this.followers,
    ])
      item.bake();
  }

  retained(): Set<unknown> {
    const kept = new Set<unknown>();
    for (const item of [...this.seen, ...this.scattered]) item.keep(kept);
    return kept;
  }

  remember(): Restore {
    const { seen, scattered, casters } = this;
    return rememberFields(this, { seen, scattered, casters });
  }

  narrowViews(): void {
    for (const item of this.seen) item.addNarrowView();
  }

  focus(view: SphereTest | null): void {
    for (const item of this.seen) item.focus(view);
    for (const item of [...this.scattered, ...this.followers])
      item.focus(view !== null);
  }

  update(
    main: SphereTest,
    cascades: ShadowView[],
    forward = main,
    backward = main,
  ): void {
    for (const item of this.seen) item.update(main, forward);
    for (const item of this.scattered) item.update(forward, backward);
    for (const item of this.followers) item.cull(forward);
    cascades.forEach((view, cascade) => {
      if (view.needsUpdate?.() === false) return;
      for (const field of this.casters) field.update(cascade, view);
    });
  }
}
