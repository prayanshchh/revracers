import type { CameraPose } from "./buildup-shots.ts";
import type { Body, ReplayTape, Spot } from "./replay.ts";

export interface Mount {
  back: number;
  side: number;
  rise: number;
  aim: Spot;
  fov: number;
}

const tcamPitch = (-6 * Math.PI) / 180;

export const mounts = {
  chase: { back: 7, side: 0, rise: 2.1, aim: [-5, 0, 0.7], fov: 55 },
  tcam: {
    back: 0.6,
    side: 0,
    rise: 1.25,
    aim: [0.6 - 10 * Math.cos(tcamPitch), 0, 1.25 + 10 * Math.sin(tcamPitch)],
    fov: 62,
  },
  onboard: { back: 0.15, side: 0, rise: 0.84, aim: [-12, 0, 0.35], fov: 72 },
  nose: { back: -1.75, side: 0, rise: 0.6, aim: [-22, 0, 0.35], fov: 66 },
  wheel: {
    back: -0.95,
    side: 0.78,
    rise: 0.5,
    aim: [-16, 0.35, 0.35],
    fov: 66,
  },
  rear: { back: 2.25, side: 0, rise: 1.0, aim: [14, 0, 0.55], fov: 58 },
  lookBack: { back: -6.6, side: 1.1, rise: 1.45, aim: [4, 0, 0.5], fov: 48 },
  drone: { back: 14, side: 0, rise: 4.2, aim: [-9, 0, 0.2], fov: 44 },
  side: { back: 1.5, side: 6.5, rise: 0.9, aim: [-1, 0, 0.5], fov: 50 },
} as const satisfies Record<string, Mount>;

function placed({ at, forward, left, up }: Body, offset: Spot): Spot {
  const [back, side, rise] = offset;
  const along = (k: 0 | 1 | 2) =>
    at[k] - forward[k] * back + left[k] * side + up[k] * rise;
  return [along(0), along(1), along(2)];
}

export function mountedPose(
  tape: ReplayTape,
  time: number,
  car: number,
  { back, side, rise, aim, fov }: Mount,
): CameraPose {
  const body = tape.body(time, car);
  return {
    eye: placed(body, [back, side, rise]),
    target: placed(body, aim),
    fov,
  };
}
