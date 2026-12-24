import * as THREE from "three/webgpu";
import { teams } from "./weekend.ts";
import { tiles } from "./pit-layout.ts";

type Ctx = OffscreenCanvasRenderingContext2D;
const ink = "#0a121c",
  snow = "#f4f6f7",
  mint = "#29ebb3",
  amber = "#ffb73f",
  red = "#ef394f";
const ranks = ["AZU", "VEL", "ORI", "MER", "KRO", "COR", "NOV"];
const captions = [
  "LIVE TIMING",
  "THROTTLE  /  BRAKE",
  "POWER UNIT",
  "TYRE TEMPERATURE",
  "PIT DELTA",
  "ENERGY DEPLOYMENT",
  "SECTOR TIMES",
  "STINT PLAN",
];

function text(
  c: Ctx,
  label: string,
  x: number,
  y: number,
  w: number,
  h: number,
  colour = snow,
  font = "900 italic 100px Arial",
  outline = 0,
) {
  c.save();
  c.translate(x, y);
  c.font = font;
  c.fillStyle = colour;
  c.textAlign = "center";
  c.textBaseline = "alphabetic";
  c.scale(w / c.measureText(label).width, h / 72);
  if (outline > 0) {
    c.lineWidth = outline;
    c.strokeStyle = ink;
    c.strokeText(label, 0, 36);
  }
  c.fillText(label, 0, 36);
  c.restore();
}
function path(c: Ctx, ink: string, points: number[]) {
  c.beginPath();
  for (let k = 0; k < points.length; k += 2)
    c.lineTo(points[k] ?? 0, points[k + 1] ?? 0);
  c.fillStyle = ink;
  c.fill();
}
function spark(
  c: Ctx,
  x: number,
  y: number,
  w: number,
  h: number,
  colour: string,
) {
  c.save();
  c.translate(x, y);
  c.scale(w, h);
  c.beginPath();
  c.moveTo(0, -1);
  c.quadraticCurveTo(0.22, -0.18, 1, 0);
  c.quadraticCurveTo(0.22, 0.18, 0, 1);
  c.quadraticCurveTo(-0.22, 0.18, -1, 0);
  c.quadraticCurveTo(-0.22, -0.18, 0, -1);
  c.fillStyle = colour;
  c.fill();
  c.restore();
}
function bars(c: Ctx, j: number) {
  for (let i = 0; i < 6; i++) {
    const y = 65 + i * 31;
    c.fillStyle = i % 2 ? "#192534" : "#24344b";
    c.fillRect(10, y - 14, 492, 28);
    const rank = (i + j) % 7;
    text(c, String(i + 1).padStart(2, "0"), 31, y, 23, 14, amber);
    text(c, ranks[rank] ?? "", 88, y, 49, 16);
    if (j === 2 || j === 7) {
      c.fillStyle = [mint, amber, red][i % 3] ?? mint;
      c.fillRect(140, y - 7, 80 + rank * 36, 14);
      text(c, String(41 + rank * 9) + "%", 465, y, 49, 15);
    } else {
      text(
        c,
        "1:3" + String(3 + rank) + "." + String(105 + rank * 112),
        189,
        y,
        118,
        17,
        mint,
      );
      for (let k = 0; k < 3; k++) {
        c.fillStyle = ["#a653ea", "#128767", "#a57110"][(k + rank) % 3] ?? mint;
        c.fillRect(280 + k * 74, y - 10, 70, 20);
        text(
          c,
          String(24 + rank + k) + "." + String(15 + rank * 8),
          315 + k * 74,
          y,
          51,
          13,
        );
      }
    }
  }
}
function traces(c: Ctx, j: number) {
  c.fillStyle = "#263747";
  for (let i = 20; i < 502; i += 30) c.fillRect(i, 53, 1, 182);
  for (let i = 54; i < 249; i += 22) c.fillRect(18, i, 480, 1);
  [mint, red, amber].forEach((colour, k) => {
    c.beginPath();
    c.strokeStyle = colour;
    c.lineWidth = 3;
    for (let x = 20; x < 500; x++) {
      const t = x * 0.051 + j + k * 0.34;
      const wave =
        Math.sin(t) + Math.cos(0.56 * t) * 0.6 + 0.2 * Math.sin(2.8 * t);
      c.lineTo(x, 141 + 25 * k - 56 * Math.tanh(wave * (k + 1)));
    }
    c.stroke();
  });
}
function telemetry(c: Ctx, j: number) {
  c.fillStyle = ink;
  c.fillRect(0, 0, 512, 256);
  c.fillStyle = "#273a52";
  c.fillRect(4, 4, 504, 40);
  c.fillStyle = mint;
  c.fillRect(5, 5, 7, 37);
  const title = captions[j] ?? "";
  text(c, title, 29 + title.length * 7, 25, title.length * 14, 19);
  text(c, "●  DATA", 447, 25, 80, 15, mint);
  if (j === 1 || j === 5) traces(c, j);
  else if (j === 3) {
    [92, 231, 333, 440].forEach((x, i) => {
      c.fillStyle = i === 2 ? amber : mint;
      c.fillRect(x - 36, 77, 72, 113);
      c.fillStyle = ink;
      for (let k = -1; k <= 1; k++) c.fillRect(x - 1 + 15 * k, 77, 2, 113);
      text(c, String(90 + i * 4) + "°", x, 218, 60, 21);
    });
  } else if (j === tiles.numbers) {
    return;
  } else bars(c, j);
}
function outline(c: Ctx, colour: string, points: number[], width: number) {
  c.beginPath();
  for (let k = 0; k < points.length; k += 2)
    c.lineTo(points[k] ?? 0, points[k + 1] ?? 0);
  c.closePath();
  c.strokeStyle = colour;
  c.lineWidth = width;
  c.lineJoin = "round";
  c.stroke();
}
function die(c: Ctx, x: number, y: number, size: number, colour: string) {
  const d = size * 0.42;
  const stroke = size * 0.07;
  outline(
    c,
    colour,
    [x, y, x + size, y, x + size, y + size, x, y + size],
    stroke,
  );
  outline(
    c,
    colour,
    [x, y, x + d, y - d, x + size + d, y - d, x + size, y],
    stroke,
  );
  outline(
    c,
    colour,
    [
      x + size,
      y,
      x + size + d,
      y - d,
      x + size + d,
      y + size - d,
      x + size,
      y + size,
    ],
    stroke,
  );
  for (const [u, v] of [
    [0.25, 0.25],
    [0.75, 0.25],
    [0.5, 0.5],
    [0.25, 0.75],
    [0.75, 0.75],
  ] as const) {
    c.beginPath();
    c.ellipse(
      x + u * size,
      y + v * size,
      size * 0.09,
      size * 0.09,
      0,
      0,
      Math.PI * 2,
    );
    c.stroke();
  }
}
const fieldStars: [number, number, string][] = [
  [8, 2.4, "#c9b43c"],
  [19, 6.8, "#4e8fc6"],
  [27, 2.2, "#c45a94"],
  [47, 1.9, "#5ba65b"],
  [57, 8.9, "#c9b43c"],
  [69, 1.7, "#4e8fc6"],
  [82, 9.1, "#c45a94"],
  [94, 1.8, "#c9b43c"],
  [104, 9.0, "#5ba65b"],
  [117, 1.9, "#c45a94"],
  [126, 8.8, "#4e8fc6"],
  [134, 2.3, "#5ba65b"],
  [142, 7.4, "#c9b43c"],
  [149, 3.1, "#4e8fc6"],
  [153, 8.6, "#c45a94"],
];
function cityField(c: Ctx) {
  c.fillStyle = "#282e32";
  c.fillRect(0, 0, 2048, 256);
  c.save();
  c.scale(2048 / 156, 256 / 10.2);
  for (const [x, y, colour] of fieldStars) spark(c, x, y, 0.9, 0.9, colour);
  die(c, 31, 4.2, 3.6, "#c45a94");
  die(c, 37.5, 5.1, 3.4, "#4e8fc6");
  text(c, "REVRACERS", 92, 5.4, 78, 6.2);
  c.restore();
}
function badge(c: Ctx) {
  const [wide, deep] = [18.5, 12.4];
  const [right, foot] = [wide / 2 - 0.3, deep / 2 - 0.3];
  const ticket = (colour: string, inset: number) => {
    const scoop = 2.3 + inset;
    const lean = Math.asin(inset / scoop);
    const quarter = Math.PI / 2;
    c.beginPath();
    for (const [i, x, y] of [
      [0, -right, -foot],
      [1, right, -foot],
      [2, right, foot],
      [3, -right, foot],
    ] as const)
      c.arc(x, y, scoop, (i + 1) * quarter - lean, i * quarter + lean, true);
    c.closePath();
    c.fillStyle = colour;
    c.fill();
  };
  c.save();
  c.scale(1024 / deep, 256 / wide);
  c.translate(deep / 2, wide / 2);
  c.rotate(Math.PI / 2);
  ticket(snow, 0);
  c.save();
  ticket("#b9372c", 0.55);
  c.clip();
  c.fillStyle = "#469745";
  c.fillRect(-wide / 2, -deep / 2, wide, deep / 2 - 0.8);
  c.fillStyle = snow;
  c.fillRect(-wide / 2, -0.8, wide, 0.55);
  c.restore();
  text(c, "REV", 0, -3.1, 8.4, 3.5);
  text(c, "RACERS", 0, 2.3, 12, 3.9);
  c.restore();
}
function welcome(c: Ctx) {
  c.fillStyle = "#142948";
  c.fillRect(0, 0, 1024, 256);
  for (let i = 0; i < 7; i++) {
    const x = 302 + i * 70;
    c.fillStyle = snow;
    c.beginPath();
    c.arc(x, 47, 32, 0, 2 * Math.PI);
    c.fill();
    text(c, "WELCOME".charAt(i), x, 47, 35, 37, "#ca293a");
  }
  text(c, "TO LAS VEGAS, BABY!", 512, 160, 817, 87, "#ffdf88");
  for (const x of [92, 932]) spark(c, x, 66, 55, 53, red);
  c.fillStyle = "#f5b753";
  c.fillRect(0, 246, 1024, 7);
}
function workBox(c: Ctx) {
  c.fillStyle = "#ffd556";
  for (const axle of [303, 665]) {
    const x = axle + (axle === 303 ? -58 : 58);
    for (const y of [30, 220]) {
      c.fillRect(x, y, axle === 303 ? 94 : -94, 6);
      c.fillRect(x, y, 10, y === 30 ? 40 : -40);
    }
  }
  c.fillRect(846, 76, 13, 104);
  c.fillStyle = "#dfebf0";
  c.fillRect(592, 126, 144, 4);
  c.fillRect(667, 86, 6, 84);
}
function stripe(c: Ctx) {
  const font = "900 100px Arial";
  ["#1f8c4c", "#2a70a4"].forEach((block, k) => {
    c.fillStyle = block;
    c.fillRect(k * 512, 0, 512, 256);
    text(c, "REVRACERS", k * 512 + 256, 128, 408, 122, snow, font, 7);
  });
  c.fillStyle = snow;
  for (const y of [0, 228]) c.fillRect(0, y, 1024, 28);
}
function speed(c: Ctx, label: string, colour: string) {
  c.fillStyle = snow;
  c.fillRect(0, 0, 512, 256);
  c.fillStyle = colour;
  c.fillRect(0, 0, 28, 256);
  c.fillRect(484, 0, 28, 256);
  text(c, label, 256, 130, 373, 148, ink);
}
export function laneBand(anisotropy: number): THREE.MeshStandardMaterial {
  const canvas = new OffscreenCanvas(1024, 256);
  const c = canvas.getContext("2d");
  if (!c) throw new Error("Pit graphics require a drawing context");
  stripe(c);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.anisotropy = anisotropy;
  map.flipY = false;
  return new THREE.MeshStandardMaterial({
    name: "track band road paint",
    map,
    roughness: 0.62,
  });
}

export function pitAtlas(anisotropy: number) {
  const canvas = new OffscreenCanvas(2048, 2048);
  const c = canvas.getContext("2d");
  if (!c) throw new Error("Pit graphics require a drawing context");
  const tile = (slot: number, paint: (ctx: Ctx) => void) => {
    c.save();
    c.translate((slot % 4) * 512, Math.floor(slot / 4) * 256);
    paint(c);
    c.restore();
  };
  for (let i = 0; i < 8; i++)
    tile(i, (ctx) => {
      telemetry(ctx, i);
    });
  tile(tiles.fabulous, cityField);
  tile(tiles.badge, badge);
  tile(tiles.welcome, welcome);
  tile(tiles.box, workBox);
  tile(tiles.strip, stripe);
  tile(tiles.entry, (ctx) => {
    speed(ctx, "PIT IN", red);
  });
  tile(tiles.release, (ctx) => {
    speed(ctx, "PIT OUT", mint);
  });
  tile(tiles.stop, (ctx) => {
    ctx.fillStyle = ink;
    ctx.fillRect(0, 0, 512, 256);
    for (const x of [88, 256, 424]) {
      ctx.fillStyle = snow;
      ctx.beginPath();
      ctx.arc(x, 128, 73, 0, Math.PI * 2);
      ctx.fill();
    }
  });
  tile(12, (ctx) => {
    ctx.fillStyle = ink;
    ctx.fillRect(0, 0, 512, 256);
    for (const team of teams) {
      const y = team.garage * 23;
      ctx.fillStyle = team.colour;
      ctx.fillRect(0, y + 2, 32, 19);
      ctx.fillRect(480, y + 2, 32, 19);
      text(ctx, team.name.toUpperCase(), 256, y + 11, 318, 14);
    }
  });
  tile(tiles.limit, (ctx) => {
    ctx.save();
    ctx.translate(256, 128);
    ctx.rotate(Math.PI / 2);
    text(ctx, "80", 0, 0, 205, 326);
    ctx.restore();
  });
  tile(tiles.arrow, (ctx) => {
    path(
      ctx,
      snow,
      [10, 108, 301, 108, 301, 42, 502, 128, 301, 214, 301, 148, 10, 148],
    );
  });
  tile(tiles.chevron, (ctx) => {
    ctx.fillStyle = snow;
    ctx.fillRect(0, 0, 512, 256);
  });
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.flipY = false;
  map.anisotropy = anisotropy;
  return map;
}
