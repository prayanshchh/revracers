import * as THREE from "three/webgpu";

export class DrawList {
  readonly starts: number[] = [];
  readonly counts: number[] = [];
  readonly instances: number[] = [];
  size = 0;

  clear(): void {
    this.size = 0;
  }

  add(start: number, count: number, instance = 0): void {
    const last = this.size - 1;
    if (
      last >= 0 &&
      this.instances[last] === instance &&
      (this.starts[last] ?? 0) + (this.counts[last] ?? 0) === start
    ) {
      this.counts[last] = (this.counts[last] ?? 0) + count;
      return;
    }
    this.starts[this.size] = start;
    this.counts[this.size] = count;
    this.instances[this.size] = instance;
    this.size += 1;
  }
}

export class ListedMesh extends THREE.Mesh {
  readonly drawList = new DrawList();

  constructor(geometry: THREE.BufferGeometry, material: THREE.Material) {
    super(geometry, material);
    this.frustumCulled = false;
  }
}
