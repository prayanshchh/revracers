import * as THREE from "three/webgpu";
import { drawMark, fitted } from "./crowd-prints.ts";
import { type Strip, strips } from "./crowd-wear.ts";
import { teams } from "./teams.ts";

type Pen = OffscreenCanvasRenderingContext2D;
type Painter = (pen: Pen, wide: number, tall: number) => void;

export const flagColumns = 5;
export const flagRows = 4;
const flagCell = [384, 256] as const;
const bannerCell = [1024, 160] as const;
export const bannerColumns = 2;
export const bannerRows = 6;
export const bannerAspect = bannerCell[0] / bannerCell[1];
const giantCell = [972, 640] as const;
export const giantColumns = 2;

const bars =
  (colours: string[], upright: boolean): Painter =>
  (pen, wide, tall) => {
    colours.forEach((colour, i) => {
      pen.fillStyle = colour;
      const [w, h] = [wide / colours.length, tall / colours.length];
      if (upright) pen.fillRect(i * w, 0, w + 1, tall);
      else pen.fillRect(0, i * h, wide, h + 1);
    });
  };

function star(pen: Pen, x: number, y: number, size: number): void {
  pen.beginPath();
  for (let k = 0; k < 10; k++) {
    const reach = k % 2 ? size * 0.4 : size;
    const angle = (k * Math.PI) / 5 - Math.PI / 2;
    pen.lineTo(x + Math.cos(angle) * reach, y + Math.sin(angle) * reach);
  }
  pen.fill();
}

const serrated =
  (field: string, teeth: number): Painter =>
  (pen, wide, tall) => {
    pen.fillStyle = field;
    pen.fillRect(0, 0, wide, tall);
    pen.fillStyle = "#f4f3ef";
    pen.beginPath();
    pen.moveTo(0, 0);
    for (let k = 0; k < teeth; k++) {
      pen.lineTo(wide * 0.29, (tall * k) / teeth);
      pen.lineTo(wide * 0.4, (tall * (k + 0.5)) / teeth);
    }
    pen.lineTo(wide * 0.29, tall);
    pen.lineTo(0, tall);
    pen.fill();
  };

const nations: Record<string, Painter> = {
  it: bars(["#0f8a45", "#f4f3ef", "#cd212a"], true),
  mx: (pen, wide, tall) => {
    bars(["#0b6b43", "#f4f3ef", "#ce1126"], true)(pen, wide, tall);
    pen.fillStyle = "#7a5a34";
    pen.beginPath();
    pen.arc(wide / 2, tall / 2, tall * 0.11, 0, Math.PI * 2);
    pen.fill();
  },
  qa: serrated("#8a1538", 9),
  bh: serrated("#ce1126", 5),
  tx: (pen, wide, tall) => {
    bars(["#f4f3ef", "#bf0a30"], false)(pen, wide, tall);
    pen.fillStyle = "#002868";
    pen.fillRect(0, 0, wide * 0.33, tall);
    pen.fillStyle = "#f4f3ef";
    star(pen, wide * 0.165, tall * 0.5, tall * 0.2);
  },
  us: (pen, wide, tall) => {
    bars(
      Array.from({ length: 13 }, (_, i) => (i % 2 ? "#f4f3ef" : "#b22234")),
      false,
    )(pen, wide, tall);
    pen.fillStyle = "#2f3366";
    pen.fillRect(0, 0, wide * 0.42, (tall * 7) / 13);
    pen.fillStyle = "#f4f3ef";
    for (let j = 0; j < 9; j++)
      for (let i = 0; i < (j % 2 ? 5 : 6); i++)
        star(
          pen,
          wide * 0.035 * (1 + 2 * i + (j % 2)),
          tall * 0.054 * (j + 1),
          tall * 0.024,
        );
  },
};

const chequered: Painter = (pen, wide, tall) => {
  for (let i = 0; i < 9; i++)
    for (let j = 0; j < 6; j++) {
      pen.fillStyle = (i + j) % 2 ? "#141416" : "#f2f1ec";
      pen.fillRect((i * wide) / 9, (j * tall) / 6, wide / 9 + 1, tall / 6 + 1);
    }
};

const house: Painter = (pen, wide, tall) => {
  pen.fillStyle = "#17191d";
  pen.fillRect(0, 0, wide, tall);
  pen.fillStyle = "#f2f1ec";
  fitted(
    pen,
    "REVRACERS",
    wide / 2,
    tall / 2,
    wide * 0.86,
    tall * 0.4,
    "italic 900",
  );
};

const layouts: Painter[] = [
  (pen, wide, tall) => {
    pen.fillRect(0, tall * 0.83, wide, tall * 0.17);
    pen.fillRect(0, 0, wide, tall * 0.045);
  },
  (pen, wide, tall) => {
    pen.beginPath();
    pen.moveTo(0, tall);
    pen.lineTo(wide, tall * 0.55);
    pen.lineTo(wide, tall);
    pen.fill();
  },
  (pen, wide, tall) => {
    pen.fillRect(0, 0, wide * 0.16, tall);
    pen.fillRect(wide * 0.84, 0, wide * 0.16, tall);
  },
];

function teamFlag(
  { id, name }: (typeof teams)[number],
  index: number,
  plain: boolean,
): Painter {
  const [first, other = first] = strips[id] as [Strip, ...Strip[]];
  const second = index % 2 ? other.second : first.second;
  return (pen, wide, tall) => {
    pen.fillStyle = first.shirt;
    pen.fillRect(0, 0, wide, tall);
    pen.fillStyle = second;
    layouts[index % layouts.length]?.(pen, wide, tall);
    pen.fillStyle = first.second;
    const [middle, size] = plain ? [0.44, 0.5] : [0.36, 0.46];
    drawMark(pen, id, wide / 2, tall * middle, wide * size);
    if (plain) return;
    pen.fillStyle = "#f4f3ef";
    const words = name.toUpperCase();
    fitted(pen, words, wide / 2, tall * 0.7, wide * 0.62, tall * 0.2);
  };
}

const designs: [string, Painter][] = [
  ...teams.map((team, i): [string, Painter] => [
    team.id,
    teamFlag(team, i, i % 4 === 3),
  ]),
  ...Object.entries(nations),
  ["chequered", chequered],
  ["house", house],
];

export function designIndex(name: string): number {
  return Math.max(
    0,
    designs.findIndex(([id]) => id === name),
  );
}

function sheetOf(
  wide: number,
  tall: number,
  draw: (pen: Pen) => void,
): THREE.Texture {
  const canvas = new OffscreenCanvas(wide, tall);
  draw(canvas.getContext("2d") as Pen);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.flipY = false;
  map.anisotropy = 4;
  return map;
}

function tiled(
  painters: Painter[],
  columns: number,
  [wide, tall]: readonly [number, number],
  rows: number,
): THREE.Texture {
  return sheetOf(columns * wide, rows * tall, (pen) => {
    painters.slice(0, columns * rows).forEach((paint, i) => {
      pen.save();
      pen.translate((i % columns) * wide, Math.floor(i / columns) * tall);
      pen.beginPath();
      pen.rect(0, 0, wide, tall);
      pen.clip();
      paint(pen, wide, tall);
      pen.restore();
    });
  });
}

export function flagAtlas(): THREE.Texture {
  return tiled(
    designs.map(([, paint]) => paint),
    flagColumns,
    flagCell,
    flagRows,
  );
}

export function giantAtlas(names: string[]): THREE.Texture {
  return tiled(
    names.map((name) => designs[designIndex(name)]?.[1] ?? house),
    giantColumns,
    giantCell,
    Math.ceil(names.length / giantColumns),
  );
}

type Slogan = [team: string, text: string];

function slogans(home: string): Slogan[] {
  const team = (teams.find(({ id }) => id === home) ??
    teams[0]) as (typeof teams)[number];
  const name = team.name.toUpperCase();
  const [one, two] = team.drivers.map(({ last, number }) => ({
    last: last.toUpperCase(),
    number: String(number),
  })) as [Hero, Hero];
  const heroes = teams
    .filter(({ id }) => id !== home)
    .flatMap(({ id, drivers }): Slogan[] =>
      drivers
        .slice(0, 1)
        .map(({ last, number }) => [
          id,
          `${last.toUpperCase()} ${String(number)}`,
        ]),
    );
  return [
    [home, `FORZA ${name}`],
    [home, `${one.last} ${one.number}`],
    [home, `GO ${two.last} GO`],
    [home, `${name} TILL THE END`],
    ...heroes.slice(0, 7),
    ["house", "REVRACERS"],
  ];
}

interface Hero {
  last: string;
  number: string;
}

const houseKit = { shirt: "#f2f1ec", second: "#17191d" };

const banner =
  ([team, text]: Slogan, index: number): Painter =>
  (pen, wide, tall) => {
    const kits = strips[team] ?? [];
    const kit = kits[index % kits.length] ?? houseKit;
    pen.fillStyle = kit.shirt;
    pen.fillRect(0, 0, wide, tall);
    pen.fillStyle = kit.second;
    if (kits.length > 0)
      for (const x of [118, wide - 118]) drawMark(pen, team, x, tall / 2, 160);
    const room = wide * (kits.length > 0 ? 0.56 : 0.8);
    const style = index % 3 === 1 ? "italic 900" : "900";
    fitted(pen, text, wide / 2, tall / 2, room, tall * 0.74, style);
  };

export function bannerAtlas(home: string): THREE.Texture {
  const painters = slogans(home).map(banner);
  return tiled(painters, bannerColumns, bannerCell, bannerRows);
}
