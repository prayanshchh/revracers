import * as THREE from "three/webgpu";
import { texture, uv, vec2 } from "three/tsl";
import { gridFile } from "./car-files.ts";
import { drawBadge, mend } from "./number-paint.ts";
import { loadPicture } from "./preload.ts";

const crop = { u: 0.655, v: 0.872 };
const picture = { width: 1414, height: 525 };
const numbers = [281, 713];
const numberRow = 296;
const code = { x: 497, y: 312, w: 104, h: 46 };
const digits = { w: 62, h: 86, tall: 62 };
const widest = 92;
const pad = 14;
const gain = 1.45;
const white = "#f3f3f0";
const black = "#101014";

interface Wearer {
  teamId: string;
  number: number;
  last: string;
  colour: string;
}

function repaint(ctx: CanvasRenderingContext2D, wearer: Wearer): void {
  const badge = (text: string, at: [number, number], tall: number) => {
    const rims: [string, number][] = [
      [black, tall * 0.22],
      [wearer.colour, tall * 0.1],
    ];
    drawBadge(ctx, text, { at, tall, widest, colour: white, rims });
  };
  for (const x of numbers) {
    const box = { x: x - digits.w / 2, y: numberRow - digits.h / 2 };
    mend(ctx, { ...box, w: digits.w, h: digits.h }, true, pad);
  }
  mend(
    ctx,
    { ...code, x: code.x - code.w / 2, y: code.y - code.h / 2 },
    true,
    pad,
  );
  for (const x of numbers)
    badge(String(wearer.number), [x, numberRow], digits.tall);
  badge(wearer.last.slice(0, 3).toUpperCase(), [code.x, code.y], 34);
}

export async function helmetPaint(
  wearer: Wearer,
  like: THREE.MeshStandardMaterial,
): Promise<THREE.MeshPhysicalNodeMaterial> {
  const url = gridFile(wearer.teamId, "albedo-lod.jpg", false);
  const livery = await loadPicture(url);
  const canvas = document.createElement("canvas");
  Object.assign(canvas, picture);
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (ctx) {
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(
      livery,
      crop.u * livery.width,
      crop.v * livery.height,
      (1 - crop.u) * livery.width,
      (1 - crop.v) * livery.height,
      0,
      0,
      picture.width,
      picture.height,
    );
    repaint(ctx, wearer);
  }
  livery.close();
  const map = new THREE.CanvasTexture(canvas);
  map.flipY = false;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 16;
  const material = new THREE.MeshPhysicalNodeMaterial({
    name: "podium helmet",
    roughness: 0.3,
    clearcoat: 1,
    clearcoatRoughness: 0.06,
    envMap: like.envMap,
    envMapIntensity: like.envMapIntensity,
    envMapRotation: like.envMapRotation,
  });
  const at = uv()
    .sub(vec2(crop.u, crop.v))
    .div(vec2(1 - crop.u, 1 - crop.v));
  material.colorNode = texture(map, at).rgb.mul(gain);
  return material;
}
