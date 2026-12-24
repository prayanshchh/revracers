import * as THREE from "three/webgpu";
import { float, texture, uv } from "three/tsl";
import { cornerSwatch, cornerWord } from "./monza-corner-paint.ts";
import {
  type RunoffAd,
  type RunoffArt,
  monzaRunoffAds,
  runoffArts,
} from "./monza-runoff-paint.ts";
import { type SkyRadiance, wetRunoff } from "./road.ts";
import { wornPaint } from "./runoff-wear.ts";
import { screenBump } from "./track-surface.ts";
import { SkyLitMaterial } from "./sky-ambient.ts";

const cellWidth = 2048,
  cellHeight = 512;

function drawAtlas() {
  const sheet = document.createElement("canvas");
  sheet.width = cellWidth;
  sheet.height = cellHeight * runoffArts.length;
  const context = sheet.getContext("2d");
  if (!context) throw new Error("Monza run-off paint needs a canvas");
  const ctx = context;
  let angle = 0;
  const metres = (ad: RunoffAd) => ({
    x: cellWidth / (ad.to - ad.from),
    y: cellHeight / (ad.far - ad.near),
  });
  const sans = 'italic 900 100px "Arial Black", Arial, sans-serif';
  const serif = 'bold 100px "Times New Roman", Times, serif';
  const word = (
    text: string,
    cx: number,
    cy: number,
    long: number,
    tall: number,
    scale: { x: number; y: number },
    fill: string,
    font = sans,
  ) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(scale.x, scale.y);
    ctx.rotate((angle * Math.PI) / 180);
    ctx.font = font;
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    const box = ctx.measureText(text);
    const width = box.actualBoundingBoxLeft + box.actualBoundingBoxRight;
    ctx.scale(long / width, tall / box.actualBoundingBoxAscent);
    ctx.fillStyle = fill;
    ctx.fillText(
      text,
      box.actualBoundingBoxLeft - width / 2,
      box.actualBoundingBoxAscent / 2,
    );
    ctx.restore();
  };
  const cell = (
    art: RunoffArt,
    draw: (scale: { x: number; y: number }) => void,
  ) => {
    const ad = monzaRunoffAds.find((a) => a.art === art);
    const spread = cellWidth / cornerWord.long;
    angle = ad?.angle ?? 0;
    ctx.save();
    ctx.translate(0, runoffArts.indexOf(art) * cellHeight);
    ctx.beginPath();
    ctx.rect(0, 0, cellWidth, cellHeight);
    ctx.clip();
    draw(ad ? metres(ad) : { x: spread, y: spread });
    ctx.restore();
  };
  const across = (m: { y: number }, d: number, near: number) =>
    (d - near) * m.y;
  const flood = (colour: string) => {
    ctx.fillStyle = colour;
    ctx.fillRect(0, 0, cellWidth, cellHeight);
  };

  cell("rettifilo", (m) => {
    const { letters, tall } = cornerWord;
    flood("#4a5140");
    word(
      "REVRACERS",
      cellWidth / 2,
      cellHeight / 2,
      letters,
      tall,
      m,
      "#f6e414",
    );
    ctx.fillStyle = "#1d8d6b";
    ctx.fillRect(0, 0, cellWidth, cellHeight * 2 * cornerSwatch.green);
  });
  cell("gore sky", (m) => {
    flood("#2f9fd6");
    const wedge = { x: m.x, y: cellHeight };
    word("R", 25.4 * m.x, cellHeight * 0.53, 2.8, 0.66, wedge, "#f4f6f4");
    word("EVRACERS", 16.6 * m.x, cellHeight * 0.5, 14, 0.42, wedge, "#f4f6f4");
  });
  cell("gore title", (m) => {
    flood("#54565a");
    const wedge = { x: m.x, y: cellHeight };
    word(
      "REVRACERS",
      9 * m.x,
      cellHeight * 0.6,
      16.4,
      0.46,
      wedge,
      "#ee5a22",
      serif,
    );
    word(
      "REVRACERS 26",
      9 * m.x,
      cellHeight * 0.2,
      16.4,
      0.14,
      wedge,
      "#eef0ec",
      'bold 100px "Arial Narrow", Arial, sans-serif',
    );
  });
  cell("parabolica bands", (m) => {
    const fade = ctx.createLinearGradient(0, 0, cellWidth, 0);
    fade.addColorStop(0, "rgba(0,0,0,0)");
    fade.addColorStop(0.03, "rgba(0,0,0,1)");
    fade.addColorStop(0.97, "rgba(0,0,0,1)");
    fade.addColorStop(1, "rgba(0,0,0,0)");
    const flag = (colour: string, side: number, beside: number) => {
      ctx.fillStyle = colour;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      for (let x = 0; x <= cellWidth; x += 8) {
        const s = 5420 - x / m.x;
        const swell = Math.min(1, Math.max(0, (Math.abs(s - 5278) - 18) / 28));
        const ease = swell * swell * (3 - 2 * swell);
        ctx.lineTo(x, across(m, beside + (side - beside) * ease, 0.3));
      }
      ctx.lineTo(cellWidth, 0);
      ctx.fill();
    };
    flood("#c9362b");
    flag("#e6e4dc", 3.5, 1.9);
    flag("#16804f", 1.9, 0.3);
    ctx.globalCompositeOperation = "destination-in";
    ctx.fillStyle = fade;
    ctx.fillRect(0, 0, cellWidth, cellHeight);
  });
  cell("parabolica badge", (m) => {
    const cy = across(m, 3.4, 1.7);
    ctx.save();
    ctx.translate(cellWidth / 2, cy);
    ctx.scale(11.5 * m.x, 1.55 * m.y);
    ctx.beginPath();
    ctx.ellipse(0, 0, 1, 1, 0, 0, Math.PI * 2);
    ctx.restore();
    ctx.fillStyle = "#24479a";
    ctx.fill();
    ctx.lineWidth = 44;
    ctx.strokeStyle = "#f3f2ec";
    ctx.stroke();
    word("REVRACERS", cellWidth / 2, cy, 17, 1.36, m, "#f3f2ec");
  });
  return sheet;
}

export function runoffPaintMaterial(
  anisotropy: number,
  pavement: THREE.Texture,
  sky: SkyRadiance | null,
): THREE.MeshStandardNodeMaterial {
  const atlas = new THREE.CanvasTexture(drawAtlas());
  atlas.flipY = false;
  atlas.colorSpace = THREE.SRGBColorSpace;
  atlas.anisotropy = anisotropy;
  atlas.generateMipmaps = true;
  atlas.minFilter = THREE.LinearMipmapLinearFilter;
  const m = new SkyLitMaterial({
    name: "monza runoff paint",
    alphaTest: 0.5,
    polygonOffset: true,
    polygonOffsetFactor: 2,
    polygonOffsetUnits: 8,
  });
  const ink = texture(atlas, uv());
  const metres = uv(1);
  const worn = wornPaint(pavement, metres.x, metres.y);
  m.colorNode = worn.paint(ink.rgb);
  m.normalNode = screenBump(worn.relief, 0.5);
  m.opacityNode = ink.a;
  m.roughnessNode = float(0.7);
  wetRunoff(m, sky, float(1));
  return m;
}
