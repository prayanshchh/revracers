import * as THREE from "three/webgpu";
import { float, mix, texture, uv, vec2, vec3 } from "three/tsl";
import type { AreaMaterials, OasisLook } from "./oasis-site.ts";
import {
  oasisGroundFiles,
  shadeBasin,
  shadeOasisGround,
} from "./oasis-surface-ground.ts";
import { bandMaterial, padMaterial } from "./oasis-surface-pads.ts";
import { roadDustMaterial } from "./oasis-surface-road.ts";
import { floodSheen } from "./pavement.ts";
import { wornPaint } from "./runoff-wear.ts";
import { screenBump } from "./track-surface.ts";
import { cityGlow } from "./street-city.ts";
import { wetRunoff } from "./road.ts";
import type { KerbPaint } from "./kerb-paint.ts";

export const oasisSurfaceFiles = oasisGroundFiles;

const kerbPaint: KerbPaint = {
  red: [0.47, 0.016, 0.042],
  white: [0.71, 0.7, 0.63],
  edge: [0.71, 0.7, 0.63],
  edgeWidth: 0.05,
  line: [0.065, 0.32, 0.5],
  lineWidth: 0.09,
  sand: [0.035, 0.034, 0.032],
  worn: 0.7,
  soil: [0.43, 0.34, 0.23],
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

function roughPaint(
  made: THREE.MeshStandardNodeMaterial,
  source: THREE.MeshStandardMaterial,
  pavement: THREE.Texture,
  size: THREE.Node<"vec2">,
) {
  if (!source.map) return;
  const metres = uv().mul(size);
  const worn = wornPaint(pavement, metres.x, metres.y, vec3(0.36, 0.3, 0.22));
  made.colorNode = worn.paint(texture(source.map, uv()).rgb);
  made.normalNode = screenBump(worn.relief, 0.5);
}

export function oasisSurfaceMaterials(look: OasisLook): AreaMaterials {
  const { base, maps, soil, sky, use } = look;
  const kerb = base["track road kerb"];
  if (kerb) kerb.userData["kerb"] = { ...kerbPaint, use };
  const ground = {
    soil,
    grain: maps.asphalt,
    pavement: maps.pavement,
    grass: maps.grass,
    streaks: maps.streaks,
    use,
  };
  return {
    plain: {
      "track oasis pad paint": padMaterial(),
      "track oasis band paint": bandMaterial(),
      "track oasis apron": new THREE.MeshStandardMaterial({
        name: "track oasis apron",
        roughness: 0.85,
      }),
      "track grid pit yellow": gridYellow(),
    },
    special: { "track oasis road dust": roadDustMaterial() },
    decorate: {
      "track oasis pad paint": (made, source) => {
        roughPaint(made, source, maps.pavement, vec2(60, 56));
        wetRunoff(made, sky, float(1), float(0), 0.32);
      },
      "track oasis band paint": (made, source) => {
        roughPaint(made, source, maps.pavement, vec2(20, 3));
        wetRunoff(made, sky, float(1), float(0), 0.32);
      },
      "track desert sand": (made) => {
        shadeBasin(made, soil, use);
        wetRunoff(made, sky, float(0), float(0), 0.32);
      },
      "track oasis apron": (made) => {
        const zones = shadeOasisGround(made, ground);
        wetRunoff(made, sky, zones.sealed, zones.gravel, 0.32);
      },
      "track road asphalt": (made) => {
        made.emissiveNode = vec3(0.042, 0.043, 0.0435)
          .mul(mix(float(0.055), float(1), cityGlow))
          .mul(floodSheen(maps.pavement));
      },
    },
  };
}
