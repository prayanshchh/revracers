import * as THREE from "three/webgpu";
import { texture, uv } from "three/tsl";
import { hash } from "./street-shell.ts";

type Block = [number, number, number, number];

function windows(
  ctx: CanvasRenderingContext2D,
  [left, top, width, foot]: Block,
  seed: number,
  tones: string[],
): void {
  const across = 1.6 + hash(seed + 2.1) * 1.9;
  const rise = 1.5 + hash(seed + 3.7) * 1.3;
  const lit = 0.1 + hash(seed + 4.9) ** 2 * 0.42;
  const house = Math.floor(hash(seed + 1.3) * tones.length);
  for (let v = top + 1; v < foot; v += rise) {
    const dark = hash(v * 17.3 + seed) < 0.2;
    if (dark) continue;
    for (let u = left + 1; u < left + width - 1; u += across) {
      const roll = hash(u * 243 + v * 7.1);
      if (roll > lit) continue;
      const own = hash(roll * 911 + u);
      const tone = own < 0.72 ? house : Math.floor(own * 3.5 * tones.length);
      ctx.globalAlpha = 0.25 + (roll / lit) ** 2 * 0.75;
      ctx.fillStyle = tones[tone % tones.length] ?? "#ffc175";
      ctx.fillRect(u, v, Math.min(1.3, across * 0.7), 1);
    }
  }
  ctx.globalAlpha = 1;
}

export function cityLights(glow: THREE.Node<"float">) {
  const canvas = document.createElement("canvas");
  canvas.width = 4096;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("City lights require a canvas");
  const wash = ctx.createLinearGradient(0, 0, 0, 128);
  wash.addColorStop(0, "rgba(29,23,58,0)");
  wash.addColorStop(0.45, "rgba(69,40,64,0.37)");
  wash.addColorStop(0.69, "rgba(121,66,36,0.68)");
  wash.addColorStop(0.93, "#191421");
  ctx.fillStyle = wash;
  ctx.fillRect(0, 0, 4096, 128);
  const tones = ["#ffa253", "#ffe5af", "#ffdac2", "#ffc175", "#91bcf7"];
  for (let row = 0; row < 6; row++) {
    const horizon = 87 + row * 5;
    for (let x = 0; x < 4096;) {
      const n = row * 5000 + x;
      const width = Math.floor(4 + hash(n) * 24);
      const y =
        horizon -
        Math.floor(
          2 + hash(n + 0.5) ** 5 * 20 + Math.sin((x * Math.PI) / 128) * 2,
        );
      ctx.fillStyle = row % 2 === 1 ? "#1c1824" : "#2a1d26";
      ctx.fillRect(x, y, width, 128 - y);
      windows(ctx, [x, y, width, horizon], n, tones);
      if (y < horizon - 14) {
        ctx.fillStyle = "#ff4419";
        ctx.fillRect(x + 1, y - 1, 1.4, 1.4);
      }
      x += width;
    }
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  const material = new THREE.MeshBasicNodeMaterial({
    side: THREE.BackSide,
    transparent: true,
    depthWrite: false,
  });
  const skyline = texture(map, uv());
  material.colorNode = skyline.rgb.mul(glow.mul(1.7));
  material.opacityNode = skyline.a.mul(glow);
  const mesh = new THREE.Mesh(
    new THREE.CylinderGeometry(2480, 2480, 490, 128, 1, true),
    material,
  );
  mesh.position.set(-390, 115, -892);
  mesh.name = "city horizon";
  return mesh;
}
