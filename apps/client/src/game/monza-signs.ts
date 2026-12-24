import * as THREE from "three/webgpu";
import { wrapV } from "./trackside-plan.ts";
import { print } from "./monza-kit.ts";

const ink = "#0d1b2b",
  red = "#d4162d",
  green = "#007143",
  white = "#fffdf5";
const colours = [green, white, red];
const width = 1536,
  height = width / 8;

export function monzaSigns(anisotropy: number) {
  const sheet = document.createElement("canvas");
  sheet.width = width;
  sheet.height = Math.round(height / (wrapV(0, 0) - wrapV(0, 1)));
  const context = sheet.getContext("2d");
  if (!context) throw new Error("Monza signage needs a canvas");
  const ctx = context;
  const fill = (colour: string, x: number, y: number, w: number, h: number) => {
    ctx.fillStyle = colour;
    ctx.fillRect(x, y, w, h);
  };
  function row(id: number, background: string) {
    ctx.setTransform(1, 0, 0, 1, 0, Math.round(wrapV(id, 1) * sheet.height));
    fill(background, 0, -5, width, height + 10);
  }
  function type(
    label: string,
    x: number,
    span: number,
    size: number,
    colour = white,
    skew = true,
  ) {
    ctx.save();
    ctx.translate(x, height / 2 + size * 0.355);
    ctx.fillStyle = colour;
    ctx.font = `900 ${String(size)}px "Arial Black", Arial, sans-serif`;
    ctx.scale(span / ctx.measureText(label).width, 1);
    if (skew) ctx.transform(1, 0, -0.19, 1, 0, 0);
    ctx.fillText(label, 0, 0);
    ctx.restore();
  }
  function flashes(x: number, palette: string[]) {
    ctx.save();
    ctx.transform(1, 0, -0.32, 1, x, 0);
    palette.forEach((colour, i) => {
      fill(colour, 53 * i, 26, 43, 140);
    });
    ctx.restore();
  }
  function stripe(y: number, thickness: number) {
    colours.forEach((c, i) => {
      fill(c, (i * width) / 3, y, width / 3, thickness);
    });
  }
  function title(id: number, text: string, bg: string) {
    row(id, bg);
    type(text, 256, 994, text.length > 11 ? 126 : 164);
    flashes(82, colours);
    flashes(1352, colours);
    stripe(height - 9, 9);
  }
  title(print.monza, "M O N Z A", ink);
  title(print.podium, "MONZA", red);
  title(print.tifosi, "FORZA TIFOSI", green);
  title(print.rettifilo, "RETTIFILO", red);
  title(print.roggia, "ROGGIA", green);
  title(print.lesmo, "LESMO", ink);
  title(print.ascari, "ASCARI", red);
  title(print.parabolica, "PARABOLICA", ink);
  title(print.serraglio, "SERRAGLIO", green);
  title(print.speed, "TEMPIO DELLA VELOCITÀ", ink);
  row(print.rail, "#404946");
  row(print.italia, white);
  stripe(0, height);
  row(print.chevrons, ink);
  for (let i = 0; i < 8; i++) {
    ctx.beginPath();
    ctx.moveTo(i * 192 + 142, 8);
    ctx.lineTo(i * 192 + 50, 96);
    ctx.lineTo(i * 192 + 142, 184);
    ctx.strokeStyle = "#ffdc37";
    ctx.lineWidth = 38;
    ctx.stroke();
  }
  for (const [id, bg] of [
    [print.race, ink],
    [print.red, red],
  ] as const) {
    row(id, bg);
    flashes(118, bg === red ? [ink, white, white] : [red, red, white]);
    type("REV", 310, 359, 176);
    type("RACERS", 682, 752, 176, bg === red ? white : "#f03843");
  }
  row(print.clock, ink);
  type("M O N Z A", 64, 1408, 158, white, false);
  row(print.timing, "#0a1118");
  type("POS", 68, 332, 143, "#ffd05a", false);
  type("GIRO", 582, 425, 143, white, false);
  type("53", 1220, 247, 146, "#ffad29", false);

  const map = new THREE.CanvasTexture(sheet);
  map.flipY = false;
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.anisotropy = anisotropy;
  return map;
}
