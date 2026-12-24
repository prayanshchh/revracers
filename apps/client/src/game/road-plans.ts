import type { PaintGhost, RoadLook } from "./road-history.ts";

type Rgb = readonly [number, number, number];

export interface RoadPlan extends RoadLook {
  columns: number;
  step: number;
  reach?: number;
  look: {
    asphalt: Rgb;
    underLamps?: Rgb;
    sand: Rgb;
    crumbs: number;
    polish: number;
  };
}

const laneGhost = { width: 0.17, dash: [3.1, 12] as const, tone: 0.62 };

function buriedDashes(
  spans: readonly (readonly [number, number])[],
): PaintGhost[] {
  return spans.flatMap(([from, to]) =>
    [-2.2, 1.86].map((lateral, k) => ({
      ...laneGhost,
      from: from + k * 1.7,
      to,
      lateral,
    })),
  );
}

export const roadPlans: Record<string, RoadPlan> = {
  "hill-country": {
    look: {
      asphalt: [0.094, 0.0925, 0.088],
      sand: [0.2, 0.175, 0.135],
      crumbs: 0.5,
      polish: 0.24,
    },
    columns: 416,
    step: 0.3,
    reach: 13.4,
    seed: 5477,
    batches: [
      [0, 1.05],
      [560, 1],
      [1290, 0.95],
      [1588, 0.84],
      [2025, 1.07],
      [2700, 0.97],
      [3560, 0.9],
      [3780, 0.8],
      [3843, 1.08],
      [4390, 0.98],
      [5080, 1.04],
    ],
    pavers: { width: 4.6, spread: 0.035, joint: 0.5, run: 420 },
    mottle: 0.1,
    patches: { perLap: 9, tone: [0.86, 1.06] },
    cracks: 26,
    film: { straight: 0.16, braking: 0.5, corner: 0.36, width: 1.7 },
    marks: { lockups: 26, scrubs: 15, wisps: 84, strength: 0.72 },
    launches: 3,
    dust: { edge: 0.42, offLine: 0.2, patchy: 0.75 },
  },
  "neon-boulevard": {
    look: {
      asphalt: [0.18, 0.172, 0.167],
      underLamps: [0.262, 0.228, 0.21],
      sand: [0.19, 0.175, 0.15],
      crumbs: 0.4,
      polish: 0.26,
    },
    columns: 320,
    step: 0.28,
    seed: 6204,
    batches: [
      [0, 1.06],
      [612, 0.97],
      [1184, 1.03],
      [1590, 1.1],
      [2415, 0.96],
      [2790, 0.88],
      [2925, 1],
      [3290, 0.92],
      [3515, 1.02],
      [4390, 0.94],
      [4760, 1.08],
      [5360, 0.93],
      [5700, 0.98],
    ],
    pavers: { width: 4.06, spread: 0.05, joint: 0.75, run: 260 },
    mottle: 0.12,
    patches: { perLap: 26, tone: [0.78, 1.1] },
    cracks: 90,
    film: { straight: 0.13, braking: 0.42, corner: 0.32, width: 1.6 },
    marks: { lockups: 13, scrubs: 11, wisps: 46, strength: 0.66 },
    launches: 3,
    dust: { edge: 0.5, offLine: 0.16, patchy: 0.8 },
    ghosts: buriedDashes([
      [1205, 1560],
      [2440, 2690],
      [3010, 3180],
      [3310, 4700],
      [5420, 5960],
    ]),
  },
  "dune-bay": {
    look: {
      asphalt: [0.129, 0.132, 0.1265],
      underLamps: [0.19, 0.17, 0.162],
      sand: [0.3, 0.25, 0.175],
      crumbs: 0.3,
      polish: 0.3,
    },
    columns: 320,
    step: 0.28,
    seed: 5428,
    batches: [
      [0, 1.02],
      [1180, 0.98],
      [2240, 1.02],
      [3303, 0.95],
      [4420, 1],
    ],
    pavers: { width: 6.1, spread: 0.018, joint: 0.3, run: 900 },
    mottle: 0.06,
    patches: { perLap: 0, tone: [1, 1] },
    cracks: 0,
    film: { straight: 0.15, braking: 0.44, corner: 0.42, width: 1.9 },
    marks: { lockups: 12, scrubs: 9, wisps: 40, strength: 0.6 },
    launches: 5,
    dust: { edge: 0.75, offLine: 0.27, patchy: 0.95 },
  },
  "pearl-oasis": {
    look: {
      asphalt: [0.095, 0.1, 0.098],
      underLamps: [0.093, 0.0845, 0.0665],
      sand: [0.3, 0.25, 0.175],
      crumbs: 0.5,
      polish: 0.24,
    },
    columns: 384,
    step: 0.28,
    seed: 5412,
    batches: [
      [0, 1.02],
      [780, 0.96],
      [1760, 1.03],
      [2980, 0.97],
      [4300, 1.02],
    ],
    pavers: { width: 5.2, spread: 0.022, joint: 0.32, run: 760 },
    mottle: 0.09,
    patches: { perLap: 0, tone: [1, 1] },
    cracks: 0,
    film: {
      straight: 0.2,
      approach: 0.33,
      braking: 0.4,
      corner: 0.44,
      width: 1.8,
    },
    marks: { lockups: 24, scrubs: 13, wisps: 90, strength: 0.74 },
    launches: 9,
    dust: { edge: 0.8, offLine: 0.36, patchy: 1 },
  },
  monza: {
    look: {
      asphalt: [0.061, 0.064, 0.068],
      sand: [0.13, 0.122, 0.1],
      crumbs: 0.5,
      polish: 0.26,
    },
    columns: 320,
    step: 0.28,
    seed: 5793,
    batches: [
      [0, 1.01],
      [1490, 0.98],
      [2870, 1.02],
      [4510, 0.99],
    ],
    pavers: { width: 4.9, spread: 0.036, joint: 0.72, run: 720 },
    mottle: 0.18,
    patches: { perLap: 0, tone: [1, 1] },
    cracks: 0,
    film: { straight: 0.21, braking: 0.62, corner: 0.42, width: 1.6 },
    marks: { lockups: 13, scrubs: 10, wisps: 34, strength: 0.8 },
    launches: 3,
    dust: { edge: 0.48, offLine: 0.18, patchy: 0.85 },
  },
};
