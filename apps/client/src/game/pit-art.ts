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
) {
  c.save();
  c.translate(x, y);
  c.font = font;
  c.fillStyle = colour;
  c.textAlign = "center";
  c.textBaseline = "alphabetic";
  c.scale(w / c.measureText(label).width, h / 72);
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
function cityField(c: Ctx) {
  c.fillStyle = "#39346e";
  c.fillRect(0, 0, 2048, 256);
  for (const k of [-1, 1]) {
    const x = 1024 + k * 510;
    for (let j = 0; j < 4; j++) {
      const dx = x + k * (j % 2) * 107;
      const y = 52 + 49 * j;
      spark(c, dx, y, 68, 47, "#ff915d");
      spark(c, dx, y, 62, 43, j % 2 ? "#fb5868" : "#d74583");
    }
    for (let j = 0; j < 3; j++) {
      const dx = 1024 + k * (766 + 70 * j);
      path(c, "#675193", [
        dx,
        15,
        dx + 45 * k,
        15,
        dx + 106 * k,
        128,
        dx + 45 * k,
        241,
        dx,
        241,
        dx + 61 * k,
        128,
      ]);
    }
  }
  text(c, "FABULOUS", 1024, 56, 713, 79);
  c.save();
  c.translate(1014, 158);
  c.rotate(-0.06);
  c.fillStyle = snow;
  c.fillRect(-21, -44, 115, 37);
  text(c, "LAS", 36, -25, 94, 28, "#39346e");
  c.lineCap = "round";
  c.lineJoin = "round";
  c.strokeStyle = snow;
  c.lineWidth = 12;
  c.stroke(
    new Path2D(
      "M-220 2 Q-140 -50 -112 -13 Q-126 23 -121 55 Q-42 -32 -22 -49 " +
        "M-86 38 C-48 36 -31 -5 -57 8 C-93 27 -81 83 -21 28 " +
        "M17 12 C-9 -17 -54 57 -19 49 Q-2 46 20 9 " +
        "M21 8 Q-3 94 -37 80 Q-67 66 46 29 " +
        "M80 16 C65 -19 15 49 43 50 Q58 51 83 10 Q49 92 126 9 " +
        "M137 5 Q116 10 129 33 C141 59 95 59 112 40 Q143 57 188 19",
    ),
  );
  c.restore();
}
function badge(c: Ctx) {
  for (const [inset, colour] of [
    [0, snow],
    [10, "#e4321d"],
  ] as const) {
    const b = 18 + inset;
    path(c, colour, [
      b,
      128,
      112,
      b,
      912,
      b,
      1024 - b,
      128,
      912,
      256 - b,
      112,
      256 - b,
    ]);
  }
  path(
    c,
    "#fe8829",
    [72, 148, 104, 176, 922, 176, 951, 148, 908, 208, 114, 208],
  );
  text(c, "REVRACERS", 511, 107, 727, 93);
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
  c.fillStyle = "#076a53";
  c.fillRect(0, 0, 1024, 256);
  path(c, "#1758bb", [628, 256, 770, 0, 1024, 0, 1024, 256]);
  text(c, "REVRACERS", 349, 128, 553, 115);
  text(c, "0.0", 864, 126, 190, 105);
  spark(c, 685, 117, 53, 63, red);
  for (const y of [3, 237]) {
    c.fillStyle = snow;
    c.fillRect(0, y, 1024, 16);
  }
}
function speed(c: Ctx, label: string, colour: string) {
  c.fillStyle = snow;
  c.fillRect(0, 0, 512, 256);
  c.fillStyle = colour;
  c.fillRect(0, 0, 28, 256);
  c.fillRect(484, 0, 28, 256);
  text(c, label, 256, 130, 373, 148, ink);
}
function laneArt(c: Ctx) {
  c.fillStyle = "#1659bc";
  c.fillRect(0, 0, 512, 256);
  c.fillStyle = "#0b987d";
  c.fillRect(0, 0, 512, 60);
  c.fillStyle = snow;
  c.fillRect(0, 0, 512, 9);
  c.fillRect(0, 245, 512, 11);
  for (let i = 0; i < 4; i++) {
    const x = i * 126;
    path(c, "#e4ecf6", [x, 240, x + 58, 64, x + 81, 64, x + 23, 240]);
  }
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
  tile(tiles.merge, laneArt);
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
  for (const [i, name, colour] of [
    [13, "VOLTARA", "#0c579e"],
    [14, "AURENNE", "#222330"],
    [15, "NEON NIGHTS", "#9b225a"],
  ] as const)
    tile(i, (ctx) => {
      ctx.fillStyle = colour;
      ctx.fillRect(0, 0, 512, 256);
      text(ctx, name, 256, 128, 444, 123);
    });
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.flipY = false;
  map.anisotropy = anisotropy;
  return map;
}
