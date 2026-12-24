import * as THREE from "three/webgpu";
import { backPrint, crestPrint, noPrint, plainPrints } from "./crowd-prints.ts";
import { teams } from "./teams.ts";

type Weighted = readonly (readonly [string, number])[];

export interface Strip {
  shirt: string;
  second: string;
  cap: string;
}

export const strips: Record<string, Strip[]> = {
  velza: [
    { shirt: "#c4140e", second: "#f3f1ec", cap: "#c4140e" },
    { shirt: "#c4140e", second: "#f0c12e", cap: "#c4140e" },
    { shirt: "#a90f0c", second: "#16161a", cap: "#f3f1ec" },
    { shirt: "#f3f1ec", second: "#c4140e", cap: "#c4140e" },
  ],
  meridian: [
    { shirt: "#f06a12", second: "#1c1e22", cap: "#f06a12" },
    { shirt: "#1c1e22", second: "#f06a12", cap: "#1c1e22" },
    { shirt: "#f06a12", second: "#3fb6ef", cap: "#f06a12" },
  ],
  corvus: [
    { shirt: "#12a093", second: "#15171b", cap: "#12a093" },
    { shirt: "#c9ced2", second: "#12a093", cap: "#12a093" },
    { shirt: "#15171b", second: "#14b3a5", cap: "#15171b" },
  ],
  halden: [
    { shirt: "#16204d", second: "#c01c26", cap: "#16204d" },
    { shirt: "#16204d", second: "#eab92a", cap: "#16204d" },
    { shirt: "#f0f0ee", second: "#16204d", cap: "#c01c26" },
  ],
  sylvan: [
    { shirt: "#0e5443", second: "#a8c42a", cap: "#0e5443" },
    { shirt: "#0e5443", second: "#e5e7e0", cap: "#a8c42a" },
  ],
  azura: [
    { shirt: "#1b6fcc", second: "#e06aac", cap: "#1b6fcc" },
    { shirt: "#e06aac", second: "#1b6fcc", cap: "#e06aac" },
    { shirt: "#e8f1fa", second: "#1b6fcc", cap: "#1b6fcc" },
  ],
  orion: [
    { shirt: "#142a72", second: "#dfe3ea", cap: "#142a72" },
    { shirt: "#dfe3ea", second: "#22a7e0", cap: "#142a72" },
  ],
  strato: [
    { shirt: "#e6e8ea", second: "#b8141d", cap: "#b8141d" },
    { shirt: "#1a1b1e", second: "#b8141d", cap: "#b8141d" },
  ],
  novara: [
    { shirt: "#3236a8", second: "#e6e7ee", cap: "#3236a8" },
    { shirt: "#e6e7ee", second: "#d9354a", cap: "#3236a8" },
  ],
  krona: [
    { shirt: "#8b939b", second: "#d43f12", cap: "#d43f12" },
    { shirt: "#101114", second: "#d43f12", cap: "#d43f12" },
  ],
  ardent: [
    { shirt: "#c39a35", second: "#111215", cap: "#c39a35" },
    { shirt: "#111215", second: "#c39a35", cap: "#111215" },
  ],
};

const everyday: Weighted = [
  ["#eeece6", 26],
  ["#1b1b1e", 5],
  ["#23305a", 7],
  ["#8d9196", 7],
  ["#5a6067", 3],
  ["#a8c0d8", 8],
  ["#b3202a", 5],
  ["#34503c", 3],
  ["#c9b48e", 4],
  ["#c98f9f", 2],
  ["#3f6f93", 4],
  ["#d9a441", 2],
];
const desertDay: Weighted = [
  ["#f1efe8", 34],
  ["#d9cdb6", 10],
  ["#a8c0d8", 7],
  ["#23305a", 6],
  ["#1b1b1e", 6],
  ["#8d9196", 5],
  ["#c98f9f", 2],
];
const nightOut: Weighted = [
  ["#141416", 15],
  ["#23262b", 12],
  ["#1a2136", 12],
  ["#7d1f26", 6],
  ["#2d4f86", 6],
  ["#3a3d42", 8],
  ["#5a4634", 5],
  ["#6c7076", 5],
  ["#e4e1da", 5],
  ["#5c1a20", 3],
  ["#2f4034", 3],
];
const poncho: Weighted = [
  ["#dfe6ea", 30],
  ["#c4140e", 8],
  ["#1f4f9c", 12],
  ["#e8c21f", 8],
  ["#17191d", 12],
  ["#2f7f5a", 5],
  ["#f07a2a", 5],
];
const trousers: Weighted = [
  ["#27344f", 24],
  ["#3c5272", 14],
  ["#17181b", 22],
  ["#b9a27c", 14],
  ["#6e7276", 9],
  ["#8b7a5e", 5],
  ["#d8d2c4", 5],
  ["#4a5340", 4],
];
const lightTrousers: Weighted = [
  ["#c8b791", 26],
  ["#e6e0d2", 16],
  ["#8d8778", 10],
  ["#3c5272", 14],
  ["#27344f", 10],
  ["#17181b", 10],
];
const plainCaps: Weighted = [
  ["#eeece6", 24],
  ["#1b1b1e", 6],
  ["#23305a", 12],
  ["#b01a18", 18],
  ["#c9b48e", 10],
  ["#5a6067", 6],
  ["#34503c", 4],
];
const cowboyFelt: Weighted = [
  ["#c9b189", 30],
  ["#efe6d2", 20],
  ["#7a5636", 18],
  ["#2a221d", 14],
  ["#a88a5e", 12],
];
const vest = {
  shirt: "#e3e52a",
  hot: "#ff7a1c",
  band: "#c9ccd0",
  under: "#1b1f2a",
};

function pick(from: Weighted, roll: number): string {
  const total = from.reduce((sum, [, weight]) => sum + weight, 0);
  let left = roll * total;
  for (const [colour, weight] of from) {
    left -= weight;
    if (left <= 0) return colour;
  }
  return from[0]?.[0] ?? "#888888";
}

const shadeOf = new THREE.Color();

function packed(colour: string, shade = 1): number {
  shadeOf.setStyle(colour, THREE.SRGBColorSpace).multiplyScalar(shade);
  const [r, g, b] = [shadeOf.r, shadeOf.g, shadeOf.b].map((level) =>
    Math.round(Math.min(1, Math.sqrt(level)) * 255),
  );
  return (r ?? 0) * 65536 + (g ?? 0) * 256 + (b ?? 0);
}

export type Taste = "day" | "desert" | "night" | "wet";

export interface Outfit {
  shirt: number;
  second: number;
  trousers: number;
  cap: number;
  print: number;
}

export interface Dressing {
  team: number;
  hat: string | null;
  pattern: string;
  robed: boolean;
}

const casual: Record<Taste, Weighted> = {
  day: everyday,
  desert: desertDay,
  night: nightOut,
  wet: everyday,
};

type Roll = (salt: number) => number;

const stewarded = (roll: Roll): Outfit => ({
  shirt: packed(roll(34) < 0.65 ? vest.shirt : vest.hot),
  second: packed(vest.band),
  trousers: packed(vest.under),
  cap: packed(vest.under),
  print: noPrint * 65,
});

function plain(
  { pattern }: Dressing,
  taste: Taste,
  roll: Roll,
): Omit<Outfit, "trousers"> {
  const worn = 0.86 + 0.24 * roll(32);
  const shirt = pick(casual[taste], roll(35));
  const second = pattern === "check" ? pick(casual[taste], roll(36)) : shirt;
  const picture =
    roll(38) < 0.3
      ? plainPrints[Math.floor(roll(39) * plainPrints.length)]
      : noPrint;
  return {
    shirt: packed(pattern === "poncho" ? pick(poncho, roll(37)) : shirt, worn),
    second: packed(second, worn),
    cap: packed(pick(plainCaps, roll(40)), worn),
    print: (picture as number) + noPrint * 64,
  };
}

function supporting(
  { team, pattern }: Dressing,
  kit: Strip,
  roll: Roll,
): Omit<Outfit, "trousers"> {
  const worn = 0.86 + 0.24 * roll(32);
  const covered = pattern === "poncho" && roll(43) < 0.6;
  const driver = roll(42) < 0.5 ? 0 : 1;
  const back = roll(45) < 0.82 ? backPrint(team, driver) : noPrint;
  return {
    shirt: packed(covered ? pick(poncho, roll(37)) : kit.shirt, worn),
    second: packed(kit.second, worn),
    cap: packed(roll(44) < 0.8 ? kit.cap : pick(plainCaps, roll(40)), worn),
    print: crestPrint(team) + back * 64,
  };
}

export function outfit(who: Dressing, taste: Taste, roll: Roll): Outfit {
  if (who.pattern === "vest") return stewarded(roll);
  const kits = strips[teams[who.team]?.id ?? ""];
  const kit = kits?.[Math.floor(roll(41) ** 1.5 * kits.length)];
  const top = kit ? supporting(who, kit, roll) : plain(who, taste, roll);
  const worn = 0.86 + 0.24 * roll(32);
  const legs = pick(taste === "desert" ? lightTrousers : trousers, roll(31));
  return {
    ...top,
    trousers: packed(who.robed && kit ? kit.shirt : legs, worn),
    cap:
      who.hat === "cowboy" ? packed(pick(cowboyFelt, roll(33)), worn) : top.cap,
  };
}
