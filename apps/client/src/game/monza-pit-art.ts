import * as THREE from "three/webgpu";
import { float, mix, step, texture, uv } from "three/tsl";
import { SkyLitMaterial } from "./sky-ambient.ts";
import { cityGlow } from "./street-city.ts";
import {
  type ArtCell,
  bannerCell,
  boardCell,
  fasciaCell,
  screenCell,
  sheet,
} from "./monza-pit-cells.ts";
import type { StreetTrack } from "./street-layout.ts";
import { type Team, teams } from "./weekend.ts";

const { half, banner, fascia, board } = sheet;
const [screenWide, screenHigh] = sheet.screen;
const paper = "#f4f3ee";
const night = "#0c1016";
const sans = 'Arial, "Helvetica Neue", sans-serif';
const heavy = '"Arial Black", Arial, sans-serif';

type Pen = CanvasRenderingContext2D;

function inkOn(colour: string) {
  const value = Number.parseInt(colour.slice(1), 16);
  const [r = 0, g = 0, b = 0] = [16, 8, 0].map(
    (shift) => (value >> shift) & 255,
  );
  return r * 0.3 + g * 0.59 + b * 0.11 > 150 ? night : paper;
}

function word(
  pen: Pen,
  text: string,
  [x, y, w, h]: ArtCell,
  colour: string,
  font = heavy,
  align: CanvasTextAlign = "center",
) {
  pen.save();
  pen.font = `900 ${String(h)}px ${font}`;
  const wide = pen.measureText(text).width;
  pen.translate(align === "center" ? x + w / 2 : x, y + h * 0.86);
  pen.scale(Math.min(1.25, w / wide), 1);
  pen.textAlign = align;
  pen.fillStyle = colour;
  pen.fillText(text, 0, 0);
  pen.restore();
}

function within(pen: Pen, [x, y, w, h]: ArtCell, draw: () => void) {
  pen.save();
  pen.beginPath();
  pen.rect(x, y, w, h);
  pen.clip();
  pen.translate(x, y);
  draw();
  pen.restore();
}

function livery(pen: Pen, team: Team) {
  const ink = inkOn(team.colour);
  within(pen, bannerCell(team.garage), () => {
    pen.fillStyle = team.colour;
    pen.fillRect(0, 0, half, banner);
    pen.fillStyle = night;
    pen.beginPath();
    pen.moveTo(0, 0);
    pen.lineTo(250, 0);
    pen.lineTo(196, banner);
    pen.lineTo(0, banner);
    pen.fill();
    pen.beginPath();
    pen.moveTo(832, 0);
    pen.lineTo(half, 0);
    pen.lineTo(half, banner);
    pen.lineTo(778, banner);
    pen.fill();
    word(pen, team.name.toUpperCase(), [262, 18, 500, 82], ink);
    word(pen, "REVRACERS", [12, 40, 186, 32], paper);
    word(pen, "REVRACERS", [832, 40, 180, 32], paper);
  });
  within(pen, fasciaCell(team.garage), () => {
    pen.fillStyle = night;
    pen.fillRect(0, 0, half, fascia);
    pen.fillStyle = team.colour;
    pen.fillRect(0, fascia - 5, half, 5);
    for (const x of [24, 604])
      word(pen, team.name.toUpperCase(), [x, 6, 250, 31], paper);
    for (const x of [330, 880])
      word(pen, "REVRACERS", [x, 11, 128, 21], "#c9ced4");
  });
}

function boards(pen: Pen) {
  const kinds = [
    { ground: "#c5162a", ink: paper },
    { ground: "#11151c", ink: "#f0414f" },
    { ground: "#0b6b41", ink: paper },
  ];
  kinds.forEach(({ ground, ink }, kind) => {
    within(pen, boardCell(kind), () => {
      pen.fillStyle = ground;
      pen.fillRect(0, 0, half, board);
      pen.fillStyle = paper;
      pen.fillRect(0, 0, half, 5);
      word(pen, "REVRACERS", [60, 20, 420, 62], ink);
      word(pen, kind === 2 ? "MONZA" : "REVRACERS", [560, 20, 420, 62], paper);
    });
  });
}

function timing(offset: number, pen: Pen) {
  pen.font = `bold 15px ${sans}`;
  for (let row = 0; row < 14; row++) {
    const team = teams[(row + offset) % teams.length];
    const y = 22 + row * 16.4;
    pen.fillStyle = row % 2 ? "#121a24" : "#0a0f16";
    pen.fillRect(8, y - 13, 496, 16);
    pen.fillStyle = team?.colour ?? paper;
    pen.fillRect(38, y - 11, 5, 12);
    pen.fillStyle = paper;
    pen.fillText(String(row + 1), 14, y);
    pen.fillText((team?.name ?? "").slice(0, 3).toUpperCase(), 52, y);
    for (let k = 0; k < 4; k++) {
      const lively = (row * 7 + k * 5 + offset) % 9;
      pen.fillStyle =
        lively === 0 ? "#c65bff" : lively < 3 ? "#38d66b" : "#ffd33d";
      const value = 26.1 + ((row * 37 + k * 53 + offset * 11) % 40) / 13;
      pen.fillText(value.toFixed(3), 128 + k * 94, y);
    }
  }
}

function traces(offset: number, pen: Pen) {
  ["#3fd0ff", "#ffb03a", "#4be07a"].forEach((colour, lane) => {
    const base = 74 + lane * 78;
    pen.strokeStyle = "#22303d";
    pen.lineWidth = 1;
    for (let x = 0; x <= 512; x += 32) {
      pen.beginPath();
      pen.moveTo(x, base - 58);
      pen.lineTo(x, base + 6);
      pen.stroke();
    }
    pen.strokeStyle = colour;
    pen.lineWidth = 3;
    pen.beginPath();
    for (let x = 0; x <= 512; x += 4) {
      const wave =
        Math.sin(x / 37 + offset + lane * 2) +
        Math.sin(x / 13 + offset * 3) * 0.4;
      const level = lane === 0 ? wave : wave > 0 ? 1 : -0.9;
      pen.lineTo(x, base - 26 - level * 20);
    }
    pen.stroke();
  });
}

function circuit(track: StreetTrack, pen: Pen) {
  const points = track.centerline;
  const xs = points.map((p) => p.x),
    zs = points.map((p) => p.z);
  const [left, right] = [Math.min(...xs), Math.max(...xs)];
  const [top, bottom] = [Math.min(...zs), Math.max(...zs)];
  const scale = Math.min(460 / (bottom - top), 210 / (right - left));
  const at = (k: number) => {
    const p = points[k % points.length];
    return [
      26 + ((p?.z ?? 0) - top) * scale,
      232 - ((p?.x ?? 0) - left) * scale,
    ] as const;
  };
  pen.strokeStyle = "#dfe6ec";
  pen.lineWidth = 5;
  pen.beginPath();
  for (let k = 0; k <= points.length; k += 8) pen.lineTo(...at(k));
  pen.closePath();
  pen.stroke();
  teams.forEach((team, k) => {
    const [x, y] = at(Math.floor((k * 0.083 + 0.04) * points.length));
    pen.fillStyle = team.colour;
    pen.beginPath();
    pen.arc(x, y, 8, 0, Math.PI * 2);
    pen.fill();
  });
}

function radar(pen: Pen) {
  pen.strokeStyle = "#1f5b49";
  pen.lineWidth = 2;
  for (const r of [40, 80, 120]) {
    pen.beginPath();
    pen.arc(256, 128, r, 0, Math.PI * 2);
    pen.stroke();
  }
  for (const [x, y, r, colour] of [
    [150, 80, 44, "#2f7dd1"],
    [182, 92, 26, "#48c774"],
    [196, 86, 12, "#ffd33d"],
    [372, 190, 34, "#2f7dd1"],
  ] as const) {
    pen.fillStyle = colour;
    pen.beginPath();
    pen.arc(x, y, r, 0, Math.PI * 2);
    pen.fill();
  }
}

function broadcast(offset: number, pen: Pen) {
  const sky = pen.createLinearGradient(0, 0, 0, 130);
  sky.addColorStop(0, "#5d9bd8");
  sky.addColorStop(1, "#cfe2f0");
  pen.fillStyle = sky;
  pen.fillRect(0, 0, 512, 130);
  pen.fillStyle = "#2f6b2b";
  pen.fillRect(0, 118, 512, 138);
  pen.fillStyle = "#55565a";
  pen.beginPath();
  pen.moveTo(236 + offset, 118);
  pen.lineTo(276 + offset, 118);
  pen.lineTo(470, 256);
  pen.lineTo(30, 256);
  pen.fill();
  pen.fillStyle = teams[offset % teams.length]?.colour ?? paper;
  pen.fillRect(214 + offset, 172, 74, 26);
  pen.fillStyle = night;
  for (const x of [200, 284]) pen.fillRect(x + offset, 180, 20, 26);
  pen.fillRect(16, 16, 118, 30);
  word(pen, "LIVE", [22, 20, 100, 22], "#ff4a4a");
}

function screens(pen: Pen, track: StreetTrack) {
  const pages: ((pen: Pen) => void)[] = [
    timing.bind(null, 0),
    traces.bind(null, 0.4),
    circuit.bind(null, track),
    broadcast.bind(null, 7),
    timing.bind(null, 5),
    radar,
    traces.bind(null, 2.1),
    broadcast.bind(null, 24),
  ];
  pages.forEach((page, kind) => {
    within(pen, screenCell(kind), () => {
      pen.fillStyle = "#060a10";
      pen.fillRect(0, 0, screenWide, screenHigh);
      page(pen);
    });
  });
}

export function pitArtMaterial(track: StreetTrack, anisotropy: number) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = sheet.size;
  const pen = canvas.getContext("2d");
  if (!pen) throw new Error("the Monza pit wall needs a canvas");
  for (const team of teams) livery(pen, team);
  boards(pen);
  screens(pen, track);
  const map = new THREE.CanvasTexture(canvas);
  map.flipY = false;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = anisotropy;
  const m = new SkyLitMaterial({ name: "monza pit art" });
  const ink = texture(map, uv()).rgb;
  const lit = step(0.5, uv().x).mul(step(uv().y, 0.5));
  m.colorNode = ink.mul(mix(float(1), float(0.25), lit));
  m.roughnessNode = mix(float(0.5), float(0.22), lit);
  m.emissiveNode = ink.mul(
    mix(cityGlow.mul(0.3), cityGlow.mul(0.6).add(0.75), lit),
  );
  return m;
}
