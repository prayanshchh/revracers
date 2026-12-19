import * as THREE from "three/webgpu";
import boardsUrl from "../../../../content/tracks/pearl-oasis/textures/boards/boards.webp?url";
import type { AreaMaterials, OasisLook } from "./oasis-site.ts";
import { releaseOnceUploaded } from "./preload.ts";
import { decorations } from "./street-ground.ts";

export const oasisBarrierFiles = [boardsUrl];

function atlas(anisotropy: number): THREE.Texture {
  const map = releaseOnceUploaded(new THREE.TextureLoader().load(boardsUrl));
  map.flipY = false;
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.ClampToEdgeWrapping;
  map.anisotropy = anisotropy;
  return map;
}

function made(
  name: string,
  params: THREE.MeshStandardMaterialParameters,
): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ name, roughness: 1, ...params });
}

export function oasisBarrierMaterials(look: OasisLook): AreaMaterials {
  const map = atlas(look.maps.asphalt.anisotropy);
  const glow = decorations["track wall wraps"];
  const spill = decorations["track fence steel"];
  return {
    plain: {
      "track oasis boards": made("track oasis boards", {
        map,
        roughness: 0.58,
      }),
      "track oasis screen": made("track oasis screen", {
        color: new THREE.Color(0.05, 0.05, 0.05),
        emissive: new THREE.Color(1, 1, 1),
        emissiveMap: map,
        emissiveIntensity: 1.4,
        roughness: 0.3,
      }),
      "track oasis armco steel": made("track oasis armco steel", {
        color: new THREE.Color(0.6, 0.61, 0.6),
        roughness: 0.42,
        metalness: 0.55,
      }),
      "track oasis post steel": made("track oasis post steel", {
        color: new THREE.Color(0.36, 0.37, 0.37),
        roughness: 0.6,
        metalness: 0.4,
      }),
      "track oasis fence steel": made("track oasis fence steel", {
        color: new THREE.Color(0.72, 0.73, 0.73),
        roughness: 0.45,
        metalness: 0.35,
      }),
      "track oasis pit wall skin": made("track oasis pit wall skin", {
        color: new THREE.Color(0.84, 0.85, 0.86),
        roughness: 0.3,
        metalness: 0.55,
      }),
      "track oasis tyre rubber": made("track oasis tyre rubber", {
        color: new THREE.Color(0.045, 0.045, 0.048),
        roughness: 0.86,
      }),
      "track oasis gantry steel": made("track oasis gantry steel", {
        color: new THREE.Color(0.8, 0.81, 0.82),
        roughness: 0.5,
        metalness: 0.3,
      }),
    },
    decorate: {
      ...(glow ? { "track oasis boards": glow } : {}),
      ...(spill
        ? {
            "track oasis armco steel": spill,
            "track oasis fence steel": spill,
            "track oasis gantry steel": spill,
            "track oasis pit wall skin": spill,
          }
        : {}),
    },
  };
}
