import * as THREE from "three/webgpu";
import { vec3 } from "three/tsl";
import {
  facadeMaterial,
  lawnMaterial,
  lotMaterial,
  roadMaterial,
  skylineMaterial,
} from "./desert-ground.ts";
import type { AreaMaterials, OasisLook } from "./oasis-site.ts";
import { villageCentre } from "./oasis-village.ts";
import { cityGlow } from "./street-city.ts";
import { wheelMesh } from "./street-landmarks.ts";

const serviceWindow: [number, number, number] = [0.32, 0.25, 0.17];

export function oasisLandmarks(): THREE.Object3D {
  const wheel = wheelMesh({
    x: 0,
    y: 0,
    z: 0,
    diameter: 136,
    height: 146,
    turn: -Math.atan2(4, 3),
  });
  wheel.scale.setScalar(0.4);
  wheel.position.set(...villageCentre);
  return wheel;
}

export function oasisSurroundMaterials(look: OasisLook): AreaMaterials {
  return {
    special: {
      "track dune skyline": skylineMaterial(),
      "track scenery facade": facadeMaterial(),
      "track lot asphalt": lotMaterial(),
      "track service road": roadMaterial(look.soil),
      "track desert lawn": lawnMaterial(look.maps.grass),
    },
    decorate: {
      "track service glass": (made) => {
        made.emissiveNode = vec3(...serviceWindow).mul(cityGlow);
      },
    },
  };
}
