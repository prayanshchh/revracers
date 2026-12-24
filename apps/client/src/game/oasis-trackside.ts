import {
  Builder,
  type Station,
  place,
  type Part,
  roadEdge,
} from "./training-layout.ts";
import { Kit, type Vec, type Coat } from "./oasis-stands-kit.ts";
import {
  dark,
  galvanised,
  white,
  redSeat,
  yellow,
} from "./oasis-stands-paint.ts";
import { barrierDistance } from "./open-corner.ts";
import type { OasisSite } from "./oasis-site.ts";
import { wallAt } from "./street-layout.ts";
import { drum } from "./street-pit.ts";

const orange: Coat = { colour: [0.93, 0.157, 0.012], glow: 0.16 };
const lens: Coat = {
  colour: [0.012, 0.025, 0.04],
  glow: 0.05,
  gloss: 1,
  light: 0.02,
};
const postRed: Coat = { colour: [0.8, 0.03, 0.04], glow: 0.12 };
const postRadius = 0.06;
const postBands: [number, Coat][] = [
  [0.22, postRed],
  [0.18, white],
  [0.2, postRed],
  [0.18, white],
  [0.34, postRed],
];
const apexes: [number, number][] = [
  [743, -9.9],
  [840, 10.4],
  [1533, -15.2],
  [2276, -9.4],
  [2744, 8],
];
const optic: Coat = { colour: [0.12, 0.85, 0.55], glow: 1.1 };

class Frame {
  readonly axes: Vec[];
  readonly foot: Vec;
  constructor(
    readonly kit: Kit,
    site: OasisSite,
    station: Station,
    lateral: number,
  ) {
    const [x = 0, , z = 0] = place(station, lateral);
    this.foot = [x, site.ground(x, z), z];
    this.axes = [
      [station.lx, 0, station.lz],
      [0, 1, 0],
      [-station.lz, 0, station.lx],
    ];
  }
  at([x, y, z]: Vec): Vec {
    const [left, , along] = this.axes;
    return [
      this.foot[0] + x * (left?.[0] ?? 0) + z * (along?.[0] ?? 0),
      this.foot[1] + y,
      this.foot[2] + x * (left?.[2] ?? 0) + z * (along?.[2] ?? 0),
    ];
  }
  block(p: Vec, half: Vec, paint: Coat) {
    this.kit.block(this.at(p), half, this.axes, paint);
  }
  rail(a: Vec, b: Vec, size = 0.055, paint = galvanised) {
    this.kit.beam(this.at(a), this.at(b), size, paint);
  }
}

function television(f: Frame, sign: number, h: number) {
  for (const a of [-1, 1]) {
    for (const b of [-1, 1]) {
      f.block([a, h / 2 - 0.1, b], [0.064, h / 2 + 0.24, 0.064], galvanised);
      f.block([a, 0.1, b], [0.24, 0.16, 0.24], dark);
      f.rail([a, h, b], [a, h + 1.06, b]);
      for (const v of [0.55, 1.04]) {
        f.rail([a, h + v, b], [-a, h + v, b], 0.037);
        f.rail([a, h + v, b], [a, h + v, -b], 0.037);
      }
    }
    for (let i = 0; i < 3; i++) {
      const low = (h * i) / 3,
        high = (h * (i + 1)) / 3;
      f.rail([a, low, -1], [a, high, 1]);
      f.rail([a, low, 1], [a, high, -1]);
      f.rail([-1, low, a], [1, high, a]);
      f.rail([1, low, a], [-1, high, a]);
      f.rail([-1, high, a], [1, high, a], 0.08);
      f.rail([a, high, -1], [a, high, 1], 0.08);
    }
    f.rail([1.12 * sign, 0, a * 0.31], [1.12 * sign, h + 0.9, a * 0.31], 0.04);
    f.rail([a, h, 1], [a, h + 2.4, 1]);
  }
  for (let y = 0.22; y < h; y += 0.28)
    f.rail([1.12 * sign, y, -0.31], [1.12 * sign, y, 0.31], 0.026);
  f.block([0, h, 0], [1.14, 0.085, 1.14], dark);
  f.block([0, h + 2.4, 0.39], [1.2, 0.065, 0.86], white);
  for (const b of [-1, 1]) f.rail([b, h + 1.7, 1], [b, h + 2.4, -0.28]);
  for (let i = 0; i < 3; i++) {
    const a = (i * Math.PI * 2) / 3;
    f.rail(
      [-sign * 0.32, h + 1.23, -0.27],
      [Math.cos(a) * 0.5 - sign * 0.32, h + 0.09, Math.sin(a) * 0.5 - 0.27],
      0.065,
      dark,
    );
  }
  f.block([-sign * 0.32, h + 1.44, -0.35], [0.24, 0.22, 0.47], white);
  f.block([-sign * 0.32, h + 1.43, -0.94], [0.21, 0.19, 0.17], dark);
  f.block([-sign * 0.32, h + 1.43, -1.12], [0.16, 0.14, 0.018], lens);
  f.block([-sign * 0.32, h + 1.73, -0.46], [0.07, 0.06, 0.07], redSeat);
}

function marshal(f: Frame, sign: number) {
  for (const end of [-1, 1]) {
    f.block([-sign * 1.133, 1.24, end * 0.96], [0.05, 1.23, 0.058], orange);
    f.block([0, 1.77, end * 1.107], [0.82, 0.33, 0.019], lens);
    f.block([0, 1.77, end * 1.135], [0.03, 0.33, 0.021], white);
  }
  f.block([-sign * 1.21, 1.22, 0], [0.16, 0.038, 1.06], orange);
  f.block([0, 2.38, 0], [1.37, 0.12, 1.36], orange);
  f.rail([0, 2.44, 0.8], [0, 3.8, 0.8], 0.026, dark);
  for (const i of [-1, 0, 1]) {
    const z = -0.44 + i * 0.23;
    f.rail([-sign * 1.28, 1.24, z], [-sign * 1.51, 1.98, z], 0.021, dark);
    f.block(
      [-sign * 1.5, 1.8, z],
      [0.05, 0.18, 0.06],
      i < 0 ? redSeat : i === 0 ? yellow : optic,
    );
  }
  f.block([-sign * 1.26, 0.16, 0.67], [0.18, 0.16, 0.16], galvanised);
  f.block([-sign * 1.26, 0.58, 0.67], [0.12, 0.26, 0.12], redSeat);
  f.block([-sign * 1.26, 0.62, 0.67], [0.124, 0.058, 0.124], white);
  f.rail([-sign * 1.26, 0.83, 0.67], [-sign * 1.26, 0.91, 0.8], 0.05, dark);
}

function access(f: Frame, sign: number) {
  for (let k = 0; k < 32; k++) {
    const h = k * 0.25;
    const t = k % 16;
    const z = 0.5 + (k < 16 ? t : 15 - t) * 0.265;
    const x = sign * (k < 16 ? 0.52 : 1.56);
    f.block([x, h + 0.14, z], [0.51, 0.048, 0.14], galvanised);
    if (t % 4 === 0 || t === 15)
      f.rail(
        [x + sign * 0.48, h + 0.14, z],
        [x + sign * 0.48, h + 1.12, z],
        0.045,
      );
  }
  f.block([sign * 1.04, 3.92, 5.1], [1.08, 0.08, 0.55], galvanised);
  for (const x of [0.03, 1, 2.04]) {
    const along = x * sign;
    f.rail([along, -0.32, 5.38], [along, 4, 5.38], 0.11);
    f.rail([along, -0.32, 0.35], [along, 8, 0.35], 0.11);
    const y = x > 1 ? 3.96 : 0.18;
    const a = x > 1 ? 4.6 : 0.35;
    const b = 4.95 - a;
    const end = x > 1 ? 8 : 4;
    f.rail([along, y, a], [along, end, b], 0.11);
    f.rail([along, y + 1, a], [along, end + 1, b], 0.045);
  }
  f.block([sign * 1.04, 8, -0.22], [1.1, 0.08, 0.6], galvanised);
}

function markers(site: OasisSite, kit: Kit, faces: Builder) {
  const panel = (
    station: Station,
    x: number,
    h: number,
    w: number,
    tall: number,
    row: number,
    advance = 0,
  ) => {
    const f = new Frame(kit, site, station, x);
    const p = (a: number, b: number, c: number) =>
      f.at([a, h + b, advance + c]);
    f.block(
      [0, h, advance],
      [w * 0.5 + 0.035, tall * 0.5 + 0.035, 0.055],
      dark,
    );
    const first = faces.count;
    for (const [a, b] of [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ] as const)
      faces.vertex(
        p(w * (0.5 - a), tall * (b - 0.5), -0.059),
        [station.lz, 0, -station.lx],
        [[a, (17 - row + b) / 18]],
      );
    faces.quad(first, first + 1, first + 2, first + 3);
    if (row <= 15) {
      for (const side of [-1, 1])
        kit.beam(
          p(w * 0.32 * side, -h - 0.08, 0.05),
          p(w * 0.32 * side, tall / 2, 0.05),
          0.046,
          galvanised,
        );
    }
  };
  const barrier = barrierDistance(site.track);
  for (const turn of site.track.turns ?? []) {
    const sign = turn.side === "right" ? 1 : -1;
    const station = site.at(turn.distance - 23);
    panel(
      station,
      sign * (barrier(station, sign) - 0.19),
      1.91,
      1.53,
      0.82,
      turn.number - 1,
    );
    if ([1, 4, 11, 14].includes(turn.number)) {
      const far = site.at(turn.distance - 300);
      panel(
        far,
        sign * Math.min(roadEdge(far, sign) + 4.4, wallAt(far, sign) - 1.4),
        0.85,
        1.48,
        0.83,
        15,
      );
    }
  }
  const start = site.at(site.track.startLine);
  for (const sign of [-1, 1]) {
    panel(start, sign * 3.1, 6.17, 2.42, 0.89, sign > 0 ? 16 : 17, -0.53);
    for (const x of [2.19, 4.02]) {
      const f = new Frame(kit, site, start, sign * x);
      f.rail([0, 5.7, -0.43], [0, 6.73, -0.43], 0.087);
    }
  }
}

function apexPosts(site: OasisSite): Part {
  const mesh = new Builder(3);
  for (const [s, lateral] of apexes) {
    const [x = 0, , z = 0] = place(site.at(s), lateral);
    let height = site.ground(x, z);
    for (const [size, paint] of postBands) {
      drum(mesh, [x, height, z], postRadius, size, paint);
      height += size;
    }
  }
  return mesh.part("oasis apex posts", "track oasis stands");
}

export function fieldEquipment(
  site: OasisSite,
  platforms: [Station, number][],
  posts: [Station, number][],
): Part[] {
  const kit = new Kit(new Builder(3));
  for (const [station, lateral] of posts)
    marshal(new Frame(kit, site, station, lateral), Math.sign(lateral));
  for (const [station, lateral] of platforms)
    access(new Frame(kit, site, station, lateral), Math.sign(lateral));
  for (const [s, sign, h] of [
    [629, 1, 6.6],
    [1490, 1, 7.8],
    [1834, -1, 6],
    [2200, 1, 5.7],
    [2695, -1, 6.8],
    [3390, -1, 6.4],
    [4082, 1, 5.2],
    [4830, 1, 7.4],
  ] as const) {
    const station = site.at(s);
    television(
      new Frame(kit, site, station, sign * (wallAt(station, sign) + 3.35)),
      sign,
      h,
    );
  }
  const faces = new Builder(1);
  markers(site, kit, faces);
  return [
    kit.mesh.part("oasis broadcast and safety", "track oasis stands"),
    faces.part("oasis course signs", "track oasis numbers"),
    apexPosts(site),
  ];
}
