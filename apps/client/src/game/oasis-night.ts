import type { NightLook } from "./circuits.ts";

export const oasisNight: NightLook = {
  zenith: [0.0024, 0.003, 0.0105],
  horizon: [0.0062, 0.0078, 0.0175],
  glow: [0.026, 0.029, 0.041],
  haze: [0.03, 0.033, 0.042],
  visibility: 2200,
  flood: 2.8,
  tint: [0.93, 0.97, 1],
  dome: 0.5,
  layer: 22,
  glare: 2.4,
  crowd: [0.55, 0.48, 0.38],
};
