import { type PitLayout, type TeamBox, tileUv, tiles } from "./pit-layout.ts";
import { type Station, wrap } from "./training-layout.ts";

type Point = [lateral: number, height: number];

interface PlatformLane {
  pitWall: number;
  garageStart: number;
  garageEnd: number;
  pitWallDeck?: number;
  pitWallStep?: number;
  stand?: {
    width: number;
    seats: number;
    seatHeight: number;
    seatLateral: number;
  };
}

interface Paint {
  colour: number[];
  glow: number;
}

const plinth: [number, number] = [0.46, 1.98];
const plinthHeight = 0.35;
const deskHeight = 1.33;
const wing = 0.06;
const overhang = 0.12;
const column = 0.26;
const screensPerSide = 3;
const screenGap = 0.08;

const roofOuter: Point[] = [
  [2.02, 2.42],
  [2.07, 2.8],
  [1.76, 2.93],
  [1.1, 2.98],
  [0.64, 2.9],
  [0.45, 2.7],
  [0.42, 2.3],
];
const roofInner: Point[] = [
  [1.95, 2.42],
  [1.95, 2.7],
  [1.7, 2.8],
  [1.1, 2.85],
  [0.74, 2.79],
  [0.57, 2.64],
  [0.53, 2.3],
];
const wingFront: Point[] = [
  [0.95, 0.35],
  [1.02, 0.95],
  [1.2, 1.4],
  [1.56, 1.95],
  [1.96, 2.42],
  [1.96, 2.72],
];
const wingBack: Point[] = [
  [0.46, 0.35],
  [0.46, 0.95],
  [0.46, 1.4],
  [0.46, 1.95],
  [0.46, 2.42],
  [0.6, 2.72],
];
const lowerScreen: [Point, Point] = [
  [0.88, 1.43],
  [0.7, 1.81],
];
const upperScreen: [Point, Point] = [
  [0.68, 1.87],
  [0.8, 2.26],
];

const hoopWidth = 1.25;
const hoopPitch = 2;
const hoopHeight = 0.95;
const hoopCorner = 0.16;
const hoopRadius = 0.026;
const hoopInset = 0.13;
const hoopSides = 6;
const deckRamp = 20;
const drain: [number, number] = [0.03, 0.34];

const black: Paint = { colour: [0.018, 0.019, 0.022], glow: 0 };
const rubber: Paint = { colour: [0.03, 0.031, 0.034], glow: 0 };
const graphite: Paint = { colour: [0.075, 0.08, 0.088], glow: 0 };
const alloy: Paint = { colour: [0.42, 0.44, 0.46], glow: 0 };
const galvanised: Paint = { colour: [0.47, 0.49, 0.5], glow: 0 };
const white: Paint = { colour: [0.74, 0.75, 0.75], glow: 0.05 };
const lit: Paint = { colour: [0.74, 0.75, 0.75], glow: 0.13 };
const grate: Paint = { colour: [0.05, 0.05, 0.052], glow: 0 };
const lamp: Paint = { colour: [1, 0.96, 0.88], glow: 4.5 };
const led: Paint = { colour: [0.25, 1, 0.5], glow: 1.8 };

function light({ colour: [r = 0, g = 0, b = 0], glow }: Paint): number[][] {
  return [
    [0, 0],
    [r, g],
    [b, glow],
  ];
}

const minus = (a: number[], b: number[]) =>
  [0, 1, 2].map((i) => (a[i] ?? 0) - (b[i] ?? 0));

function cross(
  [a = 0, b = 0, c = 0]: number[],
  [x = 0, y = 0, z = 0]: number[],
) {
  return [b * z - c * y, c * x - a * z, a * y - b * x];
}

const dot = (a: number[], b: number[]) =>
  a.reduce((sum, v, i) => sum + v * (b[i] ?? 0), 0);

class PitStand {
  private readonly origin: Point;

  constructor(
    private readonly g: PitLayout,
    private readonly centre: number,
    private readonly half: number,
  ) {
    const { pitWall, pitWallStep = 0 }: PlatformLane = g.lane;
    this.origin = [pitWall, pitWallStep];
  }

  private spot(at: Station, [lateral, height]: Point): number[] {
    const [wall, step] = this.origin;
    return this.g.point(at, wall + lateral, step + height);
  }

  private facet(corners: number[][], outward: number[], paint: Paint): void {
    const { steel } = this.g;
    const [a = [], b = [], c = [], d = []] = corners;
    const raw = cross(minus(c, a), minus(d, b));
    const size = Math.hypot(...raw) || 1;
    const flip = dot(raw, outward) < 0;
    const normal = raw.map((v) => ((flip ? -1 : 1) * v) / size);
    const first = steel.count;
    for (const corner of corners) steel.vertex(corner, normal, light(paint));
    if (flip) steel.quad(first, first + 3, first + 2, first + 1);
    else steel.quad(first, first + 1, first + 2, first + 3);
  }

  private sweep(
    s0: number,
    s1: number,
    profile: Point[],
    paints: Paint | Paint[],
    side = 1,
  ): void {
    const near = this.g.at(this.centre + s0);
    const far = this.g.at(this.centre + s1);
    profile.slice(1).forEach((b, k) => {
      const a = profile[k] ?? b;
      const [across, rise] = [side * (b[1] - a[1]), side * (a[0] - b[0])];
      this.facet(
        [
          this.spot(near, a),
          this.spot(far, a),
          this.spot(far, b),
          this.spot(near, b),
        ],
        [near.lx * across, rise, near.lz * across],
        Array.isArray(paints) ? (paints[k] ?? black) : paints,
      );
    });
  }

  private ends(
    s0: number,
    s1: number,
    outer: Point[],
    inner: Point[],
    paint: Paint,
  ): void {
    for (const [s, sign] of [
      [s0, -1],
      [s1, 1],
    ] as const) {
      const at = this.g.at(this.centre + s);
      const outward = [-at.lz * sign, 0, at.lx * sign];
      outer.slice(1).forEach((b, k) => {
        const a = outer[k] ?? b;
        const c = inner[k + 1] ?? b;
        const d = inner[k] ?? a;
        this.facet(
          [a, b, c, d].map((p) => this.spot(at, p)),
          outward,
          paint,
        );
      });
    }
  }

  private slab(
    s: number,
    width: number,
    [l0, l1]: [number, number],
    [h0, h1]: [number, number],
    paint: Paint,
  ): void {
    const [a, b] = [s - width / 2, s + width / 2];
    const ring: Point[] = [
      [l0, h0],
      [l1, h0],
      [l1, h1],
      [l0, h1],
      [l0, h0],
    ];
    this.sweep(a, b, ring, paint);
    this.ends(
      a,
      b,
      [ring[1], ring[2]] as Point[],
      [ring[0], ring[3]] as Point[],
      paint,
    );
  }

  private sign(
    tile: number,
    s: number,
    width: number,
    [low, high]: [Point, Point],
    phase = 0,
  ): void {
    const { signs } = this.g;
    const first = signs.count;
    const at = this.g.at(this.centre + s);
    const tilt = Math.atan2(low[0] - high[0], high[1] - low[1]);
    const normal = [
      at.lx * Math.cos(tilt),
      Math.sin(tilt),
      at.lz * Math.cos(tilt),
    ];
    for (const [x, y] of [
      [0, 1],
      [1, 1],
      [1, 0],
      [0, 0],
    ] as const) {
      const along = this.g.at(this.centre + s - (x - 0.5) * width);
      const place: Point = [
        low[0] + (high[0] - low[0]) * (1 - y),
        low[1] + (high[1] - low[1]) * (1 - y),
      ];
      signs.vertex(this.spot(along, place), normal, [
        tileUv(tile, x, y),
        [x, phase],
      ]);
    }
    signs.quad(first, first + 1, first + 2, first + 3);
  }

  shell(team: Paint, name: number): void {
    const { half } = this;
    const [back, front] = plinth;
    this.slab(0, 2 * half, plinth, [0, plinthHeight - 0.02], graphite);
    this.slab(0, 2 * half, plinth, [plinthHeight - 0.02, plinthHeight], rubber);
    this.sign(name, -0.9, 1.7, [
      [front + 0.004, 0.06],
      [front + 0.004, 0.29],
    ]);
    const span: [number, number] = [-half - overhang, half + overhang];
    this.sweep(...span, roofOuter, [
      graphite,
      team,
      white,
      white,
      team,
      graphite,
    ]);
    this.sweep(...span, roofInner, black, -1);
    this.sweep(...span, [roofInner[0], roofOuter[0]] as Point[], black);
    this.sweep(...span, [roofOuter.at(-1), roofInner.at(-1)] as Point[], black);
    this.ends(...span, roofOuter, roofInner, team);
    for (const s of [-half / 2, half / 2])
      this.sign(name, s, 1.75, [
        [2.031, 2.47],
        [2.063, 2.74],
      ]);
    this.slab(0, 2 * half - 0.3, [1.08, 1.14], [2.8, 2.835], lamp);
    for (const side of [-1, 1]) {
      const s: [number, number] =
        side < 0 ? [-half, -half + wing] : [half - wing, half];
      this.sweep(...s, wingFront, team);
      this.sweep(...s, wingBack, team, -1);
      this.ends(...s, wingFront, wingBack, lit);
      this.slab(side * half, 0.05, [0.44, 0.5], [0, 2.35], alloy);
    }
    this.slab(0, column, [0.56, 0.96], [deskHeight, 2.82], alloy);
    this.slab(0, 2 * half - 2 * wing, [back, 0.52], [2.27, 2.6], graphite);
  }

  desk(team: Paint, channel: number): void {
    const wide = 2 * (this.half - wing);
    const front: Point[] = [
      [0.8, plinthHeight],
      [0.9, 1.27],
    ];
    const rear: Point[] = [
      [0.5, plinthHeight],
      [0.5, 1.27],
    ];
    this.sweep(-wide / 2, wide / 2, front, lit);
    this.sweep(-wide / 2, wide / 2, rear, graphite, -1);
    this.slab(0, wide, [0.5, 1.22], [1.28, deskHeight], white);
    this.slab(0, wide, [1.2, 1.235], [1.265, deskHeight + 0.004], {
      colour: team.colour,
      glow: 1.4,
    });
    this.slab(0, wide - 0.1, [1.02, 1.06], [1.262, 1.28], {
      colour: team.colour,
      glow: 3.2,
    });
    const room = (wide - column) / 2 / screensPerSide;
    for (let k = 0; k < 2 * screensPerSide; k++) {
      const side = k < screensPerSide ? -1 : 1;
      const slot = side < 0 ? k : k - screensPerSide;
      const s =
        side < 0
          ? -wide / 2 + (slot + 0.5) * room
          : column / 2 + (slot + 0.5) * room;
      this.console(s, room, channel + k);
    }
  }

  private console(s: number, room: number, channel: number): void {
    const width = room - screenGap;
    [lowerScreen, upperScreen].forEach(([low, high], row) => {
      const [a, b] = [s - width / 2, s + width / 2];
      const depth = 0.045;
      const rear: Point[] = [
        [low[0] - depth, low[1] - 0.015],
        [high[0] - depth, high[1] + 0.015],
      ];
      const face: Point[] = [
        [low[0], low[1] - 0.015],
        [high[0], high[1] + 0.015],
      ];
      this.sweep(a, b, face, black);
      this.sweep(a, b, rear, black, -1);
      this.sweep(a, b, [face[1], rear[1]] as Point[], black);
      this.sweep(a, b, [rear[0], face[0]] as Point[], black);
      this.ends(a, b, face, rear, black);
      this.sign(
        (channel + row * 3) % 8,
        s,
        width - 0.03,
        [
          [low[0] + 0.004, low[1]],
          [high[0] + 0.004, high[1]],
        ],
        ((channel % 6) + 1) * 0.12,
      );
    });
    const keys: Point[] = [
      [1.12, deskHeight],
      [1.12, deskHeight + 0.02],
      [0.9, deskHeight + 0.075],
      [0.9, deskHeight],
    ];
    this.sweep(s - 0.3, s + 0.3, keys, black);
    this.ends(
      s - 0.3,
      s + 0.3,
      keys.slice(1, 3),
      [keys[0], keys[3]] as Point[],
      black,
    );
    for (let row = 0; row < 2; row++)
      this.slab(
        s,
        0.44,
        [0.96 + row * 0.07, 1 + row * 0.07],
        [deskHeight + 0.04, deskHeight + 0.066 - row * 0.016],
        graphite,
      );
    this.slab(
      s + 0.25,
      0.03,
      [0.98, 1.02],
      [deskHeight + 0.04, deskHeight + 0.068],
      led,
    );
  }

  stool(s: number, seat: number, lateral: number, team: Paint): void {
    const floor = plinthHeight;
    this.slab(
      s,
      0.36,
      [lateral - 0.18, lateral + 0.18],
      [floor, floor + 0.02],
      black,
    );
    this.slab(
      s,
      0.055,
      [lateral - 0.0275, lateral + 0.0275],
      [floor, seat - 0.07],
      alloy,
    );
    this.slab(
      s,
      0.34,
      [lateral - 0.3, lateral - 0.27],
      [floor + 0.22, floor + 0.25],
      alloy,
    );
    this.slab(
      s,
      0.03,
      [lateral - 0.29, lateral],
      [floor + 0.22, floor + 0.245],
      alloy,
    );
    const pad: Point[] = [
      [lateral - 0.2, seat - 0.07],
      [lateral + 0.19, seat - 0.07],
      [lateral + 0.24, seat + 0.02],
      [lateral + 0.27, seat + 0.33],
      [lateral + 0.225, seat + 0.34],
      [lateral + 0.18, seat + 0.04],
      [lateral + 0.13, seat],
      [lateral - 0.2, seat],
      [lateral - 0.2, seat - 0.07],
    ];
    const [a, b] = [s - 0.21, s + 0.21];
    this.sweep(a, b, pad, black);
    this.ends(
      a,
      b,
      pad.slice(0, 5),
      [pad[7], pad[7], pad[6], pad[5], pad[4]] as Point[],
      black,
    );
    this.slab(
      s,
      0.16,
      [lateral + 0.262, lateral + 0.272],
      [seat + 0.19, seat + 0.25],
      team,
    );
  }

  gear(side: number, team: Paint): void {
    const s = side * (this.half + 0.85);
    this.slab(s, 0.86, [0.52, 1.06], [0.05, 0.86], white);
    this.slab(s, 0.88, [0.5, 1.08], [0.86, 0.9], team);
    for (let k = 0; k < 6; k++)
      this.slab(
        s,
        0.62,
        [1.06, 1.075],
        [0.2 + k * 0.09, 0.24 + k * 0.09],
        graphite,
      );
    for (const foot of [-0.34, 0.34])
      this.slab(s + foot, 0.09, [0.56, 1.02], [0, 0.05], rubber);
    const other = side * (this.half + 1.75);
    this.slab(other, 0.7, [0.5, 1], [0, 0.62], graphite);
    this.slab(other, 0.72, [0.49, 1.01], [0.56, 0.6], alloy);
    for (const [offset, reach] of [
      [0.42, 2.6],
      [0.45, 3.4],
      [0.48, 5.2],
    ] as const)
      this.slab(
        side * (this.half + reach / 2 - 0.1),
        reach,
        [offset, offset + 0.025],
        [0, 0.028],
        rubber,
      );
    for (const height of [0.7, 0.95, 1.2])
      this.slab(
        side * (this.half + 0.04),
        0.05,
        [0.5, 0.72],
        [height, height + 0.03],
        rubber,
      );
  }

  mast(side: number): void {
    const s = side * (this.half - 0.35);
    this.slab(s, 0.04, [0.68, 0.72], [2.85, 4.7], alloy);
    for (const [height, reach] of [
      [3.5, 0.5],
      [4.2, 0.34],
    ] as const)
      this.slab(s, reach, [0.69, 0.71], [height, height + 0.02], alloy);
    this.slab(-s, 0.42, [0.72, 1.02], [2.9, 3.1], white);
  }
}

function colourOf({ team }: TeamBox): Paint {
  const value = Number.parseInt(team.colour.slice(1), 16);
  return {
    colour: [16, 8, 0].map((shift) =>
      Math.pow(((value >> shift) & 255) / 255, 1.6),
    ),
    glow: 0.12,
  };
}

export function pitWallStand(g: PitLayout, unit: TeamBox): void {
  const { stand }: PlatformLane = g.lane;
  if (!stand) return;
  const { width, seats, seatHeight, seatLateral } = stand;
  const colour = colourOf(unit);
  const { index, garage } = unit.team;
  const made = new PitStand(g, unit.s, width / 2 + wing + 0.04);
  made.shell(colour, tiles.garage + garage);
  made.desk(colour, index);
  for (let k = 0; k < seats; k++)
    made.stool(
      ((k + 0.5) / seats - 0.5) * width,
      seatHeight,
      seatLateral,
      colour,
    );
  const side = garage % 2 ? -1 : 1;
  made.gear(side, colour);
  made.mast(side);
}

function hoop(g: PitLayout, s: number, lateral: number, step: number): void {
  const half = hoopWidth / 2;
  const top = hoopHeight;
  const arc = [0.25, 0.5, 0.75].map((t) => (t * Math.PI) / 2);
  const path: [number, number][] = [
    [-half, 0],
    [-half, top - hoopCorner],
    ...arc.map((a): [number, number] => [
      -half + hoopCorner * (1 - Math.cos(a)),
      top - hoopCorner * (1 - Math.sin(a)),
    ]),
    [-half + hoopCorner, top],
    [half - hoopCorner, top],
    ...arc.map((a): [number, number] => [
      half - hoopCorner * (1 - Math.sin(a)),
      top - hoopCorner * (1 - Math.cos(a)),
    ]),
    [half, top - hoopCorner],
    [half, 0],
  ];
  const at = g.at(s);
  const forward = [-at.lz, 0, at.lx];
  const across = [at.lx, 0, at.lz];
  const origin = g.point(at, lateral, step);
  const first = g.steel.count;
  path.forEach(([x, h], k) => {
    const [px, ph] = path[Math.max(0, k - 1)] ?? [x, h];
    const [nx, nh] = path[Math.min(path.length - 1, k + 1)] ?? [x, h];
    const size = Math.hypot(nx - px, nh - ph);
    const [tx, th] = [(nx - px) / size, (nh - ph) / size];
    for (let j = 0; j < hoopSides; j++) {
      const turn = (j / hoopSides) * 2 * Math.PI;
      const [c, d] = [Math.cos(turn), Math.sin(turn)];
      const normal = [0, 1, 2].map(
        (i) =>
          (across[i] ?? 0) * c +
          ((forward[i] ?? 0) * -th + (i === 1 ? tx : 0)) * d,
      );
      g.steel.vertex(
        [0, 1, 2].map(
          (i) =>
            (origin[i] ?? 0) +
            (forward[i] ?? 0) * x +
            (i === 1 ? h : 0) +
            (normal[i] ?? 0) * hoopRadius,
        ),
        normal,
        light(galvanised),
      );
    }
  });
  for (let k = 0; k + 1 < path.length; k++)
    for (let j = 0; j < hoopSides; j++) {
      const a = first + k * hoopSides + j;
      const b = first + k * hoopSides + ((j + 1) % hoopSides);
      g.steel.quad(a, b, b + hoopSides, a + hoopSides);
    }
}

function gutter(g: PitLayout, from: number, to: number, edge: number): void {
  const rows = Math.ceil((to - from) / 4);
  const lanes: [number, number, Paint][] = [
    [drain[0], drain[1], grate],
    [drain[0] - 0.02, drain[0] + 0.02, alloy],
    [drain[1] - 0.02, drain[1] + 0.02, alloy],
  ];
  for (const [near, far, paint] of lanes) {
    const first = g.steel.count;
    const lift = paint === grate ? 0.022 : 0.026;
    for (let k = 0; k <= rows; k++) {
      const at = g.at(from + ((to - from) * k) / rows);
      for (const lateral of [near, far])
        g.steel.vertex(
          g.point(at, edge + lateral, lift),
          [0, 1, 0],
          light(paint),
        );
    }
    g.steel.grid(rows + 1, 2, first);
  }
}

export function pitWallPlatform(g: PitLayout): void {
  const {
    garageStart,
    garageEnd,
    pitWall,
    pitWallDeck,
    pitWallStep,
  }: PlatformLane = g.lane;
  if (pitWallDeck === undefined || pitWallStep === undefined) return;
  const from = garageStart + deckRamp;
  const to = from + wrap(garageEnd - deckRamp - from, g.track.length);
  const edge = pitWall + pitWallDeck;
  const count = Math.floor((to - from) / hoopPitch);
  for (let k = 0; k < count; k++)
    hoop(g, from + (k + 0.5) * hoopPitch, edge - hoopInset, pitWallStep);
  gutter(g, from, to, edge);
}
