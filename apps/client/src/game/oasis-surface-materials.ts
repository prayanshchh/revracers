import * as THREE from "three/webgpu";
import { vec3 } from "three/tsl";
import apronAUrl from "../../../../content/tracks/pearl-oasis/textures/apron_a.png?url";
import apronBUrl from "../../../../content/tracks/pearl-oasis/textures/apron_b.png?url";
import { apronMap } from "./desert-ground.ts";
import { type ApronDesign, shadeDesertGround } from "./desert-surface.ts";
import type { AreaMaterials, OasisLook } from "./oasis-site.ts";
import { floodSheen } from "./pavement.ts";
import { wetRunoff } from "./road.ts";
import { cityGlow } from "./street-city.ts";
import type { KerbPaint } from "./track-surface.ts";

export const oasisSurfaceFiles = [apronAUrl, apronBUrl];

const roadTone: [number, number, number] = [0.6, 0.65, 0.7];
const kerbPaint: KerbPaint = {
  red: [0.56, 0.008, 0.024],
  white: [0.78, 0.76, 0.73],
};

const apron: ApronDesign = {
  reach: 120,
  fold: 5412,
  paint: ({ a, b, rubber, paint, layer }) => {
    layer(a.r, paint(vec3(0.54, 0.005, 0.022)).mul(rubber), 0.62);
    layer(b.r, paint(vec3(0.009, 0.115, 0.43)), 0.61);
    layer(b.b, paint(vec3(0.85, 0.36, 0.049)), 0.61);
  },
};

export function oasisSurfaceMaterials(look: OasisLook): AreaMaterials {
  const { base, maps, soil, gravel, sky } = look;
  const kerb = base["track road kerb"];
  if (kerb) kerb.userData["kerb"] = kerbPaint;
  const ground = {
    soil,
    a: apronMap(apronAUrl),
    b: apronMap(apronBUrl),
    grain: maps.asphalt,
    pavement: maps.pavement,
    streaks: maps.streaks,
  };
  return {
    plain: {
      "track words road paint": new THREE.MeshStandardMaterial({
        name: "track words road paint",
        map: base["track wall wraps"]?.map ?? null,
        roughness: 0.6,
        color: new THREE.Color(0.72, 0.72, 0.72),
      }),
    },
    decorate: {
      "track desert sand": (made) => {
        const zones = shadeDesertGround(made, ground, gravel, apron);
        wetRunoff(made, sky, zones.sealed, zones.gravel, 0.32);
      },
      "track road asphalt": (made) => {
        if (made.colorNode)
          made.colorNode = (made.colorNode as THREE.Node<"vec3">).mul(
            vec3(...roadTone),
          );
        made.emissiveNode = vec3(0.014, 0.016, 0.018)
          .mul(floodSheen(maps.pavement))
          .mul(cityGlow);
      },
    },
  };
}
