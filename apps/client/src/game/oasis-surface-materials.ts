import * as THREE from "three/webgpu";
import { vec3 } from "three/tsl";
import type { AreaMaterials, OasisLook } from "./oasis-site.ts";
import { oasisGroundFiles, shadeOasisGround } from "./oasis-surface-ground.ts";
import { padMaterial } from "./oasis-surface-pads.ts";
import { floodSheen } from "./pavement.ts";
import { wetRunoff } from "./road.ts";
import type { KerbPaint } from "./track-surface.ts";

export const oasisSurfaceFiles = oasisGroundFiles;

const roadTone: [number, number, number] = [0.68, 0.68, 0.6];
const kerbPaint: KerbPaint = {
  red: [0.56, 0.008, 0.024],
  white: [0.78, 0.76, 0.73],
};

export function oasisSurfaceMaterials(look: OasisLook): AreaMaterials {
  const { base, maps, soil, gravel, sky } = look;
  const kerb = base["track road kerb"];
  if (kerb) kerb.userData["kerb"] = kerbPaint;
  const ground = {
    soil,
    grain: maps.asphalt,
    pavement: maps.pavement,
    grass: maps.grass,
    streaks: maps.streaks,
  };
  return {
    plain: { "track oasis pad paint": padMaterial() },
    decorate: {
      "track desert sand": (made) => {
        const zones = shadeOasisGround(made, ground, gravel);
        wetRunoff(made, sky, zones.sealed, zones.gravel, 0.32);
      },
      "track road asphalt": (made) => {
        if (made.colorNode)
          made.colorNode = (made.colorNode as THREE.Node<"vec3">).mul(
            vec3(...roadTone),
          );
        made.emissiveNode = vec3(0.014, 0.016, 0.018).mul(
          floodSheen(maps.pavement),
        );
      },
    },
  };
}
