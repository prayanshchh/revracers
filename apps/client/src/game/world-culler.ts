import * as THREE from "three/webgpu";

const minTriangles = 5000;
const compactTriangles = 15000;
const groupedTriangles = 45000;
const aheadMargin = 60;
const smallMeshRadius = 300;
const smallCell = 60;
const largeCell = 200;
const cellsAcross = 64;
const forestCell = 200;
const staleShare = 0.25;
const instanceStride = 16;

interface Cell {
  id: number;
  sphere: THREE.Sphere;
  size: number;
  visible: boolean;
  shown: boolean;
  first: number;
  end: number;
  runs: number[];
  seen: number;
}

export interface SphereTest {
  intersectsSphere(sphere: THREE.Sphere): boolean;
  containsSphere?(sphere: THREE.Sphere): boolean;
}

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

interface Node {
  sphere: THREE.Sphere;
  first: number;
  last: number;
  next: number;
  leaf: boolean;
  quiet: boolean;
}

const leafCells = 8;
const viewGroups = 6;
const splitGap = 12000;
const narrowCellLimit = 4096;
const boundSlack = 1e-6;

interface Tally {
  entered: boolean;
  stale: number;
  total: number;
}

function cellKey(x: number, z: number, cell: number): number {
  return Math.floor(x / cell) * 100003 + Math.floor(z / cell);
}

class CellSet {
  readonly cells: Cell[] = [];
  spans = new Uint32Array();
  private readonly lookup = new Map<number, number>();

  twin(): CellSet {
    const twin = new CellSet();
    twin.spans = this.spans;
    for (const cell of this.cells)
      twin.cells.push({
        ...cell,
        sphere: cell.sphere.clone(),
        visible: true,
        shown: true,
        seen: 0,
      });
    return twin;
  }

  slot(key: number): Cell {
    let at = this.lookup.get(key);
    if (at === undefined) {
      at = this.cells.length;
      this.lookup.set(key, at);
      this.cells.push({
        id: at,
        sphere: new THREE.Sphere(),
        size: 0,
        visible: true,
        shown: true,
        first: Infinity,
        end: 0,
        runs: [],
        seen: 0,
      });
    }
    return this.cells[at] as Cell;
  }

  private sorted: Cell[] = [];
  private nodes: Node[] = [];
  private readonly bounds = new THREE.Sphere();
  private readonly tally: Tally = { entered: false, stale: 0, total: 0 };

  bake(matrix: THREE.Matrix4): void {
    for (const cell of this.cells) cell.sphere.applyMatrix4(matrix);
    this.nodes = [];
  }

  private build(): void {
    this.sorted = this.cells.slice();
    this.nodes = [];
    if (this.sorted.length > 0) this.split(0, this.sorted.length);
  }

  private split(first: number, last: number): void {
    const node: Node = {
      sphere: this.enclose(first, last),
      first,
      last,
      next: 0,
      leaf: last - first <= leafCells,
      quiet: false,
    };
    this.nodes.push(node);
    if (!node.leaf) {
      const part = this.sorted.slice(first, last);
      const axis = widestAxis(part);
      part.sort((a, b) => a.sphere.center[axis] - b.sphere.center[axis]);
      for (let i = 0; i < part.length; i++)
        this.sorted[first + i] = part[i] as Cell;
      const middle = first + Math.floor(part.length / 2);
      this.split(first, middle);
      this.split(middle, last);
    }
    node.next = this.nodes.length;
  }

  private enclose(first: number, last: number): THREE.Sphere {
    const box = new THREE.Box3();
    for (let i = first; i < last; i++) {
      const { center } = (this.sorted[i] as Cell).sphere;
      box.expandByPoint(center);
    }
    const sphere = new THREE.Sphere();
    box.getCenter(sphere.center);
    let radius = 0;
    for (let i = first; i < last; i++) {
      const child = (this.sorted[i] as Cell).sphere;
      radius = Math.max(
        radius,
        sphere.center.distanceTo(child.center) + child.radius,
      );
    }
    sphere.radius = radius + boundSlack * (1 + radius);
    return sphere;
  }

  gather(view: SphereTest, stamp: number, fullIndex: boolean): void {
    if (this.nodes.length === 0 && this.cells.length > 0) this.build();
    let at = 0;
    while (at < this.nodes.length) {
      const node = this.nodes[at] as Node;
      if (!view.intersectsSphere(node.sphere)) {
        at = node.next;
        continue;
      }
      if (!node.leaf) {
        at += 1;
        continue;
      }
      for (let i = node.first; i < node.last; i++) {
        const cell = this.sorted[i] as Cell;
        if ((fullIndex || cell.shown) && view.intersectsSphere(cell.sphere))
          cell.seen = stamp;
      }
      at = node.next;
    }
  }

  get cellCount(): number {
    return this.cells.length;
  }

  look(frustum: SphereTest, margin = 0): boolean {
    if (this.nodes.length === 0 && this.cells.length > 0) this.build();
    const tally = this.tally;
    tally.entered = false;
    tally.stale = 0;
    tally.total = 0;
    let at = 0;
    while (at < this.nodes.length) at = this.visit(at, frustum);
    if (margin > 0 && this.changed()) this.includeNearby(frustum, margin);
    return this.changed();
  }

  private includeNearby(frustum: SphereTest, margin: number): void {
    const { bounds, tally } = this;
    if (tally.entered) for (const node of this.nodes) node.quiet = false;
    for (const cell of this.cells) {
      if (cell.visible || (!tally.entered && !cell.shown)) continue;
      bounds.copy(cell.sphere);
      bounds.radius += margin;
      cell.visible = frustum.intersectsSphere(bounds);
      if (cell.shown && cell.visible) tally.stale -= cell.size;
    }
  }

  private changed(): boolean {
    const { entered, stale, total } = this.tally;
    return entered || stale > total * staleShare;
  }

  private visit(at: number, frustum: SphereTest): number {
    const node = this.nodes[at] as Node;
    if (!frustum.intersectsSphere(node.sphere)) {
      if (!node.quiet) node.quiet = this.mark(node, false);
      return node.next;
    }
    node.quiet = false;
    if (frustum.containsSphere?.(node.sphere)) {
      this.mark(node, true);
      for (let i = at + 1; i < node.next; i++)
        (this.nodes[i] as Node).quiet = false;
      return node.next;
    }
    if (!node.leaf) return at + 1;
    for (let i = node.first; i < node.last; i++) {
      const cell = this.sorted[i] as Cell;
      this.count(cell, frustum.intersectsSphere(cell.sphere));
    }
    return node.next;
  }

  private mark(node: Node, visible: boolean): boolean {
    let quiet = true;
    for (let i = node.first; i < node.last; i++) {
      const cell = this.sorted[i] as Cell;
      if (cell.shown) quiet = false;
      this.count(cell, visible);
    }
    return quiet;
  }

  private count(cell: Cell, visible: boolean): void {
    cell.visible = visible;
    const tally = this.tally;
    if (visible && !cell.shown) tally.entered = true;
    if (cell.shown) {
      tally.total += cell.size;
      if (!visible) tally.stale += cell.size;
    }
  }
}

function widestAxis(cells: Cell[]): "x" | "y" | "z" {
  const box = new THREE.Box3();
  for (const cell of cells) box.expandByPoint(cell.sphere.center);
  const size = box.getSize(new THREE.Vector3());
  if (size.x >= size.y && size.x >= size.z) return "x";
  return size.y >= size.z ? "y" : "z";
}

function addRun(cell: Cell, start: number, count: number): void {
  const last = cell.runs.length - 2;
  if (last < 0) cell.first = start;
  if (
    last >= 0 &&
    (cell.runs[last] ?? 0) + (cell.runs[last + 1] ?? 0) === start
  )
    cell.runs[last + 1] = (cell.runs[last + 1] ?? 0) + count;
  else cell.runs.push(start, count);
  cell.end = start + count;
  cell.size += count;
}

interface Points {
  array: ArrayLike<number>;
  stride: number;
  offset: number;
}

type Position = THREE.BufferAttribute | THREE.InterleavedBufferAttribute;

function pointsOf(position: Position): Points {
  if (position.normalized) {
    const array = new Float64Array(position.count * 3);
    for (let i = 0; i < position.count; i++) {
      array[i * 3] = position.getX(i);
      array[i * 3 + 1] = position.getY(i);
      array[i * 3 + 2] = position.getZ(i);
    }
    return { array, stride: 3, offset: 0 };
  }
  if (position instanceof THREE.InterleavedBufferAttribute)
    return {
      array: position.data.array,
      stride: position.data.stride,
      offset: position.offset,
    };
  return { array: position.array, stride: position.itemSize, offset: 0 };
}

function eachCorner(
  cell: Cell,
  points: Points,
  corners: ArrayLike<number>,
  use: (x: number, y: number, z: number) => void,
): void {
  const { array, stride, offset } = points;
  for (let r = 0; r < cell.runs.length; r += 2) {
    const start = cell.runs[r] ?? 0;
    const end = start + (cell.runs[r + 1] ?? 0);
    for (let i = start; i < end; i++) {
      const at = (corners[i] ?? 0) * stride + offset;
      use(array[at] ?? 0, array[at + 1] ?? 0, array[at + 2] ?? 0);
    }
  }
}

const cellBox = new THREE.Box3();

function boundCell(
  cell: Cell,
  points: Points,
  corners: ArrayLike<number>,
): void {
  const { min, max } = cellBox.makeEmpty();
  eachCorner(cell, points, corners, (x, y, z) => {
    min.set(Math.min(min.x, x), Math.min(min.y, y), Math.min(min.z, z));
    max.set(Math.max(max.x, x), Math.max(max.y, y), Math.max(max.z, z));
  });
  cellBox.getBoundingSphere(cell.sphere);
  const { center } = cell.sphere;
  let furthest = 0;
  eachCorner(cell, points, corners, (x, y, z) => {
    const dx = x - center.x;
    const dy = y - center.y;
    const dz = z - center.z;
    furthest = Math.max(furthest, dx * dx + dy * dy + dz * dz);
  });
  cell.sphere.radius = Math.sqrt(furthest);
}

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
    private readonly cellSize: number,
    private readonly inPlace: boolean,
    like: CulledMesh | null = null,
  ) {
    this.index = mesh.geometry.index as THREE.BufferAttribute;
    this.source =
      like?.source ?? (this.index.array as Uint16Array | Uint32Array).slice();
    this.set =
      like?.cellSize === cellSize
        ? like.set.twin()
        : binned(mesh.geometry.getAttribute("position"), this.source, cellSize);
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
    if (
      this.inPlace ||
      this.index.count < groupedTriangles * 3 ||
      Array.isArray(material) ||
      material.transparent
    )
      return;
    this.grouped = true;
    this.source = new Uint16Array();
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

  update(frustum: SphereTest, forward = frustum): void {
    const margin = this.narrow && !this.inPlace ? aheadMargin : 0;
    if (!this.set.look(this.grouped ? forward : frustum, margin)) return;
    if (this.grouped) {
      const { geometry } = this.mesh;
      geometry.clearGroups();
      for (const [start, end] of selectedSpans(this.set))
        geometry.addGroup(start, end - start, 0);
      this.mesh.visible = geometry.groups.length > 0;
      return;
    }
    const [first, end] = this.inPlace ? this.collapse() : this.compact();
    if (this.index.updateRanges.length) this.index.needsUpdate = true;
    this.mesh.geometry.setDrawRange(first, end - first);
    this.mesh.visible = end > first;
  }
}

export class CulledForest {
  private readonly set = new CellSet();
  private readonly source: Float32Array;

  constructor(private readonly mesh: THREE.InstancedMesh) {
    this.source = (mesh.instanceMatrix.array as Float32Array).slice();
    const bounds = mesh.geometry.boundingSphere;
    if (!bounds) throw new Error("forest mesh has no bounds");
    const matrix = new THREE.Matrix4();
    const placed = new THREE.Sphere();
    const boxes = new Map<Cell, THREE.Box3>();
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, matrix);
      placed.copy(bounds).applyMatrix4(matrix);
      const cell = this.set.slot(
        cellKey(placed.center.x, placed.center.z, forestCell),
      );
      addRun(cell, i * instanceStride, instanceStride);
      const box = boxes.get(cell) ?? new THREE.Box3();
      box.union(placed.getBoundingBox(new THREE.Box3()));
      boxes.set(cell, box);
    }
    boxes.forEach((box, cell) => box.getBoundingSphere(cell.sphere));
    mesh.frustumCulled = false;
  }

  bake(): void {
    this.set.bake(this.mesh.matrixWorld);
  }

  keep(kept: Set<unknown>): void {
    kept.add(this.mesh.instanceMatrix);
  }

  update(frustum: SphereTest): void {
    if (!this.set.look(frustum)) return;
    const { instanceMatrix } = this.mesh;
    const [, end] = flipCells(
      this.set.cells,
      this.source,
      instanceMatrix.array,
      (start, count) => {
        instanceMatrix.addUpdateRange(start, count);
      },
    );
    instanceMatrix.needsUpdate = true;
    this.mesh.count = end / instanceStride;
    this.mesh.visible = end > 0;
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

function casterCopy(mesh: THREE.Mesh, layer: number): THREE.Mesh {
  const geometry = new THREE.BufferGeometry();
  for (const [name, attribute] of Object.entries(mesh.geometry.attributes))
    geometry.setAttribute(name, attribute);
  const index = mesh.geometry.index as THREE.BufferAttribute;
  geometry.setIndex(new THREE.BufferAttribute(index.array.slice(), 1));
  geometry.boundingSphere = mesh.geometry.boundingSphere;
  const copy = new THREE.Mesh(geometry, mesh.material);
  copyPlacement(mesh, copy);
  copy.castShadow = true;
  copy.receiveShadow = false;
  copy.layers.set(layer);
  mesh.parent?.add(copy);
  return copy;
}

export class WorldCuller {
  private readonly seen: (CulledMesh | CulledForest)[] = [];
  private readonly cast: CulledMesh[][];

  constructor(
    root: THREE.Object3D,
    private readonly casterLayers: number[],
    private readonly nearCaster: (mesh: THREE.Mesh) => number = () =>
      casterLayers.length,
  ) {
    this.cast = casterLayers.map(() => []);
    const meshes: THREE.Mesh[] = [];
    root.traverse((object) => {
      if (object instanceof THREE.Mesh) meshes.push(object as THREE.Mesh);
    });
    for (const mesh of meshes) this.add(mesh);
  }

  private add(mesh: THREE.Mesh): void {
    if (mesh instanceof THREE.InstancedMesh) {
      this.seen.push(new CulledForest(mesh as THREE.InstancedMesh));
      return;
    }
    const { index, boundingSphere } = mesh.geometry;
    if (!index || index.count / 3 < minTriangles) return;
    const radius = boundingSphere?.radius ?? 0;
    const cell =
      radius < smallMeshRadius
        ? smallCell
        : Math.max(largeCell, (radius * 2) / cellsAcross);
    if (radius < cell) return;
    const seen = new CulledMesh(mesh, cell, index.count < compactTriangles * 3);
    if (mesh.castShadow) {
      let like = seen;
      const reach = this.nearCaster(mesh);
      this.casterLayers.forEach((layer, cascade) => {
        if (cascade >= reach) return;
        like = new CulledMesh(casterCopy(mesh, layer), smallCell, false, like);
        this.cast[cascade]?.push(like);
      });
      mesh.castShadow = false;
    }
    this.seen.push(seen);
  }

  bake(): void {
    for (const item of [...this.seen, ...this.cast.flat()]) item.bake();
  }

  retained(): Set<unknown> {
    const kept = new Set<unknown>();
    for (const item of [...this.seen, ...this.cast.flat()]) item.keep(kept);
    return kept;
  }

  narrowViews(): void {
    for (const item of this.seen)
      if (item instanceof CulledMesh) item.addNarrowView();
  }

  focus(view: SphereTest | null): void {
    for (const item of this.seen)
      if (item instanceof CulledMesh) item.focus(view);
  }

  update(main: SphereTest, cascades: ShadowView[], forward = main): void {
    for (const item of this.seen) item.update(main, forward);
    this.cast.forEach((items, cascade) => {
      const view = cascades[cascade];
      if (!view || view.needsUpdate?.() === false) return;
      for (const item of items) item.update(view);
    });
  }
}
