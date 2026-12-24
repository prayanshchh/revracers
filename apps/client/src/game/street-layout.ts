import { hungWall, loosePart } from "./hung-print.ts";
import {
  box,
  Builder,
  closedRows,
  edgeLines,
  gantry,
  kerbParts,
  lamps,
  type LinePath,
  markings,
  type Part,
  place,
  rectangle,
  road,
  roadEdge,
  type Station,
  stationAt,
  stations,
  strip,
  type TrainingTrack,
  up,
  wrap,
} from "./training-layout.ts";
import { wallBlocks } from "./barrier-blocks.ts";
import { type DriftLook, drifts, footDrift } from "./barrier-drift.ts";
import { marksOf, type WallSpot } from "./barrier-kit.ts";
import { cageFence, newCage } from "./cage-fence.ts";
import { type Ground, pavementHeight } from "./street-roads.ts";
import { streetKerbs } from "./kerb-shape.ts";
import {
  type BarrierLine,
  barrierLines,
  cornerRise,
  groundEdge,
  type OpenCorner,
} from "./open-corner.ts";
import {
  boxCentres,
  type CrewSpot,
  type GarageCar,
  garageCars,
} from "./street-pit.ts";
import {
  startBanner,
  brakingBoards,
  crosswalks,
  lightingRig,
  onRig,
  roadDashesAt,
} from "./street-fixtures.ts";
import { type TrackProp, trackProps } from "./street-props.ts";
import { type LanePaintData, lanePaintParts } from "./pit-lane-paint.ts";
import type { PlatformData } from "./pit-wall-stand.ts";
import { type Venue, venueParts } from "./street-venue.ts";
import dressing from "../../../../content/tracks/neon-boulevard/dressing.json";
import { gantryParts } from "./trackside-gantry.ts";
import {
  type BoardSpan,
  boardRow,
  wrapAspect,
  wrapV,
} from "./trackside-plan.ts";
import type { Zone as Plot } from "./trackside-props.ts";
import { lampKit, lampParts, lampPost } from "./lamp-kit.ts";
import type { RigBay } from "./street-rig-plan.ts";
import { flagParts, terraceParts, terraceZones } from "./trackside-terrace.ts";

interface StreetPit extends PlatformData, LanePaintData {
  side?: string;
  entry: number;
  wallStart: number;
  wallEnd: number;
  exit: number;
  pitWall: number;
  garageStart: number;
  garageEnd: number;
  boxLateral: number;
  fastLane: number;
  baySpacing: number;
}

export interface StreetTrack extends TrainingTrack {
  name: string;
  pitLane: StreetPit;
  props?: TrackProp[];
  turns?: { number: number; distance: number; side: string }[];
  openCorners?: OpenCorner[];
}

export interface Run {
  sign: number;
  from: number;
  to: number;
  closed: boolean;
  backed: boolean;
  lateral: (station: Station) => number;
  line?: BarrierLine;
}

export interface StreetPole {
  base: number[];
  head: number[];
  aim: number[];
  arm: number[];
  bay?: RigBay;
}

const barrierHeight = 1.1;
const barrierThickness = 0.6;
const underBarrier = 0.5;
const wrapLength = barrierHeight * wrapAspect;
const wordStretch = 0.02;
const wallStretch = 0.009;
const sharpTurn = Math.cos((25 * Math.PI) / 180);
const turnReach = 1.5;
const crossingBoards = ["boulevard tag", "boulevard prix", "aurenne"];
const fenceInset = 0.22;
const fenceKnee = 3.9;
const fenceTop = 4.5;
const fenceLean = 0.55;
const postSpacing = 4;
export const streetClimate = { rust: 0.3, damp: 0.12, drift: drifts.street };
const poleSpacing = 30;
const pitPoleSpacing = 20;
const poleSetback = 2.2;
const poleHeight = 12.4;
const poleArm = 2.6;
const poleGirth = 1.45;
const headScale = 2.1;
const cableRises = [0.32, 0.84, 1.36, 1.88, 2.4];
const runoffTile = 2;
const runoffColumns = 4;
const levelRoom = 2;
const laneWidth = 3.6;
const laneDash = 3;
const laneGap = 9;
const laneLine = 0.11;
const lanesFrom = 760;
const lanesTo = 6000;
const pitLine = 0.2;
const workingLane = 18;
const boxLength = 6;
const boxWidth = 2.6;

export function wallAt(station: Station, sign: number): number {
  return sign > 0 ? station.wallLeft : station.wallRight;
}

export function pitSign(track: StreetTrack): number {
  return track.pitLane.side === "right" ? -1 : 1;
}

function onArc(s: number, from: number, to: number, length: number): boolean {
  return wrap(s - from, length) <= wrap(to - from, length);
}

export function wallRuns(track: StreetTrack): Run[] {
  const pit = track.pitLane;
  const sign = pitSign(track);
  return [
    {
      sign: -sign,
      from: 0,
      to: track.length,
      closed: true,
      backed: false,
      lateral: (station) => wallAt(station, -sign),
    },
    {
      sign,
      from: pit.garageEnd,
      to: pit.garageStart,
      closed: false,
      backed: false,
      lateral: (station) => wallAt(station, sign),
    },
    {
      sign,
      from: pit.wallStart,
      to: pit.wallEnd,
      closed: false,
      backed: true,
      lateral: () => pit.pitWall,
    },
  ];
}

function runSpan(run: Run, length: number): number {
  return run.closed ? length : wrap(run.to - run.from, length);
}

export function spanRows(
  list: Station[],
  length: number,
  from: number,
  span: number,
  step: number,
): Station[] {
  const count = Math.max(2, Math.round(span / step) + 1);
  return Array.from({ length: count }, (_, k) => {
    const s = from + (span * k) / (count - 1);
    return { ...stationAt(list, length, s), s };
  });
}

function laneDashes(list: Station[], track: TrainingTrack): Part {
  const builder = new Builder(1);
  for (let s = lanesFrom; s < lanesTo; s += laneDash + laneGap) {
    if (!roadDashesAt(s)) continue;
    const a = stationAt(list, track.length, s);
    const b = stationAt(list, track.length, s + laneDash);
    const lanes = Math.floor((2 * a.half) / laneWidth);
    for (let k = 1; k < lanes; k++) {
      const offset = -a.half + (2 * a.half * k) / lanes;
      const first = builder.count;
      for (const station of [a, b])
        for (const l of [offset - laneLine / 2, offset + laneLine / 2])
          builder.vertex(place(station, l, 0.004), up, [[l, station.s]]);
      builder.quad(first, first + 2, first + 3, first + 1);
    }
  }
  crosswalks(list, track.length, builder);
  return builder.part("lane dashes", "track lane road paint");
}

function runoff(list: Station[], track: StreetTrack): Part {
  const builder = new Builder(2);
  const rows = closedRows(list, track.length);
  const flush = groundEdge(track, 0);
  const tucked = groundEdge(track, underBarrier);
  const opened = ({ s }: Station) =>
    track.openCorners?.some(({ from, to }) => s >= from && s <= to);
  const rise = cornerRise(track.openCorners);
  for (const sign of [1, -1]) {
    const first = builder.count;
    for (const station of rows) {
      const edge = roadEdge(station, sign) + track.runoff;
      const open = opened(station);
      const wall = (open ? tucked : flush)(station, sign);
      const columns = Array.from(
        { length: runoffColumns },
        (_, k) => edge + ((wall - edge) * k) / (runoffColumns - 1),
      );
      const bend = Math.max(edge, station.half + levelRoom);
      if (open) columns[1] = Math.min(columns[1] ?? bend, bend);
      const ordered = sign > 0 ? columns : [...columns].reverse();
      for (const distance of ordered) {
        const lateral = sign * distance;
        builder.vertex(
          place(station, lateral, rise(station.s, lateral) - 0.002),
          up,
          [
            [lateral / runoffTile, station.s / runoffTile],
            [100, 0],
          ],
        );
      }
    }
    builder.grid(rows.length, runoffColumns, first);
  }
  return builder.part("runoff", "track runoff asphalt");
}

interface Zone {
  from: number;
  to: number;
  name: string;
}

interface PrintRow {
  station: Station;
  s: number;
}

type WordsOn = (board: string) => number;

const pairedWords: WordsOn = () => 2;

function wrapZones(length: number, side: number, spans: BoardSpan[]): Zone[] {
  return spans.map((span, index) => ({
    from: span.from,
    to: spans[index + 1]?.from ?? length,
    name: side > 0 ? span.left : span.right,
  }));
}

function runZones(run: Run, length: number, boards: BoardSpan[]): Zone[] {
  const zones = wrapZones(length, run.sign, boards);
  if (run.closed) return zones;
  const to = run.from + runSpan(run, length);
  return [0, length].flatMap((offset) =>
    zones.flatMap((zone) => {
      const from = Math.max(zone.from + offset, run.from);
      const end = Math.min(zone.to + offset, to);
      return end - from > 1 ? [{ from, to: end, name: zone.name }] : [];
    }),
  );
}

function zoneRows(
  list: Station[],
  length: number,
  zone: Zone,
  line?: BarrierLine,
): PrintRow[] {
  const n = list.length;
  const spacing = length / n;
  const count = Math.max(2, Math.round((zone.to - zone.from) / spacing) + 1);
  return Array.from({ length: count }, (_, k) => {
    const s = zone.from + ((zone.to - zone.from) * k) / (count - 1);
    const station = stationAt(list, length, s);
    return { station: line?.at(station) ?? station, s };
  });
}

function joinedRows(
  list: Station[],
  length: number,
  zones: Zone[],
  line?: BarrierLine,
): PrintRow[] {
  return zones.flatMap((zone, i) =>
    zoneRows(list, length, zone, line).slice(i > 0 ? 1 : 0),
  );
}

function byBoard(zones: Zone[]): { name: string; zones: Zone[] }[] {
  const groups: { name: string; zones: Zone[] }[] = [];
  for (const zone of zones) {
    const group = groups.at(-1);
    if (group?.name === zone.name && group.zones.at(-1)?.to === zone.from)
      group.zones.push(zone);
    else groups.push({ name: zone.name, zones: [zone] });
  }
  return groups;
}

export function straights<T>(rows: T[], footOf: (row: T) => number[]): T[][] {
  const ends = [0];
  let mark = 0;
  let recent: { to: number; ax: number; az: number }[] = [];
  rows.slice(1).forEach((row, k) => {
    const [dx, , dz] = minus(
      vec3Of(footOf(row)),
      vec3Of(footOf(rows[k] ?? row)),
    );
    const size = Math.hypot(dx, dz);
    if (size < 0.01) return;
    const [ax, az] = [dx / size, dz / size];
    recent = recent.filter(({ to }) => mark - to < turnReach);
    if (recent.some((last) => last.ax * ax + last.az * az < sharpTurn)) {
      ends.push(k);
      recent = [];
    }
    mark += size;
    recent.push({ to: mark, ax, az });
  });
  return ends.map((from, i) => rows.slice(from, (ends[i + 1] ?? Infinity) + 1));
}

export function wordFit(
  total: number,
  word: number,
  stretch = wordStretch,
): [number, number] {
  const fitted = total / Math.max(1, Math.round(total / word));
  return Math.abs(fitted / word - 1) <= stretch
    ? [0, fitted]
    : [total % word, word];
}

function panelU(feet: number[][], sign: number, words: number): number[] {
  const marks = marksOf(feet);
  const total = marks[marks.length - 1] ?? 0;
  const [plain, word] = words
    ? wordFit(total, wrapLength / words, wallStretch)
    : [0, wrapLength];
  return marks.map(
    (mark) =>
      ((sign > 0 ? mark : total - mark) - plain) / (word * (words || 1)),
  );
}

function printPiece(
  builder: Builder,
  piece: PrintRow[],
  footOf: (row: PrintRow) => number[],
  facing: number,
  [board, words]: [string, number],
): void {
  const first = builder.count;
  const feet = piece.map(footOf);
  const print = panelU(feet, facing, words);
  piece.forEach(({ station, s }, k) => {
    const [x = 0, y = 0, z = 0] = feet[k] ?? [];
    const normal = [-station.lx * facing, 0, -station.lz * facing];
    for (const height of [0, barrierHeight])
      builder.vertex([x, y + height, z], normal, [
        [print[k] ?? 0, wrapV(boardRow(board), height / barrierHeight)],
        [s, height],
      ]);
  });
  builder.grid(piece.length, 2, first, facing < 0);
}

export function barrierFaces(
  list: Station[],
  track: TrainingTrack,
  runs: Run[],
  boards: BoardSpan[],
  material = "track wall wraps",
  wordsOn = pairedWords,
): Part {
  const builder = new Builder(2);
  for (const run of runs)
    for (const back of run.backed ? [false, true] : [false]) {
      const facing = back ? -run.sign : run.sign;
      const footOf = ({ station }: PrintRow) =>
        place(
          station,
          run.sign * (run.lateral(station) + (back ? barrierThickness : 0)),
          0,
        );
      const groups = byBoard(runZones(run, track.length, boards));
      for (const { name, zones } of groups) {
        const rows = joinedRows(list, track.length, zones, run.line);
        for (const piece of straights(rows, footOf))
          printPiece(builder, piece, footOf, facing, [name, wordsOn(name)]);
      }
    }
  return builder.part("wall wraps", material);
}

export function facing(
  builder: Builder,
  corners: number[][],
  normal: number[],
  uvs: number[][][] = corners.map(() => [[0, 0]]),
): void {
  const [a, b, c] = corners.map(vec3Of);
  const turn: Vec3 = a && b && c ? cross(minus(b, a), minus(c, a)) : [0, 1, 0];
  const n = vec3Of(normal);
  const forward = turn[0] * n[0] + turn[1] * n[1] + turn[2] * n[2] > 0;
  const first = builder.count;
  for (const k of forward ? [0, 1, 2, 3] : [3, 2, 1, 0])
    builder.vertex(corners[k] ?? [], normal, uvs[k] ?? [[0, 0]]);
  builder.quad(first, first + 1, first + 2, first + 3);
}

function printRows(
  list: Station[],
  length: number,
  run: Run,
  boards: BoardSpan[],
): Station[] {
  const zones = runZones(run, length, boards);
  return joinedRows(list, length, zones, run.line).map(
    ({ station }) => station,
  );
}

export function runPath(
  list: Station[],
  length: number,
  run: Run,
  inset: number,
  rise: number,
  boards: BoardSpan[],
): WallSpot[] {
  return printRows(list, length, run, boards).map((station) => ({
    foot: place(station, run.sign * (run.lateral(station) + inset), rise),
    out: [station.lx * run.sign, 0, station.lz * run.sign],
  }));
}

export interface Climate {
  rust: number;
  damp: number;
  drift: DriftLook;
}

export function barrierBody(
  list: Station[],
  track: TrainingTrack,
  runs: Run[],
  climate: Climate,
  boards: BoardSpan[],
): Part[] {
  const blocks = new Builder(3);
  const soil = new Builder(3);
  for (const run of runs) {
    const path = runPath(list, track.length, run, 0, 0, boards);
    wallBlocks(blocks, path, {
      thick: barrierThickness,
      high: barrierHeight,
      back: !run.backed,
      climate: climate.damp,
    });
    footDrift(soil, path, climate.drift);
  }
  return [
    blocks.part("wall concrete", "track wall concrete"),
    soil.part("barrier soil", "track barrier soil"),
  ];
}

const cageProfile: [number, number][] = [
  [0, 0],
  [0, fenceKnee - barrierHeight],
  [-fenceLean, fenceTop - barrierHeight],
];

export function cageParts(
  list: Station[],
  track: TrainingTrack,
  runs: Run[],
  rust: number,
  boards: BoardSpan[],
): Part[] {
  const cage = newCage();
  for (const run of runs) {
    const path = runPath(
      list,
      track.length,
      run,
      fenceInset,
      barrierHeight,
      boards,
    );
    const shape = {
      profile: cageProfile,
      cables: cableRises,
      every: postSpacing,
      drop: 0,
      rust,
      closed: run.closed,
    };
    cageFence(path, shape, cage);
  }
  return [
    cage.mesh.part("debris fence", "track mesh fence"),
    cage.steel.part("fence steel", "track fence steel"),
  ];
}

type Vec3 = [number, number, number];

function vec3Of(p: number[]): Vec3 {
  return [Number(p[0]), Number(p[1]), Number(p[2])];
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function minus(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function unit(v: Vec3): Vec3 {
  const length = Math.hypot(...v) || 1;
  return [v[0] / length, v[1] / length, v[2] / length];
}

export function beam(
  builder: Builder,
  from: number[],
  to: number[],
  size: number,
): void {
  const a = vec3Of(from);
  const b = vec3Of(to);
  const d: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const length = Math.hypot(...d);
  if (length < 1e-6) return;
  const axis: Vec3 = [d[0] / length, d[1] / length, d[2] / length];
  const helper: Vec3 = Math.abs(axis[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
  const side = unit(cross(axis, helper));
  const other = unit(cross(side, axis));
  const centre = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
  box(builder, centre, [size / 2, length / 2, size / 2], [side, axis, other]);
}

function poleLateral(
  station: Station,
  sign: number,
  track: StreetTrack,
): number {
  const pit = track.pitLane;
  if (
    sign === pitSign(track) &&
    onArc(station.s, pit.wallStart, pit.wallEnd, track.length)
  )
    return pit.pitWall + barrierThickness / 2;
  return wallAt(station, sign) + poleSetback;
}

function lampPole(
  station: Station,
  sign: number,
  lateral: number,
  edge = station.half,
): StreetPole {
  const reach = Math.min(poleArm, lateral - edge + 1.5);
  return {
    base: place(station, sign * lateral, 0),
    head: place(station, sign * (lateral - reach), poleHeight),
    aim: place(station, sign * (lateral - reach - 6), 0),
    arm: place(station, sign * lateral, poleHeight),
  };
}

function pitEntryPoles(list: Station[], track: StreetTrack): StreetPole[] {
  const { wallStart, garageStart } = track.pitLane;
  const sign = pitSign(track);
  const span = wrap(garageStart - wallStart, track.length);
  const count = Math.round(span / pitPoleSpacing);
  return Array.from({ length: count }, (_, k) => {
    const s = wallStart + ((k + 0.5) * span) / count;
    const station = stationAt(list, track.length, s);
    return lampPole(station, sign, wallAt(station, sign) + poleSetback);
  });
}

function streetPoles(
  list: Station[],
  track: StreetTrack,
  runs: Run[],
): StreetPole[] {
  const count = Math.max(1, Math.round(track.length / poleSpacing));
  const poles = pitEntryPoles(list, track);
  for (const sign of [1, -1]) {
    const line = runs.find((run) => run.sign === sign && run.line)?.line;
    for (let k = 0; k < count; k++) {
      const s = ((k + (sign > 0 ? 0 : 0.5)) * track.length) / count;
      if (onRig(s)) continue;
      const station = stationAt(list, track.length, s);
      const spot = line?.at(station) ?? station;
      const lateral = poleLateral(spot, sign, track);
      const edge = spot.lx === station.lx ? station.half : 0;
      poles.push(lampPole(spot, sign, lateral, edge));
    }
  }
  return poles;
}

function streetLighting(list: Station[], track: StreetTrack, runs: Run[]) {
  const poles = streetPoles(list, track, runs);
  const rig = lightingRig(list, track.length);
  const kit = lampKit("street");
  for (const { base, head } of poles) {
    const [x = 0, y = 0, z = 0] = base;
    const [tx = 0, ty = 0, tz = 0] = head;
    lampPost(kit, {
      foot: [x, z],
      tips: [[tx, tz]],
      base: y,
      height: ty - y,
      girth: poleGirth,
      head: headScale,
      steady: true,
    });
  }
  return {
    poles: [...poles, ...rig],
    posts: lampParts(kit, "street lamp", "track pole lamps"),
  };
}

function overheads(
  list: Station[],
  track: TrainingTrack,
  bridges: number[],
): Part[] {
  const crossings = bridges.map((at, index) => ({
    at,
    board: crossingBoards[index % crossingBoards.length] ?? "revracers",
    kind: "bridge",
  }));
  const built = gantryParts(list, track.length, [
    ...crossings,
    ...dressing.gantries,
  ]);
  return [
    built.steel.part("overhead steel", "track gantry steel"),
    built.faces.part("banner wraps", "track aged wraps"),
    built.deck.part("overhead deck", "track stand concrete"),
  ];
}

export function pitMarkings(
  list: Station[],
  track: StreetTrack,
  diagonals = true,
  rectangles = true,
): Part {
  const builder = new Builder(1);
  const pit = track.pitLane;
  const sign = pitSign(track);
  const { length } = track;
  const step = length / list.length;
  const diagonal = (from: number, to: number, inward: boolean) => {
    const span = wrap(to - from, length);
    const lateral = (station: Station) => {
      const t = wrap(station.s - from, length) / span;
      return (
        sign *
        (station.half + (pit.pitWall - station.half) * (inward ? t : 1 - t))
      );
    };
    strip(
      builder,
      spanRows(list, length, from, span, step),
      lateral,
      (station) => lateral(station) + sign * pitLine,
      0.004,
    );
  };
  if (diagonals) {
    diagonal(pit.entry, pit.wallStart, true);
    diagonal(pit.wallEnd, pit.exit, false);
  }
  const garageSpan = wrap(pit.garageEnd - pit.garageStart, length);
  strip(
    builder,
    spanRows(list, length, pit.garageStart, garageSpan, step),
    () => sign * (workingLane - pitLine / 2),
    () => sign * (workingLane + pitLine / 2),
    0.004,
  );
  if (!rectangles) return builder.part("pit markings", "track lane road paint");
  const bays = Math.round(garageSpan / pit.baySpacing);
  const near = sign * (pit.boxLateral - boxWidth / 2);
  const far = sign * (pit.boxLateral + boxWidth / 2);
  for (const centre of boxCentres(pit.garageStart, pit.baySpacing, bays)) {
    const back = centre - boxLength / 2;
    const front = centre + boxLength / 2;
    rectangle(builder, list, length, [back, back + pitLine], [near, far]);
    rectangle(builder, list, length, [front - pitLine, front], [near, far]);
    rectangle(
      builder,
      list,
      length,
      [back, front],
      [near, near + sign * pitLine],
    );
    rectangle(
      builder,
      list,
      length,
      [back, front],
      [far - sign * pitLine, far],
    );
  }
  return builder.part("pit markings", "track lane road paint");
}

export function terraced(list: Station[], length: number): Plot[] {
  return terraceZones(list, length, dressing.terraces);
}

function hospitality(list: Station[], length: number): Part[] {
  const built = terraceParts(list, length, dressing.terraces);
  const flags = flagParts(list, length, dressing.flags);
  return [
    built.glass.part("terrace glazing", "track paddock hall"),
    built.deck.part("terrace decks", "track stand concrete"),
    built.frame.part("terrace frame", "track pole steel"),
    built.roof.part("terrace roof", "track stand roof"),
    built.glow.part("terrace lights", "track stand lights"),
    loosePart(flags.cloth.part("flag cloth", "track wall wraps")),
    flags.poles.part("flag poles", "track pole steel"),
  ];
}

export function streetParts(
  track: StreetTrack,
  line: LinePath | null,
  bridges: number[],
  venue: Venue,
  terrain?: Ground,
): {
  parts: Part[];
  poles: StreetPole[];
  crew: CrewSpot[];
  cars: GarageCar[];
} {
  const list = stations(track, line);
  const side = venue.paddock
    ? { ...venue.paddock, wall: track.pitLane.pitWall }
    : null;
  const runs = barrierLines(wallRuns(track), list, track);
  const { poles, posts } = streetLighting(list, track, runs);
  const over = overheads(list, track, bridges);
  return {
    parts: [
      road(list, track),
      edgeLines(list, track),
      markings(list, track),
      laneDashes(list, track),
      ...lanePaintParts(list, track.length, track.pitLane, {
        line: "track lane road paint",
        floor: "track slab asphalt",
        gore: "track gore road paint",
        asphalt: {
          name: "track lane asphalt",
          edges: (station) => [
            roadEdge(station, 1) + track.runoff,
            wallAt(station, 1),
          ],
        },
      }),
      ...kerbParts(list, track, streetKerbs),
      runoff(list, track),
      ...hungWall(
        barrierFaces(list, track, runs, dressing.boards, "track barrier print"),
        list,
      ),
      ...barrierBody(list, track, runs, streetClimate, dressing.boards),
      ...cageParts(list, track, runs, streetClimate.rust, dressing.boards),
      ...brakingBoards(list, track.length, track.turns ?? []),
      ...posts,
      ...over,
      gantry(list, track),
      startBanner(list, track),
      lamps(list, track),
      trackProps(list, track.length, track.props ?? []),
      ...venueParts(
        list,
        track,
        venue,
        track.pitLane,
        terrain
          ? (st, d) =>
              pavementHeight(terrain, st.x + d * st.lx, st.z + d * st.lz, st.y)
          : null,
      ),
      ...hospitality(list, track.length),
    ],
    poles,
    crew: [],
    cars: side ? garageCars(side, track.length) : [],
  };
}
