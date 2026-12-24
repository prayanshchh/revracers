import { seeded } from "./random.ts";

export type Draw = (
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
) => void;

type Canvas = CanvasRenderingContext2D;
export type Point = [number, number];
type Motif = (ctx: Canvas, w: number, h: number) => void;

export interface Theme {
  accent: string;
  second: string;
  sky: string[];
  sun: { at: Point; size: number; colour: string };
  stars: number;
  land: { colours: string[]; from: number; to: number; rough: number };
  motif: Motif;
}

export interface Setting {
  theme: Theme;
  place: string;
  outline: Point[];
}

function shape(ctx: Canvas, colour: string, points: Point[]): void {
  ctx.fillStyle = colour;
  ctx.beginPath();
  points.forEach(([x, y], i) => {
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.fill();
}

function disc(
  ctx: Canvas,
  colour: string | CanvasGradient,
  [x, y]: Point,
  radius: number,
): void {
  ctx.fillStyle = colour;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fill();
}

function ridge(
  ctx: Canvas,
  colour: string,
  top: number,
  rough: number,
  seed: number,
): void {
  const { width, height } = ctx.canvas;
  const random = seeded(seed);
  const waves = Array.from({ length: 5 }, (_, i) => ({
    rate: (i + 1) * (1.6 + random() * 1.4),
    turn: random() * Math.PI * 2,
    size: rough / (i + 1) ** 1.25,
  }));
  const points: Point[] = [[0, height]];
  for (let i = 0; i <= 160; i++) {
    const u = i / 160;
    const lift = waves.reduce(
      (sum, wave) => sum + Math.sin(u * wave.rate * 3 + wave.turn) * wave.size,
      0,
    );
    points.push([u * width, (top - lift) * height]);
  }
  points.push([width, height]);
  shape(ctx, colour, points);
}

function building(
  ctx: Canvas,
  [x, top, width, foot]: [number, number, number, number],
  body: string,
  lights: string[],
  random: () => number,
): void {
  ctx.fillStyle = body;
  ctx.fillRect(x, top, width, foot - top);
  const cell = 9;
  for (let row = top + cell; row < foot - cell; row += cell * 1.5)
    for (let column = x + cell * 0.6; column < x + width - cell; column += cell)
      if (random() > 0.5) {
        ctx.fillStyle = lights[Math.floor(random() * lights.length)] ?? "#fff";
        ctx.globalAlpha = 0.25 + random() * 0.6;
        ctx.fillRect(column, row, cell * 0.55, cell * 0.7);
      }
  ctx.globalAlpha = 1;
}

function skyline(
  ctx: Canvas,
  look: { body: string; lights: string[]; low: number; high: number },
  seed: number,
): void {
  const { width: w, height: h } = ctx.canvas;
  const random = seeded(seed);
  for (let x = -20; x < w;) {
    const wide = w * (0.022 + random() * 0.035);
    const tall = look.low + (look.high - look.low) * random() ** 1.8;
    building(
      ctx,
      [x, h * (0.92 - tall), wide, h],
      look.body,
      look.lights,
      random,
    );
    x += wide + w * random() * 0.012;
  }
}

function palm(ctx: Canvas, colour: string, [x, foot]: Point, tall: number) {
  const lean = tall * 0.12;
  ctx.strokeStyle = colour;
  ctx.lineCap = "round";
  ctx.lineWidth = tall * 0.035;
  ctx.beginPath();
  ctx.moveTo(x, foot);
  ctx.quadraticCurveTo(x, foot - tall * 0.6, x + lean, foot - tall);
  ctx.stroke();
  for (let i = 0; i < 9; i++) {
    const angle = Math.PI * (0.02 + (i / 8) * 0.96);
    const reach = tall * 0.38;
    const tip: Point = [
      x + lean + Math.cos(angle) * reach,
      foot - tall - Math.sin(angle) * reach * 0.55 + reach * 0.32,
    ];
    const bend: Point = [
      x + lean + Math.cos(angle) * reach * 0.55,
      foot - tall - Math.sin(angle) * reach * 0.75 - reach * 0.1,
    ];
    ctx.lineWidth = tall * 0.022;
    ctx.beginPath();
    ctx.moveTo(x + lean, foot - tall);
    ctx.quadraticCurveTo(...bend, ...tip);
    ctx.stroke();
  }
}

function forest(ctx: Canvas, colour: string, foot: number, seed: number): void {
  const { width: w, height: h } = ctx.canvas;
  const random = seeded(seed);
  for (let x = -20; x < w + 20; x += w * 0.016) {
    const poplar = random() > 0.72;
    const wide = w * (poplar ? 0.009 : 0.017 + random() * 0.012);
    const tall = h * (poplar ? 0.13 + random() * 0.05 : 0.05 + random() * 0.05);
    ctx.fillStyle = colour;
    ctx.beginPath();
    ctx.ellipse(x, h * foot - tall * 0.5, wide, tall, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillRect(0, h * foot - 4, w, h);
}

function hillCountry(ctx: Canvas, w: number, h: number): void {
  const x = w * 0.79;
  const foot = h * 0.93;
  const top = h * 0.42;
  ctx.strokeStyle = "#150f2c";
  ctx.lineWidth = w * 0.004;
  ctx.beginPath();
  for (const side of [-1, 1]) {
    ctx.moveTo(x + side * w * 0.012, foot);
    ctx.lineTo(x + side * w * 0.008, top);
  }
  for (let i = 0; i < 11; i++) {
    const y = foot + ((top - foot) * i) / 11;
    const next = foot + ((top - foot) * (i + 1)) / 11;
    ctx.moveTo(x - w * 0.01, y);
    ctx.lineTo(x + w * 0.01, next);
    ctx.moveTo(x + w * 0.01, y);
    ctx.lineTo(x - w * 0.01, next);
  }
  ctx.stroke();
  shape(ctx, "#150f2c", [
    [x - w * 0.024, top],
    [x + w * 0.024, top],
    [x + w * 0.02, top + h * 0.03],
    [x - w * 0.02, top + h * 0.03],
  ]);
  ctx.strokeStyle = "#c8102e";
  ctx.lineWidth = w * 0.0022;
  for (let i = 0; i < 12; i++) {
    const share = i / 11;
    ctx.beginPath();
    ctx.moveTo(x - w * 0.02 + share * w * 0.04, top);
    ctx.quadraticCurveTo(
      x + w * (0.02 + share * 0.02),
      top + h * 0.2,
      x + w * (0.035 + share * 0.09),
      foot,
    );
    ctx.stroke();
  }
  star(ctx, "#fff3dc", [w * 0.17, h * 0.5], h * 0.075);
}

function star(ctx: Canvas, colour: string, [x, y]: Point, size: number): void {
  shape(
    ctx,
    colour,
    Array.from({ length: 10 }, (_, i): Point => {
      const reach = i % 2 === 0 ? size : size * 0.4;
      const angle = (i / 5) * Math.PI - Math.PI / 2;
      return [x + Math.cos(angle) * reach, y + Math.sin(angle) * reach];
    }),
  );
}

function wheel(ctx: Canvas, colour: string, [x, y]: Point, size: number): void {
  ctx.strokeStyle = colour;
  ctx.lineWidth = size * 0.05;
  ctx.beginPath();
  ctx.arc(x, y, size, 0, Math.PI * 2);
  ctx.stroke();
  ctx.lineWidth = size * 0.012;
  ctx.beginPath();
  for (let i = 0; i < 28; i++) {
    const angle = (i / 28) * Math.PI * 2;
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(angle) * size, y + Math.sin(angle) * size);
  }
  ctx.stroke();
  for (let i = 0; i < 28; i++) {
    const angle = (i / 28) * Math.PI * 2;
    const at: Point = [
      x + Math.cos(angle) * size * 1.05,
      y + Math.sin(angle) * size * 1.05,
    ];
    disc(ctx, colour, at, size * 0.045);
  }
}

function lasVegas(ctx: Canvas, w: number, h: number): void {
  const far = { low: 0.18, high: 0.4 };
  skyline(ctx, { body: "#2b1150", lights: ["#ff7ad0", "#8fd9ff"], ...far }, 5);
  wheel(ctx, "#ff4fb4", [w * 0.18, h * 0.6], h * 0.17);
  const at: Point = [w * 0.8, h * 0.71];
  const globe = ctx.createLinearGradient(0, h * 0.55, 0, h * 0.87);
  globe.addColorStop(0, "#ffe066");
  globe.addColorStop(0.45, "#ff4f9a");
  globe.addColorStop(1, "#5a24d6");
  disc(ctx, globe, at, h * 0.15);
  ctx.strokeStyle = "rgb(20 6 50 / 45%)";
  ctx.lineWidth = 3;
  for (let i = -3; i <= 3; i++) {
    ctx.beginPath();
    ctx.ellipse(
      ...at,
      h * 0.15,
      Math.abs(i) * h * 0.045,
      0,
      i < 0 ? Math.PI : 0,
      i < 0 ? Math.PI * 2 : Math.PI,
    );
    ctx.stroke();
  }
  const lights = ["#ffd76a", "#ff5fc0", "#59e1ff"];
  skyline(ctx, { body: "#150826", lights, low: 0.08, high: 0.24 }, 11);
  for (const [x, tall] of [
    [0.06, 0.3],
    [0.33, 0.24],
    [0.68, 0.26],
    [0.94, 0.33],
  ] as const)
    palm(ctx, "#0b0418", [w * x, h], h * tall);
}

function qatar(ctx: Canvas, w: number, h: number): void {
  const towers: [number, number, number][] = [
    [0.1, 0.4, 0.02],
    [0.145, 0.5, 0.016],
    [0.19, 0.36, 0.024],
    [0.24, 0.44, 0.015],
    [0.75, 0.42, 0.018],
    [0.8, 0.54, 0.02],
    [0.85, 0.38, 0.025],
    [0.9, 0.46, 0.016],
  ];
  for (const [x, tall, half] of towers) {
    const top = h * (0.95 - tall);
    ctx.fillStyle = "#4b1030";
    ctx.beginPath();
    ctx.moveTo(w * (x - half), h);
    ctx.quadraticCurveTo(w * (x - half * 1.1), top + h * 0.1, w * x, top);
    ctx.quadraticCurveTo(
      w * (x + half * 1.1),
      top + h * 0.1,
      w * (x + half),
      h,
    );
    ctx.fill();
    ctx.fillRect(w * x - 2, top - h * 0.035, 4, h * 0.05);
  }
  ridge(ctx, "#7a2b34", 0.83, 0.035, 21);
  ridge(ctx, "#4c1427", 0.9, 0.028, 34);
  const teeth = 9;
  for (let i = 0; i < teeth; i++) {
    const y = (h * i) / teeth;
    const next = h / teeth;
    shape(ctx, "#f3e6d0", [
      [0, y],
      [w * 0.035, y + next / 2],
      [0, y + next],
    ]);
  }
}

function bahrain(ctx: Canvas, w: number, h: number): void {
  const x = w * 0.8;
  ctx.fillStyle = "#06222c";
  ctx.fillRect(x - w * 0.012, h * 0.45, w * 0.024, h * 0.5);
  for (let i = 0; i < 4; i++) {
    ctx.beginPath();
    ctx.ellipse(
      x,
      h * (0.45 + i * 0.055),
      w * (0.032 + i * 0.006),
      h * 0.017,
      0,
      0,
      Math.PI * 2,
    );
    ctx.fill();
  }
  shape(ctx, "#06222c", [
    [x - w * 0.026, h * 0.44],
    [x, h * 0.36],
    [x + w * 0.026, h * 0.44],
  ]);
  ctx.fillStyle = "#ffcf7a";
  for (let i = 0; i < 4; i++)
    for (let k = -4; k <= 4; k++)
      ctx.fillRect(x + k * w * 0.0062, h * (0.449 + i * 0.055), 5, 4);
  for (const [at, foot, tall] of [
    [0.07, 0.97, 0.42],
    [0.14, 0.99, 0.33],
    [0.215, 0.98, 0.25],
    [0.7, 0.99, 0.22],
    [0.9, 0.99, 0.36],
    [0.96, 0.98, 0.27],
  ] as const)
    palm(ctx, "#031820", [w * at, h * foot], h * tall);
}

function monza(ctx: Canvas, w: number, h: number): void {
  const random = seeded(8);
  for (const [colour, snow, top] of [
    ["#6f93a8", "#e9f2f5", 0.42],
    ["#4d7488", "#d5e4e8", 0.52],
  ] as const)
    for (let x = -0.05; x < 1.05; x += 0.21) {
      const peak: Point = [
        w * (x + 0.05 + random() * 0.08),
        h * (top + random() * 0.12),
      ];
      const half = w * (0.17 + random() * 0.08);
      const drop = h * 0.4;
      shape(ctx, colour, [
        [peak[0] - half, peak[1] + drop],
        peak,
        [peak[0] + half, peak[1] + drop],
      ]);
      shape(ctx, snow, [
        [peak[0] - half * 0.24, peak[1] + drop * 0.24],
        peak,
        [peak[0] + half * 0.24, peak[1] + drop * 0.24],
        [peak[0] + half * 0.08, peak[1] + drop * 0.18],
        [peak[0] - half * 0.06, peak[1] + drop * 0.27],
      ]);
    }
  forest(ctx, "#3d7a55", 0.77, 3);
  forest(ctx, "#1f5a3c", 0.85, 9);
  forest(ctx, "#0d3b27", 0.95, 17);
}

const themes: Record<string, Theme> = {
  "hill-country": {
    accent: "#c8102e",
    second: "#1d3c8c",
    sky: ["#101c44", "#3b2a66", "#b8434a", "#f2a052"],
    sun: { at: [0.5, 0.74], size: 0.2, colour: "#ffd79a" },
    stars: 40,
    land: {
      colours: ["#6d2f4e", "#43224c", "#1d1638"],
      from: 0.76,
      to: 0.93,
      rough: 0.03,
    },
    motif: hillCountry,
  },
  "neon-boulevard": {
    accent: "#d4147a",
    second: "#4b1fb8",
    sky: ["#0a0420", "#260a52", "#6a1478", "#e0398f"],
    sun: { at: [0.5, 0.98], size: 0.02, colour: "#ff8ad0" },
    stars: 110,
    land: { colours: [], from: 0, to: 0, rough: 0 },
    motif: lasVegas,
  },
  "dune-bay": {
    accent: "#8a1538",
    second: "#3f0a20",
    sky: ["#2b0b22", "#6b1637", "#c5573f", "#f4bd7c"],
    sun: { at: [0.5, 0.72], size: 0.17, colour: "#ffe3b0" },
    stars: 30,
    land: { colours: [], from: 0, to: 0, rough: 0 },
    motif: qatar,
  },
  "pearl-oasis": {
    accent: "#0b7480",
    second: "#073543",
    sky: ["#03111d", "#07364a", "#17707a", "#eab765"],
    sun: { at: [0.5, 0.75], size: 0.15, colour: "#ffe0a2" },
    stars: 90,
    land: {
      colours: ["#8d6a44", "#5d4a3c", "#1c3336"],
      from: 0.79,
      to: 0.94,
      rough: 0.032,
    },
    motif: bahrain,
  },
  monza: {
    accent: "#0a7a3d",
    second: "#04351f",
    sky: ["#0f3e5c", "#3f7f9c", "#b8d3cc", "#f7e2ad"],
    sun: { at: [0.5, 0.6], size: 0.14, colour: "#fff3cf" },
    stars: 0,
    land: { colours: [], from: 0, to: 0, rough: 0 },
    motif: monza,
  },
};

export function numberFor(name: string): number {
  return Array.from(name, (letter) => letter.charCodeAt(0)).reduce(
    (sum, code) => (sum * 31 + code) % 9973,
    7,
  );
}

function newcomer(id: string): Theme {
  const hue = numberFor(id);
  const tone = (light: number, turn = 0) =>
    `hsl(${String((hue + turn) % 360)} 62% ${String(light)}%)`;
  return {
    accent: tone(34),
    second: tone(42, 40),
    sky: [tone(9), tone(20), tone(42, 20), tone(72, 40)],
    sun: { at: [0.5, 0.74], size: 0.17, colour: tone(86, 40) },
    stars: 60,
    land: {
      colours: [tone(30, 20), tone(20, 10), tone(11)],
      from: 0.74,
      to: 0.92,
      rough: 0.04,
    },
    motif: () => undefined,
  };
}

export function themeOf(id: string): Theme {
  return themes[id] ?? newcomer(id);
}

function heavens(ctx: Canvas, { sky, sun, stars }: Theme): void {
  const { width: w, height: h } = ctx.canvas;
  const fade = ctx.createLinearGradient(0, 0, 0, h * 0.9);
  sky.forEach((colour, i) => {
    fade.addColorStop(i / (sky.length - 1), colour);
  });
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, w, h);
  const random = seeded(12);
  for (let i = 0; i < stars; i++) {
    ctx.globalAlpha = 0.2 + random() * 0.6;
    disc(
      ctx,
      "#fff",
      [random() * w, random() ** 1.5 * h * 0.5],
      1 + random() * 1.4,
    );
  }
  ctx.globalAlpha = 1;
  const at: Point = [sun.at[0] * w, sun.at[1] * h];
  const glow = ctx.createRadialGradient(...at, 0, ...at, h * 0.75);
  glow.addColorStop(0, sun.colour);
  glow.addColorStop(1, "transparent");
  ctx.globalAlpha = 0.5;
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);
  ctx.globalAlpha = 1;
  disc(ctx, sun.colour, at, sun.size * h);
}

export function poster(theme: Theme): Draw {
  return (ctx, w, h) => {
    heavens(ctx, theme);
    const { colours, from, to, rough } = theme.land;
    colours.forEach((colour, i) => {
      if (i === colours.length - 1) theme.motif(ctx, w, h);
      const share = i / Math.max(1, colours.length - 1);
      ridge(ctx, colour, from + (to - from) * share, rough, i * 7 + 3);
    });
    if (colours.length === 0) theme.motif(ctx, w, h);
  };
}

function upright(outline: Point[]): Point[] {
  const middle = [0, 1].map(
    (k) => outline.reduce((sum, at) => sum + (at[k] ?? 0), 0) / outline.length,
  );
  const [cx = 0, cy = 0] = middle;
  let xx = 0;
  let xy = 0;
  let yy = 0;
  for (const [x, y] of outline) {
    xx += (x - cx) ** 2;
    xy += (x - cx) * (y - cy);
    yy += (y - cy) ** 2;
  }
  const turn = Math.PI / 2 - Math.atan2(2 * xy, xx - yy) / 2;
  return outline.map(([x, y]) => [
    (x - cx) * Math.cos(turn) - (y - cy) * Math.sin(turn),
    (x - cx) * Math.sin(turn) + (y - cy) * Math.cos(turn),
  ]);
}

export function circuitFace(theme: Theme, outline: Point[]): Draw {
  return (ctx, w, h) => {
    const glow = ctx.createLinearGradient(0, 0, 0, h);
    glow.addColorStop(0, theme.accent);
    glow.addColorStop(1, theme.second);
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);
    const line = upright(outline);
    if (line.length < 3) return;
    const xs = line.map(([x]) => x);
    const ys = line.map(([, y]) => y);
    const [left, right] = [Math.min(...xs), Math.max(...xs)];
    const [low, high] = [Math.min(...ys), Math.max(...ys)];
    const size = Math.min(
      (w * 0.74) / (right - left),
      (h * 0.78) / (high - low),
    );
    ctx.lineJoin = "round";
    for (const [colour, width] of [
      ["rgb(0 0 0 / 30%)", 0.075],
      ["#fff", 0.045],
    ] as const) {
      ctx.strokeStyle = colour;
      ctx.lineWidth = w * width;
      ctx.beginPath();
      line.forEach(([x, y], i) => {
        const at: Point = [
          w / 2 + (x - (left + right) / 2) * size,
          h / 2 - (y - (low + high) / 2) * size,
        ];
        if (i === 0) ctx.moveTo(...at);
        else ctx.lineTo(...at);
      });
      ctx.closePath();
      ctx.stroke();
    }
  };
}
