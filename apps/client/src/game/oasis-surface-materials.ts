import * as THREE from "three/webgpu";
import { vec3 } from "three/tsl";
import type { AreaMaterials, OasisLook } from "./oasis-site.ts";
import { oasisGroundFiles, shadeOasisGround } from "./oasis-surface-ground.ts";
import { padMaterial } from "./oasis-surface-pads.ts";
import { racingLine, roadAge, roadDustMaterial } from "./oasis-surface-road.ts";
import { floodSheen } from "./pavement.ts";
import { wetRunoff } from "./road.ts";
import type { KerbPaint } from "./kerb-paint.ts";

export const oasisSurfaceFiles = oasisGroundFiles;

const roadTone: [number, number, number] = [0.68, 0.68, 0.6];
const kerbPaint: KerbPaint = {
  red: [0.47, 0.016, 0.042],
  white: [0.71, 0.7, 0.63],
  edge: [0.71, 0.7, 0.63],
  edgeWidth: 0.05,
  border: 0.15,
  block: 2.1,
  sand: [0.035, 0.034, 0.032],
  worn: 0.55,
};

function gridYellow() {
  return new THREE.MeshStandardMaterial({
    color: new THREE.Color().setRGB(0.68, 0.46, 0.03),
    roughness: 0.72,
    polygonOffset: true,
    polygonOffsetFactor: 2,
    polygonOffsetUnits: 4,
  });
}

export function oasisSurfaceMaterials(look: OasisLook): AreaMaterials {
  const { base, maps, soil, sky } = look;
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
    plain: {
      "track oasis pad paint": padMaterial(),
      "track grid pit yellow": gridYellow(),
    },
    special: { "track oasis road dust": roadDustMaterial() },
    decorate: {
      "track desert sand": (made) => {
        const zones = shadeOasisGround(made, ground);
        wetRunoff(made, sky, zones.sealed, zones.gravel, 0.32);
      },
      "track road asphalt": (made) => {
        if (made.colorNode)
          made.colorNode = roadAge(
            (made.colorNode as THREE.Node<"vec3">).mul(vec3(...roadTone)),
          ).mul(racingLine());
        made.emissiveNode = vec3(0.014, 0.016, 0.018).mul(
          floodSheen(maps.pavement),
        );
      },
    },
  };
}
