import * as THREE from "three/webgpu";

const galvanised = new THREE.Color(0.28, 0.292, 0.305);

export function galvanisedSteel(material: THREE.Material): void {
  if (!(material instanceof THREE.MeshStandardNodeMaterial)) return;
  material.color.copy(galvanised);
  material.metalness = 0.2;
  material.roughness = 0.55;
  material.needsUpdate = true;
}
