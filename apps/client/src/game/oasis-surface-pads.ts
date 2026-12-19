import * as THREE from "three/webgpu";
import { pads } from "./oasis-aprons.ts";

const width = 2048;
const ink = "#f3cf12";
const tar = "#1d1e1d";

function random(seed: number) {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

function scuff(context: CanvasRenderingContext2D, top: number, tall: number) {
  const next = random(top + 7);
  for (let k = 0; k < 900; k++) {
    const x = next() * width;
    const y = top + next() * tall;
    const size = 2 + next() * 9;
    context.fillStyle = `rgba(29, 30, 29, ${String(0.25 + next() * 0.6)})`;
    context.fillRect(x, y, size, size * (0.4 + next()));
  }
  for (let k = 0; k < 14; k++) {
    const y = top + next() * tall;
    context.strokeStyle = `rgba(8, 8, 8, ${String(0.15 + next() * 0.3)})`;
    context.lineWidth = 18 + next() * 30;
    context.beginPath();
    context.moveTo(0, y);
    context.bezierCurveTo(
      width * 0.3,
      y + (next() - 0.5) * tall,
      width * 0.7,
      y + (next() - 0.5) * tall,
      width,
      y + (next() - 0.5) * tall * 0.6,
    );
    context.stroke();
  }
}

export function padMaterial(): THREE.MeshStandardMaterial {
  const rows = pads.map((pad) => Math.round((width * pad.depth) / pad.length));
  const tall = Math.max(...rows);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = tall * pads.length;
  const context = canvas.getContext("2d");
  if (context)
    pads.forEach((pad, row) => {
      const top = row * tall;
      context.fillStyle = tar;
      context.fillRect(0, top, width, tall);
      context.fillStyle = ink;
      context.font = `italic 900 ${String(Math.round(tall * 0.62))}px Arial Black, Arial, sans-serif`;
      context.textAlign = "center";
      context.textBaseline = "middle";
      context.save();
      context.translate(width / 2, top + tall / 2);
      context.scale(
        Math.min(1, (width * 0.9) / context.measureText(pad.text).width),
        1,
      );
      context.fillText(pad.text, 0, 0);
      context.restore();
      scuff(context, top, tall);
    });
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return new THREE.MeshStandardMaterial({
    name: "track oasis pad paint",
    map,
    roughness: 0.82,
    polygonOffset: true,
    polygonOffsetFactor: 2,
    polygonOffsetUnits: 4,
  });
}
