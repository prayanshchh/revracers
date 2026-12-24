import type { Frame, Point } from "./desert-frame.ts";
import { type LampSpot, lampGains } from "./desert-lamps.ts";
import {
  type ArtCell,
  bannerCell,
  boardCell,
  cellCorners,
  fasciaCell,
  screenCell,
  screenKinds,
} from "./monza-pit-cells.ts";
import { monzaPit } from "./monza-pit-lane.ts";
import {
  black,
  charcoal,
  lamp,
  type MonzaKit,
  panel,
  scarlet,
  steel,
  white,
} from "./monza-kit.ts";
import { spanRows, type StreetTrack } from "./street-layout.ts";
import {
  boxCentres,
  type CrewSpot,
  drum,
  firstTeamBay,
  type Paint,
  painted,
  teamColour,
  teamOfBay,
} from "./street-pit.ts";
import {
  Builder,
  type Part,
  type Station,
  place,
  stationAt,
  up,
  wrap,
} from "./training-layout.ts";

const wallTop = 1.1;
const wallBody = 0.6;
const thinStrip = 0.4;
const floorHigh = 0.75;
const railHigh = floorHigh + 1.1;
const railBack = 0.05;
const railPost = 2.4;
const baluster = 0.24;
const boardRun = 7;
const fencePitch = 2.6;
const lampPitch = 24.4;

const stand = {
  half: 4,
  roof: 3.2,
  thick: 0.17,
  front: 0.45,
  desk: [0.64, 1.12] as const,
  seats: [-3.2, -1.6, 0, 1.6, 3.2],
  crew: [-3.2, -1.6, 0, 1.6],
  crewLine: 1.5,
};

const concrete: Paint = { colour: [0.5, 0.485, 0.44], glow: 0.03 };
const yellow: Paint = { colour: [0.72, 0.6, 0.02], glow: 0.05 };
const plate: Paint = { colour: [0.075, 0.08, 0.085], glow: 0.02 };
const tread: Paint = { colour: [0.16, 0.165, 0.17], glow: 0.02 };
const zinc: Paint = { colour: [0.42, 0.44, 0.45], glow: 0.03 };
const trunkBlack: Paint = { colour: [0.03, 0.033, 0.04], glow: 0 };
const tarp: Paint = { colour: [0.6, 0.62, 0.64], glow: 0.04 };

const smooth = (t: number) => {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
};

function deckEdge(track: StreetTrack): (s: number) => number {
  const pit = monzaPit(track);
  const { length } = track;
  const span = wrap(pit.deckEnd - pit.deckStart, length);
  return (s) => {
    const u = wrap(s - pit.deckStart, length);
    if (u > span) return pit.pitWall + thinStrip;
    const grown = smooth(Math.min(u, span - u) / pit.deckRamp);
    return pit.pitWall + thinStrip + (pit.pitWallDeck - thinStrip) * grown;
  };
}

function strip(
  mesh: Builder,
  rows: Station[],
  a: (row: Station) => [number, number],
  b: (row: Station) => [number, number],
  normal: (row: Station) => number[],
  paint: Paint,
) {
  const first = mesh.count;
  const finish = painted(paint);
  for (const row of rows)
    for (const [z, h] of [a(row), b(row)])
      mesh.vertex(place(row, -z, h), normal(row), finish);
  mesh.grid(rows.length, 2, first);
}

const toLane = (row: Station) => [-row.lx, 0, -row.lz];
const toTrack = (row: Station) => [row.lx, 0, row.lz];

function coping(kit: MonzaKit) {
  const pit = monzaPit(kit.track);
  const { length } = kit.track;
  const w = pit.pitWall;
  const rows = spanRows(
    kit.list,
    length,
    pit.wallStart,
    wrap(pit.wallEnd - pit.wallStart, length),
    2,
  );
  const line = (z: number, h: number) => (): [number, number] => [z, h];
  const cap = wallTop + 0.09;
  const mesh = kit.metal;
  strip(
    mesh,
    rows,
    line(w - 0.03, wallTop - 0.02),
    line(w - 0.03, cap),
    toTrack,
    yellow,
  );
  strip(mesh, rows, line(w - 0.03, cap), line(w + 0.07, cap), () => up, yellow);
  strip(
    mesh,
    rows,
    line(w + 0.07, cap),
    line(w + 0.38, cap),
    () => up,
    concrete,
  );
  strip(
    mesh,
    rows,
    line(w + 0.38, cap),
    line(w + 0.38, wallTop),
    toLane,
    concrete,
  );
  strip(
    mesh,
    rows,
    line(w + 0.42, wallTop + 0.07),
    line(w + 0.58, wallTop + 0.07),
    () => up,
    black,
  );
  strip(
    mesh,
    rows,
    line(w + 0.58, wallTop + 0.07),
    line(w + 0.58, wallTop),
    toLane,
    black,
  );
}

function platform(kit: MonzaKit, art: Builder) {
  const { track, list } = kit;
  const pit = monzaPit(track);
  const { length } = track;
  const edge = deckEdge(track);
  const back = pit.pitWall + wallBody - 0.02;
  const span = wrap(pit.deckEnd - pit.deckStart, length);
  const rows = spanRows(list, length, pit.deckStart, span, 1).filter(
    (row) => edge(row.s) > back + 0.1,
  );
  const lip = (row: Station) => edge(row.s) - 0.02;
  strip(
    kit.metal,
    rows,
    () => [back, floorHigh],
    (row) => [lip(row), floorHigh],
    () => up,
    plate,
  );
  strip(
    kit.metal,
    rows,
    (row) => [lip(row) - 0.12, floorHigh + 0.012],
    (row) => [lip(row), floorHigh + 0.012],
    () => up,
    yellow,
  );
  kickBoards(rows, edge, art);
  for (const [row, ahead] of [
    [rows[0], -1],
    [rows.at(-1), 1],
  ] as const) {
    if (!row) continue;
    const wide = edge(row.s) - back;
    kit
      .frame(row.s)
      .bar(
        ahead * 0.02,
        floorHigh / 2,
        back + wide / 2,
        0.04,
        floorHigh,
        wide,
        scarlet,
      );
  }
}

const boardOrder = [0, 1, 0, 1, 2];

function kickBoards(
  rows: Station[],
  edge: (s: number) => number,
  art: Builder,
) {
  const from = rows[0]?.s ?? 0;
  rows.slice(1).forEach((b, k) => {
    const a = rows[k] ?? b;
    const along = (a.s - from) % boardRun;
    const board = Math.floor((a.s - from) / boardRun);
    const [x, y, w, h] = boardCell(boardOrder[board % boardOrder.length] ?? 0);
    const share = Math.min(1, (along + b.s - a.s) / boardRun);
    const cell: ArtCell = [
      x + (w * along) / boardRun,
      y,
      w * (share - along / boardRun),
      h,
    ];
    const corner = (row: Station, high: number) =>
      place(row, 0.008 - edge(row.s), high) as Point;
    face(
      art,
      [
        corner(a, 0.02),
        corner(b, 0.02),
        corner(b, floorHigh),
        corner(a, floorHigh),
      ],
      cell,
      0,
    );
  });
}

function handrail(kit: MonzaKit, open: (s: number) => boolean) {
  const { track } = kit;
  const pit = monzaPit(track);
  const { length } = track;
  const edge = deckEdge(track);
  const from = pit.deckStart + pit.deckRamp * 0.55;
  const span = wrap(pit.deckEnd - from, length) - pit.deckRamp * 0.55;
  const posts = Math.round(span / railPost);
  const pitch = span / posts;
  const at = (s: number, h: number) => [0, h, edge(s) - railBack] as Point;
  for (let k = 0; k <= posts; k++) {
    const s = from + k * pitch;
    const f = kit.frame(s);
    f.bar(
      0,
      (floorHigh + railHigh) / 2,
      edge(s) - railBack,
      0.055,
      railHigh - floorHigh,
      0.055,
      zinc,
    );
    if (k === posts) break;
    const [, , z0] = at(s, 0),
      [, , z1] = at(s + pitch, 0);
    for (const h of [floorHigh + 0.12, railHigh])
      f.beam([0, h, z0], [pitch, h, z1], h === railHigh ? 0.05 : 0.032, zinc);
    if (!open(s + pitch / 2)) continue;
    const bars = Math.round(pitch / baluster);
    for (let b = 1; b < bars; b++) {
      const x = (b * pitch) / bars;
      f.bar(
        x,
        (floorHigh + railHigh) / 2 + 0.05,
        z0 + ((z1 - z0) * b) / bars,
        0.018,
        railHigh - floorHigh - 0.12,
        0.018,
        zinc,
      );
    }
  }
}

function trackWires(kit: MonzaKit) {
  const { track } = kit;
  const pit = monzaPit(track);
  const from = pit.garageStart;
  const span = wrap(pit.wallEnd - from, track.length);
  const count = Math.round(span / fencePitch);
  const pitch = span / count;
  const w = pit.pitWall;
  const tips: Point[] = [
    [0, 1.42, w - 0.02],
    [0, 1.72, w - 0.18],
    [0, 1.98, w - 0.42],
  ];
  for (let k = 0; k <= count; k++) {
    const f = kit.frame(from + k * pitch);
    f.bar(0, 1.24, w + 0.12, 0.16, 0.14, 0.18, charcoal);
    f.beam([0, 1.2, w + 0.12], [0, 2.06, w - 0.5], 0.06, charcoal, 0.09);
    if (k === count) break;
    for (const [, h, z] of tips) f.beam([0, h, z], [pitch, h, z], 0.014, steel);
  }
}

function mast(kit: MonzaKit, s: number, team: number) {
  const f = kit.frame(s);
  const z = monzaPit(kit.track).pitWall + 0.5;
  f.bar(0, 3.5, z, 0.1, 4.8, 0.1, steel);
  f.bar(0, 5.86, z, 0.72, 0.16, 0.3, black);
  for (const side of [-1, 1]) {
    f.bar(side * 0.2, 5.76, z + 0.05, 0.28, 0.05, 0.2, lamp);
    f.beam([0, 5.5, z], [side * 0.3, 5.82, z], 0.04, steel);
  }
  f.beam([0, 4.6, z], [0.42, 4.72, z + 0.18], 0.045, steel);
  const dome = f.at(0.42, 4.44, z + 0.2);
  drum(kit.metal, dome, 0.13, 0.2, white);
  drum(kit.metal, [dome[0], dome[1] - 0.09, dome[2]], 0.095, 0.09, black);
  f.bar(0, 1.55, z + 0.1, 0.34, 0.5, 0.16, zinc);
  f.bar(0, 1.6, z + 0.185, 0.1, 0.1, 0.02, team % 2 ? yellow : scarlet);
}

function face(
  art: Builder,
  corners: [Point, Point, Point, Point],
  cell: ArtCell,
  inset = 1.5,
) {
  panel(
    art,
    ...corners,
    cellCorners(cell, inset).map((uv) => [uv]),
  );
}

function monitors(f: Frame, art: Builder, w: number, team: number) {
  const { half, desk } = stand;
  const count = 6;
  const pitch = (half * 2 - 0.5) / count;
  const top = floorHigh + 1;
  for (let row = 0; row < 2; row++)
    for (let k = 0; k < count; k++) {
      const x = -half + 0.25 + (k + 0.5) * pitch;
      const h = top + 0.12 + row * 0.56;
      const z = w + desk[0] + 0.2 + (1 - row) * 0.05;
      const wide = pitch * 0.46;
      f.bar(x, h + 0.26, z - 0.03, wide * 2 + 0.05, 0.54, 0.05, trunkBlack);
      face(
        art,
        [
          f.at(x - wide, h + 0.02, z + 0.002),
          f.at(x + wide, h + 0.02, z + 0.002),
          f.at(x + wide, h + 0.5, z + 0.002),
          f.at(x - wide, h + 0.5, z + 0.002),
        ],
        screenCell((team * 3 + k + row * 5) % screenKinds),
      );
    }
  for (const x of [-half + 0.7, 0, half - 0.7])
    f.bar(x, top + 0.62, w + desk[0] + 0.13, 0.07, 1.2, 0.07, zinc);
  for (let k = 0; k < 5; k++) {
    const x = stand.seats[k] ?? 0;
    f.bar(x, top + 0.035, w + desk[1] - 0.12, 0.46, 0.025, 0.16, black);
    f.bar(
      x + 0.42,
      top + 0.06,
      w + desk[1] - 0.1,
      0.16,
      0.09,
      0.12,
      k % 2 ? scarlet : zinc,
    );
    f.bar(x - 0.38, top + 0.045, w + desk[1] - 0.12, 0.22, 0.02, 0.28, white);
  }
}

function stools(kit: MonzaKit, f: Frame, w: number, colour: Paint) {
  for (const x of stand.seats) {
    const z = w + stand.crewLine;
    const [px, py, pz] = f.at(x, floorHigh, z);
    drum(kit.metal, [px, py, pz], 0.19, 0.03, zinc);
    drum(kit.metal, [px, py, pz], 0.035, 0.66, steel);
    drum(kit.metal, [px, py + 0.66, pz], 0.2, 0.08, colour);
    f.bar(x, floorHigh + 0.98, z + 0.2, 0.4, 0.34, 0.05, colour);
    f.bar(x, floorHigh + 0.78, z + 0.21, 0.05, 0.2, 0.03, steel);
  }
}

function roof(f: Frame, art: Builder, w: number, d: number, bay: number) {
  const { half, roof: h, thick, front } = stand;
  const team: Paint = { colour: teamColour(bay), glow: 0.4 };
  const near = w + front,
    far = d - 0.03;
  const middle = (near + far) / 2,
    deep = far - near;
  const long = half * 2 + 0.3;
  const top = h + thick;
  f.bar(0, h + thick / 2, middle, long, thick, deep, team);
  f.bar(0, top + 0.012, middle, long - 0.24, 0.024, deep - 0.24, plate);
  for (const x of [-half / 3, half / 3])
    f.bar(x * 1.5, top + 0.02, middle, 0.06, 0.03, deep - 0.24, team);
  const garage = teamOfBay(bay)?.garage ?? 0;
  const label = 0.4;
  face(
    art,
    [
      f.at(-half + 0.35, top + 0.045, middle + label),
      f.at(half - 0.35, top + 0.045, middle + label),
      f.at(half - 0.35, top + 0.045, middle - label),
      f.at(-half + 0.35, top + 0.045, middle - label),
    ],
    bannerCell(garage),
  );
  const x = long / 2;
  const low = h - 0.17,
    high = top + 0.01;
  face(
    art,
    [
      f.at(-x, low, far + 0.012),
      f.at(x, low, far + 0.012),
      f.at(x, high, far + 0.012),
      f.at(-x, high, far + 0.012),
    ],
    fasciaCell(garage),
  );
  face(
    art,
    [
      f.at(x, low, near - 0.012),
      f.at(-x, low, near - 0.012),
      f.at(-x, high, near - 0.012),
      f.at(x, high, near - 0.012),
    ],
    fasciaCell(garage),
  );
  f.bar(0, h - 0.09, far - 0.02, long, 0.17, 0.04, charcoal);
  f.bar(0, h - 0.09, near + 0.02, long, 0.17, 0.04, charcoal);
  for (const z of [middle - 0.42, middle + 0.4])
    f.bar(0, h - 0.025, z, long - 0.7, 0.045, 0.09, lamp);
  f.bar(-half + 1.1, top + 0.17, middle - 0.55, 0.86, 0.28, 0.36, zinc);
  f.bar(half - 0.5, top + 0.65, near + 0.12, 0.045, 1.3, 0.045, steel);
  f.bar(half - 0.5, top + 1.2, near + 0.12, 0.62, 0.035, 0.035, steel);
  f.bar(half - 0.95, top + 0.5, near + 0.12, 0.03, 1, 0.03, steel);
  f.bar(-half + 0.35, top + 0.4, near + 0.14, 0.05, 0.8, 0.05, steel);
  f.bar(-half + 0.35, top + 0.84, near + 0.14, 0.3, 0.12, 0.2, white);
}

function shell(
  kit: MonzaKit,
  s: number,
  f: Frame,
  art: Builder,
  [w, d]: [number, number],
  bay: number,
) {
  const { half, roof: h, desk } = stand;
  const team: Paint = { colour: teamColour(bay), glow: 0.22 };
  const garage = teamOfBay(bay)?.garage ?? 0;
  const near = w + desk[0] - 0.06,
    lane = d - 0.09;
  for (const x of [-half + 0.05, 0, half - 0.05])
    for (const z of [near, lane])
      f.bar(x, (floorHigh + h) / 2, z, 0.08, h - floorHigh, 0.08, steel);
  f.bar(
    0,
    floorHigh + 0.012,
    (near + lane) / 2,
    half * 2,
    0.024,
    lane - near,
    tread,
  );
  const glass = kit.frame(s, kit.glass);
  const pane = { colour: [0.05, 0.075, 0.085], glow: 0.04 };
  for (const side of [-1, 1]) {
    const x = side * (half - 0.02);
    const middle = (near + lane) / 2,
      deep = lane - near;
    f.bar(x, floorHigh + 0.55, middle, 0.05, 1.1, deep, team);
    f.bar(x, floorHigh + 1.12, middle, 0.07, 0.05, deep, white);
    glass.bar(
      x,
      (floorHigh + 1.14 + h) / 2,
      middle,
      0.02,
      h - floorHigh - 1.16,
      deep,
      pane,
    );
  }
  f.bar(
    0,
    floorHigh + 0.5,
    w + desk[0] + 0.02,
    half * 2 - 0.1,
    1,
    0.05,
    charcoal,
  );
  f.bar(
    0,
    floorHigh + 0.98,
    (w * 2 + desk[0] + desk[1]) / 2,
    half * 2 - 0.1,
    0.045,
    desk[1] - desk[0],
    charcoal,
  );
  const board: [Point, Point, Point, Point] = [
    f.at(half - 0.1, floorHigh + 1.02, w + desk[0] - 0.075),
    f.at(-half + 0.1, floorHigh + 1.02, w + desk[0] - 0.075),
    f.at(-half + 0.1, floorHigh + 1.88, w + desk[0] - 0.075),
    f.at(half - 0.1, floorHigh + 1.88, w + desk[0] - 0.075),
  ];
  f.bar(
    0,
    floorHigh + 1.45,
    w + desk[0] - 0.035,
    half * 2 - 0.15,
    0.9,
    0.06,
    trunkBlack,
  );
  face(art, board, bannerCell(garage));
  face(
    art,
    [
      f.at(-half + 0.04, floorHigh + 0.16, d - 0.012),
      f.at(half - 0.04, floorHigh + 0.16, d - 0.012),
      f.at(half - 0.04, floorHigh + 1.05, d - 0.012),
      f.at(-half + 0.04, floorHigh + 1.05, d - 0.012),
    ],
    bannerCell(garage),
  );
  f.bar(0, floorHigh + 0.6, d - 0.035, half * 2 - 0.1, 0.88, 0.03, trunkBlack);
}

function luggage(f: Frame, w: number, d: number, index: number, team: Paint) {
  const { half } = stand;
  const z = (w + wallBody + d) / 2 - 0.18;
  const trunk = (x: number, wide: number, high: number, paint: Paint) => {
    f.bar(x, floorHigh + high / 2 + 0.05, z, wide, high, 0.62, paint);
    for (const level of [0.06, high + 0.03])
      f.bar(x, floorHigh + level, z, wide + 0.03, 0.04, 0.65, zinc);
  };
  trunk(half + 0.85, 0.95, 0.72, trunkBlack);
  trunk(half + 1.95, 0.8, 0.5, index % 2 ? trunkBlack : team);
  if (index % 3 === 0) trunk(-half - 1.1, 1.3, 0.9, tarp);
  else trunk(-half - 0.85, 0.7, 0.62, trunkBlack);
  f.bar(half + 2.65, floorHigh + 0.3, z - 0.1, 0.17, 0.52, 0.17, scarlet);
  f.bar(half + 2.65, floorHigh + 0.6, z - 0.1, 0.07, 0.1, 0.07, black);
  for (let k = 0; k < 3; k++)
    f.bar(
      -half - 2.1 - k * 0.09,
      floorHigh + 0.55,
      w + wallBody + 0.14,
      0.04,
      1.1,
      0.5,
      k === 1 ? team : charcoal,
    );
  const line = w + wallBody + 0.06;
  f.beam(
    [-half - 2, floorHigh + 0.05, line],
    [half + 3, floorHigh + 0.05, line],
    0.07,
    black,
  );
  f.beam(
    [half + 1.2, floorHigh + 0.04, line],
    [half + 1.6, floorHigh + 0.04, d - 0.3],
    0.05,
    black,
  );
}

function pitStand(
  kit: MonzaKit,
  art: Builder,
  centre: number,
  bay: number,
  index: number,
) {
  const pit = monzaPit(kit.track);
  const w = pit.pitWall,
    d = w + pit.pitWallDeck;
  const f = kit.frame(centre);
  const team: Paint = { colour: teamColour(bay), glow: 0.25 };
  shell(kit, centre, f, art, [w, d], bay);
  monitors(f, art, w, index);
  stools(kit, f, w, team);
  roof(f, art, w, d, bay);
  luggage(f, w, d, index, team);
}

function marshalBox(kit: MonzaKit, art: Builder, s: number) {
  const pit = monzaPit(kit.track);
  const f = kit.frame(s);
  const glass = kit.frame(s, kit.glass);
  const near = pit.pitWall + wallBody + 0.02,
    far = pit.pitWall + pit.pitWallDeck - 0.06;
  const middle = (near + far) / 2,
    deep = far - near;
  const half = 1.4,
    sill = floorHigh + 1.05,
    top = floorHigh + 2.3;
  f.bar(0, (floorHigh + sill) / 2, middle, half * 2, sill - floorHigh, deep, {
    colour: [0.62, 0.63, 0.61],
    glow: 0.03,
  });
  for (const x of [-half + 0.05, 0, half - 0.05])
    for (const z of [near + 0.05, far - 0.05])
      f.bar(x, (sill + top) / 2, z, 0.08, top - sill, 0.08, white);
  glass.bar(
    0,
    (sill + top) / 2,
    middle,
    half * 2 - 0.08,
    top - sill,
    deep - 0.1,
    { colour: [0.05, 0.075, 0.085], glow: 0.05 },
  );
  f.bar(0, top + 0.09, middle, half * 2 + 0.24, 0.18, deep + 0.08, white);
  f.bar(0, top + 0.3, near + 0.2, 0.34, 0.24, 0.24, lamp);
  f.bar(-half + 0.3, top + 0.75, near + 0.12, 0.045, 1.2, 0.045, steel);
  const high = sill - 0.1;
  face(
    art,
    [
      f.at(-half + 0.05, high - 0.27, far + 0.012),
      f.at(half - 0.05, high - 0.27, far + 0.012),
      f.at(half - 0.05, high, far + 0.012),
      f.at(-half + 0.05, high, far + 0.012),
    ],
    boardCell(1),
  );
}

function stands(track: StreetTrack) {
  const pit = monzaPit(track);
  const span = wrap(pit.garageEnd - pit.garageStart, track.length);
  const bays = Math.round(span / pit.baySpacing);
  return boxCentres(pit.garageStart, pit.baySpacing, bays)
    .map((centre) => ({
      centre,
      bay: Math.round((centre - pit.garageStart) / pit.baySpacing) - 1,
    }))
    .filter(({ bay }) => bay >= firstTeamBay && teamOfBay(bay) !== null);
}

export function monzaPitWall(kit: MonzaKit, spots: LampSpot[]): Part {
  const { track } = kit;
  const pit = monzaPit(track);
  const art = new Builder(1);
  const placed = stands(track);
  coping(kit);
  platform(kit, art);
  handrail(kit, (s) =>
    placed.every(
      ({ centre }) =>
        Math.abs(wrap(s - centre + 40, track.length) - 40) > stand.half,
    ),
  );
  trackWires(kit);
  placed.forEach(({ centre, bay }, index) => {
    pitStand(kit, art, centre, bay, index);
    mast(kit, centre + lampPitch / 2, index);
    const at = kit.at(centre);
    spots.push({
      head: place(at, -pit.pitWall - 1.3, stand.roof - 0.1),
      aim: place(at, -pit.pitWall - 1.5, floorHigh),
      gain: lampGains.cabin,
      reach: 7,
    });
  });
  marshalBox(kit, art, pit.deckEnd - pit.deckRamp - 3);
  return art.part("pit wall art", "monza pit art");
}

export function pitWallCrew(list: Station[], track: StreetTrack): CrewSpot[] {
  const w = track.pitLane.pitWall;
  const poses = ["talking", "arms_folded", "hands_hips"];
  const standing = (k: number) => poses[k % poses.length] ?? "arms_folded";
  return stands(track).flatMap(({ centre, bay }, index) => {
    const team = teamOfBay(bay)?.car ?? "";
    const person = (x: number, z: number, turn: number, pose: string) => {
      const row = stationAt(list, track.length, centre + x);
      const heading = Math.atan2(row.lx, row.lz) + turn;
      return {
        s: row.s,
        garage: false,
        position: place(row, -w - z, floorHigh + 0.02),
        heading,
        team,
        pose,
      };
    };
    return [
      ...stand.crew.map((x, k) =>
        person(
          x,
          stand.crewLine,
          ((index + k * 2) % 3) * 0.14 - 0.14,
          "seated",
        ),
      ),
      person(stand.half + 3.5, 1.55, index % 2 ? 0.3 : -0.4, standing(index)),
      person(
        -stand.half - 3.2,
        1.5,
        index % 3 ? -0.2 : 0.5,
        standing(index + 1),
      ),
    ];
  });
}
