import * as THREE from "three/webgpu";
import { clubGlass } from "./desert-club.ts";
import type { AreaMaterials } from "./oasis-site.ts";

export function oasisPitMaterials(): AreaMaterials {
  return {
    special: {
      "track paddock hall": clubGlass(),
      "track paddock lights": new THREE.MeshBasicMaterial({
        color: 0x908190,
        side: THREE.DoubleSide,
      }),
    },
  };
}
