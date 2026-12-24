type DuneAdArt =
  | "airline"
  | "lettering"
  | "courier"
  | "oval"
  | "welcome"
  | "script"
  | "convoy"
  | "band";

export interface DuneAd {
  art: DuneAdArt;
  side: 1 | -1;
  from: number;
  to: number;
  near: number;
  far: number;
  lean: number;
  facesTrack: boolean;
}

export const duneAds: DuneAd[] = [
  {
    art: "airline",
    side: 1,
    from: 793,
    to: 881,
    near: 8.6,
    far: 18.6,
    lean: 0,
    facesTrack: false,
  },
  {
    art: "lettering",
    side: 1,
    from: 1424,
    to: 1746,
    near: 21,
    far: 57,
    lean: 0,
    facesTrack: false,
  },
  {
    art: "courier",
    side: 1,
    from: 1851,
    to: 1908,
    near: 11.4,
    far: 26,
    lean: 9,
    facesTrack: true,
  },
  {
    art: "oval",
    side: -1,
    from: 2251,
    to: 2281,
    near: 8.9,
    far: 16.6,
    lean: 0,
    facesTrack: true,
  },
  {
    art: "welcome",
    side: 1,
    from: 3069,
    to: 3100.5,
    near: 11.8,
    far: 25,
    lean: 11,
    facesTrack: true,
  },
  {
    art: "script",
    side: 1,
    from: 3100.5,
    to: 3130,
    near: 11.8,
    far: 25,
    lean: 11,
    facesTrack: true,
  },
  {
    art: "convoy",
    side: -1,
    from: 3283,
    to: 3371,
    near: 9.8,
    far: 20.4,
    lean: 0,
    facesTrack: false,
  },
  {
    art: "band",
    side: 1,
    from: 5008,
    to: 5090,
    near: 7.2,
    far: 14.4,
    lean: 0,
    facesTrack: false,
  },
];

const tileWidth = 2048;
const tileHeight = 256;
const maroon = "#7d1730";
const white = "#f2efe6";
const yellow = "#f7e800";
const red = "#d8430f";
const forest = "#2f8a72";
const scarlet = "#dc3d28";
const navy = "#46599f";
const orange = "#f2a02a";

type Ctx = CanvasRenderingContext2D;

interface Frame {
  c: Ctx;
  length: number;
  width: number;
}

interface Line {
  from: number;
  to: number;
  middle: number;
  height: number;
  fill: number;
  italic?: boolean;
}

function spell({ c }: Frame, text: string, line: Line) {
  const pitch = (line.to - line.from) / text.length;
  c.save();
  c.font = `900 ${line.italic ? "italic " : ""}100px Arial`;
  c.textBaseline = "alphabetic";
  c.textAlign = "center";
  Array.from(text).forEach((letter, k) => {
    const glyph = c.measureText(letter).width;
    c.save();
    c.translate(line.from + pitch * (k + 0.5), line.middle + line.height / 2);
    c.scale((pitch * line.fill) / glyph, line.height / 72);
    c.fillText(letter, 0, 0);
    c.restore();
  });
  c.restore();
}

function pad({ c, length, width }: Frame, colour: string) {
  c.fillStyle = colour;
  c.fillRect(0, 0, length, width);
}

function airline(f: Frame) {
  f.c.fillStyle = white;
  spell(f, "REVRACERS", {
    from: f.length * 0.02,
    to: f.length * 0.98,
    middle: f.width * 0.5,
    height: f.width * 0.86,
    fill: 0.8,
  });
}

const strokes: [number, number, number][] = [
  [0, 0.42, 0.42],
  [0.2, 0.62, 0.64],
  [0.5, 0.94, 0.42],
  [0.66, 1, 0.64],
  [0.06, 0.24, 0.12],
  [0.52, 0.72, 0.12],
];
const accents: [number, number][] = [
  [0.02, 0.02],
  [0.235, 0.86],
  [0.3, 0.86],
  [0.47, 0.02],
  [0.69, 0.86],
  [0.92, 0.86],
];

function lettering(f: Frame) {
  const { c, length, width } = f;
  c.fillStyle = maroon;
  spell(f, "REVRACERS", {
    from: 0,
    to: length,
    middle: width * 0.5,
    height: width * 0.62,
    fill: 0.8,
  });
  for (const [from, to, across] of strokes)
    c.fillRect(length * from, width * across, length * (to - from), 0.7);
  for (const [at, across] of accents) {
    const x = length * at;
    const y = width * across;
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(x + 15, y);
    c.lineTo(x + 12, y + 4.4);
    c.lineTo(x + 4, y + 4.4);
    c.fill();
  }
}

function boarded(ground: string, ink: string, share: number) {
  return (f: Frame) => {
    const { length, width } = f;
    pad(f, ground);
    f.c.fillStyle = ink;
    spell(f, "REVRACERS", {
      from: length * 0.06,
      to: length * 0.94,
      middle: width * 0.5,
      height: width * share,
      fill: 0.88,
      italic: true,
    });
  };
}

function script(f: Frame) {
  const { c, length, width } = f;
  pad(f, scarlet);
  c.fillStyle = white;
  c.save();
  c.translate(length * 0.5, width * 0.62);
  c.font = "italic 700 100px Georgia, serif";
  c.textAlign = "center";
  c.scale((length * 0.84) / c.measureText("RevRacers").width, width / 190);
  c.fillText("RevRacers", 0, 0);
  c.restore();
}

function oval(f: Frame) {
  const { c, length, width } = f;
  c.fillStyle = white;
  spell(f, "REVRACERS", {
    from: length * 0.04,
    to: length * 0.96,
    middle: width * 0.78,
    height: width * 0.34,
    fill: 0.82,
  });
  c.strokeStyle = white;
  c.lineWidth = width * 0.05;
  c.beginPath();
  c.ellipse(
    length * 0.5,
    width * 0.27,
    length * 0.12,
    width * 0.23,
    0,
    0,
    Math.PI * 2,
  );
  c.stroke();
  spell(f, "RR", {
    from: length * 0.445,
    to: length * 0.555,
    middle: width * 0.27,
    height: width * 0.2,
    fill: 0.7,
  });
}

function convoy(f: Frame) {
  const { c, length, width } = f;
  pad(f, navy);
  c.fillStyle = orange;
  const teeth = 9;
  for (let k = 0; k < teeth; k++) {
    const x = (length * k) / teeth;
    c.beginPath();
    c.moveTo(x, 0);
    c.lineTo(x + length / teeth, 0);
    c.lineTo(x, width * 0.17);
    c.fill();
  }
  c.fillStyle = white;
  const copies = 6;
  for (let k = 0; k < copies; k++)
    spell(f, "REVRACERS", {
      from: (length * (k + 0.16)) / copies,
      to: (length * (k + 0.84)) / copies,
      middle: width * 0.6,
      height: width * 0.38,
      fill: 0.88,
      italic: true,
    });
}

const painters: Record<DuneAdArt, (f: Frame) => void> = {
  airline,
  lettering,
  courier: boarded(yellow, red, 0.52),
  oval,
  welcome: boarded(forest, white, 0.6),
  script,
  convoy,
  band: airline,
};

export function paintDuneAds(canvas: HTMLCanvasElement) {
  canvas.width = tileWidth;
  canvas.height = tileHeight * duneAds.length;
  const c = canvas.getContext("2d");
  if (!c) return canvas;
  duneAds.forEach((ad, k) => {
    const length = ad.to - ad.from;
    const width = ad.far - ad.near;
    c.save();
    c.beginPath();
    c.rect(0, k * tileHeight, tileWidth, tileHeight);
    c.clip();
    c.translate(0, k * tileHeight);
    c.scale(tileWidth / length, tileHeight / width);
    painters[ad.art]({ c, length, width });
    c.restore();
  });
  return canvas;
}
