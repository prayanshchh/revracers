import { type Ground, pavementHeight } from "./street-roads.ts";
import * as THREE from "three/webgpu";
import {
  clamp,
  exp,
  float,
  floor,
  fract,
  fwidth,
  length,
  max,
  min,
  mix,
  normalize,
  normalView,
  positionLocal,
  sin,
  smoothstep,
  step,
  texture,
  time,
  uv,
  vec2,
  vec3,
  vec4,
} from "three/tsl";

import {
  calmed,
  depthBehind,
  lodger,
  onlyWhere,
  quietFloor,
  rolls,
  weatherAt,
} from "./facade-life.ts";
import { company } from "./gallery-glass.ts";
import { skyIrradiance } from "./sky-ambient.ts";
import {
  addAwning,
  addBalconies,
  addClutter,
  addMansard,
  addSpire,
  copperTone,
} from "./street-roofs.ts";
import {
  addCap,
  addLedge,
  addPiers,
  addWalls,
  centroid,
  grown,
  hash,
  inside,
  Mesh,
  ringOf,
  roofPart,
  type Shell,
  signedArea,
  trimPart,
  wallPart,
} from "./street-shell.ts";

type Rgb = [number, number, number];

const flatRoof = 0;
const slateRoof = 1;
const tileRoof = 2;
type Kind = "tower" | "podium" | "parking" | "low";

export interface Building {
  kind: Kind;
  style: string;
  balcony?: boolean;
  base: number;
  height: number;
  ring: number[];
}

interface FacadeStyle {
  wall: Rgb;
  glass: number;
  wash: Rgb;
  lit: number;
  crown: Rgb;
  pier: number;
  accent: Rgb;
  warmth: number;
  bay: number;
  storey: number;
  wide: number;
  tall: number;
  arch: number;
  shop: number;
  drift: number;
  level: number;
  cornice: number;
  tier: number;
  roof: number;
}

const plinthTone = 0.86;
const plinthStoreys = 2;
const plinthLedge = 0.55;
const plinthBand = 0.7;
const pierWidth = 0.8;
const pierDepth = 0.42;
const warm: Rgb = [1, 0.57, 0.23];
const soft: Rgb = [1, 0.78, 0.52];
const cool: Rgb = [0.78, 0.87, 1];
const none: Rgb = [0, 0, 0];

function scaled(colour: Rgb, by: number): Rgb {
  return [colour[0] * by, colour[1] * by, colour[2] * by];
}

const stone: FacadeStyle = {
  wall: [0.6, 0.5, 0.36],
  glass: 0,
  wash: scaled(warm, 1.02),
  lit: 0.32,
  crown: scaled(warm, 0.69),
  pier: 0.7,
  accent: none,
  warmth: 0.85,
  bay: 3.4,
  storey: 3.1,
  wide: 0.42,
  tall: 0.6,
  arch: 0,
  shop: 0,
  drift: 0,
  level: 1.7,
  cornice: 0.8,
  tier: 12,
  roof: slateRoof,
};

const curtain: FacadeStyle = {
  ...stone,
  wall: [0.02, 0.028, 0.038],
  glass: 1,
  wash: none,
  lit: 0.16,
  crown: scaled(cool, 0.24),
  pier: 0,
  accent: scaled(cool, 0.4),
  warmth: 0.3,
  bay: 1.7,
  storey: 3.8,
  wide: 0.9,
  tall: 0.8,
  cornice: 0,
  tier: 0,
  roof: flatRoof,
};

const venetian: FacadeStyle = {
  ...stone,
  wall: [0.78, 0.71, 0.57],
  wash: [1.06, 0.82, 0.55],
  crown: [2, 1.8, 1.49],
  accent: [0.88, 0.67, 0.36],
  pier: 1,
  bay: 4,
  storey: 3.56,
  wide: 0.75,
  tall: 0.8,
  lit: 0.18,
  tier: 0,
  roof: flatRoof,
  cornice: 1.35,
};
const bronzeGlass: FacadeStyle = {
  ...curtain,
  wall: [0.14, 0.066, 0.031],
  wash: [0.5, 0.26, 0.17],
  crown: [1.56, 1, 0.67],
  accent: [0.96, 0.6, 0.32],
  warmth: 0.94,
  lit: 0.097,
  storey: 3.55,
  bay: 3.7,
  tall: 0.73,
};
const chateau: FacadeStyle = {
  ...stone,
  wall: [0.74, 0.53, 0.34],
  wash: [1.67, 0.77, 0.25],
  crown: [1.6, 1, 0.45],
  accent: [0.77, 0.4, 0.13],
  pier: 1,
  bay: 3.83,
  storey: 3.2,
  wide: 0.56,
  tall: 0.69,
  tier: 9,
};
const hotelStyles: Record<string, FacadeStyle> = {
  palazzo: {
    ...venetian,
    wall: [0.7, 0.56, 0.45],
    wash: [1.19, 0.64, 0.29],
    tier: 14,
    bay: 4.25,
  },
  lagoon: venetian,
  canal: { ...venetian, wash: [0.56, 0.79, 1], lit: 0.28, tier: 7 },
  campanile: {
    ...stone,
    wall: [0.52, 0.145, 0.058],
    wide: 0,
    tall: 0,
    lit: 0,
    bay: 4.2,
    pier: 1,
    tier: 0,
    roof: flatRoof,
  },
  nocturne: { ...bronzeGlass, shop: 0.95, warmth: 0.8 },
  encore: {
    ...bronzeGlass,
    accent: [1, 0.85, 0.68],
    lit: 0.12,
    wall: [0.11, 0.045, 0.023],
  },
  island: {
    ...stone,
    wall: [0.68, 0.49, 0.32],
    wash: [1.15, 0.5, 0.22],
    accent: [1, 0.09, 0.035],
    tier: 6,
    wide: 0.72,
    bay: 4.4,
  },
  mirage: {
    ...bronzeGlass,
    wall: [0.22, 0.135, 0.065],
    accent: [1, 0.73, 0.22],
    storey: 3.36,
  },
  carnival: {
    ...stone,
    wall: [0.75, 0.65, 0.74],
    wash: [0.66, 0.34, 1.05],
    crown: [1.16, 0.63, 1.42],
    accent: [1, 0.28, 0.08],
    bay: 3.94,
    wide: 0.6,
    tier: 9,
    roof: flatRoof,
  },
  link: {
    ...curtain,
    wall: [0.065, 0.085, 0.145],
    crown: [0.09, 0.64, 1],
    accent: [0.01, 0.51, 1.4],
    drift: 1,
    lit: 0.2,
    storey: 3.26,
  },
  plume: {
    ...curtain,
    wall: [0.48, 0.13, 0.22],
    wash: [1, 0.14, 0.31],
    lit: 0.23,
    crown: [1.45, 0.14, 0.44],
    accent: [1.15, 0.074, 0.27],
    tall: 0.68,
    wide: 0.96,
    storey: 3.12,
    bay: 3.6,
    warmth: 0.67,
    tier: 6,
    cornice: 0.93,
  },
  forum: {
    ...venetian,
    wall: [0.72, 0.68, 0.58],
    wash: [1.07, 0.89, 0.65],
    crown: [1.65, 1.26, 0.63],
    accent: [0.8, 0.54, 0.35],
    bay: 4.35,
    wide: 0.6,
    tier: 10,
    storey: 3.35,
  },
  club: {
    ...stone,
    wall: [0.32, 0.105, 0.047],
    wash: [1.3, 0.6, 0.2],
    accent: [1, 0.17, 0.02],
    arch: 1,
    storey: 4.8,
    shop: 1,
    bay: 5.2,
  },
  horseshoe: {
    ...curtain,
    wall: [0.27, 0.29, 0.34],
    lit: 0.25,
    accent: [0.08, 0.16, 1],
    crown: [0.35, 0.41, 1],
    wide: 0.74,
    storey: 3.25,
  },
  chateau,
  versailles: {
    ...chateau,
    wall: [0.69, 0.57, 0.48],
    crown: soft,
    storey: 3.1,
    tier: 7,
    bay: 4.2,
    wash: [1.08, 0.62, 0.36],
  },
  lake: {
    ...stone,
    wall: [0.87, 0.63, 0.4],
    wash: [1.21, 0.75, 0.42],
    crown: [1.6, 1.09, 0.49],
    bay: 4.01,
    storey: 3.49,
    wide: 0.71,
    tall: 0.76,
    lit: 0.19,
    pier: 1,
    tier: 11,
    roof: tileRoof,
  },
  cupola: {
    ...venetian,
    wall: [0.7, 0.43, 0.18],
    bay: 4.2,
    lit: 0.25,
    wide: 0.53,
  },
  studio: {
    ...stone,
    wall: [0.6, 0.54, 0.48],
    wash: [0.17, 0.34, 1.22],
    crown: [1, 0.48, 0.27],
    accent: [0.1, 0.55, 1],
    pier: 0.9,
    wide: 0.66,
    tall: 0.77,
    bay: 3.37,
    tier: 10,
    roof: flatRoof,
  },
  terraces: {
    ...curtain,
    lit: 0.26,
    drift: 1,
    bay: 3.82,
    storey: 3.35,
    tall: 0.82,
    accent: [0.028, 0.24, 2.1],
    crown: [0.24, 0.58, 1.2],
  },
  skyline: {
    ...curtain,
    accent: [0.11, 0.79, 1.48],
    lit: 0.26,
    wide: 0.8,
    bay: 3.2,
    storey: 3.48,
  },
  aria: {
    ...curtain,
    accent: [0.31, 0.53, 0.95],
    lit: 0.24,
    bay: 2.67,
    storey: 3.83,
    crown: [0.05, 0.51, 0.82],
  },
  crystal: {
    ...curtain,
    accent: [0.96, 0.74, 0.48],
    lit: 0.2,
    wide: 0.93,
    bay: 2.36,
    storey: 3.2,
  },
  signature: {
    ...bronzeGlass,
    wall: [0.34, 0.168, 0.032],
    accent: [1, 0.72, 0.25],
    storey: 3.43,
    lit: 0.26,
  },
  suites: {
    ...stone,
    roof: flatRoof,
    wall: [0.62, 0.55, 0.48],
    bay: 3.89,
    wide: 0.65,
    crown: [1, 0.64, 0.34],
    wash: [0.75, 0.47, 0.35],
    tier: 6,
    storey: 3.52,
    lit: 0.28,
  },
  courtyard: {
    ...stone,
    wall: [0.83, 0.68, 0.51],
    bay: 4.2,
    wide: 0.59,
    storey: 3,
    lit: 0.42,
    roof: tileRoof,
    tier: 0,
  },
  villas: {
    ...stone,
    wall: [0.63, 0.57, 0.49],
    bay: 4.67,
    storey: 3.06,
    wide: 0.53,
    lit: 0.36,
    roof: tileRoof,
    tier: 0,
  },
};

const styles: Record<string, FacadeStyle> = {
  ...hotelStyles,
  cream: stone,
  ivory: {
    ...stone,
    wall: [0.66, 0.62, 0.53],
    wash: scaled(soft, 0.53),
    crown: scaled(soft, 0.63),
    pier: 0.5,
    bay: 3.6,
    storey: 3,
    wide: 0.5,
    tall: 0.56,
    tier: 10,
    roof: flatRoof,
  },
  sand: {
    ...stone,
    wall: [0.52, 0.4, 0.26],
    wash: scaled([1, 0.44, 0.12], 1.48),
    crown: scaled(warm, 0.63),
    wide: 0.4,
    tall: 0.58,
    tier: 9,
  },
  terracotta: {
    ...stone,
    wall: [0.55, 0.3, 0.2],
    wash: scaled([1, 0.72, 0.5], 0.56),
    crown: scaled([1, 0.72, 0.5], 0.58),
    tier: 11,
    roof: tileRoof,
  },
  rose: {
    ...stone,
    wall: [0.6, 0.4, 0.42],
    wash: scaled([1, 0.075, 0.29], 1.1),
    crown: scaled([1, 0.25, 0.5], 0.69),
    accent: scaled([1, 0.15, 0.45], 0.9),
    pier: 0.4,
    tier: 8,
    roof: flatRoof,
  },
  white: {
    ...stone,
    wall: [0.7, 0.7, 0.68],
    wash: scaled(cool, 0.5),
    crown: scaled(cool, 0.63),
    pier: 0.8,
    warmth: 0.6,
    tier: 10,
    roof: flatRoof,
  },
  violet: {
    ...stone,
    wall: [0.62, 0.6, 0.64],
    wash: scaled([0.72, 0.48, 1], 0.5),
    crown: scaled([0.75, 0.42, 1], 0.63),
    pier: 0.5,
    tier: 9,
    roof: flatRoof,
  },
  pier: {
    ...stone,
    wall: [0.68, 0.66, 0.61],
    wash: scaled(soft, 0.56),
    crown: scaled(soft, 0.69),
    pier: 1,
    bay: 3,
    wide: 0.36,
    tall: 0.82,
    tier: 11,
    roof: flatRoof,
  },
  slab: {
    ...stone,
    wall: [0.1, 0.1, 0.11],
    wash: scaled(soft, 0.15),
    lit: 0.3,
    crown: none,
    pier: 0.6,
    warmth: 0.7,
    bay: 3.2,
    wide: 0.36,
    tall: 0.36,
    level: 1.25,
    cornice: 0,
    tier: 0,
    roof: flatRoof,
  },
  charcoal: {
    ...stone,
    wall: [0.08, 0.08, 0.09],
    wash: scaled(cool, 0.12),
    lit: 0.16,
    crown: scaled(cool, 0.21),
    pier: 0.3,
    warmth: 0.5,
    bay: 3,
    wide: 0.5,
    tall: 0.45,
    level: 1.25,
    cornice: 0,
    tier: 0,
    roof: flatRoof,
  },
  glass: curtain,
  azure: {
    ...curtain,
    lit: 0.105,
    crown: scaled([0.2, 0.45, 1], 0.9),
    accent: scaled([0.12, 0.32, 1], 0.9),
    drift: 1,
  },
  bronze: {
    ...curtain,
    wall: [0.09, 0.05, 0.025],
    lit: 0.08,
    crown: scaled([1, 0.95, 0.86], 1.5),
    accent: scaled([1, 0.9, 0.76], 0.3),
    warmth: 0.8,
    storey: 3.4,
  },
  gold: {
    ...curtain,
    wall: [0.12, 0.08, 0.02],
    lit: 0.105,
    crown: scaled([1, 0.86, 0.5], 1.2),
    accent: scaled([1, 0.8, 0.4], 0.3),
    warmth: 0.9,
  },
  crimson: {
    ...curtain,
    wall: [0.1, 0.015, 0.02],
    lit: 0.105,
    crown: scaled([1, 0.15, 0.1], 1.2),
    accent: scaled([1, 0.1, 0.1], 0.8),
    warmth: 0.9,
  },
  emerald: {
    ...curtain,
    wall: [0.01, 0.07, 0.04],
    lit: 0.1,
    crown: scaled([0.3, 1, 0.55], 1),
    accent: scaled([0.2, 1, 0.5], 0.6),
  },
  casino: {
    ...stone,
    wall: [0.46, 0.41, 0.33],
    wash: scaled(warm, 0.5),
    lit: 0.1,
    crown: scaled(warm, 0.68),
    pier: 0.8,
    accent: scaled([1, 0.75, 0.35], 0.9),
    bay: 6.5,
    storey: 5.5,
    wide: 0.5,
    tall: 0.6,
    shop: 0.85,
    level: 1.25,
    cornice: 1,
    tier: 0,
    roof: tileRoof,
  },
  arcade: {
    ...stone,
    wall: [0.5, 0.45, 0.37],
    wash: scaled(warm, 0.5),
    lit: 0.08,
    crown: scaled(warm, 0.68),
    pier: 1,
    bay: 5,
    storey: 6.5,
    wide: 0.52,
    tall: 0.66,
    arch: 1,
    shop: 0.7,
    level: 1.25,
    cornice: 1.1,
    tier: 0,
  },
  mall: {
    ...stone,
    wall: [0.55, 0.56, 0.58],
    wash: scaled(cool, 0.43),
    lit: 0.08,
    crown: scaled(cool, 0.38),
    pier: 0.3,
    accent: scaled([1, 0.2, 0.6], 1.1),
    warmth: 0.4,
    bay: 8,
    storey: 6,
    wide: 0.8,
    tall: 0.45,
    shop: 1,
    level: 1.25,
    cornice: 0.5,
    tier: 0,
    roof: flatRoof,
  },
  deck: {
    ...stone,
    wall: [0.42, 0.42, 0.4],
    wash: scaled(soft, 0.19),
    lit: 1,
    crown: none,
    pier: 0.3,
    warmth: 0.35,
    bay: 8.5,
    storey: 3.1,
    wide: 0.92,
    tall: 0.44,
    level: 0.12,
    cornice: 0,
    tier: 0,
    roof: flatRoof,
  },
  shop: {
    ...stone,
    wall: [0.4, 0.36, 0.3],
    wash: scaled(warm, 0.37),
    lit: 0.08,
    crown: scaled(warm, 0.3),
    pier: 0.5,
    bay: 4.5,
    storey: 4,
    wide: 0.6,
    tall: 0.55,
    shop: 0.8,
    level: 0.7,
    cornice: 0.35,
    tier: 0,
    roof: flatRoof,
  },
  stucco: {
    ...stone,
    wall: [0.5, 0.44, 0.36],
    wash: scaled(warm, 0.31),
    lit: 0.1,
    crown: scaled(warm, 0.3),
    pier: 0.4,
    storey: 3.2,
    cornice: 0.35,
    tier: 0,
    roof: tileRoof,
  },
  depot: {
    ...stone,
    wall: [0.22, 0.22, 0.23],
    wash: scaled(cool, 0.15),
    lit: 0.03,
    crown: none,
    pier: 0,
    bay: 6,
    storey: 5,
    wide: 0.3,
    tall: 0.25,
    cornice: 0,
    tier: 0,
    roof: flatRoof,
  },
};

const classical = [
  "palazzo",
  "lagoon",
  "lake",
  "chateau",
  "carnival",
  "island",
  "studio",
  "forum",
  "versailles",
  "canal",
  "cream",
  "ivory",
  "sand",
  "terracotta",
  "rose",
  "white",
  "violet",
  "pier",
  "stucco",
];
const plinthSuffix = ":plinth";

for (const name of classical) {
  const style = styles[name];
  if (style)
    styles[name + plinthSuffix] = {
      ...style,
      wall: scaled(style.wall, plinthTone),
      lit: 0.1,
      bay: style.bay * 2,
      storey: style.storey * plinthStoreys,
      wide: 0.56,
      tall: 0.7,
      arch: 1,
      shop: 0.8,
      level: 1.25,
      tier: 0,
    };
}

const styleNames = Object.keys(styles);
const styleColumns = 7;
const corniceDrop = 1.1;
const parapet = 0.9;
const ledgeReach = 0.45;
const ledgeDepth = 0.5;
const parapetLight = 0.12;
const parapetFace = 0.2;
const penthouseLight = 0.12;
const crownStoreys = 2.5;
const penthouseShare = 0.5;
const penthouseLow = 3.5;
const penthouseHigh = 8;
const penthouseArea = 500;
const fill = 0.022;
const washStoreys = 2.6;
const crownFade = 1.7;
const floodReach = 9;
const floodFade = 34;
const floodHigh = 0.32;
const glassRough = 0.075;
const wallRough = 0.88;
const untiered = 4096;
const weathering = 0.22;
const coursing = 0.1;
const floodShare = 0.36;
const sunShare = 0.86;
const lampRise = 1.5;
const pavementBounce = 0.26;
const mansardLimit = 34;
const awningLimit = 12;
const awningGap = 0.2;
const shopSill = 0.16;
const spireArea = 450;
const roofCourses = 2.6;
const roofGlow = 0.12;
const recessStone = 0.42;
const recessGlass = 0.1;
const roomDepth = 1.1;
const transomAt = 0.7;
const frameWidth = 0.045;
const frameShade = 0.35;
const frameTone: Rgb = [0.05, 0.045, 0.04];
const revealSide = 0.62;
const revealSill = 0.25;
const revealSoffit = 1.45;
const blockHeight = 0.62;
const blockLength = 1.3;
const jointWidth = 0.012;
const jointShade = 0.2;
const shopModule = 2.2;
const shopSpots = 2.4;
const rackRun = 1.6;
const farWindows = 0.27;
const quietShare = 0.17;
const roomsLet = 0.62;
const clothSeen = 0.55;
const clothTinted = 0.2;
const fittingSwing = 0.62;
const fittingLeast = 0.56;
const deadFittings = 0.05;
const panelStone = 0.13;
const panelGlass = 0.4;
const blockTone = 0.14;
const stainDepth = 0.46;
const paneTilt = 0.04;
const beamKnee = 0.5;
const tubeRun = 2.6;
const trimPiece = 2.4;
const glassSheen: Rgb = [0.009, 0.017, 0.034];
const glassWarm: Rgb = [0.026, 0.02, 0.017];
const coneSpread = 0.5;
const coneNeck = 0.07;
const coneGain = 0.3;
const coneBright = 3.3;
const coneFloor = 0.12;
const nookFrom = 0.4;
const nookTo = 1.1;
const nookShade = 0.38;
const slate: Rgb = [0.045, 0.06, 0.075];
const tiles: Rgb = [0.2, 0.085, 0.05];
const copper: Rgb = [0.07, 0.16, 0.13];

function ashlar(
  u: THREE.Node<"float">,
  h: THREE.Node<"float">,
  seed: THREE.Node<"float">,
): { joint: THREE.Node<"float">; tone: THREE.Node<"float"> } {
  const course = h.div(blockHeight);
  const row = floor(course);
  const shift = fract(row.mul(0.5)).mul(blockLength).add(seed.mul(7.1));
  const bed = float(0.5).sub(fract(course).sub(0.5).abs()).mul(blockHeight);
  const stretch = u.add(shift).div(blockLength);
  const head = float(0.5).sub(fract(stretch).sub(0.5).abs()).mul(blockLength);
  const wide = fwidth(h).add(jointWidth);
  const joint = float(1).sub(smoothstep(wide.mul(0.5), wide, min(bed, head)));
  const fade = float(1).sub(smoothstep(0.02, 0.12, fwidth(h)));
  const block = rolls(vec2(floor(stretch), row).add(seed.mul(13.7))).x;
  return { joint: joint.mul(fade), tone: block.sub(0.5).mul(fade) };
}

function shopWares(
  along: THREE.Node<"float">,
  up: THREE.Node<"float">,
  key: THREE.Node<"vec2">,
  soft: THREE.Node<"float">,
): THREE.Node<"vec3"> {
  const near = smoothstep(0.16, 0.05, soft);
  const run = along.add(key.x.mul(3.7));
  const rack = rolls(vec2(floor(run.div(rackRun)), key.y)).toVar();
  const slot = vec2(run.div(0.23), up.div(0.38));
  const item = rolls(floor(slot).add(vec2(key.y, 4.7))).toVar();
  const standing = step(0.12, fract(slot.x))
    .mul(step(fract(slot.y), item.y.mul(0.5).add(0.34)))
    .mul(step(0.18, item.x));
  const shelved = step(0.4, rack.x)
    .mul(step(0.07, fract(run.div(rackRun))))
    .mul(step(up, rack.y.mul(0.5).add(1.55)));
  const stock = mix(float(0.42), standing.mul(item.z).mul(1.15).add(0.1), near);
  const hue = mix(
    vec3(1),
    mix(vec3(1.3, 0.72, 0.5), vec3(0.62, 0.86, 1.15), item.w),
    near.mul(0.6),
  );
  const people = company(run.add(1.9), up, key.y, soft).mul(near).mul(0.78);
  return mix(vec3(rack.z.mul(0.3).add(0.44)), hue.mul(stock), shelved).mul(
    people.oneMinus(),
  );
}

function trimwork(
  along: THREE.Node<"float">,
  drop: THREE.Node<"float">,
  light: THREE.Node<"float">,
  seed: THREE.Node<"float">,
  soft: THREE.Node<"float">,
): THREE.Node<"vec4"> {
  const piece = along.div(trimPiece);
  const own = rolls(vec2(floor(piece), seed.mul(83.1))).toVar();
  const near = smoothstep(0.35, 0.08, soft).mul(step(-0.5, drop));
  const joint = smoothstep(
    soft.add(0.016),
    soft.mul(0.4),
    fract(piece).sub(0.5).abs().sub(0.5).abs().mul(trimPiece),
  );
  const runs = weatherAt(
    vec2(along.mul(0.117).add(seed.mul(5.1)), drop.mul(0.09)),
  );
  const tone = own.x
    .sub(0.5)
    .mul(0.16)
    .add(1)
    .mul(joint.mul(0.45).oneMinus())
    .mul(smoothstep(0.45, 0.8, runs.g).mul(0.32).oneMinus())
    .mul(runs.r.sub(0.5).mul(0.22).add(1));
  const strip = smoothstep(0.4, 1, light);
  const power = own.y
    .mul(0.42)
    .add(0.72)
    .mul(mix(float(1), step(0.035, own.z), strip))
    .mul(sin(along.mul(5.2)).mul(0.12).add(1));
  return vec4(mix(float(1), tone, near), mix(float(1), power, near), 0, 0);
}

function roofDeck(
  x: THREE.Node<"float">,
  z: THREE.Node<"float">,
  seed: THREE.Node<"float">,
  soft: THREE.Node<"float">,
): THREE.Node<"vec4"> {
  const at = vec2(x, z);
  const decking = weatherAt(at.mul(0.017).add(seed));
  const seam = fract(at.div(vec2(3.1, 12.4)).add(seed));
  const lapped = smoothstep(0.03, 0.01, seam.x)
    .max(smoothstep(0.008, 0.003, seam.y))
    .mul(smoothstep(1.6, 0.5, soft))
    .mul(0.22);
  const deck = mix(
    vec3(0.3, 0.285, 0.255),
    vec3(0.13, 0.128, 0.125),
    step(0.55, seed),
  )
    .mul(decking.a.mul(0.7).add(0.5))
    .mul(smoothstep(0.6, 0.85, decking.b).mul(0.2).oneMinus())
    .mul(lapped.oneMinus());
  return vec4(deck, weatherAt(at.mul(0.0061).add(seed)).r.mul(0.2).add(0.03));
}

function roofCourse(
  x: THREE.Node<"float">,
  y: THREE.Node<"float">,
  z: THREE.Node<"float">,
  look: THREE.Node<"float">,
): THREE.Node<"vec4"> {
  const covering = mix(
    mix(vec3(...slate), vec3(...tiles), step(0.5, look)),
    vec3(...copper),
    step(1.5, look),
  );
  const course = smoothstep(0.14, 0, fract(y.mul(roofCourses)))
    .mul(0.3)
    .oneMinus();
  const aged = weatherAt(vec2(x.add(z).mul(0.09), y.mul(0.05)))
    .g.mul(0.7)
    .add(0.62);
  return vec4(covering.mul(course).mul(aged), 1);
}

function hashNode(p: THREE.Node<"vec2">): THREE.Node<"float"> {
  return fract(sin(p.dot(vec2(127.1, 311.7))).mul(43758.5453));
}

function addPenthouse(mesh: Mesh, shell: Shell, top: number): void {
  const middle = centroid(shell.ring);
  if (!inside(shell.ring, middle)) return;
  if (Math.abs(signedArea(shell.ring)) < penthouseArea) return;
  const ring = shell.ring.map((p) =>
    p.clone().sub(middle).multiplyScalar(penthouseShare).add(middle),
  );
  const rise =
    penthouseLow + (penthouseHigh - penthouseLow) * hash(shell.seed * 7.7);
  const box = { ...shell, ring };
  addWalls(mesh, box, top, top + rise, penthouseLight);
  addCap(mesh, box, ring, top + rise);
}

function crownBase(total: number, storey: number): number {
  return Math.max(
    0,
    Math.floor((total - crownStoreys * storey) / storey) * storey,
  );
}

function addTiers(
  mesh: Mesh,
  shell: Shell,
  style: FacadeStyle,
  base: number,
): void {
  const span = style.tier * style.storey;
  const crown = crownBase(shell.total, style.storey);
  if (span > 0)
    for (let h = span; h < crown - style.storey; h += span)
      addLedge(mesh, shell, base + h, ledgeReach, ledgeDepth);
  if (crown > style.storey)
    addLedge(mesh, shell, base + crown, ledgeReach, ledgeDepth);
}

export function gridOf(building: Building): {
  bay: number;
  flat: boolean;
  glazed: boolean;
  wall: Rgb;
} {
  const style = styles[building.style] ?? stone;
  const plinth =
    `${building.style}${plinthSuffix}` in styles &&
    building.height >= style.storey * (plinthStoreys + 2);
  return {
    bay: plinth ? style.bay * 2 : style.bay,
    flat: style.roof === flatRoof,
    glazed: style.glass > 0.5,
    wall: style.wall,
  };
}

function plinthOf(
  shell: Shell,
  style: FacadeStyle,
  building: Building,
): Shell | null {
  const name = building.style + plinthSuffix;
  const row = styleNames.indexOf(name);
  if (row < 0 || building.height < style.storey * (plinthStoreys + 2))
    return null;
  return { ...shell, row, bay: style.bay * 2 };
}

function pierTop(shell: Shell, style: FacadeStyle, building: Building): number {
  const crown = crownBase(shell.total, style.storey);
  const tiered = building.kind === "tower" && style.cornice > 0;
  return (
    building.base +
    (tiered && crown > style.storey ? crown - ledgeDepth : building.height)
  );
}

function addBody(
  mesh: Mesh,
  shell: Shell,
  style: FacadeStyle,
  building: Building,
): void {
  const base = building.base;
  const plinth = plinthOf(shell, style, building);
  if (plinth) {
    const rise = style.storey * plinthStoreys;
    addWalls(mesh, plinth, base, base + rise, null);
    addWalls(mesh, shell, base + rise, base + building.height, null, rise);
    addLedge(
      mesh,
      shell,
      base + rise + plinthBand / 2,
      plinthLedge,
      plinthBand,
    );
    addPiers(
      mesh,
      plinth,
      base,
      base + rise - plinthBand / 2,
      0,
      pierWidth * 1.4,
      pierDepth,
    );
    addPiers(
      mesh,
      shell,
      base + rise + plinthBand / 2,
      pierTop(shell, style, building),
      rise + plinthBand / 2,
      pierWidth,
      pierDepth,
    );
  } else addWalls(mesh, shell, base, base + building.height, null);
  if (building.kind === "tower" && style.cornice > 0)
    addTiers(mesh, shell, style, base);
  if (building.balcony) addBalconies(mesh, shell, base, style.storey);
  if (style.shop > 0 && building.height < awningLimit)
    addAwning(
      mesh,
      shell,
      base + (shopSill + style.tall) * style.storey + awningGap,
    );
}

function addCornice(
  mesh: Mesh,
  shell: Shell,
  top: number,
  reach: number,
): void {
  const setBack = reach * 0.22;
  const upstand = grown(shell.ring, shell.outward, setBack);
  addLedge(mesh, shell, top - corniceDrop + 0.2, reach * 0.34, 0.2);
  addLedge(mesh, shell, top - 0.26, reach * 0.62, 0.26);
  addLedge(mesh, shell, top + 0.14, reach, 0.4);
  addWalls(
    mesh,
    { ...shell, ring: upstand },
    top + 0.14,
    top + parapet - 0.1,
    parapetFace,
  );
  addLedge(mesh, shell, top + parapet, setBack + 0.08, 0.1);
}

function addFlatRoof(
  mesh: Mesh,
  shell: Shell,
  style: FacadeStyle,
  kind: Kind,
  top: number,
): void {
  addCap(mesh, shell, shell.ring, top);
  if (kind === "low") return;
  if (style.cornice > 0) {
    addCornice(mesh, shell, top, style.cornice);
    addWalls(
      mesh,
      { ...shell, outward: -shell.outward },
      top,
      top + parapet,
      parapetLight,
    );
  }
  if (kind === "tower" && style.roof === flatRoof && style.glass === 1)
    addPenthouse(mesh, shell, top);
  addClutter(mesh, shell, top);
}

function addBuilding(
  mesh: Mesh,
  building: Building,
  seed: number,
  ground: Ground,
): void {
  const ring = ringOf(building.ring);
  if (ring.length < 3) return;
  const name = building.style in styles ? building.style : "cream";
  const style = styles[name] ?? stone;
  const shell: Shell = {
    ring,
    outward: signedArea(ring) > 0 ? -1 : 1,
    seed,
    row: styleNames.indexOf(name),
    total: building.height,
    bay: style.bay,
  };
  const top = building.base + building.height;
  const foot = ring.reduce(
    (y, p) => Math.min(y, pavementHeight(ground, p.x, p.y, y)),
    building.base,
  );
  addWalls(mesh, shell, foot - 0.42, building.base, 0.012);
  addBody(mesh, shell, style, building);
  if (!addSlopedRoof(mesh, shell, style, building.kind === "tower", top))
    addFlatRoof(mesh, shell, style, building.kind, top);
}

function addSlopedRoof(
  mesh: Mesh,
  shell: Shell,
  style: FacadeStyle,
  tower: boolean,
  top: number,
): boolean {
  if (style.roof === flatRoof) return false;
  if (!tower)
    return (
      shell.total <= mansardLimit &&
      addMansard(mesh, shell, top, style.roof - 1)
    );
  return (
    Math.abs(signedArea(shell.ring)) < spireArea &&
    addSpire(mesh, shell, top, copperTone)
  );
}

function styleTable(): THREE.DataTexture {
  const data = new Uint16Array(styleNames.length * styleColumns * 4);
  const half = (value: number) => THREE.DataUtils.toHalfFloat(value);
  styleNames.forEach((name, row) => {
    const s = styles[name] ?? stone;
    const cells = [
      [...s.wall, s.glass],
      [...s.wash, s.lit],
      [...s.crown, s.pier],
      [...s.accent, s.warmth],
      [s.bay, s.storey, s.wide, s.tall],
      [s.arch, s.shop, s.drift, s.level],
      [s.tier > 0 ? s.tier * s.storey : untiered, 0, 0, 0],
    ];
    cells.forEach((cell, column) => {
      cell.forEach((value, k) => {
        data[(row * styleColumns + column) * 4 + k] = half(value);
      });
    });
  });
  const table = new THREE.DataTexture(
    data,
    styleColumns,
    styleNames.length,
    THREE.RGBAFormat,
    THREE.HalfFloatType,
  );
  table.minFilter = THREE.NearestFilter;
  table.magFilter = THREE.NearestFilter;
  table.generateMipmaps = false;
  table.needsUpdate = true;
  return table;
}

function facadeMaterial(
  glow: THREE.Node<"float">,
): THREE.MeshStandardNodeMaterial {
  const material = new THREE.MeshStandardNodeMaterial({
    side: THREE.DoubleSide,
  });
  const table = styleTable();
  const u = uv().x;
  const h = uv().y;
  const seed = uv(1).x;
  const part = uv(1).y;
  const total = uv(2).x;
  const row = uv(2).y.add(0.5).div(styleNames.length);
  const read = (column: number) =>
    texture(table, vec2((column + 0.5) / styleColumns, row));
  const surface = read(0);
  const washed = read(1);
  const crowned = read(2);
  const accented = read(3);
  const grid = read(4);
  const extra = read(5);
  const tier = read(6).r;
  const wall = surface.rgb;
  const glass = surface.a;
  const wash = washed.rgb;
  const lit = washed.a;
  const crown = crowned.rgb;
  const pier = crowned.a;
  const accent = accented.rgb;
  const warmth = accented.a;
  const bay = grid.r;
  const storey = grid.g;
  const wide = grid.b;
  const tall = grid.a;
  const arch = extra.r;
  const shop = extra.g;
  const drift = extra.b;
  const level = extra.a;
  const isWall = step(part, wallPart + 0.5);
  const isRoof = step(wallPart + 0.5, part).mul(step(part, roofPart + 0.5));
  const isTrim = step(roofPart + 0.5, part).mul(step(part, trimPart + 0.5));
  const isSlope = step(trimPart + 0.5, part);
  const coord = vec2(u.div(bay), h.div(storey));
  const cell = floor(coord);
  const within = fract(coord);
  const spread = max(fwidth(coord.x), fwidth(coord.y));
  const edge = spread.mul(0.56).add(0.012);
  const side = float(1).sub(wide).mul(0.5);
  const sill = float(shopSill);
  const head = sill.add(tall);
  const radius = wide.mul(bay).mul(0.5);
  const spring = head.mul(storey).sub(radius);
  const between = (w: THREE.Node<"vec2">) =>
    smoothstep(side.sub(edge), side.add(edge), w.x).mul(
      smoothstep(side.sub(edge), side.add(edge), float(1).sub(w.x)),
    );
  const opening = (w: THREE.Node<"vec2">) => {
    const above = smoothstep(sill.sub(edge), sill.add(edge), w.y);
    const square = between(w)
      .mul(above)
      .mul(smoothstep(head.add(edge), head.sub(edge), w.y));
    const round = smoothstep(
      radius.add(edge.mul(bay)),
      radius.sub(edge.mul(bay)),
      length(vec2(w.x.sub(0.5).mul(bay), max(w.y.mul(storey).sub(spring), 0))),
    ).mul(above);
    return mix(square, round, arch);
  };
  const across = between(within);
  const far = smoothstep(0.35, 0.9, spread);
  const near = float(1).sub(far);
  const cellSize = vec2(bay, storey);
  const relieved = depthBehind(u, h);
  const slide = relieved.slide.toVar();
  const inner = within
    .add(
      slide
        .mul(mix(float(recessStone), float(recessGlass), glass))
        .div(cellSize),
    )
    .toVar();
  const room = within.add(slide.mul(roomDepth).div(cellSize));
  const open = opening(within);
  const seen = opening(inner);
  const rim = min(
    min(inner.x.sub(side), float(1).sub(side).sub(inner.x)).mul(bay),
    min(inner.y.sub(sill), head.sub(inner.y)).mul(storey),
  );
  const bars = min(
    inner.x.sub(0.5).abs().mul(bay),
    inner.y
      .sub(sill.add(tall.mul(transomAt)))
      .abs()
      .mul(storey),
  );
  const line = spread.mul(bay).mul(0.18).add(frameWidth);
  const frame = float(1)
    .sub(smoothstep(line, line.mul(1.5), min(rim, bars.add(frameWidth * 0.5))))
    .mul(seen)
    .mul(open)
    .mul(near);
  const recess = open.mul(float(1).sub(seen)).mul(near);
  const revealLight = mix(
    mix(float(revealSide), float(revealSill), step(inner.y, sill)),
    float(revealSoffit),
    step(head, inner.y),
  );
  const depthShade = mix(float(1), revealLight, recess.mul(isWall)).mul(
    mix(float(1), float(frameShade), frame.mul(isWall)),
  );
  const pane = mix(
    open.mul(seen).mul(float(1).sub(frame)),
    wide.mul(tall),
    far,
  ).mul(isWall);
  const key = cell.add(vec2(seed.mul(173.3), seed.mul(41.7)));
  const strength = hashNode(key.add(vec2(7.3, 13.1)));
  const street = step(cell.y, 0.5).mul(shop);
  const busy = step(hashNode(vec2(cell.y.mul(1.7), seed.mul(57.3))), 0.12)
    .mul(glass)
    .mul(2.5)
    .add(1);
  const share = lit
    .mul(mix(float(roomsLet), float(1), glass))
    .mul(busy)
    .mul(quietFloor(cell.y, seed, quietShare))
    .add(street)
    .min(1);
  const tone = mix(
    vec3(0.72, 0.84, 1),
    vec3(1, 0.7, 0.4),
    clamp(warmth.add(strength.sub(0.5).mul(0.6)), 0, 1),
  );
  const ceiling = smoothstep(sill, head, room.y).mul(0.5).add(0.5);
  const within01 = (at: THREE.Node<"vec2">) =>
    vec2(at.x.sub(side).div(wide), at.y.sub(sill).div(tall));
  const tenant = lodger({
    key,
    cloth: within01(inner),
    room: within01(room),
    share,
    warmth,
  });
  const aisle = fract(room.x.mul(bay).div(shopModule));
  const downlights = smoothstep(0.1, 0.02, aisle.sub(0.5).abs()).mul(
    smoothstep(0.05, 0.0, room.y.sub(head.sub(0.06)).abs()),
  );
  const counter = room.x.mul(bay).toVar();
  const wares = onlyWhere(
    street.mul(pane).mul(far.oneMinus()),
    [
      counter,
      room.y.sub(sill).mul(storey),
      cell.x,
      seed.mul(61.3),
      fwidth(counter),
    ],
    (along, up, x, y, soft) => vec4(shopWares(along, up, vec2(x, y), soft), 0),
  ).rgb;
  const headroom = head.sub(room.y).mul(storey).max(0);
  const shopLight = wares.mul(exp(headroom.mul(-0.5)).mul(0.62).add(0.2));
  const shopfront = mix(tone, vec3(1, 0.62, 0.3), 0.6)
    .mul(strength.mul(0.6).add(0.4))
    .mul(shopLight.add(downlights.mul(shopSpots)))
    .toVar();
  const lamps = mix(
    mix(tenant.light, shopfront, street),
    tone.mul(share).mul(farWindows),
    far,
  )
    .mul(level)
    .mul(pane);
  const cloth = tenant.covered.mul(float(1).sub(street)).mul(near);
  const dressed = mix(
    vec3(0.012, 0.014, 0.018),
    tenant.fabric.mul(mix(float(clothSeen), float(clothTinted), glass)),
    cloth,
  );
  const soil = weatherAt(
    vec2(u.mul(0.021).add(seed.mul(7.3)), h.mul(0.015).add(seed.mul(3.1))),
  ).toVar();
  const own = rolls(key.add(vec2(3.9, 27.1))).toVar();
  const cast = mix(float(0.8), own.x.mul(own.x).mul(2.1).add(0.18), near);
  const sheen = mix(vec3(...glassSheen), vec3(...glassWarm), own.y.mul(0.7))
    .mul(within.y.mul(0.9).add(0.35))
    .mul(tenant.tilt.x.mul(1.3).add(0.85))
    .mul(cast)
    .mul(soil.r.mul(1.7).add(0.15))
    .mul(cloth.mul(0.55).oneMinus())
    .add(
      tenant.fabric
        .mul(cloth)
        .mul(tenant.on.oneMinus())
        .mul(own.z.mul(own.z).mul(0.11).add(0.012)),
    )
    .mul(pane);
  const top = total.sub(h);
  const reach = storey.mul(washStoreys);
  const lift = exp(h.mod(tier).div(reach).negate());
  const crest = floor(total.sub(storey.mul(crownStoreys)).div(storey))
    .mul(storey)
    .max(0);
  const crownRamp = mix(float(4.4), float(1.3), smoothstep(36, 65, total));
  const fall = smoothstep(
    crest.sub(crownRamp.mul(0.5)),
    crest.add(crownRamp.mul(0.7)),
    h,
  ).mul(exp(h.sub(crest).max(0).div(storey.mul(crownFade)).negate()));
  const fromPier = fract(coord.x.add(0.5)).sub(0.5).abs();
  const fitting = rolls(
    vec2(floor(coord.x.add(0.5)), floor(h.div(tier))).add(
      vec2(seed.mul(31.7), seed.mul(11.3)),
    ),
  ).toVar();
  const nearFitting = smoothstep(0.5, 0.22, fromPier).mul(near);
  const burning = mix(
    float(1),
    fitting.x
      .mul(fittingSwing)
      .add(fittingLeast)
      .mul(step(deadFittings, fitting.y)),
    nearFitting,
  );
  const beamTint = mix(
    vec3(1),
    mix(vec3(1.08, 1, 0.84), vec3(0.93, 1, 1.13), fitting.z),
    nearFitting,
  );
  const coneWide = h
    .mod(tier)
    .div(reach)
    .mul(coneSpread)
    .add(coneNeck)
    .mul(fitting.w.mul(0.5).add(0.78));
  const cone = exp(fromPier.div(coneWide).pow(2).negate()).mul(
    float(coneGain).div(coneWide.add(coneGain)),
  );
  const scallop = mix(
    float(1),
    cone.mul(coneBright).add(coneFloor),
    pier.mul(float(1).sub(far)),
  );
  const nook = mix(
    float(1),
    smoothstep(nookFrom, nookTo, fromPier.mul(bay)).mul(nookShade).oneMinus(),
    pier.mul(float(1).sub(far)),
  );
  const relief = mix(
    float(1),
    mix(float(1.1), float(0.82), across),
    pier.mul(float(1).sub(far)),
  );
  const above = h.mod(tier);
  const kindled = mix(
    float(1),
    smoothstep(
      0,
      lampRise,
      above.add(0.12).sub(fromPier.mul(bay).pow(2).mul(0.55)),
    )
      .mul(0.86)
      .add(0.14),
    pier.mul(float(1).sub(far)),
  );
  const light = wash
    .mul(lift)
    .mul(kindled)
    .add(crown.mul(fall))
    .mul(scallop)
    .mul(mix(float(1), burning, pier))
    .mul(mix(vec3(1), beamTint, pier))
    .mul(relief)
    .add(fill)
    .mul(nook)
    .mul(depthShade);
  const solid = float(1).sub(pane);
  const storeyLine = smoothstep(0.1, 0.03, within.y).mul(float(1).sub(far));
  const chosen = step(hashNode(vec2(cell.y, seed.mul(91.7))), 0.3);
  const run = hashNode(vec2(cell.y.mul(3.3), seed));
  const dash = step(
    0.5,
    fract(
      u
        .mul(0.035)
        .add(run.mul(9))
        .sub(time.mul(drift).mul(run.sub(0.4)).mul(0.12)),
    ),
  );
  const lines = storeyLine
    .mul(mix(float(1), chosen.mul(dash).mul(2.2), step(0.5, drift)))
    .mul(glass);
  const roofline = smoothstep(1.4, 0.2, top);
  const tower = smoothstep(36, 65, total);
  const pinnacle = exp(top.abs().mul(-0.34));
  const courseLight = exp(h.mod(tier).mul(-1.3)).mul(near);
  const pilaster = smoothstep(0.11, 0.02, fromPier)
    .mul(smoothstep(0.38, 0.5, fract(coord.x.mul(0.125)).sub(0.5).abs()))
    .mul(near)
    .mul(pier);
  const tracery = courseLight
    .mul(0.32)
    .add(pilaster.mul(0.66))
    .add(pinnacle.mul(1.7));
  const tube = rolls(
    vec2(floor(u.div(tubeRun)), seed.mul(57.9)).add(floor(h.div(9))),
  );
  const lamped = mix(
    float(0.8),
    tube.x.mul(0.45).add(0.6).mul(step(0.03, tube.y)),
    near,
  );
  const neon = accent
    .mul(lines.mul(0.68).add(roofline.mul(2.6)))
    .add(crown.mul(tracery).mul(tower))
    .mul(lamped)
    .mul(isWall);
  const wobble = tenant.tilt.mul(near).toVar();
  const stripe = u
    .mul(0.34)
    .add(slide.x.mul(3.7))
    .add(seed.mul(27))
    .add(wobble.x.mul(3.4))
    .add(wobble.y.mul(2.1));
  const horizon = h.div(total.max(1));
  const glint = sin(stripe.add(h.mul(0.008)))
    .mul(0.5)
    .add(0.5)
    .pow(6)
    .mul(sin(stripe.mul(0.177)).mul(0.5).add(0.5))
    .mul(0.65)
    .add(0.14)
    .mul(glass)
    .mul(near)
    .mul(smoothstep(0.88, 0.16, horizon));
  const skyline = mix(accent, vec3(0.32, 0.45, 0.86), 0.42)
    .mul(glint)
    .mul(pane.mul(0.36).add(0.05));
  const reflection = onlyWhere(
    glass,
    [
      u.mul(0.0061).add(seed.mul(5)).add(wobble.x.mul(0.05)),
      h.mul(0.0024).add(wobble.y.mul(0.05)),
    ],
    (x, y) => weatherAt(vec2(x, y)),
  )
    .a.sub(0.5)
    .mul(1.5)
    .add(0.36)
    .max(0)
    .pow(3)
    .mul(glass)
    .mul(pane);
  const reflected = mix(
    vec3(0.065, 0.13, 0.3),
    vec3(0.32, 0.085, 0.042),
    seed,
  ).mul(reflection);

  const streetLevel = smoothstep(19, 2, h).mul(near);
  const rimlight = smoothstep(0.25, 1.63, slide.x.abs());
  const beacon = u
    .add(slide.x.mul(4.8))
    .add(seed.mul(32))
    .add(wobble.x.mul(2.6));
  const cityLights = weatherAt(
    vec2(beacon.mul(0.043), h.add(slide.y.mul(4.8)).mul(0.031)).add(
      wobble.y.mul(0.17),
    ),
  );
  const echoes = smoothstep(0.56, 0.78, cityLights.r)
    .mul(cityLights.a.mul(1.3).add(0.12))
    .mul(own.w.mul(1.3).add(0.2));
  const signReflection = mix(
    vec3(0.088, 0.18, 0.37),
    vec3(0.48, 0.11, 0.042),
    seed,
  )
    .mul(echoes.add(rimlight.mul(0.16)))
    .mul(streetLevel)
    .mul(pane)
    .mul(ceiling);
  const apron = smoothstep(0, 1.7, h).mul(0.54).add(0.46);
  const splash = smoothstep(0.68, 1, fract(coord.x.mul(0.33).add(seed)))
    .mul(streetLevel)
    .mul(0.19);
  const stoneLight = mix(float(1), apron.sub(splash), isWall);
  const matte = float(1).sub(glass);
  const fine = weatherAt(vec2(u.mul(0.29).add(seed), h.mul(0.31))).b;
  const streaks = weatherAt(
    vec2(u.mul(0.105).add(seed.mul(3.7)), h.mul(0.021).add(seed)),
  ).g;
  const grain = soil.r
    .sub(0.5)
    .mul(1.5)
    .add(fine.sub(0.5).mul(0.35).mul(near))
    .mul(matte.mul(0.75).add(0.25))
    .mul(weathering)
    .add(1);
  const panel = rolls(vec2(floor(coord.x.add(0.5)), cell.y).add(seed.mul(17.9)))
    .x.sub(0.5)
    .mul(mix(float(panelStone), float(panelGlass), glass))
    .mul(near)
    .add(1);
  const belowSill = fract(coord.y.sub(sill)).oneMinus().mul(storey);
  const jamb = min(
    within.x.sub(side).abs(),
    within.x.sub(float(1).sub(side)).abs(),
  ).mul(bay);
  const sillRun = exp(belowSill.mul(-1.7))
    .mul(smoothstep(0.13, 0.02, jamb))
    .mul(tenant.tilt.y.add(0.5))
    .mul(0.75);
  const belowShelf = min(tier.sub(h.mod(tier)), top);
  const shelfRun = exp(belowShelf.mul(-0.55)).mul(
    smoothstep(0.42, 0.74, streaks),
  );
  const footSoil = exp(h.mul(-0.85)).mul(soil.a.mul(0.9).add(0.25));
  const stain = sillRun
    .add(shelfRun.mul(0.6))
    .add(footSoil.mul(0.7))
    .add(smoothstep(0.55, 0.9, streaks).mul(0.12))
    .mul(near)
    .mul(matte.mul(0.75).add(0.25))
    .clamp(0, 1)
    .mul(stainDepth)
    .oneMinus();
  const course = smoothstep(0.05, 0.02, within.y)
    .sub(smoothstep(0.05, 0.02, within.y.sub(0.045).abs()).mul(0.6))
    .mul(float(1).sub(far))
    .mul(float(1).sub(glass))
    .mul(coursing)
    .add(1);
  const masonry = ashlar(u, h, seed);
  const blocks = masonry.joint.mul(near).mul(matte).mul(float(1).sub(open));
  const tinted = mix(
    wall
      .mul(grain)
      .mul(stoneLight)
      .mul(course)
      .mul(panel)
      .mul(stain)
      .mul(masonry.tone.mul(matte).mul(blockTone).add(1))
      .mul(float(1).sub(blocks.mul(jointShade))),
    vec3(...frameTone),
    frame.mul(isWall),
  );
  const colour = mix(tinted.mul(depthShade).mul(nook), dressed, pane);
  const flood = mix(
    float(1),
    float(floodHigh),
    smoothstep(floodReach, floodFade, h.mul(isWall)).mul(glow),
  );
  const daylit = mix(float(sunShare), float(floodShare), glow);
  const trimmed = onlyWhere(isTrim, [h, total, u, seed, fwidth(h)], trimwork);
  const strip = { tone: trimmed.x, power: trimmed.y };
  const bounced = mix(colour.mul(solid), wall.mul(strip.tone), isTrim)
    .mul(skyIrradiance(float(0.5)).dot(vec3(0.21, 0.72, 0.07)))
    .mul(vec3(1.5, 1, 0.55))
    .mul(isRoof.max(isSlope).oneMinus())
    .mul(glow.oneMinus())
    .mul(sunShare * pavementBounce);
  const trimLight = wash.add(crown).mul(0.5).mul(u).mul(strip.power).add(fill);
  const decked = onlyWhere(
    isRoof,
    [positionLocal.x, positionLocal.z, seed, fwidth(positionLocal.x)],
    roofDeck,
  );
  const deck = decked.rgb;
  const deckLight = decked.a;
  const roofing = onlyWhere(
    isSlope,
    [positionLocal.x, positionLocal.y, positionLocal.z, h],
    roofCourse,
  ).rgb;
  material.colorNode = mix(
    mix(
      mix(colour.mul(flood), wall.mul(strip.tone), isTrim).mul(daylit),
      deck,
      isRoof,
    ),
    roofing,
    isSlope,
  );
  material.normalNode = normalize(
    normalView
      .add(relieved.along.mul(wobble.x).mul(pane).mul(paneTilt))
      .add(relieved.up.mul(wobble.y).mul(pane).mul(paneTilt)),
  );
  material.roughnessNode = mix(
    float(wallRough),
    soil.r.mul(0.09).add(glassRough),
    pane,
  );
  material.metalnessNode = glass.mul(pane).mul(0.4);
  material.emissiveNode = mix(
    mix(
      calmed(tinted.mul(light), beamKnee)
        .mul(solid)
        .add(lamps)
        .add(sheen)
        .add(neon)
        .add(reflected)
        .add(skyline)
        .add(signReflection),
      calmed(wall.mul(strip.tone).mul(trimLight), beamKnee),
      isTrim,
    ),
    roofing.mul(
      wash
        .add(crown)
        .mul(u)
        .mul(roofGlow)
        .add(fill * 2),
    ),
    isSlope,
  )
    .mul(float(1).sub(isRoof))
    .add(
      deck
        .mul(vec3(1, 0.8, 0.6))
        .mul(deckLight)
        .mul(isRoof),
    )
    .mul(glow)
    .add(bounced);
  return material;
}

export function buildingMesh(
  buildings: Building[],
  glow: THREE.Node<"float">,
  ground: Ground,
): THREE.Mesh {
  const mesh = new Mesh();
  buildings.forEach((building, index) => {
    addBuilding(mesh, building, hash(index + 0.5), ground);
  });
  const result = new THREE.Mesh(mesh.geometry(), facadeMaterial(glow));
  result.name = "city_buildings";
  result.receiveShadow = false;
  result.castShadow = false;
  return result;
}
