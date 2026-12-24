import * as THREE from "three/webgpu";
import { teamMark } from "./team-logos.ts";
import { teams } from "./teams.ts";

export const printColumns = 8;
export const printRows = 5;
const cell = 256;
const markBox = [64, 40] as const;
const driversEach = 2;

export const backPrint = (team: number, driver: number): number =>
  team * driversEach + driver;
export const crestPrint = (team: number): number =>
  teams.length * driversEach + team;
const extras = teams.length * (driversEach + 1);
export const plainPrints = [
  extras,
  extras + 1,
  extras + 2,
  extras + 3,
  extras + 4,
  extras + 5,
];
export const noPrint = printColumns * printRows - 1;

type Pen = OffscreenCanvasRenderingContext2D;

export function fitted(
  pen: Pen,
  text: string,
  x: number,
  y: number,
  wide: number,
  tall: number,
  style = "900",
): void {
  pen.font = `${style} 100px Arial`;
  const across = pen.measureText(text).width / 100;
  const size = Math.min(tall, wide / across);
  pen.font = `${style} ${String(size)}px Arial`;
  pen.textAlign = "center";
  pen.textBaseline = "alphabetic";
  pen.fillText(text, x, y + size * 0.36);
}

export function drawMark(
  pen: Pen,
  team: string,
  x: number,
  y: number,
  wide: number,
): void {
  const scale = wide / markBox[0];
  pen.save();
  pen.translate(x - wide / 2, y - (markBox[1] * scale) / 2);
  pen.scale(scale, scale);
  pen.fill(new Path2D(teamMark(team)), "evenodd");
  pen.restore();
}

function chequers(pen: Pen, x: number, y: number, size: number): void {
  for (let i = 0; i < 8; i++)
    for (let j = 0; j < 4; j++)
      if ((i + j) % 2) pen.fillRect(x + i * size, y + j * size, size, size);
}

const generic: ((pen: Pen) => void)[] = [
  (pen) => {
    fitted(pen, "REVRACERS", 128, 128, 236, 90, "italic 900");
  },
  (pen) => {
    fitted(pen, "RACE", 128, 92, 200, 96);
    fitted(pen, "WEEKEND", 128, 164, 200, 60);
    chequers(pen, 28, 196, 25);
  },
  (pen) => {
    pen.lineWidth = 16;
    pen.strokeStyle = "#fff";
    pen.beginPath();
    pen.arc(128, 128, 88, 0, Math.PI * 2);
    pen.stroke();
    fitted(pen, "GO", 128, 128, 120, 110, "italic 900");
  },
  (pen) => {
    pen.beginPath();
    pen.moveTo(20, 190);
    pen.lineTo(110, 60);
    pen.lineTo(150, 118);
    pen.lineTo(172, 90);
    pen.lineTo(236, 190);
    pen.closePath();
    pen.fill();
  },
  (pen) => {
    for (let k = 0; k < 5; k++) pen.fillRect(28, 60 + k * 30, 200 - k * 26, 14);
  },
  (pen) => {
    fitted(pen, "26", 128, 128, 210, 190);
  },
];

function drawBack(pen: Pen, name: string, number: number): void {
  fitted(pen, name.toUpperCase(), 128, 34, 236, 52);
  fitted(pen, String(number), 128, 156, 214, 224);
}

function drawCrest(pen: Pen, team: number): void {
  const entry = teams[team];
  if (!entry) return;
  drawMark(pen, entry.id, 128, 96, 200);
  fitted(pen, entry.name.toUpperCase(), 128, 206, 214, 58);
}

export function printAtlas(): THREE.DataTexture {
  const width = printColumns * cell;
  const height = printRows * cell;
  const canvas = new OffscreenCanvas(width, height);
  const pen = canvas.getContext("2d", { willReadFrequently: true }) as Pen;
  pen.fillStyle = "#fff";
  const inCell = (index: number, draw: (pen: Pen) => void) => {
    pen.save();
    pen.beginPath();
    pen.rect(
      (index % printColumns) * cell,
      Math.floor(index / printColumns) * cell,
      cell,
      cell,
    );
    pen.clip();
    pen.translate(
      (index % printColumns) * cell,
      Math.floor(index / printColumns) * cell,
    );
    draw(pen);
    pen.restore();
  };
  teams.forEach((team, index) => {
    team.drivers.slice(0, driversEach).forEach(({ last, number }, driver) => {
      inCell(backPrint(index, driver), (at) => {
        drawBack(at, last, number);
      });
    });
    inCell(crestPrint(index), (at) => {
      drawCrest(at, index);
    });
  });
  generic.forEach((draw, k) => {
    inCell(extras + k, draw);
  });
  const pixels = pen.getImageData(0, 0, width, height).data;
  const ink = new Uint8Array(width * height);
  for (let i = 0; i < ink.length; i++) ink[i] = pixels[i * 4 + 3] ?? 0;
  const map = new THREE.DataTexture(ink, width, height, THREE.RedFormat);
  map.generateMipmaps = true;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.anisotropy = 4;
  map.needsUpdate = true;
  return map;
}
