import { beam, facing, type StreetPole, wallAt } from "./street-layout.ts";
import {
  Builder,
  gantryFrame,
  type TrainingTrack,
  type Part,
  place,
  rectangle,
  type Station,
  stationAt,
} from "./training-layout.ts";
import { boardRow, wrapV } from "./trackside-plan.ts";

interface Run {
  from: number;
  to: number;
  side: number;
}

const rigs: Run[] = [
  { from: 748, to: 1550, side: -1 },
  { from: 1650, to: 1840, side: 1 },
  { from: 2298, to: 2570, side: -1 },
  { from: 2630, to: 3186, side: -1 },
  { from: 3300, to: 4150, side: 1 },
  { from: 4150, to: 5130, side: -1 },
  { from: 5350, to: 5960, side: 1 },
];
const height = 10.8;
const depth = 0.88;
const spacing = 11;
const bays = 8;

export function onRig(distance: number): boolean {
  return rigs.some(({ from, to }) => distance >= from && distance <= to);
}

function frame(station: Station, side: number) {
  const back = wallAt(station, side) + 1.22;
  const at = (across: number, lift: number) =>
    place(station, side * (back - across), lift);
  return {
    base: at(0, -0.32),
    foot: at(0, height - depth),
    arm: at(0, height),
    top: at(0.77, height),
    bottom: at(0.77, height - depth),
    head: at(1.39, height),
    aim: at(back + 1, 0),
  };
}

function lattice(
  steel: Builder,
  a: ReturnType<typeof frame>,
  b: ReturnType<typeof frame>,
): void {
  beam(steel, a.arm, b.arm, 0.087);
  beam(steel, a.top, b.top, 0.092);
  beam(steel, a.bottom, b.bottom, 0.092);
  beam(steel, a.foot, b.foot, 0.087);
  const between = (p: number[], q: number[], t: number) =>
    p.map((v, i) => v + ((q[i] ?? 0) - v) * t);
  let last = a.top;
  for (let i = 1; i <= bays; i++) {
    const next =
      i % 2 === 0
        ? between(a.top, b.top, i / bays)
        : between(a.bottom, b.bottom, i / bays);
    beam(steel, last, next, 0.068);
    last = next;
  }
}

export function lightingTrusses(
  list: Station[],
  length: number,
  poles: StreetPole[],
  steel: Builder,
): void {
  for (const { from, to, side } of rigs) {
    const spans = 2 * Math.round((to - from) / (2 * spacing));
    let last: ReturnType<typeof frame> | undefined;
    for (let k = 0; k <= spans; k++) {
      const s = from + (k * (to - from)) / spans;
      const row = frame(stationAt(list, length, s), side);
      if (last) lattice(steel, last, row);
      if (k % 2 === 0) {
        beam(steel, row.base, row.arm, 0.215);
        beam(steel, row.foot, row.bottom, 0.1);
        beam(steel, row.foot, row.top, 0.08);
      }
      beam(steel, row.bottom, row.top, 0.082);
      beam(steel, row.top, row.head, 0.13);
      beam(steel, row.arm, row.top, 0.1);
      poles.push({
        base: row.base,
        arm: row.arm,
        head: row.head,
        aim: row.aim,
      });
      last = row;
    }
  }
}

interface Corner {
  number: number;
  distance: number;
  side: string;
}

const intersections = [
  1124, 2538, 3294, 3551, 4112, 4430, 4488, 4884, 5142, 5634,
];

export function roadDashesAt(s: number): boolean {
  if (
    (s > 1575 && s < 1650) ||
    (s > 1850 && s < 2300) ||
    (s > 3195 && s < 3290) ||
    (s > 5160 && s < 5350)
  )
    return false;
  return !intersections.some((at) => s > at - 6 && s < at + 5);
}

const brakingZones = new Set([1, 5, 7, 9, 12, 14]);
const distances = [200, 150, 100, 50];
const width = 1.32;
const bottom = 3.12;
const high = bottom + width / 2;

export function brakingBoards(
  list: Station[],
  length: number,
  turns: Corner[],
): Part {
  const builder = new Builder(1);
  const row = boardRow("distance");
  for (const turn of turns) {
    if (!brakingZones.has(turn.number)) continue;
    const side = turn.side === "left" ? -1 : 1;
    distances.forEach((distance, i) => {
      if (turn.number === 9 && distance > 100) return;
      const station = stationAt(list, length, turn.distance - distance);
      const centre = side * (wallAt(station, side) + 0.28 - width / 2);
      const corner = (u: number, h: number) =>
        place(station, centre + (0.5 - u) * width, h);
      const uv = (x: number, y: number) => [
        [(i + x) / distances.length, wrapV(row, y)],
      ];
      facing(
        builder,
        [
          corner(0, bottom),
          corner(1, bottom),
          corner(1, high),
          corner(0, high),
        ],
        [station.lz, 0, -station.lx],
        [uv(0, 0), uv(1, 0), uv(1, 1), uv(0, 1)],
      );
    });
  }
  return builder.part("braking boards", "track wall wraps");
}

export function crosswalks(
  list: Station[],
  length: number,
  paint: Builder,
): void {
  for (const s of intersections) {
    const half = stationAt(list, length, s).half;
    const count = Math.floor((2 * half - 0.5) / 1.16);
    for (let i = 0; i < count; i++) {
      const x = (i - (count - 1) / 2) * 1.16;
      rectangle(paint, list, length, [s, s + 4.4], [x - 0.29, x + 0.29]);
    }
    rectangle(
      paint,
      list,
      length,
      [s - 2.3, s - 1.92],
      [-half + 0.3, half - 0.3],
    );
  }
}

export function startBanner(list: Station[], track: TrainingTrack): Part {
  const {
    station,
    forward,
    reach,
    beam: deep,
    clear,
  } = gantryFrame(list, track);
  const board = new Builder(1);
  const row = boardRow("boulevard prix");
  const top = clear + 1.8;
  const at = (side: number, lift: number) =>
    place(station, side * reach, lift).map(
      (v, i) => v - (forward[i] ?? 0) * (deep / 2 + 0.02),
    );
  facing(
    board,
    [at(1, clear), at(-1, clear), at(-1, top), at(1, top)],
    forward.map((v) => -v),
    [
      [[0, wrapV(row, 0)]],
      [[1, wrapV(row, 0)]],
      [[1, wrapV(row, 1)]],
      [[0, wrapV(row, 1)]],
    ],
  );
  return board.part("start banner", "track wall wraps");
}
