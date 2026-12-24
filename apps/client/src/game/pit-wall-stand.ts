import { type BannerPlan, faceBanner, railBanners } from "./pit-banners.ts";
import { block, facet, type Paint } from "./pit-kit.ts";
import { Builder, place, type Station, wrap } from "./training-layout.ts";

export interface WallPlatform {
  wall: number;
  deck: number;
  step: number;
}

export interface PlatformSpan extends WallPlatform {
  from: number;
  to: number;
  ramp: number;
  banners: BannerPlan | null;
}

export interface PlatformData {
  pitWall: number;
  garageStart: number;
  garageEnd: number;
  pitWallDeck?: number;
  pitWallStep?: number;
  deckStart?: number;
  deckEnd?: number;
  deckRamp?: number;
  pitWallBanners?: BannerPlan;
}

type Locate = (s: number) => Station;
type Point = [number, number];
type Leg = [Point, Point, [number, number]];

export const standLength = 7.6;
const defaultStep = 0.3;

const wallBack = 0.6;
const wallThin = 0.4;
const defaultRamp = 20;
const rowEvery = 2;
const nosing = 0.14;
const gutter = 0.05;
const lipTall = 0.09;
const faceAhead = 0.012;
const railInset = 0.06;
const railHeight = 1.05;
const hoop = 2.3;
const hoopEvery = 2.5;
const railRoom = 1;
const boardLength = 2.2;
const boardHeight = 0.95;

const deskDepth = 0.5;
const deskHeight = 0.96;
const kneeRoom = 0.36;
const seatHeight = 0.7;
const seats = 7;
const occupied = [0, 1, 2, 4, 5];
const screens = 6;
const screenWide = 1.12;
const screenTall = 0.38;
const screenRows = 2;
const screenLift = 0.1;
const screenPitch = 0.46;
const roofTop = 2.86;
const roofLip = 2.44;
const archReach = 0.7;
const archRise = 0.8;
const archSteps = 6;
const shell = 0.07;
const fairingDeep = 0.42;
const fairingTip = 0.2;
const fairingWide = 0.16;
const ribWide = 0.06;
const ribHigh = 0.03;
const ribs = 8;

const concrete: Paint = { colour: [0.44, 0.44, 0.43], glow: 0.02 };
const nose: Paint = { colour: [0.72, 0.72, 0.7], glow: 0.03 };
const face: Paint = { colour: [0.5, 0.5, 0.48], glow: 0.03 };
const dark: Paint = { colour: [0.05, 0.053, 0.06], glow: 0 };
const steel: Paint = { colour: [0.52, 0.54, 0.57], glow: 0.05 };
const glazed: Paint = { colour: [0.8, 0.83, 0.86], glow: 0.55 };
const lamp: Paint = { colour: [1, 0.97, 0.9], glow: 4.2 };
const screen: Paint = { colour: [0.02, 0.05, 0.12], glow: 0.5 };
const inks: Paint[] = [
  { colour: [0.75, 0.8, 0.86], glow: 1.1 },
  { colour: [0.1, 0.62, 0.3], glow: 1.1 },
  { colour: [0.72, 0.55, 0.08], glow: 1.1 },
  { colour: [0.55, 0.14, 0.6], glow: 1.1 },
];
const upward = [0, 1, 0];

function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}

export function wallPlatform(pit: PlatformData): PlatformSpan | null {
  if (pit.pitWallDeck === undefined) return null;
  return {
    wall: pit.pitWall,
    deck: pit.pitWallDeck,
    step: pit.pitWallStep ?? defaultStep,
    from: pit.deckStart ?? pit.garageStart,
    to: pit.deckEnd ?? pit.garageEnd,
    ramp: pit.deckRamp ?? defaultRamp,
    banners: pit.pitWallBanners ?? null,
  };
}

export function solidDepth(
  { deck, from, to, ramp }: PlatformSpan,
  length: number,
  s: number,
): number {
  const inside = Math.min(wrap(s - from, length), wrap(to - s, length));
  if (wrap(s - from, length) > wrap(to - from, length)) return wallThin;
  return wallThin + (deck - wallThin) * smooth(Math.min(inside / ramp, 1));
}

function roomBehind(platform: WallPlatform): [number, number] {
  return [platform.wall + wallBack, platform.wall + platform.deck];
}

export function standSeats(
  platform: WallPlatform,
): { along: number; lateral: number; lift: number }[] {
  const [back] = roomBehind(platform);
  return occupied.map((k) => ({
    along: ((k + 0.5) / seats - 0.5) * (standLength - 0.4),
    lateral: back + deskDepth + kneeRoom,
    lift: platform.step,
  }));
}

export function standScreens(platform: WallPlatform): {
  along: number;
  lateral: number;
  low: number;
  width: number;
  height: number;
  row: number;
  column: number;
}[] {
  const [back] = roomBehind(platform);
  return Array.from({ length: screens * screenRows }, (_, k) => {
    const row = Math.floor(k / screens);
    const column = k % screens;
    return {
      along: ((column + 0.5) / screens - 0.5) * (standLength - 0.4),
      lateral: back + 0.27 - row * 0.05,
      low: platform.step + deskHeight + screenLift + row * screenPitch,
      width: screenWide,
      height: screenTall,
      row,
      column,
    };
  });
}

export function standFascia(platform: WallPlatform): {
  lateral: number;
  low: number;
  tall: number;
} {
  const [, lip] = roomBehind(platform);
  return { lateral: lip, low: platform.step + roofLip - 0.3, tall: 0.24 };
}

function rail(
  builder: Builder,
  at: Locate,
  from: number,
  to: number,
  lateral: number,
  base: number,
): void {
  const middle = at((from + to) / 2);
  const span = to - from;
  for (const h of [0.14, railHeight])
    block(
      builder,
      middle,
      lateral,
      base + h - 0.02,
      [span, 0.045, 0.045],
      steel,
    );
  for (const s of [from + 0.025, to - 0.025])
    block(builder, at(s), lateral, base, [0.045, railHeight, 0.045], steel);
}

function strip(
  builder: Builder,
  rows: { station: Station; inner: number; outer: number }[],
  low: number,
  high: number,
  paint: Paint,
): void {
  for (let k = 0; k + 1 < rows.length; k++) {
    const near = rows[k];
    const far = rows[k + 1];
    if (!near || !far) continue;
    facet(
      builder,
      [
        place(near.station, near.inner, high),
        place(near.station, near.outer, low),
        place(far.station, far.outer, low),
        place(far.station, far.inner, high),
      ],
      low === high ? upward : [near.station.lx, 0, near.station.lz],
      paint,
    );
  }
}

function solidRows(at: Locate, length: number, span: PlatformSpan) {
  const reach = wrap(span.to - span.from, length);
  const count = Math.max(2, Math.round(reach / rowEvery) + 1);
  return Array.from({ length: count }, (_, k) => {
    const s = span.from + (k * reach) / (count - 1);
    return { station: at(s), s, depth: solidDepth(span, length, s) };
  }).filter((row) => row.depth > wallBack);
}

export function platformBanners(
  builder: Builder,
  faces: Builder,
  at: Locate,
  length: number,
  span: PlatformSpan,
  stands: number[],
  sign: number,
): void {
  const { wall, deck, step, banners } = span;
  if (banners?.face !== undefined) {
    const rows = solidRows(at, length, span).map(({ station, s, depth }) => ({
      station,
      s,
      lateral: wall + depth + faceAhead,
    }));
    faceBanner(faces, banners.face, rows, step - lipTall, sign);
  }
  const names = banners?.rail ?? [];
  if (names.length === 0) return;
  stands.slice(1).forEach((centre, k) => {
    const last = stands[k] ?? centre;
    const middle = last + wrap(centre - last, length) / 2;
    railBanners(builder, faces, at, names, middle, wall + deck, step, sign);
  });
}

export function platformParts(
  builder: Builder,
  at: Locate,
  length: number,
  span: PlatformSpan,
  stands: number[],
): void {
  const reach = wrap(span.to - span.from, length);
  const rows = solidRows(at, length, span);
  const { wall, step } = span;
  const edges = (inner: (depth: number) => number, outer = 0) =>
    rows.map(({ station, depth }) => ({
      station,
      inner: wall + inner(depth),
      outer: wall + depth + outer,
    }));
  strip(
    builder,
    rows.map(({ station, depth }) => ({
      station,
      inner: wall + wallBack - 0.05,
      outer: wall + Math.max(depth - nosing, wallBack - 0.05),
    })),
    step,
    step,
    concrete,
  );
  strip(
    builder,
    edges((depth) => Math.max(depth - nosing, wallBack - 0.05)),
    step,
    step,
    nose,
  );
  strip(
    builder,
    edges((depth) => depth),
    step - lipTall,
    step,
    nose,
  );
  if (span.banners?.face === undefined)
    strip(
      builder,
      edges((depth) => depth),
      0,
      step - lipTall,
      face,
    );
  strip(
    builder,
    edges((depth) => depth, gutter),
    0.006,
    0.006,
    nose,
  );
  const clear = standLength / 2 + 0.25;
  for (let u = 0; u + hoop < reach; u += hoopEvery) {
    const s = span.from + u;
    const depth = Math.min(
      solidDepth(span, length, s),
      solidDepth(span, length, s + hoop),
    );
    const beside = stands.map(
      (centre) =>
        Math.abs(
          wrap(s + hoop / 2 - centre + length / 2, length) - length / 2,
        ) -
        hoop / 2,
    );
    if (depth < railRoom || beside.some((gap) => gap < clear)) continue;
    rail(builder, at, s, s + hoop, wall + depth - railInset, step);
  }
}

export function railBoards(
  builder: Builder,
  at: Locate,
  { wall, deck, step }: WallPlatform,
  centre: number,
  colour: number[],
): void {
  const team: Paint = { colour, glow: 0.2 };
  for (const side of [-1, 1]) {
    const station = at(
      centre + side * (standLength / 2 + 0.15 + boardLength / 2),
    );
    const lateral = wall + deck - 0.13;
    for (const [low, tall, deep, paint] of [
      [step, boardHeight, 0.05, dark],
      [step + 0.12, 0.18, 0.12, team],
      [step + boardHeight - 0.05, 0.05, 0.12, steel],
    ] as const)
      block(builder, station, lateral, low, [boardLength, tall, deep], paint);
  }
}

function arch(
  [back, lip]: [number, number],
  thick: number,
  tip: number,
): Point[] {
  const curve = Array.from({ length: archSteps + 1 }, (_, k): Point => {
    const turn = (k / archSteps) * (Math.PI / 2);
    return [
      back + archReach - (archReach - thick) * Math.cos(turn),
      roofTop - archRise + (archRise - thick) * Math.sin(turn),
    ];
  });
  return [[back + thick, 0], ...curve, [lip - 0.04, roofLip - tip]];
}

function sheet(
  builder: Builder,
  ends: [Station, Station],
  [a, b]: [Point, Point],
  base: number,
  outward: [number, number],
  paint: Paint,
): void {
  const [near, far] = ends;
  facet(
    builder,
    [
      place(near, a[0], base + a[1]),
      place(near, b[0], base + b[1]),
      place(far, b[0], base + b[1]),
      place(far, a[0], base + a[1]),
    ],
    [near.lx * outward[0], outward[1], near.lz * outward[0]],
    paint,
  );
}

function legs(profile: Point[]): Leg[] {
  return profile.slice(1).map((b, k) => {
    const a = profile[k] ?? b;
    return [a, b, [a[1] - b[1], b[0] - a[0]]];
  });
}

function fairing(
  builder: Builder,
  outside: Station,
  inside: Station,
  room: [number, number],
  base: number,
  team: Paint,
  deep: Paint,
): void {
  const outer = arch(room, 0, 0);
  const inner = arch(room, fairingDeep, fairingTip);
  const away = [
    outside.x - inside.x,
    outside.y - inside.y,
    outside.z - inside.z,
  ];
  const back = away.map((v) => -v);
  for (let k = 0; k + 1 < outer.length; k++) {
    const quad = [outer[k], inner[k], inner[k + 1], outer[k + 1]];
    for (const [station, normal, paint] of [
      [outside, away, team],
      [inside, back, deep],
    ] as const)
      facet(
        builder,
        quad.map((p) => place(station, p?.[0] ?? 0, base + (p?.[1] ?? 0))),
        normal,
        paint,
      );
  }
  const ends: [Station, Station] = [outside, inside];
  for (const [a, b, slope] of legs(outer))
    sheet(builder, ends, [a, b], base, slope, team);
  for (const [a, b, slope] of legs(inner))
    sheet(builder, ends, [a, b], base, [-slope[0], -slope[1]], team);
}

function roof(
  builder: Builder,
  ends: [Station, Station],
  room: [number, number],
  base: number,
  paints: { outside: Paint; under: Paint },
): Leg | undefined {
  const outside = legs(arch(room, 0, 0)).slice(1);
  const under = legs(arch(room, shell, shell)).slice(1);
  const last = outside.length - 1;
  for (const [k, [a, b, slope]] of outside.entries())
    sheet(
      builder,
      ends,
      [a, b],
      base,
      slope,
      k === last ? glazed : paints.outside,
    );
  for (const [k, [a, b, [x, y]]] of under.entries())
    sheet(
      builder,
      ends,
      [a, b],
      base,
      [-x, -y],
      k === last ? glazed : paints.under,
    );
  return outside.at(-1);
}

function rib(
  builder: Builder,
  pair: [Station, Station],
  [a, b, slope]: Leg,
  base: number,
): void {
  const over: [Point, Point] = [
    [a[0], a[1] + ribHigh],
    [b[0], b[1] + ribHigh],
  ];
  sheet(builder, pair, over, base, slope, dark);
  const [near, far] = pair;
  for (const [station, other] of [
    [near, far],
    [far, near],
  ] as const)
    facet(
      builder,
      [a, b, over[1], over[0]].map((p) => place(station, p[0], base + p[1])),
      [station.x - other.x, 0, station.z - other.z],
      dark,
    );
}

function canopy(
  builder: Builder,
  at: Locate,
  centre: number,
  room: [number, number],
  base: number,
  team: Paint,
  deep: Paint,
): void {
  const half = standLength / 2;
  const inner = half - fairingWide;
  const ends: [Station, Station] = [at(centre - inner), at(centre + inner)];
  const paints = { outside: deep, under: dark };
  const pane = roof(builder, ends, room, base, paints);
  if (pane)
    for (let k = 0; k <= ribs; k++) {
      const x = centre + (k / ribs - 0.5) * (2 * inner - ribWide);
      rib(builder, [at(x - ribWide / 2), at(x + ribWide / 2)], pane, base);
    }
  for (const side of [-1, 1])
    fairing(
      builder,
      at(centre + side * half),
      at(centre + side * inner),
      room,
      base,
      team,
      deep,
    );
}

function readout(
  builder: Builder,
  at: Locate,
  s: number,
  lateral: number,
  low: number,
  seed: number,
): void {
  const room = screenWide - 0.12;
  const rows = 6;
  for (let k = 0; k < rows; k++) {
    const wide = room * (0.35 + 0.6 * ((seed * 5 + k * 7) % 9) * 0.11);
    const paint = inks[(seed + k * (1 + (seed % 3))) % inks.length] ?? screen;
    block(
      builder,
      at(s - (room - wide) / 2),
      lateral - 0.004,
      low + 0.035 + k * 0.055,
      [wide, 0.024, 0.004],
      paint,
    );
  }
}

function desk(
  builder: Builder,
  at: Locate,
  centre: number,
  platform: WallPlatform,
  team: Paint,
  deep: Paint,
): void {
  const [back] = roomBehind(platform);
  const base = platform.step;
  const middle = at(centre);
  const wide = standLength - 0.12;
  block(
    builder,
    middle,
    back + 0.12,
    base,
    [wide, deskHeight + 1.18, 0.1],
    deep,
  );
  block(
    builder,
    middle,
    back + 0.31,
    base,
    [wide, deskHeight - 0.05, 0.28],
    dark,
  );
  block(
    builder,
    middle,
    back + deskDepth / 2 + 0.06,
    base + deskHeight - 0.05,
    [wide, 0.05, deskDepth],
    dark,
  );
  block(
    builder,
    middle,
    back + deskDepth + 0.07,
    base + deskHeight - 0.06,
    [wide, 0.07, 0.03],
    team,
  );
  for (const face of standScreens(platform)) {
    const { along, lateral, low, width, height, row, column } = face;
    const station = at(centre + along);
    block(
      builder,
      station,
      lateral - 0.035,
      low - 0.025,
      [width + 0.06, height + 0.05, 0.05],
      dark,
    );
    block(
      builder,
      station,
      lateral - 0.005,
      low,
      [width, height, 0.02],
      screen,
    );
    readout(
      builder,
      at,
      centre + along,
      lateral + 0.009,
      low,
      7 * row + column,
    );
  }
  for (let k = 0; k < seats; k++) {
    const station = at(
      centre + ((k + 0.5) / seats - 0.5) * (standLength - 0.4),
    );
    const seat = back + deskDepth + kneeRoom;
    block(
      builder,
      station,
      back + 0.4,
      base + deskHeight,
      [0.46, 0.025, 0.17],
      dark,
    );
    block(builder, station, seat, base, [0.34, 0.03, 0.34], steel);
    block(builder, station, seat, base, [0.05, seatHeight - 0.07, 0.05], steel);
    block(
      builder,
      station,
      seat,
      base + seatHeight - 0.08,
      [0.38, 0.07, 0.36],
      dark,
    );
    block(
      builder,
      station,
      seat + 0.2,
      base + seatHeight + 0.04,
      [0.36, 0.26, 0.04],
      dark,
    );
  }
  for (const along of [-2.6, -0.4, 1.9])
    block(
      builder,
      at(centre + along),
      back + 0.47,
      base,
      [0.05, deskHeight - 0.05, 0.05],
      dark,
    );
}

export function pitWallStand(
  builder: Builder,
  at: Locate,
  platform: WallPlatform,
  centre: number,
  colour: number[],
): void {
  const team: Paint = { colour, glow: 0.2 };
  const deep: Paint = { colour: colour.map((v) => v * 0.45), glow: 0.1 };
  const room = roomBehind(platform);
  const [back, lip] = room;
  const base = platform.step;
  desk(builder, at, centre, platform, team, deep);
  canopy(builder, at, centre, room, base, team, deep);
  const middle = at(centre);
  block(
    builder,
    middle,
    lip - 0.012,
    0.04,
    [standLength, base - 0.12, 0.024],
    team,
  );
  block(
    builder,
    middle,
    back + 0.62,
    base + roofTop - 0.17,
    [standLength - 0.5, 0.035, 0.09],
    lamp,
  );
  const valance = standFascia(platform);
  block(
    builder,
    middle,
    valance.lateral - 0.03,
    valance.low - 0.02,
    [standLength - 0.02, valance.tall + 0.06, 0.05],
    team,
  );
  const gate = 0.95;
  const panels = 3;
  const wide = (standLength - 2 * gate) / panels;
  for (let k = 0; k < panels; k++) {
    const from = centre - standLength / 2 + gate + k * wide + 0.06;
    rail(builder, at, from, from + wide - 0.12, lip - railInset, base);
  }
  for (const side of [-1, 1]) {
    const mast = at(centre + side * (standLength / 2 - 0.7));
    block(
      builder,
      mast,
      back + 0.6,
      base + roofTop - 0.06,
      [0.05, side > 0 ? 1.9 : 1.2, 0.05],
      steel,
    );
    block(
      builder,
      mast,
      back + 0.66,
      base + roofTop + (side > 0 ? 1.35 : 0.65),
      side > 0 ? [0.16, 0.42, 0.07] : [0.3, 0.3, 0.12],
      side > 0 ? nose : dark,
    );
  }
  block(
    builder,
    at(centre + 1.1),
    back + 0.72,
    base + roofTop - 0.03,
    [0.7, 0.26, 0.42],
    dark,
  );
}
