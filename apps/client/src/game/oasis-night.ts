import type { NightLook } from "./circuits.ts";

export const oasisNight: NightLook = {
  zenith: [0.0011, 0.0028, 0.0125],
  horizon: [0.009, 0.016, 0.045],
  glow: [0.064, 0.037, 0.013],
  haze: [0.052, 0.039, 0.024],
  visibility: 2500,
  flood: 1.4,
  tint: [1, 0.97, 0.91],
  dome: 0.12,
  layer: 22,
  glare: 0.95,
};
