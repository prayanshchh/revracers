import * as THREE from "three/webgpu";

function vertexRows(attributes: THREE.BufferAttribute[], count: number) {
  const width = attributes.reduce((sum, { itemSize }) => sum + itemSize, 0);
  const values = new Float32Array(count * width);
  let column = 0;
  for (const { array, itemSize } of attributes) {
    for (let i = 0; i < count; i++)
      for (let k = 0; k < itemSize; k++)
        values[i * width + column + k] = Number(array[i * itemSize + k]);
    column += itemSize;
  }
  return { rows: new Uint32Array(values.buffer), width };
}

function sameRow(
  rows: Uint32Array,
  a: number,
  b: number,
  width: number,
): boolean {
  for (let k = 0; k < width; k++)
    if (rows[a * width + k] !== rows[b * width + k]) return false;
  return true;
}

function hashRow(rows: Uint32Array, at: number, width: number): number {
  let hash = 2166136261;
  for (let k = 0; k < width; k++) {
    hash = Math.imul(hash ^ Number(rows[at * width + k]), 16777619);
    hash ^= hash >>> 15;
  }
  return hash >>> 0;
}

function sharedVertices(
  rows: Uint32Array,
  width: number,
  count: number,
): { index: number[]; kept: number[] } {
  let slots = 16;
  while (slots < count * 2) slots *= 2;
  const table = new Int32Array(slots).fill(-1);
  const index: number[] = [];
  const kept: number[] = [];
  for (let i = 0; i < count; i++) {
    let slot = hashRow(rows, i, width) & (slots - 1);
    for (;;) {
      const held = Number(table[slot]);
      if (held < 0) {
        table[slot] = kept.length;
        index.push(kept.length);
        kept.push(i);
        break;
      }
      if (sameRow(rows, Number(kept[held]), i, width)) {
        index.push(held);
        break;
      }
      slot = (slot + 1) & (slots - 1);
    }
  }
  return { index, kept };
}

export function welded(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  if (geometry.index) return geometry;
  const named = Object.entries(geometry.attributes) as [
    string,
    THREE.BufferAttribute,
  ][];
  const count = geometry.getAttribute("position").count;
  const { rows, width } = vertexRows(
    named.map(([, attribute]) => attribute),
    count,
  );
  const { index, kept } = sharedVertices(rows, width, count);
  const result = new THREE.BufferGeometry();
  for (const [name, { array, itemSize }] of named) {
    const values = new Float32Array(kept.length * itemSize);
    kept.forEach((from, to) => {
      for (let k = 0; k < itemSize; k++)
        values[to * itemSize + k] = Number(array[from * itemSize + k]);
    });
    result.setAttribute(name, new THREE.BufferAttribute(values, itemSize));
  }
  result.setIndex(index);
  result.boundingSphere = geometry.boundingSphere;
  result.boundingBox = geometry.boundingBox;
  return result;
}
