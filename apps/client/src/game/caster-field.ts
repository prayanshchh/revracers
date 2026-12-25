import * as THREE from "three/webgpu";
import {
  boundCell,
  cellKey,
  CellSet,
  pointsOf,
  type SphereTest,
} from "./cell-set.ts";
import { ListedMesh } from "./listed-mesh.ts";
import type { Restore } from "./session-state.ts";

const casterCell = 60;

export interface Caster {
  mesh: THREE.Mesh;
  cascades: number;
}

interface CellGroup {
  cascades: number;
  set: CellSet;
}

export function plainCaster(mesh: THREE.Mesh): boolean {
  const { material, geometry } = mesh;
  if (Array.isArray(material) || mesh instanceof THREE.InstancedMesh)
    return false;
  const nodes = material as THREE.NodeMaterial;
  return (
    mesh.castShadow &&
    geometry.index !== null &&
    geometry.groups.length === 0 &&
    material.alphaTest === 0 &&
    !material.transparent &&
    material.shadowSide === null &&
    [
      nodes.positionNode,
      nodes.vertexNode,
      nodes.depthNode,
      nodes.alphaTestNode,
      nodes.maskNode,
      nodes.maskShadowNode,
      nodes.castShadowNode,
      nodes.castShadowPositionNode,
    ].every((node) => !node)
  );
}

function placementIn(
  root: THREE.Object3D,
  mesh: THREE.Object3D,
): THREE.Matrix4 {
  const placement = new THREE.Matrix4();
  for (
    let object: THREE.Object3D | null = mesh;
    object && object !== root;
    object = object.parent
  )
    placement.premultiply(object.matrix);
  return placement;
}

function copyPoints(
  mesh: THREE.Mesh,
  placement: THREE.Matrix4,
  into: Float32Array,
  at: number,
): void {
  const position = mesh.geometry.getAttribute("position");
  const { array, stride, offset } = pointsOf(position);
  const still = placement.equals(new THREE.Matrix4());
  if (still && stride === 3 && array.length === position.count * 3) {
    into.set(array, at * 3);
    return;
  }
  const point = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    const from = i * stride + offset;
    point.set(array[from] ?? 0, array[from + 1] ?? 0, array[from + 2] ?? 0);
    if (!still) point.applyMatrix4(placement);
    const to = (at + i) * 3;
    into[to] = point.x;
    into[to + 1] = point.y;
    into[to + 2] = point.z;
  }
}

function sumOf(items: Caster[], size: (mesh: THREE.Mesh) => number): number {
  return items.reduce((sum, { mesh }) => sum + size(mesh), 0);
}

const pointCount = (mesh: THREE.Mesh) =>
  mesh.geometry.getAttribute("position").count;
const cornerCount = (mesh: THREE.Mesh) => mesh.geometry.index?.count ?? 0;

function sortCells(
  set: CellSet,
  cellOf: Uint32Array,
  corners: Uint32Array,
  into: Uint32Array,
  from: number,
): void {
  let at = from;
  for (const cell of set.cells) {
    cell.first = at;
    cell.end = at;
    cell.runs = [at, cell.size];
    at += cell.size;
  }
  cellOf.forEach((id, triangle) => {
    const cell = set.cells[id];
    if (!cell) return;
    for (let k = 0; k < 3; k++)
      into[cell.end + k] = corners[triangle * 3 + k] ?? 0;
    cell.end += 3;
  });
}

function collect(
  casters: Caster[],
  positions: Float32Array,
  firstPoint: Map<THREE.Mesh, number>,
  index: Uint32Array,
  from: number,
): CellSet {
  const set = new CellSet();
  const corners = new Uint32Array(sumOf(casters, cornerCount));
  const cellOf = new Uint32Array(corners.length / 3);
  let at = 0;
  for (const { mesh } of casters) {
    const offset = firstPoint.get(mesh) ?? 0;
    const source = mesh.geometry.index?.array ?? [];
    for (let i = 0; i < source.length; i++)
      corners[at + i] = Number(source[i]) + offset;
    at += source.length;
  }
  const mean = (corner: number, axis: number) =>
    ((positions[(corners[corner] ?? 0) * 3 + axis] ?? 0) +
      (positions[(corners[corner + 1] ?? 0) * 3 + axis] ?? 0) +
      (positions[(corners[corner + 2] ?? 0) * 3 + axis] ?? 0)) /
    3;
  for (let i = 0; i < corners.length; i += 3) {
    const cell = set.slot(cellKey(mean(i, 0), mean(i, 2), casterCell));
    cell.size += 3;
    cellOf[i / 3] = cell.id;
  }
  sortCells(set, cellOf, corners, index, from);
  const points = { array: positions, stride: 3, offset: 0 };
  for (const cell of set.cells) boundCell(cell, points, index);
  return set;
}

export class CasterField {
  readonly meshes: ListedMesh[];
  private readonly groups: CellGroup[] = [];
  private stamp = 0;

  constructor(
    private readonly root: THREE.Object3D,
    side: THREE.Side,
    casters: Caster[],
    layers: number[],
  ) {
    const positions = new Float32Array(sumOf(casters, pointCount) * 3);
    const index = new Uint32Array(sumOf(casters, cornerCount));
    const firstPoint = new Map<THREE.Mesh, number>();
    let points = 0;
    for (const { mesh } of casters) {
      firstPoint.set(mesh, points);
      copyPoints(mesh, placementIn(root, mesh), positions, points);
      points += pointCount(mesh);
    }
    let from = 0;
    for (const cascades of new Set(casters.map((caster) => caster.cascades))) {
      const group = casters.filter((caster) => caster.cascades === cascades);
      const set = collect(group, positions, firstPoint, index, from);
      this.groups.push({ cascades, set });
      from += sumOf(group, cornerCount);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geometry.setIndex(new THREE.BufferAttribute(index, 1));
    const material = new THREE.MeshBasicNodeMaterial({ side });
    this.meshes = layers.map((layer) => {
      const mesh = new ListedMesh(geometry, material);
      mesh.name = "casters";
      mesh.castShadow = true;
      mesh.layers.set(layer);
      return mesh;
    });
    root.add(...this.meshes);
    for (const { mesh } of casters) mesh.castShadow = false;
  }

  bake(): void {
    for (const { set } of this.groups) set.bake(this.root.matrixWorld);
  }

  remember(): Restore {
    return () => {
      for (const mesh of this.meshes) {
        mesh.drawList.clear();
        mesh.visible = true;
      }
    };
  }

  update(cascade: number, view: SphereTest): void {
    const mesh = this.meshes[cascade];
    if (!mesh) return;
    const { drawList } = mesh;
    drawList.clear();
    this.stamp += 1;
    for (const { cascades, set } of this.groups) {
      if (cascade >= cascades) continue;
      set.gather(view, this.stamp, true);
      for (const cell of set.cells)
        if (cell.seen === this.stamp) drawList.add(cell.first, cell.size);
    }
    mesh.visible = drawList.size > 0;
  }
}
