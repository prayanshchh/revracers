import * as THREE from "three/webgpu";
import { pads } from "./oasis-aprons.ts";
import { lane } from "./oasis-pit-kit.ts";

const width = 4096;
const ink = "#f3f710";
const tar = "#363a3a";
const blue = "#02839d";
const green = "#029d5a";
const white = "#e9ece8";
const rim = "#1f3a38";

function letters(
  context: CanvasRenderingContext2D,
  text: string,
  font: string,
  centre: [number, number],
  size: [number, number],
) {
  context.save();
  context.font = font;
  context.textAlign = "center";
  context.textBaseline = "alphabetic";
  const metrics = context.measureText(text);
  const tall =
    metrics.actualBoundingBoxAscent + metrics.actualBoundingBoxDescent;
  context.translate(centre[0], centre[1]);
  context.scale(size[0] / metrics.width, size[1] / tall);
  context.fillText(
    text,
    0,
    (metrics.actualBoundingBoxAscent - metrics.actualBoundingBoxDescent) / 2,
  );
  context.restore();
}

function finish(canvas: HTMLCanvasElement, name: string) {
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  map.wrapS = THREE.RepeatWrapping;
  return new THREE.MeshStandardMaterial({
    name,
    map,
    roughness: 0.8,
    polygonOffset: true,
    polygonOffsetFactor: 2,
    polygonOffsetUnits: 4,
  });
}

export function padMaterial(): THREE.MeshStandardMaterial {
  const tall = Math.max(
    ...pads.map((pad) =>
      Math.round((width * (pad.box[1] ?? 1)) / (pad.box[0] ?? 1)),
    ),
  );
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = tall * pads.length;
  const context = canvas.getContext("2d");
  if (context)
    pads.forEach((pad, row) => {
      const [, , height = 1] = pad.letters;
      const [boxLength = 1, boxHeight = 1] = pad.box;
      const top = row * tall;
      context.fillStyle = tar;
      context.fillRect(0, top, width, tall);
      context.fillStyle = ink;
      for (const word of pad.words)
        letters(
          context,
          word.text,
          `italic 900 200px Arial Black, Arial, sans-serif`,
          [width * (0.5 + word.at / boxLength), top + tall / 2],
          [(width * word.length) / boxLength, (tall * height) / boxHeight],
        );
    });
  return finish(canvas, "track oasis pad paint");
}

export function bandMaterial(): THREE.MeshStandardMaterial {
  const { carpet } = lane;
  const block = 2048;
  const scale = block / carpet.block;
  const tall = Math.round(scale * carpet.width);
  const canvas = document.createElement("canvas");
  canvas.width = block * 2;
  canvas.height = tall;
  const context = canvas.getContext("2d");
  const [inner = 0, outer = 0] = carpet.lines.map((line) => line * scale);
  const paint = tall - inner - outer;
  if (context) {
    context.font = "700 200px Arial Rounded MT Bold, Arial, sans-serif";
    context.textAlign = "center";
    context.lineJoin = "round";
    const metrics = context.measureText(carpet.text);
    const rise =
      metrics.actualBoundingBoxAscent - metrics.actualBoundingBoxDescent;
    const size =
      (paint * carpet.letters) /
      (metrics.actualBoundingBoxAscent + metrics.actualBoundingBoxDescent);
    [green, blue].forEach((colour, k) => {
      context.fillStyle = colour;
      context.fillRect(k * block, 0, block, tall);
      context.save();
      context.translate((k + 0.5) * block, outer + paint / 2);
      context.scale(size, size);
      context.lineWidth = (0.035 * scale) / size;
      context.strokeStyle = rim;
      context.strokeText(carpet.text, 0, rise / 2);
      context.fillStyle = white;
      context.fillText(carpet.text, 0, rise / 2);
      context.restore();
    });
    context.fillStyle = white;
    context.fillRect(0, 0, block * 2, outer);
    context.fillRect(0, tall - inner, block * 2, inner);
  }
  return finish(canvas, "track oasis band paint");
}
