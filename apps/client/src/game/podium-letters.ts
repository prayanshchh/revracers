import * as THREE from "three/webgpu";
import { smoothstep, texture, uniform, uv, vec3 } from "three/tsl";
import type { StageLight } from "./podium-light.ts";
import { canvasTexture, lettering } from "./podium-stage.ts";

const layers = 20;
const layerGap = 0.022;
const picture = { width: 2048, height: 512 };
const revealEdge = 0.05;
const rim = 24;
const deepest = 0.05;

function sideOf(colour: string): THREE.Color {
  const tint = new THREE.Color(colour);
  const { r, g, b } = tint;
  const bright = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return tint.multiplyScalar(Math.min(0.7, deepest / Math.max(bright, 1e-3)));
}

export class WinnerLetters {
  readonly root = new THREE.Group();
  private readonly reveal = uniform(0);

  constructor(light: StageLight, word: string, width: number, colour: string) {
    const height = (width * picture.height) / picture.width;
    const map = canvasTexture(picture.width, picture.height, (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = "#fff";
      ctx.strokeStyle = "#000";
      lettering(ctx, word, {
        x: w / 2,
        y: h * 0.54,
        size: h * 1.12,
        width: w * 0.97,
        rim,
      });
    });
    const ink = texture(map);
    const shown = smoothstep(
      uv().x.sub(revealEdge),
      uv().x.add(revealEdge),
      this.reveal.mul(1 + revealEdge * 2).sub(revealEdge),
    );
    const { r, g, b } = sideOf(colour);
    const plane = new THREE.PlaneGeometry(width, height);
    for (let i = 0; i < layers; i++) {
      const paint = vec3(r, g, b).mul(0.45 + (0.55 * i) / (layers - 1));
      const material =
        i === layers - 1 ? light.sign(paint, ink.r) : light.screen(paint, 1);
      material.opacityNode = ink.a.mul(shown);
      material.alphaTest = 0.5;
      material.alphaToCoverage = true;
      const mesh = new THREE.Mesh(plane, material);
      mesh.position.z = (i - layers + 1) * layerGap;
      this.root.add(mesh);
    }
  }

  show(progress: number): void {
    this.reveal.value = progress;
  }
}
