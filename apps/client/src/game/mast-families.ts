import type { MastClimate } from "./mast-finish.ts";
import type { MastFamily } from "./mast-kit.ts";

const degree = Math.PI / 180;

const sand: MastClimate = {
  dirt: [0.42, 0.31, 0.2],
  dust: 0.55,
  rust: 0.35,
  moss: 0,
  zinc: [0.4, 0.405, 0.4],
};
const limestone: MastClimate = {
  dirt: [0.36, 0.31, 0.23],
  dust: 0.4,
  rust: 0.6,
  moss: 0,
  zinc: [0.41, 0.42, 0.425],
};
const parkland: MastClimate = {
  dirt: [0.16, 0.14, 0.1],
  dust: 0.12,
  rust: 0.9,
  moss: 0.8,
  zinc: [0.32, 0.345, 0.345],
};

export const qatarMast: MastFamily = {
  climate: sand,
  tint: [1, 0.95, 0.86],
  warm: [1, 0.86, 0.66],
  peak: 26,
  shafts: [
    {
      sides: 16,
      foot: 0.33,
      top: 0.17,
      joints: [0.37, 0.71],
      finishes: ["zinc", "zinc", "zinc"],
    },
    {
      sides: 16,
      foot: 0.34,
      top: 0.18,
      joints: [0.33, 0.66],
      finishes: ["zinc", "zinc", "zinc"],
    },
  ],
  feet: [
    {
      radius: 0.33,
      sides: 16,
      plinth: [1.5, 0.34, 1.4],
      collar: false,
      cabinets: 2,
    },
    {
      radius: 0.34,
      sides: 16,
      plinth: [1.4, 0.34, 1.6],
      collar: true,
      cabinets: 2,
    },
    {
      radius: 0.34,
      sides: 16,
      plinth: [1.7, 0.34, 1.5],
      collar: false,
      cabinets: 1,
    },
  ],
  heads: [
    {
      from: 0,
      spec: {
        tiers: [5, 4],
        gap: 0.85,
        between: 0.86,
        pitch: 44,
        splay: 16,
        kind: "flood",
        pole: 0.18,
        seed: 1.3,
      },
    },
    {
      from: 38,
      spec: {
        tiers: [6, 6, 5],
        gap: 0.8,
        between: 0.84,
        pitch: 30,
        splay: 14,
        kind: "flood",
        pole: 0.18,
        seed: 2.9,
      },
    },
    {
      from: 62,
      spec: {
        tiers: [7, 7, 6],
        gap: 0.78,
        between: 0.82,
        pitch: 22,
        splay: 11,
        kind: "flood",
        pole: 0.18,
        seed: 4.1,
      },
    },
  ],
  hung: {
    tiers: [4],
    gap: 0.8,
    between: 0.86,
    pitch: 46,
    splay: 24,
    kind: "flood",
    pole: 0.06,
    seed: 5.3,
    rail: 8.7,
  },
  halo: {
    tint: [0.72, 0.76, 0.86],
    radius: 6.4,
    tilt: 30 * degree,
    core: [30, 0.42],
    veil: [5.5, 0.11],
  },
  beam: {
    tint: [0.5, 0.6, 0.76],
    reach: 30,
    start: 2.6,
    spread: 9,
    tilt: 30 * degree,
    power: 0.07,
  },
  yaw: 0.1,
  lean: 0.009,
};

export const austinMast: MastFamily = {
  ...qatarMast,
  climate: limestone,
  tint: [0.97, 0.97, 0.94],
  warm: [1, 0.9, 0.74],
  heads: [
    {
      from: 0,
      spec: {
        tiers: [5, 4],
        gap: 0.98,
        between: 0.78,
        pitch: 42,
        splay: 18,
        kind: "bowl",
        pole: 0.18,
        seed: 6.3,
      },
    },
    {
      from: 26,
      spec: {
        tiers: [6, 6, 5],
        gap: 0.98,
        between: 0.76,
        pitch: 34,
        splay: 15,
        kind: "bowl",
        pole: 0.18,
        seed: 7.7,
      },
    },
  ],
};

export const monzaMast: MastFamily = {
  ...qatarMast,
  climate: parkland,
  tint: [0.95, 0.97, 1],
  warm: [1, 0.92, 0.8],
  shafts: [
    {
      sides: 12,
      foot: 0.36,
      top: 0.17,
      joints: [0.35, 0.68],
      finishes: ["zinc", "zinc", "zinc"],
      rungs: true,
      flange: true,
    },
    {
      sides: 12,
      foot: 0.36,
      top: 0.17,
      joints: [0.4, 0.74],
      finishes: ["zinc", "zinc", "zinc"],
      rungs: true,
    },
  ],
  feet: [
    {
      radius: 0.36,
      sides: 12,
      plinth: [1.6, 0.34, 1.5],
      collar: false,
      cabinets: 1,
    },
    {
      radius: 0.36,
      sides: 12,
      plinth: [1.5, 0.34, 1.7],
      collar: false,
      cabinets: 1,
    },
  ],
  heads: [
    {
      from: 0,
      spec: {
        tiers: [5, 4],
        gap: 0.92,
        between: 0.9,
        pitch: 42,
        splay: 16,
        kind: "flood",
        pole: 0.18,
        seed: 8.9,
        platform: true,
      },
    },
    {
      from: 30,
      spec: {
        tiers: [6, 5],
        gap: 0.92,
        between: 0.88,
        pitch: 33,
        splay: 15,
        kind: "flood",
        pole: 0.18,
        seed: 9.7,
        platform: true,
      },
    },
  ],
  beacon: { share: 0.2, peak: 8 },
};

export const bahrainMast: MastFamily = {
  ...qatarMast,
  tint: [0.66, 0.78, 1],
  warm: [0.86, 0.88, 0.95],
  peak: 44,
  shafts: [
    {
      sides: 8,
      foot: 0.36,
      top: 0.19,
      joints: [0.33, 0.62, 0.86],
      finishes: ["zinc", "zinc", "zinc", "alloy"],
    },
    {
      sides: 8,
      foot: 0.35,
      top: 0.19,
      joints: [0.36, 0.7, 0.89],
      finishes: ["zinc", "zinc", "zinc", "alloy"],
    },
  ],
  feet: [
    {
      radius: 0.36,
      sides: 8,
      plinth: [1.6, 0.34, 1.6],
      collar: false,
      cabinets: 1,
    },
    {
      radius: 0.35,
      sides: 8,
      plinth: [1.8, 0.34, 1.6],
      collar: false,
      cabinets: 2,
    },
  ],
  heads: [
    {
      from: 0,
      spec: {
        tiers: [4, 4, 3],
        gap: 1.05,
        between: 1,
        pitch: 40,
        splay: 22,
        kind: "flood",
        pole: 0.2,
        seed: 10.1,
      },
    },
    {
      from: 26,
      spec: {
        tiers: [6, 6, 5],
        gap: 1.05,
        between: 0.98,
        pitch: 34,
        splay: 24,
        kind: "flood",
        pole: 0.2,
        seed: 11.3,
      },
    },
    {
      from: 44,
      spec: {
        tiers: [6, 6, 6, 5],
        gap: 0.98,
        between: 0.96,
        pitch: 27,
        splay: 18,
        kind: "flood",
        pole: 0.2,
        seed: 12.7,
      },
    },
  ],
  lower: {
    spec: {
      tiers: [3, 3],
      gap: 0.95,
      between: 1,
      pitch: 40,
      splay: 22,
      kind: "flood",
      pole: 0.27,
      seed: 13.9,
    },
    share: 0.45,
    from: 26,
    at: 0.62,
  },
  halo: {
    tint: [0.54, 0.64, 1],
    radius: 7.17,
    tilt: 34 * degree,
    core: [41, 0.87],
    veil: [6.64, 0.216],
  },
  beam: {
    tint: [0.42, 0.52, 0.86],
    reach: 28,
    start: 2.6,
    spread: 9,
    tilt: 36 * degree,
    power: 0.055,
  },
  beacon: { share: 0.4, peak: 10 },
};
