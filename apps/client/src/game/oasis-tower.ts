import plan from "../../../../content/tracks/pearl-oasis/stands.json";
import { type Coat, hash, Kit, type Vec } from "./oasis-stands-kit.ts";
import {
  concrete,
  dark,
  galvanised,
  lamp,
  membrane,
  redSeat,
  sandstone,
  underside,
  white,
} from "./oasis-stands-paint.ts";
import { palm } from "./oasis-pit-paddock.ts";
import { Block } from "./oasis-pit-plan.ts";
import { border } from "./oasis-pit-gardens.ts";
import { pennant } from "./oasis-stands-fans.ts";
import type { OasisSite } from "./oasis-site.ts";
import { Builder, type Part } from "./training-layout.ts";

const turn = Math.PI * 2;
const segments = 96;
const floors = 9;
const lobby = 6.2;
const storey = 4.4;
const roofLevel = lobby + floors * storey;
const glassRadius = 12.9;
const bandRadius = 14.6;
const petals = 14;
const mullions = 64;
const panels = 32;
const tired = 0.035;

const towerGlass: Coat = {
  colour: [0.03, 0.052, 0.062],
  glow: 0,
  gloss: 1,
  light: 0.3,
};
const blind: Coat = { colour: [0.2, 0.19, 0.165], glow: 0.03, gloss: 1 };
const lobbyGlass: Coat = {
  colour: [0.04, 0.06, 0.07],
  glow: 0,
  gloss: 1,
  light: 0.75,
};
const silver: Coat = { colour: [0.58, 0.6, 0.61], glow: 0.05 };
const shade: Coat = { colour: [0.36, 0.38, 0.4], glow: 0.04 };
const ledBand: Coat = {
  colour: [0.58, 0.6, 0.61],
  glow: 0,
  gloss: 0.61,
  light: 1.68,
};
const ledCrown: Coat = { ...membrane, glow: 0.08, gloss: 0.76, light: 1.72 };
const ledCrownInside: Coat = {
  ...underside,
  glow: 0.1,
  gloss: 0.735,
  light: 1.97,
};
const lawn: Coat = { colour: [0.12, 0.26, 0.07], glow: 0.02 };
const asphalt: Coat = { colour: [0.13, 0.13, 0.13], glow: 0.03 };
const paving: Coat = { colour: [0.66, 0.6, 0.5], glow: 0.08 };

class Lathe {
  constructor(
    readonly kit: Kit,
    readonly centre: Vec,
  ) {}

  at(angle: number, r: number, h: number): Vec {
    return [
      this.centre[0] + r * Math.cos(angle),
      this.centre[1] + h,
      this.centre[2] + r * Math.sin(angle),
    ];
  }

  ring(profile: [number, number][], coat: Coat, from = 0, to = turn) {
    const steps = Math.max(4, Math.round((segments * (to - from)) / turn));
    profile.slice(1).forEach(([r1, h1], k) => {
      const [r0, h0] = profile[k] ?? [r1, h1];
      for (let i = 0; i < steps; i++) {
        const a0 = from + ((to - from) * i) / steps;
        const a1 = from + ((to - from) * (i + 1)) / steps;
        this.kit.face(
          [
            this.at(a0, r0, h0),
            this.at(a0, r1, h1),
            this.at(a1, r1, h1),
            this.at(a1, r0, h0),
          ],
          coat,
        );
      }
    });
  }

  disc(r: number, h: number, coat: Coat) {
    for (let i = 0; i < segments; i++) {
      const a0 = (turn * i) / segments;
      const a1 = (turn * (i + 1)) / segments;
      this.kit.face(
        [
          this.at(a0, 0.01, h),
          this.at(a1, 0.01, h),
          this.at(a1, r, h),
          this.at(a0, r, h),
        ],
        coat,
      );
    }
  }
}

function toned(coat: Coat, by: number): Coat {
  const [r, g, b] = coat.colour;
  return { ...coat, colour: [r * by, g * by, b * by] };
}

function floorBand(lathe: Lathe, y: number, level: number) {
  const age = 0.95 + hash(level * 7.3 + 2) * 0.1;
  for (let i = 0; i < panels; i++) {
    const from = (turn * i) / panels;
    const to = (turn * (i + 1)) / panels;
    const own = hash(level * 57 + i * 3.1);
    const power = own < tired ? 0.4 : 0.94 + own * 0.12;
    lathe.ring(
      [
        [bandRadius + 0.019, y + 0.091],
        [bandRadius + 0.019, y + 0.367],
      ],
      { ...ledBand, gloss: 0.684, light: 1.27 * age * power },
      from,
      to,
    );
    lathe.ring(
      [
        [bandRadius, y - 0.18],
        [bandRadius, y + 0.38],
        [bandRadius - 0.12, y + 0.6],
        [bandRadius - 0.35, y + 0.68],
        [glassRadius - 0.1, y + 0.68],
      ],
      toned(silver, 0.93 + hash(level * 31 + i * 1.7) * 0.1),
      from,
      to,
    );
  }
  lathe.ring(
    [
      [glassRadius - 0.1, y - 0.55],
      [bandRadius - 0.45, y - 0.55],
      [bandRadius - 0.1, y - 0.42],
      [bandRadius, y - 0.18],
    ],
    { ...ledBand, light: 0.33 },
  );
  lathe.ring(
    [
      [bandRadius - 0.38, y + 0.68],
      [bandRadius - 0.38, y + 1.12],
    ],
    shade,
  );
}

function paneCoat(level: number, pane: number): Coat {
  const room = Math.floor((pane + hash(level * 11.3) * 4) / 4);
  const lit = hash(level * 131 + room * 7);
  const light = lit < 0.5 ? 0.016 : lit < 0.85 ? 0.119 : 0.361;
  const own = hash(level * 17 + pane * 2.9);
  return {
    ...toned(towerGlass, 0.8 + own * 0.45),
    light: light * (0.75 + own * 0.5),
  };
}

function blindDrop(level: number, pane: number): number {
  const room = Math.floor(pane / 4);
  const used = hash(level * 41 + room * 5.3);
  const own = hash(level * 23 + pane * 1.3);
  if (used < 0.62 || own < 0.25) return 0;
  return used > 0.93 ? 0.96 : 0.18 + own * 0.42;
}

function glazing(lathe: Lathe, y0: number, y1: number, level: number) {
  for (let i = 0; i < mullions; i++) {
    const a0 = (turn * i) / mullions;
    const a1 = (turn * (i + 1)) / mullions;
    const coat = paneCoat(level, i);
    const drop = y1 - (y1 - y0) * blindDrop(level, i);
    const pane = (low: number, high: number, paint: Coat) => {
      lathe.kit.face(
        [
          lathe.at(a0, glassRadius, low),
          lathe.at(a0, glassRadius, high),
          lathe.at(a1, glassRadius, high),
          lathe.at(a1, glassRadius, low),
        ],
        paint,
      );
    };
    pane(y0, drop, coat);
    if (drop < y1)
      pane(drop, y1, {
        ...toned(blind, 0.85 + hash(i * 3.7 + level) * 0.25),
        light: (coat.light ?? 0) * 0.45,
      });
    lathe.kit.beam(
      lathe.at(a0, glassRadius + 0.04, y0),
      lathe.at(a0, glassRadius + 0.04, y1),
      0.09,
      shade,
    );
  }
  const rail: Vec[] = [];
  for (let i = 0; i <= mullions; i++)
    rail.push(lathe.at((turn * i) / mullions, glassRadius + 0.06, y0 + 1.05));
  lathe.kit.path(rail, 0.06, shade);
}

function crown(lathe: Lathe, kit: Kit) {
  const y = roofLevel + 0.68;
  lathe.ring(
    [
      [glassRadius - 0.2, y],
      [glassRadius - 0.2, y + 1.3],
      [glassRadius - 0.6, y + 1.3],
    ],
    silver,
  );
  lathe.disc(glassRadius - 0.6, y + 1.3, concrete);
  const span = turn / petals;
  const roof = y + 1.3;
  const peakR = glassRadius - 1.2;
  const peakH = roof + 5.2;
  const outR = bandRadius + 1.9;
  for (let i = 0; i < petals; i++) {
    const mid = (i + 0.5) * span;
    const outer = (u: number, v: number): Vec => {
      const across = u - 0.5;
      const angle = mid + across * span * (1 - v);
      const lip = 1.7 * Math.sin(Math.PI * u) ** 1.5;
      const r =
        outR -
        (outR - peakR) * v ** 0.85 -
        0.6 * Math.sin(Math.PI * u) * (1 - v);
      const h = roof + 0.9 + lip * (1 - v) + (peakH - roof - 0.9) * v ** 1.25;
      return lathe.at(angle, r, h);
    };
    const inner = (u: number, v: number): Vec => {
      const angle = mid + (u - 0.5) * span * v;
      const r = peakR - (peakR - 6.5) * v;
      return lathe.at(angle, r, peakH - (peakH - roof - 1.4) * v ** 0.8);
    };
    kit.surface((u, v) => outer(1 - u, v), 8, 8, ledCrown, ledCrownInside);
    kit.surface(inner, 6, 5, ledCrown, ledCrownInside);
    const apex = lathe.at(mid, peakR, peakH);
    kit.beam(
      lathe.at(mid, peakR, roof),
      [apex[0], apex[1] + 4.4, apex[2]],
      0.16,
      white,
    );
    kit.beam(
      lathe.at(mid, peakR, peakH - 0.4),
      lathe.at(mid, peakR, peakH + 0.7),
      0.6,
      white,
    );
    const hook = lathe.at(i * span, outR + 0.1, roof + 0.85);
    kit.beam(lathe.at(i * span, bandRadius - 0.4, roof), hook, 0.14, white);
    kit.beam(hook, lathe.at(i * span, outR + 0.1, roof + 1.5), 0.08, white);
    kit.beam(hook, [apex[0], apex[1] + 3.6, apex[2]], 0.035, galvanised);
  }
  const box: [number, number, number, number] = [-11, 7, -7, 7];
  const top = roof;
  const [x0, x1, z0, z1] = box;
  const c = lathe.centre;
  kit.block(
    [c[0] + (x0 + x1) / 2, c[1] + top + 1.6, c[2] + (z0 + z1) / 2],
    [(x1 - x0) / 2, 1.6, (z1 - z0) / 2],
    [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ],
    shade,
  );
  for (let k = 0; k < 9; k++)
    kit.block(
      [c[0] + x0 + 1 + k * 2, c[1] + top + 3.4, c[2]],
      [0.7, 0.2, 6.4],
      [
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, 1],
      ],
      galvanised,
    );
  const mast = c[1] + top + 3.2;
  kit.beam(
    [c[0] + 3, mast, c[2] + 3],
    [c[0] + 3, mast + 11, c[2] + 3],
    0.22,
    white,
  );
  const flagAt = (u: number, v: number): Vec => [
    c[0] + 3 + 5.6 * u,
    mast + 10.6 - 3.4 * v - 0.25 * u,
    c[2] + 3 + 0.5 * Math.sin(u * 6 - v) * u,
  ];
  kit.surface((u, v) => flagAt(u * 0.27, v), 2, 4, white, white);
  kit.surface((u, v) => flagAt(0.27 + 0.73 * u, v), 6, 4, redSeat, redSeat);
}

function gardens(lathe: Lathe) {
  for (const r of [31.4, 39.03])
    lathe.ring(
      [
        [r + 0.12, 0.039],
        [r, 0.039],
      ],
      white,
    );
  for (let j = 0; j < 72; j++) {
    const a = (j * turn) / 72;
    lathe.ring(
      [
        [35.27, 0.036],
        [35.1, 0.036],
      ],
      white,
      a,
      a + 0.031,
    );
  }
  for (let k = 0; k < 20; k++) {
    const a = 0.94 + k * 0.23;
    const r = 28.81;
    const p = lathe.at(a, r, 0.13);
    const h = 2.25 + hash(k * 5) * 1.55;
    const at = (x: number, y: number, z: number): Vec => [
      p[0] + x,
      p[1] + y,
      p[2] + z,
    ];
    const kit = lathe.kit;
    const root = at(0, h, 0);
    kit.beam(p, root, 0.167, sandstone);
    for (let i = 0; i < 10; i++) {
      const b = i * 2.4 + a;
      const x = Math.cos(b),
        z = Math.sin(b);
      const y = h + 0.46 + hash(k * 31 + i) * 0.42;
      const mid = at(x * 0.68, y, z * 0.68);
      const end = at(x * 1.58, h - 0.73 + hash(5 * i + k), z * 1.58);
      const side = at(x * 0.68 - z * 0.23, y - 0.11, z * 0.68 + x * 0.23);
      const other = at(x * 0.68 + z * 0.23, y - 0.11, z * 0.68 - x * 0.23);
      const leaf = { ...lawn, glow: 0.055 + hash(i) * 0.16 };
      for (const s of [side, other]) {
        kit.facing([root, s, end, mid], leaf, true);
        kit.facing([root, s, end, mid], leaf, false);
      }
    }
    for (let i = 0; i < 10; i++) {
      const b = (i * turn) / 10,
        c = ((i + 1) * turn) / 10;
      const v = (t: number, y: number) =>
        at(Math.cos(t) * 0.9, y, Math.sin(t) * 0.9);
      kit.beam(v(b, 0.087), v(c, 0.087), 0.19, concrete);
    }
    kit.beam(at(-0.35, 0, 0), at(-0.35, 0.18, 0), 0.16, lamp);
  }
}
function base(lathe: Lathe, kit: Kit) {
  lathe.ring(
    [
      [glassRadius + 1.4, -0.3],
      [glassRadius + 1.4, 0.25],
      [0.5, 0.25],
    ],
    paving,
  );
  lathe.ring(
    [
      [11.6, 0.25],
      [11.6, lobby - 0.55],
    ],
    lobbyGlass,
  );
  for (let i = 0; i < 24; i++) {
    const a = (turn * i) / 24;
    kit.beam(
      lathe.at(a, 11.7, 0.25),
      lathe.at(a, 11.7, lobby - 0.55),
      0.14,
      shade,
    );
    kit.beam(
      lathe.at(a, glassRadius - 0.6, 0.25),
      lathe.at(a, glassRadius - 0.6, lobby - 0.55),
      0.6,
      silver,
    );
  }
  lathe.ring(
    [
      [45, -0.4],
      [45, 0.12],
      [39.4, 0.12],
      [39.4, 0.02],
    ],
    lawn,
  );
  lathe.ring(
    [
      [39.4, 0.02],
      [31, 0.02],
    ],
    asphalt,
  );
  lathe.ring(
    [
      [31, 0.02],
      [31, 0.12],
      [glassRadius + 1.4, 0.12],
    ],
    lawn,
  );
  lathe.ring(
    [
      [27, 0.13],
      [24, 0.13],
    ],
    paving,
  );
  lathe.ring(
    [
      [45.3, -0.3],
      [45.3, 0.3],
      [44.7, 0.3],
      [44.7, 0.12],
    ],
    concrete,
  );
  for (let i = 0; i < 28; i++) {
    const a = (turn * i) / 28;
    const p = lathe.at(a, 25.5, 0.13);
    kit.beam(p, [p[0], p[1] + 0.9, p[2]], 0.18, dark);
    kit.face(
      [
        [p[0] - 0.12, p[1] + 0.95, p[2] - 0.12],
        [p[0] - 0.12, p[1] + 0.95, p[2] + 0.12],
        [p[0] + 0.12, p[1] + 0.95, p[2] + 0.12],
        [p[0] + 0.12, p[1] + 0.95, p[2] - 0.12],
      ],
      lamp,
    );
  }
  lathe.ring(
    [
      [22.5, 0.12],
      [22.5, 6.4],
      [22.2, 6.6],
    ],
    lobbyGlass,
    -0.75,
    0.75,
  );
  lathe.ring(
    [
      [22.2, 6.6],
      [bandRadius - 0.3, 6.6],
    ],
    silver,
    -0.75,
    0.75,
  );
  for (let a = -0.75; a <= 0.751; a += 0.125)
    kit.beam(lathe.at(a, 22.6, 0.12), lathe.at(a, 22.6, 6.6), 0.25, silver);
}

function tents(lathe: Lathe, kit: Kit) {
  const c = lathe.centre;
  const front = 21;
  for (const dx of [-5.6, 5.6]) {
    const peak: Vec = [c[0] + dx, c[1] + 10.2, c[2] + front];
    const corners: Vec[] = [
      [c[0] + dx - 5.4, c[1] + 4.2, c[2] + front - 5.4],
      [c[0] + dx + 5.4, c[1] + 4.2, c[2] + front - 5.4],
      [c[0] + dx + 5.4, c[1] + 4.2, c[2] + front + 5.4],
      [c[0] + dx - 5.4, c[1] + 4.2, c[2] + front + 5.4],
    ];
    for (let k = 0; k < 4; k++) {
      const a = corners[k] ?? peak;
      const b = corners[(k + 1) % 4] ?? peak;
      kit.surface(
        (u, v) => {
          const edge: Vec = [
            a[0] + (b[0] - a[0]) * u,
            a[1] + 0.9 * Math.sin(Math.PI * u) * (1 - v),
            a[2] + (b[2] - a[2]) * u,
          ];
          const w = v ** 0.7;
          return [
            edge[0] + (peak[0] - edge[0]) * w,
            edge[1] + (peak[1] - edge[1]) * v ** 1.6,
            edge[2] + (peak[2] - edge[2]) * w,
          ];
        },
        6,
        6,
        membrane,
        underside,
      );
      kit.beam([a[0], c[1] - 0.2, a[2]], a, 0.2, white);
    }
    kit.beam(
      [peak[0], peak[1] - 5, peak[2]],
      [peak[0], peak[1] + 0.8, peak[2]],
      0.16,
      white,
    );
  }
}

function avenue(lathe: Lathe, site: OasisSite) {
  const greens = new Builder(2),
    stone = new Builder(3);
  for (let i = 0; i < 22; i++) {
    const angle = (i * turn) / 22 + 0.209;
    const [x, , z] = lathe.at(angle, 42.18, 0);
    const base: Vec = [
      x,
      Math.max(site.ground(x, z), lathe.centre[1] + 0.115),
      z,
    ];
    const frame = (mesh: Builder) =>
      new Block(
        mesh,
        base,
        [-Math.sin(angle), Math.cos(angle)],
        [Math.cos(angle), Math.sin(angle)],
      );
    const plant = frame(stone),
      leaf = frame(greens);
    palm(plant, leaf, 0, 0, 187 + i);
    if (i % 3 !== 1) border(plant, leaf, [1.5, 5.62], 0.11);
    if (i % 2 === 0) pennant(lathe.kit, plant.at(-2.8, 0, 0), i, 9.78);
    lathe.kit.glow(plant.at(0.54, -0.56, 0.59), 2, 0.53, 0.24);
  }
  return [
    stone.part("oasis garden court", "track oasis pit paint"),
    greens.part("oasis arrival palms", "track oasis pit leaves"),
  ];
}

export function oasisTowerParts(site: OasisSite): Part[] {
  const haze = new Builder(3);
  const kit = new Kit(new Builder(3), haze);
  const [x = 0, z = 0] = plan.tower.centre;
  const lathe = new Lathe(kit, [x, site.ground(x, z), z]);
  base(lathe, kit);
  gardens(lathe);
  for (let level = 0; level < floors; level++) {
    const y = lobby + level * storey;
    floorBand(lathe, y, level);
    for (let arc = 0; arc < 32; arc++) {
      const a = (arc * turn) / 32;
      kit.glow(lathe.at(a, bandRadius + 0.13, y + 0.19), 3.35, 0.125, 1.43);
    }
    glazing(lathe, y + 0.68, y + storey - 0.55, level);
  }
  floorBand(lathe, roofLevel, floors);
  crown(lathe, kit);
  tents(lathe, kit);
  return [
    kit.mesh.part("tower", "track oasis stands"),
    ...avenue(lathe, site),
    haze.part("oasis tower lighting", "track oasis light haze"),
  ];
}
