import { mix, mixV, smooth, type V3 } from "./crew-motion.ts";
import type { CarSpot } from "./podium-scripts.ts";
import { deckTop, stepLine, steps } from "./podium-stage.ts";

export interface View {
  eye: V3;
  target: V3;
  fov: number;
}

export interface Shot {
  length: number;
  view: (t: number) => View;
}

interface Pose {
  eye: V3;
  target: V3;
  fov: number;
}

const wallRoom = 1.1;
const runTime = 1.9;
const tangent = (fov: number) => Math.tan((fov * Math.PI) / 360);

function glide(length: number, from: Pose, to: Pose, ease = false): Shot {
  return {
    length,
    view: (t) => {
      const u = Math.min(1, t / length);
      const k = ease ? smooth(u) : u;
      return {
        eye: mixV(from.eye, to.eye, k),
        target: mixV(from.target, to.target, k),
        fov: mix(from.fov, to.fov, k),
      };
    },
  };
}

export function inside(view: View, far: number): View {
  const limit = wallRoom - far;
  const [x, y, z] = view.eye;
  if (y >= limit) return view;
  const [tx, ty, tz] = view.target;
  const k = (y - limit) / (y - ty);
  const eye: V3 = [mix(x, tx, k), limit, mix(z, tz, k)];
  return {
    eye,
    target: view.target,
    fov: (Math.atan(tangent(view.fov) / (1 - k)) * 360) / Math.PI,
  };
}

export function climbShot(car: CarSpot, length: number): Shot {
  return glide(
    length,
    { eye: car.at(5.3, 2.9, 0.62), target: car.at(0.5, 0.05, 0.92), fov: 42 },
    { eye: car.at(4.7, 2.5, 0.7), target: car.at(0.3, 0.05, 1.22), fov: 40 },
  );
}

export function cardShot(car: CarSpot, length: number): Shot {
  return {
    length,
    view: (t) => {
      const angle = mix(-0.4, -0.13, t / length);
      const reach = mix(6, 5.5, t / length);
      return {
        eye: car.at(
          0.6 + Math.cos(angle) * reach,
          Math.sin(angle) * reach,
          0.6,
        ),
        target: car.at(-0.4, mix(-0.35, -0.1, t / length), 1.98),
        fov: 44,
      };
    },
  };
}

export function teamShots(car: CarSpot, runner: () => V3): Shot[] {
  return [
    {
      length: runTime,
      view: (t) => {
        const [x, y, z] = runner();
        return {
          eye: car.at(mix(5.7, 6.2, t / runTime), 3.3, 1.25),
          target: [x, y, z + 1.05],
          fov: 43,
        };
      },
    },
    glide(
      2.7,
      { eye: car.at(3.9, 2.9, 1.95), target: car.at(6.75, 0.95, 1.5), fov: 37 },
      {
        eye: car.at(4.2, 2.5, 1.85),
        target: car.at(6.75, 0.95, 1.52),
        fov: 33,
      },
    ),
  ];
}

export interface PodiumCut {
  wide: number;
  winner: number;
  crew: number;
  behind: number;
  spray: number;
  last: number;
}

export const fullCut: PodiumCut = {
  wide: 3.4,
  winner: 1.9,
  crew: 1.6,
  behind: 1.7,
  spray: 2.9,
  last: 2.6,
};
export const shortCut: PodiumCut = {
  wide: 2.8,
  winner: 1.7,
  crew: 1.4,
  behind: 0,
  spray: 2.4,
  last: 2,
};

export const raiseAfter = 0.05;

const headOf = (place: number) => deckTop + (steps[place]?.height ?? 0) + 1.72;

function trophyShot(front: number, length: number): Shot {
  const winner = headOf(0);
  return {
    length,
    view: (t) => {
      const raised = smooth((t + raiseAfter - 0.3) / 0.8);
      const drift = t / length;
      return {
        eye: [
          mix(-2.1, -0.5, drift),
          front - mix(3, 2.55, drift),
          winner - mix(0.35, 0.5, drift),
        ],
        target: [0.03, front + stepLine, winner + mix(-0.3, 0.13, raised)],
        fov: mix(19, 20.5, drift),
      };
    },
  };
}

export function podiumShots(front: number, cut: PodiumCut): Shot[] {
  const line = front + stepLine;
  const winner = headOf(0);
  const shots = [
    glide(
      cut.wide,
      {
        eye: [-7.2, front - 8.2, 6.1],
        target: [-0.3, line, 3.3],
        fov: 40,
      },
      {
        eye: [-0.9, front - 3.9, 3.5],
        target: [0, line, 2.66],
        fov: 40,
      },
      true,
    ),
    trophyShot(front, cut.winner),
    glide(
      cut.crew,
      {
        eye: [3.4, front + 0.35, 2.75],
        target: [-0.6, front - 2.5, 1.85],
        fov: 46,
      },
      {
        eye: [1.7, front + 0.2, 2.6],
        target: [-1.6, front - 2.5, 1.9],
        fov: 46,
      },
    ),
  ];
  if (cut.behind > 0)
    shots.push(
      glide(
        cut.behind,
        {
          eye: [-1.75, line + 1.4, winner + 0.05],
          target: [1.3, front - 8, 2.75],
          fov: 62,
        },
        {
          eye: [-1.3, line + 1.45, winner + 0.12],
          target: [1.0, front - 8, 2.75],
          fov: 62,
        },
      ),
    );
  return shots;
}

export function sprayShots(front: number, cut: PodiumCut): Shot[] {
  const line = front + stepLine;
  return [
    glide(
      cut.spray,
      {
        eye: [3.3, front - 3.3, 2.5],
        target: [-0.1, line, 2.72],
        fov: 31,
      },
      {
        eye: [2.3, front - 3.3, 2.4],
        target: [-0.05, line, 2.75],
        fov: 30,
      },
    ),
    glide(
      cut.last,
      {
        eye: [-0.9, front - 3.9, 2.7],
        target: [0, line, 2.95],
        fov: 36,
      },
      {
        eye: [-3.6, front - 8.6, 5.2],
        target: [0, line, 3.4],
        fov: 40,
      },
      true,
    ),
  ];
}
