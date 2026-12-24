import type { Fact } from "./buildup-facts.ts";
import {
  type Course,
  type Landing,
  type Path,
  type Place,
  sampled,
  type Shot,
} from "./buildup-shots.ts";

interface CornerShot {
  name: string;
  fact?: Fact;
  shot: Shot;
  instead?: Partial<Record<string, Shot>>;
}

export interface BuildUpScenes {
  opening: Shot;
  corners: CornerShot[];
  landing: Landing;
  light?: Partial<Record<string, number>>;
}

const highest = 70;
const wanted = 5;

function path(through: Path["through"], ...keys: Place[]): Path {
  return { through, keys };
}

function swoop(lateral: number): Landing {
  const lean = Math.sign(lateral);
  return {
    over: [
      [-184, lateral, 40],
      [-104, lateral * 0.6, 24],
      [-38, lateral * 0.15, 11],
    ],
    look: [24, 0, 1],
    roll: [lean * 0.16, lean * 0.1],
    fov: 58,
  };
}

const hillCountry: BuildUpScenes = {
  opening: {
    eye: path("air", [4496, 36, 18], [4560, 48, 25], [4646, 60, 20]),
    look: path("air", [4632, -50, 36], [4632, -48, 26]),
    fov: [50, 56],
    roll: [-0.1, 0, 0.06],
    cars: { at: 4640, when: 0.4 },
  },
  corners: [
    {
      name: "Turn 1",
      fact: { climb: [300, 668] },
      shot: {
        eye: path("air", [676, -9, 5], [668, -17, 11], [660, -25, 21]),
        look: path("air", [628, 0, 0], [630, 2, -2], [622, 2, -5]),
        fov: [40, 54],
        roll: [0.06, 0, -0.08],
        pace: [0.8, 1.3, 1],
        cars: { at: 668, when: 0.5 },
      },
    },
    {
      name: "Turns 3–6",
      fact: { apex: 1164 },
      shot: {
        eye: path("convoy", [-30, 7, 15], [-17, 0, 8], [-10, -2, 3]),
        look: path("convoy", [10, 0, 0], [16, 0, 0.6]),
        fov: [50, 66],
        roll: [0.1, -0.1],
        shake: 2,
        cars: { at: 1300, when: 0.6, follow: 4 },
      },
    },
    {
      name: "Turn 11",
      fact: { brake: 2578 },
      shot: {
        eye: path("road", [2610, 7.4, 0.9], [2605, 7.4, 1.3]),
        look: path("road", [2580, -1, 0.6], [2594, -2, 0.6]),
        fov: [36, 50],
        cars: { at: 2600, when: 0.4 },
      },
    },
    {
      name: "Turn 12",
      fact: { brake: 3764 },
      shot: {
        eye: path("air", [3796, -9, 9], [3788, -9, 5.5], [3782, -8, 2.4]),
        look: path("air", [3740, 0, 0], [3752, 1, 0], [3766, 3, 0.4]),
        fov: [42, 52],
        roll: [-0.08, 0, 0.08],
        pace: [1.3, 0.8],
        cars: { at: 3776, when: 0.8 },
      },
    },
    {
      name: "Turn 20",
      fact: { brake: 5318 },
      shot: {
        eye: path("convoy", [21, 2, 6], [14, -2, 3], [8.5, -4, 1.2]),
        look: path("convoy", [-7, 0, 0.2], [-3, 0, 0.6]),
        fov: [42, 56],
        roll: [0.08, -0.08],
        shake: 2,
        cars: { at: 5350, when: 0.6 },
      },
    },
  ],
  landing: swoop(-13),
};

const neonBoulevard: BuildUpScenes = {
  opening: {
    eye: path("air", [1990, -4, 5], [2050, -12, 14], [2080, -34, 30]),
    look: path("air", [2422, 111, 56], [2422, 111, 34]),
    fov: [64, 58],
    roll: [-0.08, 0, 0.06],
    cars: { at: 2120, when: 0.5 },
  },
  corners: [
    {
      name: "Turn 5",
      fact: { brake: 1608 },
      shot: {
        eye: path("air", [1475, 4, 15], [1536, 3, 8], [1580, 2, 3.4]),
        look: path("air", [1596, 0, 0], [1608, -6, 0.4]),
        fov: [44, 60],
        roll: [0.05, -0.06, -0.16],
        pace: [1.4, 0.8],
        cars: { at: 1605, when: 0.5 },
      },
    },
    {
      name: "Turn 12",
      fact: { brake: 3254 },
      shot: {
        eye: path("convoy", [23, -5, 6], [15, -3, 3], [8.5, -1.5, 1.1]),
        look: path("convoy", [-8, 0, 0.8], [-3, 0, 0.7]),
        fov: [42, 56],
        roll: [0.08, -0.08],
        shake: 2,
        cars: { at: 3295, when: 0.6 },
      },
    },
    {
      name: "The Boulevard",
      fact: { flat: [3312, 5163] },
      shot: {
        eye: path("convoy", [-24, 2.5, 7], [-14, 0, 3], [-9, -1.5, 1.7]),
        look: path("convoy", [14, 0, 2.6], [22, 0, 1.6]),
        fov: [54, 74],
        shake: 4,
        cars: { at: 4494, when: 0.5, follow: 4 },
      },
    },
    {
      name: "The fountains",
      shot: {
        eye: path("air", [4786, -166, 18], [4818, -147, 30], [4854, -117, 36]),
        look: path("air", [4850, 89, 40], [4854, 69, 30], [4860, 49, 26]),
        fov: [52, 58],
        roll: [-0.1, 0.06],
        cars: { at: 4893, when: 0.6 },
      },
    },
    {
      name: "Turn 14",
      fact: { brake: 5235 },
      shot: {
        eye: path("convoy", [22, -4, 5.5], [15, -3, 2.8], [8.5, -1, 1.1]),
        look: path("convoy", [-8, 0, 0.6], [-3, 0, 0.6]),
        fov: [40, 56],
        roll: [0.08, -0.08],
        shake: 2,
        cars: { at: 5228, when: 0.6 },
      },
    },
  ],
  landing: swoop(-9),
  light: { dawn: 1.5 },
};

const duneBay: BuildUpScenes = {
  opening: {
    eye: path("air", [786, 22, 16], [852, 27, 24], [922, 27, 31]),
    look: path("air", [872, -36, 14], [872, -28, 6]),
    fov: [62, 58],
    roll: [-0.1, 0, 0.06],
    cars: { at: 880, when: 0.5 },
  },
  corners: [
    {
      name: "Turn 2",
      fact: { brake: 1187 },
      shot: {
        eye: path("convoy", [24, -5, 7], [16, -3, 4], [10, 1, 2.4]),
        look: path("convoy", [-10, 0, 0], [-7, 0, 0]),
        fov: [42, 50],
        roll: [0.08, -0.06],
        shake: 2,
        cars: { at: 1194, when: 0.6 },
      },
    },
    {
      name: "Turn 6",
      fact: { brake: 2264 },
      shot: {
        eye: path("road", [2288, 9.5, 0.8], [2292, 9.5, 1.2]),
        look: path("convoy", [0, 0, 0.7], [-5, 0, 0.7]),
        fov: [40, 50],
        cars: { at: 2282, when: 0.6 },
      },
      instead: {
        dawn: {
          eye: path("road", [2262, 9.5, 0.8], [2266, 9.5, 1.2]),
          look: path("convoy", [0, 0, 0.7], [4, 0, 0.7]),
          fov: [40, 50],
          cars: { at: 2284, when: 0.75 },
        },
      },
    },
    {
      name: "Turn 10",
      fact: { brake: 3242 },
      shot: {
        eye: path("air", [3110, 7, 22], [3180, 6, 12], [3226, 4, 6]),
        look: path("air", [3246, 0, 0], [3258, 10, 0]),
        fov: [50, 60],
        roll: [0, 0.06, 0.18],
        pace: [1.4, 0.8],
        cars: { at: 3238, when: 0.6 },
      },
    },
    {
      name: "Turns 12–14",
      fact: { apex: 4064 },
      shot: {
        eye: path("convoy", [-32, 7, 16], [-18, -1, 8], [-10, -2, 2.8]),
        look: path("convoy", [12, 0, 0], [17, 0, 0.6]),
        fov: [50, 66],
        roll: [0.08, -0.14],
        shake: 2,
        cars: { at: 4110, when: 0.5, follow: 4 },
      },
    },
    {
      name: "Turn 16",
      fact: { brake: 5023 },
      shot: {
        eye: path("convoy", [24, 5, 6], [15, 2, 2.8], [8.5, -1.5, 1.1]),
        look: path("convoy", [-8, 0, 0.6], [-3, 0, 0.7]),
        fov: [42, 56],
        roll: [-0.08, 0.08],
        shake: 2,
        cars: { at: 5090, when: 0.6 },
      },
    },
  ],
  landing: swoop(13),
  light: { dawn: 1.5 },
};

const pearlOasis: BuildUpScenes = {
  opening: {
    eye: path("air", [706, 8, 24], [640, 34, 32], [560, 34, 28]),
    look: path("air", [560, -66, 22], [540, -50, 14]),
    fov: [54, 58],
    roll: [0.1, 0, -0.06],
    cars: { at: 620, when: 0.5 },
  },
  corners: [
    {
      name: "Turn 1",
      fact: { brake: 743 },
      shot: {
        eye: path("air", [540, 7, 24], [650, 7, 13], [712, 6, 5]),
        look: path("air", [744, 0, 0], [756, -8, 0]),
        fov: [46, 58],
        roll: [0, -0.06, -0.18],
        pace: [1.4, 0.8],
        cars: { at: 738, when: 0.6 },
      },
      instead: {
        dawn: {
          eye: path("convoy", [26, 4, 7], [17, 0, 3.4], [9.5, -3, 1.3]),
          look: path("convoy", [-8, 0, 0.2], [-3, 0, 0.6]),
          fov: [40, 52],
          roll: [0.08, -0.1],
          shake: 2,
          cars: { at: 748, when: 0.6 },
        },
      },
    },
    {
      name: "Turn 4",
      fact: { climb: [980, 1534] },
      shot: {
        eye: path("road", [1563, -15, 1], [1559, -15, 1.4]),
        look: path("road", [1520, -1, 0.7], [1540, -3, 0.6]),
        fov: [30, 46],
        cars: { at: 1546, when: 0.55 },
      },
      instead: {
        dawn: {
          eye: path("road", [1548, -15, 0.9], [1552, -15, 1.4]),
          look: path("road", [1578, 0, 0.6], [1598, 2, 0.6]),
          fov: [52, 34],
          cars: { at: 1618, when: 0.9 },
        },
      },
    },
    {
      name: "Turns 5–7",
      fact: { apex: 1877 },
      shot: {
        eye: path("convoy", [-30, -5, 14], [-17, 0, 7], [-10, 1.5, 2.6]),
        look: path("convoy", [11, 0, 0], [16, 0, 0.6]),
        fov: [50, 66],
        roll: [0.1, -0.1],
        shake: 2,
        cars: { at: 1920, when: 0.6, follow: 4 },
      },
    },
    {
      name: "Turn 10",
      fact: { brake: 2747 },
      shot: {
        eye: path("air", [2778, -7, 1.6], [2772, -14, 8], [2756, -30, 24]),
        look: path("air", [2750, 0, 0.6], [2738, 5, 0], [2726, 10, 0]),
        fov: [46, 56],
        roll: [0, 0.1],
        cars: { at: 2768, when: 0.12 },
      },
      instead: {
        dawn: {
          eye: path("air", [2664, -6, 17], [2702, -6, 9], [2726, -5, 4]),
          look: path("air", [2744, 0, 0], [2760, 3, 0.3]),
          fov: [46, 56],
          roll: [0, 0.06, 0.16],
          pace: [1.3, 0.8],
          cars: { at: 2746, when: 0.6 },
        },
      },
    },
    {
      name: "Turn 11",
      fact: { brake: 3479 },
      shot: {
        eye: path("convoy", [27, -5, 8], [17, -1, 3.4], [8.5, 2.4, 1.2]),
        look: path("convoy", [-8, 0, 0.2], [-3, 0, 0.6]),
        fov: [38, 48],
        roll: [-0.06, 0.12],
        shake: 2,
        cars: { at: 3510, when: 0.6 },
      },
    },
  ],
  landing: swoop(7),
  light: { dawn: 2 },
};

const monza: BuildUpScenes = {
  opening: {
    eye: path("air", [772, -47, 19], [840, -41, 17], [896, -34, 13]),
    look: path("air", [922, 6, 0], [952, 4, -1]),
    fov: [50, 56],
    roll: [-0.08, 0.05],
    cars: { at: 925, when: 0.55 },
  },
  corners: [
    {
      name: "Turn 3",
      fact: { apex: 1448 },
      shot: {
        eye: path("convoy", [-32, 6, 15], [-18, 2, 7], [-10, -1.5, 2.6]),
        look: path("convoy", [12, 0, 0], [18, 0, 0.7]),
        fov: [50, 68],
        roll: [0.06, -0.12],
        shake: 3,
        cars: { at: 1520, when: 0.5, follow: 4 },
      },
    },
    {
      name: "Turn 6",
      fact: { brake: 2564 },
      shot: {
        eye: path("road", [2618, -6.2, 0.9], [2613, -6.2, 1.3]),
        look: path("road", [2584, 0, 0.7], [2596, 0, 0.7]),
        fov: [30, 46],
        cars: { at: 2609, when: 0.45 },
      },
    },
    {
      name: "The old banking",
      fact: { top: [3300, 3800] },
      shot: {
        eye: path("convoy", [19, 3.5, 1.5], [13, 2.8, 1.1], [8.5, 1.6, 0.9]),
        look: path("convoy", [-6, 0, 2.4], [-3, 0, 0.8]),
        fov: [44, 60],
        shake: 4,
        cars: { at: 3765, when: 1 },
      },
    },
    {
      name: "Turns 8–10",
      fact: { brake: 3958 },
      shot: {
        eye: path("convoy", [24, 4, 8], [16, 0, 4], [9.5, -2, 1.4]),
        look: path("convoy", [-7, 0, 0], [-4, 0, 0.6]),
        fov: [40, 54],
        roll: [0.06, -0.12, 0.06],
        shake: 2,
        cars: { at: 4060, when: 0.6 },
      },
    },
    {
      name: "Turn 11",
      fact: { brake: 5144 },
      shot: {
        eye: path("convoy", [-30, 7, 14], [-18, 2, 6.5], [-10, -1, 2.4]),
        look: path("convoy", [11, 0, 0], [17, 0, 0.6]),
        fov: [50, 66],
        roll: [-0.1, 0.12],
        shake: 2,
        cars: { at: 5262, when: 0.6, follow: 4 },
      },
    },
  ],
  landing: swoop(13),
};

const scenes: Record<string, BuildUpScenes> = {
  "hill-country": hillCountry,
  "neon-boulevard": neonBoulevard,
  "dune-bay": duneBay,
  "pearl-oasis": pearlOasis,
  monza,
};

type Turn = Course["turns"][number];
type Framing = (distance: number, side: number) => Shot;

const dive: Framing = (d, side) => ({
  eye: {
    through: "air",
    keys: [
      [d - 190, -side * 6, 44],
      [d - 90, -side * 5, 22],
      [d - 30, -side * 5, 8],
    ],
  },
  look: {
    through: "air",
    keys: [
      [d - 20, 0, 1],
      [d + 40, 0, 1],
    ],
  },
  fov: [44, 52],
  roll: [0, side * 0.12],
  cars: { at: d - 40, when: 0.4 },
});

const mast: Framing = (d, side) => ({
  eye: {
    through: "road",
    keys: [
      [d + 24, side * 7, 8.4],
      [d + 14, side * 8, 6.6],
    ],
  },
  look: {
    through: "convoy",
    keys: [
      [-6, 0, 0.6],
      [-3, 0, 0.6],
    ],
  },
  fov: [48, 40],
  roll: [side * 0.1, 0],
  cars: { at: d - 4, when: 0.4 },
});

const chase: Framing = (d, side) => ({
  eye: {
    through: "convoy",
    keys: [
      [-34, side * 2, 7],
      [-22, -side * 2, 3.4],
    ],
  },
  look: {
    through: "convoy",
    keys: [
      [8, 0, 0.6],
      [14, 0, 0.6],
    ],
  },
  fov: [50, 58],
  roll: [0, side * 0.1],
  cars: { at: d - 10, when: 0.4 },
});

const lens: Framing = (d, side) => ({
  eye: {
    through: "road",
    keys: [
      [d + 60, -side * 5, 1.6],
      [d + 56, -side * 4, 1.3],
    ],
  },
  look: {
    through: "road",
    keys: [
      [d - 30, 0, 1],
      [d - 10, 0, 0.8],
    ],
  },
  fov: [17, 21],
  cars: { at: d + 10, when: 0.6 },
});

const crane: Framing = (d, side) => ({
  eye: {
    through: "air",
    keys: [
      [d + 40, -side * 4, 3],
      [d + 46, -side * 6, 14],
      [d + 50, -side * 8, 26],
    ],
  },
  look: {
    through: "air",
    keys: [
      [d, 0, 1],
      [d - 40, 0, 1],
    ],
  },
  fov: [46, 52],
  cars: { at: d - 4, when: 0.3 },
});

const framings = [dive, mast, chase, lens, crane];

function slowing(course: Course, turn: Turn): number {
  const at = (d: number) => sampled(course.speed, d / course.length);
  const before = [0, 60, 120, 180, 240, 300].map((d) => at(turn.distance - d));
  return Math.max(...before) - Math.min(...before);
}

function automatic(course: Course): BuildUpScenes {
  const picked = [...course.turns]
    .sort((a, b) => slowing(course, b) - slowing(course, a))
    .slice(0, wanted)
    .sort((a, b) => a.distance - b.distance);
  const far: Place[] = [
    [-420, 30, highest],
    [-300, 12, highest * 0.55],
  ];
  return {
    opening: {
      eye: { through: "air", keys: far },
      look: {
        through: "air",
        keys: [
          [0, 0, 4],
          [80, 0, 4],
        ],
      },
      fov: [42, 48],
      roll: [0.08, 0],
    },
    corners: picked.map((turn, k) => ({
      name: `Turn ${String(turn.number)}`,
      fact: { brake: turn.distance },
      shot: (framings[k % framings.length] ?? dive)(
        turn.distance,
        turn.side === "left" ? 1 : -1,
      ),
    })),
    landing: swoop(10),
  };
}

export function buildUpScenes(
  circuit: string,
  course: Course,
  timeOfDay: string,
): BuildUpScenes {
  const own = scenes[circuit] ?? automatic(course);
  return {
    ...own,
    corners: own.corners.map((corner) => ({
      ...corner,
      shot: corner.instead?.[timeOfDay] ?? corner.shot,
    })),
  };
}
