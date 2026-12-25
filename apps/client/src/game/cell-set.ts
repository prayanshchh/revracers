import * as THREE from "three/webgpu";

const leafCells = 8;
const boundSlack = 1e-6;
const staleShare = 0.25;

export interface Cell {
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

interface Node {
  sphere: THREE.Sphere;
  first: number;
  last: number;
  next: number;
  leaf: boolean;
  quiet: boolean;
}

interface Tally {
  entered: boolean;
  stale: number;
  total: number;
}

export function cellKey(x: number, z: number, cell: number): number {
  return Math.floor(x / cell) * 100003 + Math.floor(z / cell);
}

export class CellSet {
  readonly cells: Cell[] = [];
  spans = new Uint32Array();
  private readonly lookup = new Map<number, number>();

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

  arrange(index: Uint16Array | Uint32Array): void {
    const { cells } = this;
    const place = curveOver(cells);
    const ranked = cells.map((cell) => [place(cell), cell] as const);
    ranked.sort(([a], [b]) => a - b);
    const source = index.slice();
    const spans = new Uint32Array(cells.length * 2 + 1);
    let at = 0;
    ranked.forEach(([, cell], i) => {
      const { runs } = cell;
      cell.id = i;
      cell.first = at;
      for (let r = 0; r < runs.length; r += 2) {
        const start = runs[r] ?? 0;
        const count = runs[r + 1] ?? 0;
        index.set(source.subarray(start, start + count), at);
        at += count;
      }
      cell.end = at;
      cell.runs = [cell.first, at - cell.first];
      cells[i] = cell;
      spans.set([cell.first, i], i * 2);
    });
    spans[cells.length * 2] = at;
    this.spans = spans;
    this.lookup.clear();
    this.nodes = [];
  }

  showAll(): void {
    for (const cell of this.cells) cell.visible = true;
    for (const node of this.nodes) node.quiet = false;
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

const curveSteps = 256;

function alongCurve(column: number, row: number): number {
  let x = column;
  let y = row;
  let along = 0;
  for (let half = curveSteps / 2; half > 0; half /= 2) {
    const right = (x & half) > 0 ? 1 : 0;
    const upper = (y & half) > 0 ? 1 : 0;
    along += half * half * ((3 * right) ^ upper);
    if (upper) continue;
    if (right) {
      x = curveSteps - 1 - x;
      y = curveSteps - 1 - y;
    }
    [x, y] = [y, x];
  }
  return along;
}

function curveOver(cells: Cell[]): (cell: Cell) => number {
  const box = new THREE.Box3();
  for (const cell of cells) box.expandByPoint(cell.sphere.center);
  const { min } = box;
  const size = box.getSize(new THREE.Vector3());
  const step = (curveSteps - 1) / Math.max(size.x, size.z, 1e-6);
  return ({ sphere: { center } }) =>
    alongCurve(
      Math.floor((center.x - min.x) * step),
      Math.floor((center.z - min.z) * step),
    );
}

function widestAxis(cells: Cell[]): "x" | "y" | "z" {
  const box = new THREE.Box3();
  for (const cell of cells) box.expandByPoint(cell.sphere.center);
  const size = box.getSize(new THREE.Vector3());
  if (size.x >= size.y && size.x >= size.z) return "x";
  return size.y >= size.z ? "y" : "z";
}

export function addRun(cell: Cell, start: number, count: number): void {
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

export interface Points {
  array: ArrayLike<number>;
  stride: number;
  offset: number;
}

export type Position = THREE.BufferAttribute | THREE.InterleavedBufferAttribute;

export function pointsOf(position: Position): Points {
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

type Extent = [number, number];

function extentOf(
  { runs }: Cell,
  { array, stride, offset }: Points,
  corners: ArrayLike<number>,
  axis: number,
): Extent {
  let low = Infinity;
  let high = -Infinity;
  for (let r = 0; r < runs.length; r += 2) {
    const start = runs[r] ?? 0;
    const end = start + (runs[r + 1] ?? 0);
    for (let i = start; i < end; i++) {
      const value = array[(corners[i] ?? 0) * stride + offset + axis] ?? 0;
      low = Math.min(low, value);
      high = Math.max(high, value);
    }
  }
  return [low, high];
}

function furthestFrom(
  { runs, sphere: { center } }: Cell,
  { array, stride, offset }: Points,
  corners: ArrayLike<number>,
): number {
  const { x, y, z } = center;
  let furthest = 0;
  for (let r = 0; r < runs.length; r += 2) {
    const start = runs[r] ?? 0;
    const end = start + (runs[r + 1] ?? 0);
    for (let i = start; i < end; i++) {
      const at = (corners[i] ?? 0) * stride + offset;
      const dx = (array[at] ?? 0) - x;
      const dy = (array[at + 1] ?? 0) - y;
      const dz = (array[at + 2] ?? 0) - z;
      furthest = Math.max(furthest, dx * dx + dy * dy + dz * dz);
    }
  }
  return Math.sqrt(furthest);
}

export function boundCell(
  cell: Cell,
  points: Points,
  corners: ArrayLike<number>,
): void {
  const middle = (axis: number) => {
    const [low, high] = extentOf(cell, points, corners, axis);
    return low > high ? 0 : (low + high) * 0.5;
  };
  cell.sphere.center.set(middle(0), middle(1), middle(2));
  cell.sphere.radius = furthestFrom(cell, points, corners);
}
