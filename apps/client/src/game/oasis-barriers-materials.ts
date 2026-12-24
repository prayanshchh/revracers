import * as THREE from "three/webgpu";
import {
  float,
  mix,
  normalLocal,
  positionLocal,
  smoothstep,
  step,
  texture,
  uv,
  vec3,
} from "three/tsl";
import { screenBump } from "./track-surface.ts";
import { cityGlow } from "./street-city.ts";
import boardsUrl from "../../../../content/tracks/pearl-oasis/textures/boards/boards.webp?url";
import type { AreaMaterials, OasisLook } from "./oasis-site.ts";
import { releaseOnceUploaded } from "./preload.ts";
import { decorations, wordPrint } from "./street-ground.ts";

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

function panelPrint() {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 18 * 192;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Missing marker canvas");
  for (let i = 0; i < 18; i++) {
    const y = i * 192;
    ctx.fillStyle = i < 15 ? "#102134" : "#080d16";
    ctx.fillRect(0, y, 512, 192);
    ctx.strokeStyle = i < 16 ? "#edece4" : "#39404b";
    ctx.lineWidth = 6;
    ctx.strokeRect(9, y + 9, 494, 174);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = i > 15 ? "#ffcb33" : "#f8f8f6";
    ctx.font = i < 16 ? "900 160px sans-serif" : "bold 83px monospace";
    ctx.fillText(
      ["300", "SAKHIR", "BAHRAIN"][i - 15] ?? String(i + 1).padStart(2, "0"),
      i < 15 ? 335 : 256,
      y + 102,
      436,
    );
    if (i < 15) {
      ctx.fillStyle = "#c72937";
      ctx.fillRect(21, y + 20, 172, 152);
      ctx.font = "bold 47px sans-serif";
      ctx.fillStyle = "white";
      ctx.fillText("TURN", 107, y + 101);
    }
  }
  const atlas = new THREE.CanvasTexture(canvas);
  atlas.colorSpace = THREE.SRGBColorSpace;
  atlas.anisotropy = 8;
  const print = texture(atlas).rgb;
  const mat = new THREE.MeshStandardNodeMaterial({
    side: THREE.DoubleSide,
    roughness: 0.44,
  });
  mat.colorNode = print;
  mat.emissiveNode = print.mul(cityGlow.mul(0.34).add(0.075));
  return mat;
}

export function oasisBarrierMaterials(look: OasisLook): AreaMaterials {
  const map = atlas(look.maps.asphalt.anisotropy);
  const spill = decorations["track fence steel"];
  return {
    special: { "track oasis numbers": panelPrint() },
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
        color: new THREE.Color(0.27, 0.29, 0.31),
        roughness: 0.45,
        metalness: 0.35,
      }),
      "track oasis gate steel": made("track oasis gate steel", {
        color: new THREE.Color(0.27, 0.29, 0.31),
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
      "track mesh fence": (made) => {
        made.colorNode = vec3(0.18, 0.205, 0.22);
        made.emissiveNode = vec3(0.026, 0.033, 0.043).mul(cityGlow);
      },
      "track oasis boards": wordPrint(0.36),
      ...(spill ? { "track oasis armco steel": spill } : {}),
      "track oasis tyre rubber": (made) => {
        const worn = uv().x;
        const dust = texture(
          look.maps.pavement,
          positionLocal.xz.add(positionLocal.y).mul(0.81),
        ).g;
        const settled = smoothstep(0.5, 0.95, normalLocal.y)
          .mul(0.5)
          .add(dust.sub(0.42).max(0).mul(0.5));
        made.colorNode = mix(
          vec3(0.044, 0.041, 0.041).mul(mix(float(1), worn, step(0.1, worn))),
          vec3(0.26, 0.21, 0.145),
          settled.clamp(0, 0.6),
        );
        made.normalNode = screenBump(dust.mul(0.006), 1);
      },
      ...(spill
        ? {
            "track oasis fence steel": spill,
            "track oasis gate steel": spill,
            "track oasis gantry steel": spill,
            "track oasis pit wall skin": spill,
          }
        : {}),
    },
  };
}
