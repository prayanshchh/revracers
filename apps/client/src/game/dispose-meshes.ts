import * as THREE from "three/webgpu";

export function disposeMeshes(root: THREE.Object3D): void {
  root.removeFromParent();
  root.traverse((part) => {
    if (!(part instanceof THREE.Mesh)) return;
    (part.geometry as THREE.BufferGeometry).dispose();
    (part.material as THREE.Material).dispose();
  });
}
