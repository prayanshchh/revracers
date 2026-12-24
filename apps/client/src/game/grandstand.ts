import {
  Builder,
  place,
  type Station,
  stationAt,
  wrap,
} from "./training-layout.ts";
import { between, marksOf, plus, vec } from "./barrier-kit.ts";
import { beam, spanRows, straights, wallAt, wordFit } from "./street-layout.ts";
import { dripLine, emptyStructure, type Structure } from "./stand-footing.ts";
import type { Site } from "./stand-members.ts";
import {
  type Canopy,
  frameCount,
  girder,
  panelCount,
  pier,
  rakers,
  sheetHeight,
  type Section,
  trussFoot,
} from "./stand-structure.ts";
import { type Rake, rakerTop, soffits, teeth } from "./stand-soffit.ts";
import { hash } from "./street-shell.ts";
import { boardRow, wrapAspect, wrapV } from "./trackside-plan.ts";
import { signAspect, signRow, signV } from "./stand-signs.ts";

export interface StandLook {
  seat?: string;
  sign?: string;
  crest?: string;
  clad?: string;
  cover?: number;
  flags?: number;
  solid?: boolean;
  top?: number;
}

export interface StandSpec extends StandLook {
  from: number;
  to: number;
  side: number;
  rows: number;
  roof?: boolean;
  gap?: number;
  board?: string;
  overhang?: number;
  clearance?: number;
  lateral?: number;
  lift?: number;
}

export interface StandParts extends Structure {
  deck: Builder;
  aisle: Builder;
  skirt: Builder;
  banner: Builder;
  frame: Builder;
  roof: Builder;
  glow: Builder;
  seats: Map<string, Builder>;
  sign: Builder;
  red: Builder;
  rail: Builder;
}

export type Ground = (station: Station, lateral: number) => number;

const defaultGap = 3.4;
const rowDepth = 0.8;
const rowRise = 0.45;
const frontRise = 2.3;
const bannerTall = 1.1;
const bannerWords: Record<Site, number> = {
  dust: 0,
  street: 2,
  sand: 2,
  damp: 1,
};
const skirtBury = 1.2;
const walkway = 1.4;
const rearInset = 0.08;
const step = 2;
const aisleEvery = 13;
const aisleWidth = 1.3;
const aisleLift = 0.03;
const seatAt = 0.55;
const seatSpacing = 0.52;
const seatsTaken = 0.93;
const postSpacing = 3.2;
const post = 0.1;
const railRise = 1.1;
const roofLift = 5.2;
const roofFront = 4.5;
const roofBack = 1.2;
const roofRise = 0.7;
const roofThick = 0.35;
const lampInset = 1.2;
const lampWidth = 0.3;
const lineSeed = 500;
const lineOverhang = 0.6;
const lineClearance = 4.2;
const minRows = 4;
const maxRows = 46;
const seatBack = 0.42;
const seatInset = 0.62;
const signTall = 1.6;
const backTall = 2.6;
const backLift = 1.2;
const cladTall = 4;
const cladLift = 0.42;
const coverClearance = 4.65;
const coverRise = 0.45;
const railPost = 0.04;
const railTube = 0.03;
const railPosts = 2.4;
const aisleRail = 0.9;
const flagPole = 6;
const flagTall = 1.6;
const flagWide = 2.6;
const flagColumns = 6;
const flagWave = 0.22;
const stairWide = 1.3;
const stairGap = 0.2;
const stairRise = 2.2;
const stairReach = 5.5;
const stairPost = 0.17;

const runLimit = 24;
const runSlack = 0.012;

type Reach = Pick<Shape, "base" | "lift" | "depth"> & { spec: StandSpec };

function edgesOf(shape: Reach, station: Station): number[] {
  const base = shape.base(station);
  const lift = shape.lift(station);
  return [base, base + walkway + shape.depth].flatMap((d) =>
    place(station, shape.spec.side * d, lift),
  );
}

function straightTo(
  edges: number[][],
  from: number,
  to: number,
  slack = runSlack,
): boolean {
  const a = edges[from] ?? [];
  const b = edges[to] ?? [];
  for (let i = from + 1; i < to; i++) {
    const t = (i - from) / (to - from);
    const off = (edges[i] ?? []).some(
      (v, k) =>
        Math.abs(v - (a[k] ?? 0) - ((b[k] ?? 0) - (a[k] ?? 0)) * t) > slack,
    );
    if (off) return false;
  }
  return true;
}

function runsOf(shape: Reach, rows: Station[]): Station[] {
  const edges = rows.map((station) => edgesOf(shape, station));
  const kept: Station[] = [];
  let from = 0;
  while (from < rows.length) {
    const start = rows[from];
    if (start) kept.push(start);
    let to = from + 1;
    while (
      to + 1 < rows.length &&
      (to + 1 - from) * step <= runLimit &&
      straightTo(edges, from, to + 1)
    )
      to++;
    from = to;
  }
  return kept;
}

interface Shape {
  spec: StandSpec;
  rows: Station[];
  runs: Station[];
  span: number;
  reads: number;
  at: (offset: number) => Station;
  base: (station: Station) => number;
  lift: (station: Station) => number;
  depth: number;
  rise: number;
  top: number;
  scaffolded: boolean;
  ground: Ground | null;
  original?: Shape;
}

export interface StandLine extends StandLook {
  from: number[];
  to: number[];
  depth: number;
  base: number;
  roof: boolean;
  board?: string;
}

export function emptyStand(site: Site = "dust"): StandParts {
  return {
    ...emptyStructure(site),
    deck: new Builder(1),
    aisle: new Builder(1),
    skirt: new Builder(1),
    banner: new Builder(1),
    frame: new Builder(1),
    roof: new Builder(1),
    glow: new Builder(1),
    seats: new Map(),
    sign: new Builder(1),
    red: new Builder(1),
    rail: new Builder(1),
  };
}

function riseOf(look: StandLook, rows: number): number {
  return look.top ? Math.max(0.2, (look.top - frontRise) / rows) : rowRise;
}

export function looks(line: StandLook): StandLook {
  const kept: StandLook = {};
  if (line.seat) kept.seat = line.seat;
  if (line.sign) kept.sign = line.sign;
  if (line.crest) kept.crest = line.crest;
  if (line.clad) kept.clad = line.clad;
  if (line.cover) kept.cover = line.cover;
  if (line.top) kept.top = line.top;
  if (line.flags) kept.flags = line.flags;
  if (line.solid) kept.solid = line.solid;
  return kept;
}

function shapeOf(
  list: Station[],
  length: number,
  spec: StandSpec,
  ground: Ground | null,
): Shape {
  const span = wrap(spec.to - spec.from, length);
  const base = (station: Station) =>
    spec.lateral ?? wallAt(station, spec.side) + (spec.gap ?? defaultGap);
  const rise = riseOf(spec, spec.rows);
  const raised = (station: Station) =>
    ground ? ground(station, spec.side * base(station)) - station.y : 0;
  const depth = spec.rows * rowDepth;
  const lift = (station: Station) => spec.lift ?? raised(station);
  const rows = spanRows(list, length, spec.from, span, step);
  const shape: Shape = {
    spec,
    rows,
    runs: runsOf({ spec, base, lift, depth }, rows),
    span,
    reads: spec.side,
    at: (offset) => {
      const s = spec.from + offset;
      return { ...stationAt(list, length, s), s };
    },
    base,
    lift,
    depth,
    rise,
    top: frontRise + spec.rows * rise,
    scaffolded: !spec.solid,
    ground,
  };
  return spec.sign === "turn4" ? turnFour(shape) : shape;
}

function turnFour(shape: Shape): Shape {
  const end = (offset: number) => {
    const st = shape.at(offset);
    return place(st, shape.spec.side * shape.base(st));
  };
  const [x0 = 0, , z0 = 0] = end(0);
  const [x1 = 0, , z1 = 0] = end(shape.span);
  const at = (offset: number) => {
    const t = offset / shape.span;
    const station = shape.at(offset);
    const x = x0 + (x1 - x0) * t + 40 * t * (1 - t);
    const z = z0 + (z1 - z0) * t + 46 * t * (1 - t);
    const dx = x1 - x0 + 40 * (1 - 2 * t);
    const dz = z1 - z0 + 46 * (1 - 2 * t);
    const norm = Math.hypot(dx, dz);
    return { ...station, x, z, lx: dz / norm, lz: -dx / norm };
  };
  const rows = shape.rows.map((row) => at(row.s - shape.spec.from));
  const level = {
    base: () => 0,
    lift: (station: Station) =>
      shape.ground ? shape.ground(station, 0) - station.y : 0,
  };
  return {
    ...shape,
    ...level,
    original: shape,
    at,
    rows,
    runs: runsOf({ ...shape, ...level }, rows),
  };
}

function lineShape(line: StandLine, ground: Ground | null = null): Shape {
  const [ax = 0, az = 0] = line.from;
  const [bx = 0, bz = 0] = line.to;
  const span = Math.hypot(bx - ax, bz - az) || 1;
  const along = [(bx - ax) / span, (bz - az) / span];
  const at = (offset: number): Station => ({
    s: offset,
    x: ax + (along[0] ?? 0) * offset,
    y: line.base,
    z: az + (along[1] ?? 0) * offset,
    lx: -(along[1] ?? 0),
    lz: along[0] ?? 0,
    half: 0,
    left: 0,
    right: 0,
    wallLeft: 0,
    wallRight: 0,
    line: 0,
    rubber: 0,
  });
  const rows = Math.max(
    minRows,
    Math.min(maxRows, Math.floor((line.depth - walkway) / rowDepth)),
  );
  const count = Math.max(2, Math.round(span / step) + 1);
  const rise = riseOf(line, rows);
  const ends = Math.max(2, Math.ceil(span / runLimit) + 1);
  const evenly = (n: number) =>
    Array.from({ length: n }, (_, k) => at((span * k) / (n - 1)));
  return {
    spec: {
      from: 0,
      to: span,
      side: 1,
      rows,
      roof: line.roof,
      overhang: lineOverhang,
      clearance: lineClearance,
      ...(line.board ? { board: line.board } : {}),
      ...looks(line),
    },
    rows: evenly(count),
    runs: evenly(ends),
    span,
    reads: -1,
    at,
    base: () => 0,
    lift: () => 0,
    depth: rows * rowDepth,
    rise,
    top: frontRise + rows * rise,
    scaffolded: !line.solid,
    ground,
  };
}

function sweep(
  builder: Builder,
  shape: Shape,
  rows: Station[],
  profile: [number, number][],
  uv: (station: Station, along: number, rise: number) => number[],
): void {
  const first = builder.count;
  const { side } = shape.spec;
  const slopes = profile.map((point, index) => {
    const before = profile[index - 1] ?? point;
    const after = profile[index + 1] ?? point;
    const size = Math.hypot(after[0] - before[0], after[1] - before[1]) || 1;
    return [-(after[1] - before[1]) / size, (after[0] - before[0]) / size];
  });
  for (const station of rows) {
    let along = 0;
    profile.forEach(([lateral, height], index) => {
      const before = profile[index - 1];
      if (before) along += Math.hypot(lateral - before[0], height - before[1]);
      const [outward = 0, rise = 1] = slopes[index] ?? [];
      builder.vertex(
        place(
          station,
          side * (shape.base(station) + lateral),
          height + shape.lift(station),
        ),
        [station.lx * side * outward, rise, station.lz * side * outward],
        [uv(station, along, index / Math.max(1, profile.length - 1))],
      );
    });
  }
  builder.grid(rows.length, profile.length, first, shape.reads < 0);
}

function plain(station: Station, along: number): number[] {
  return [station.s, along];
}

function steps(rows: number, rise: number): [number, number][] {
  const profile: [number, number][] = [
    [0, frontRise],
    [walkway, frontRise],
  ];
  for (let k = 1; k <= rows; k++) {
    const edge = walkway + k * rowDepth - (k === rows ? rearInset : 0);
    profile.push(
      [edge, frontRise + (k - 1) * rise],
      [edge, frontRise + k * rise],
    );
  }
  profile.push([walkway + rows * rowDepth, frontRise + rows * rise]);
  return profile;
}

function signStrip(
  builder: Builder,
  shape: Shape,
  name: string,
  lateral: number,
  from: number,
  tall: number,
  facing: number,
): void {
  const row = signRow(name);
  const tile = tall * signAspect;
  sweep(
    builder,
    shape,
    shape.runs,
    [
      [lateral, from],
      [lateral, from + tall],
    ],
    (station, _, rise) => [
      (facing * shape.reads * (station.s - shape.spec.from)) / tile,
      signV(row, rise),
    ],
  );
}

interface Lettering {
  rows: Station[];
  u: (station: Station) => number;
}

const mix = (a: number, b: number, t: number) => a + (b - a) * t;

function reached(marks: number[], at: number): [number, number] {
  const next = marks.findIndex((mark) => mark >= at);
  const k = next < 0 ? marks.length - 1 : Math.max(1, next);
  const [from = 0, to = from] = [marks[k - 1], marks[k]];
  return [k - 1, to === from ? 0 : (at - from) / (to - from)];
}

function lettering(shape: Shape, words: number): Lettering[] {
  const { reads, runs, spec } = shape;
  const tile = bannerTall * wrapAspect;
  if (!words)
    return [{ rows: runs, u: ({ s }) => (reads * (s - spec.from)) / tile }];
  const footOf = (station: Station) =>
    vec(place(station, spec.side * shape.base(station)));
  return straights(runs, footOf).flatMap((rows) => {
    const marks = marksOf(rows.map(footOf));
    const total = marks.at(-1) ?? 0;
    const spots = rows.map(({ s }) => s);
    const read = ({ s }: Station) => {
      const [k, t] = reached(spots, s);
      const mark = mix(marks[k] ?? 0, marks[k + 1] ?? total, t);
      return reads > 0 ? mark : total - mark;
    };
    const [plain, word] = wordFit(total, tile / words);
    const print = (station: Station) =>
      (read(station) - plain / 2) / (word * words);
    if (!plain) return [{ rows, u: print }];
    const blank = (station: Station) => (read(station) - total) / tile;
    const cuts = [plain / 2, total - plain / 2].flatMap((mark) => {
      const [k, t] = reached(marks, mark);
      const [a, b] = [rows[k], rows[k + 1]];
      if (!a || !b) return [];
      const [x, y, z] = plus(footOf(a), between(footOf(a), footOf(b), t), -1);
      const s = mix(a.s, b.s, t);
      return [{ ...a, s, x: a.x - x, y: a.y - y, z: a.z - z }];
    });
    const edges = [...rows.slice(0, 1), ...cuts, ...rows.slice(-1)];
    return edges.slice(1).map((to, i) => {
      const from = edges[i] ?? to;
      const inside = rows.filter(({ s }) => s > from.s && s < to.s);
      return { rows: [from, ...inside, to], u: i === 1 ? print : blank };
    });
  });
}

function front(parts: StandParts, shape: Shape): void {
  const { sign } = shape.spec;
  const tall = sign ? signTall : bannerTall;
  sweep(
    parts.skirt,
    shape,
    shape.runs,
    [
      [0, -skirtBury],
      [0, frontRise - tall],
    ],
    plain,
  );
  if (sign) {
    signStrip(parts.sign, shape, sign, -0.02, frontRise - tall, tall, 1);
    return;
  }
  const row = boardRow(shape.spec.board ?? "revracers");
  for (const { rows, u } of lettering(shape, bannerWords[parts.site]))
    sweep(
      parts.banner,
      shape,
      rows,
      [
        [-0.02, frontRise - bannerTall],
        [-0.02, frontRise],
      ],
      (station, _, rise) => [u(station), wrapV(row, rise)],
    );
}

function underside(shape: Shape, d: number) {
  return (
    frontRise - 0.22 + (Math.max(0, d - walkway) / rowDepth - 1) * shape.rise
  );
}

function end(parts: StandParts, shape: Shape, station: Station): void {
  const { side } = shape.spec;
  const outward = station === shape.runs[0] ? -1 : 1;
  const direction = outward * shape.reads * side;
  const normal = [-station.lz * direction, 0, station.lx * direction];
  const lift = shape.lift(station);
  const open = shape.scaffolded && !shape.spec.clad;
  const skin = shape.spec.clad ? parts.red : parts.aisle;
  const strip = (from: number, to: number, height: number) => {
    const first = skin.count;
    const low = (d: number) => (open ? underside(shape, d) : -skirtBury);
    const corners: [number, number][] = [
      [from, low(from)],
      [to, low(to)],
      [to, height],
      [from, height],
    ];
    for (const [lateral, rise] of corners)
      skin.vertex(
        place(station, side * (shape.base(station) + lateral), rise + lift),
        normal,
        [[lateral, rise]],
      );
    if (shape.reads * outward > 0)
      skin.quad(first, first + 1, first + 2, first + 3);
    else skin.quad(first, first + 3, first + 2, first + 1);
  };
  strip(0, walkway, frontRise);
  for (let k = 0; k < shape.spec.rows; k++)
    strip(
      walkway + k * rowDepth,
      walkway + (k + 1) * rowDepth,
      frontRise + k * shape.rise,
    );
}

function runsWithin(shape: Shape, from: number, to: number): number[] {
  return shape.runs
    .map((station) => station.s - (shape.runs[0]?.s ?? 0))
    .filter((s) => s > from + 0.2 && s < to - 0.2);
}

function aisleSpans(shape: Shape): [number, number][] {
  const count = Math.max(1, Math.round(shape.span / aisleEvery));
  return Array.from({ length: count }, (_, k) => {
    const centre = (shape.span * (k + 0.5)) / count;
    return [centre - aisleWidth / 2, centre + aisleWidth / 2];
  });
}

function aisles(parts: StandParts, shape: Shape): void {
  const profile = steps(shape.spec.rows, shape.rise).map(
    ([lateral, height]): [number, number] => [lateral, height + aisleLift],
  );
  for (const [from, to] of aisleSpans(shape))
    sweep(
      parts.aisle,
      shape,
      [from, ...runsWithin(shape, from, to), to].map(shape.at),
      profile,
      plain,
    );
}

type Spot = (lateral: number, height: number) => number[];

function spotAt(shape: Shape, offset: number): Spot {
  const station = shape.at(offset);
  const lift = shape.lift(station);
  return (lateral, height) =>
    place(
      station,
      shape.spec.side * (shape.base(station) + lateral),
      height + lift,
    );
}

function bays(shape: Shape, spacing: number): Spot[] {
  const count = Math.max(2, Math.round(shape.span / spacing) + 1);
  return Array.from({ length: count }, (_, k) =>
    spotAt(shape, (shape.span * k) / (count - 1)),
  );
}

function sectionAt(shape: Shape, offset: number): Section {
  const { spec } = shape;
  const station = shape.at(offset);
  const at = spotAt(shape, offset);
  const side = [-station.lz * spec.side, 0, station.lx * spec.side];
  const grade = (d: number, along = 0) => {
    if (!shape.ground) return 0;
    const near = {
      ...station,
      x: station.x + (side[0] ?? 0) * along,
      z: station.z + (side[2] ?? 0) * along,
    };
    return (
      shape.ground(near, spec.side * (shape.base(station) + d)) -
      station.y -
      shape.lift(station)
    );
  };
  const out = [station.lx * spec.side, 0, station.lz * spec.side];
  return { at, grade, side, out };
}

const castSites = new Set<Site>(["sand", "damp"]);
const soffitSlack = 0.025;

function rakeOf(shape: Shape, cast: boolean): Rake {
  return {
    rows: shape.spec.rows,
    rise: shape.rise,
    depth: rowDepth,
    start: walkway,
    level: frontRise,
    cast,
  };
}

function soffitBays(shape: Shape, count: number): Section[][] {
  return Array.from({ length: count }, (_, i) => {
    const from = (shape.span * i) / count;
    const to = (shape.span * (i + 1)) / count;
    const spots = [from, ...runsWithin(shape, from, to), to];
    const edges = spots.map((s) => edgesOf(shape, shape.at(s)));
    let last = 0;
    return spots
      .filter((_, k) => {
        const kept =
          k === 0 ||
          k === spots.length - 1 ||
          !straightTo(edges, last, k + 1, soffitSlack);
        if (kept) last = k;
        return kept;
      })
      .map((s) => sectionAt(shape, s));
  });
}

function structure(parts: StandParts, shape: Shape) {
  const rear = walkway + shape.depth;
  const count = frameCount(shape.span);
  const sections: Section[] = Array.from({ length: count + 1 }, (_, i) =>
    sectionAt(shape, (shape.span * i) / count),
  );
  const roof = canopy(parts, shape);
  drips(parts, shape, roof ? [roof.rear + 0.12] : [rear + 0.1]);
  if (!shape.scaffolded) {
    sweep(
      parts.aisle,
      shape,
      shape.runs,
      [
        [rear, shape.top + railRise],
        [rear, -skirtBury],
      ],
      plain,
    );
    return;
  }
  const cast = castSites.has(parts.site) && roof !== undefined;
  const rake = rakeOf(shape, cast);
  sweep(
    parts.aisle,
    shape,
    shape.runs,
    [
      [rear, shape.top],
      [rear, underside(shape, rear)],
    ],
    plain,
  );
  soffits(parts, soffitBays(shape, count), rake);
  rakers(parts, sections, rake, roof);
  const posts = bays(shape, postSpacing);
  posts.forEach((at, i) => {
    beam(
      parts.frame,
      at(rear, shape.top - shape.rise),
      at(rear, shape.top + railRise),
      post,
    );
    const next = posts[i + 1];
    if (next)
      for (const h of [0.54, railRise])
        beam(
          parts.frame,
          at(rear, shape.top + h),
          next(rear, shape.top + h),
          0.064,
        );
  });
}

function drips(parts: StandParts, shape: Shape, lines: number[]) {
  const count = Math.max(2, Math.round(shape.span / 1.5));
  for (const d of lines)
    dripLine(
      parts,
      Array.from({ length: count + 1 }, (_, i) => {
        const run = (shape.span * i) / count;
        const { at, grade } = sectionAt(shape, run);
        return {
          run,
          at: (out: number) => at(d + out, grade(d + out) + 0.016),
        };
      }),
      shape.span + d,
    );
}

function purlins(parts: StandParts, shape: Shape, roof: Canopy) {
  const { edge, rear: back } = roof;
  const panels = panelCount(roof);
  for (let j = 0; j <= panels; j++) {
    const d = edge + ((back - 0.5 - edge) * j) / panels;
    const h = sheetHeight(roof, d);
    const drop = j === 0 ? 0.72 : 0.16;
    sweep(
      parts.frame,
      shape,
      shape.runs,
      [
        [d - 0.085, h + 0.01],
        [d + 0.085, h + 0.01],
        [d + 0.085, h - drop],
        [d - 0.085, h - drop],
        [d - 0.085, h + 0.01],
      ],
      plain,
    );
  }
}

function canopyOf(shape: Shape): Canopy | undefined {
  const { spec } = shape;
  if (!spec.roof && !spec.cover) return;
  const edge = spec.cover
    ? walkway + shape.depth * (1 - spec.cover)
    : -(spec.overhang ?? roofFront);
  const back = walkway + shape.depth + roofBack;
  const low =
    shape.top + (spec.cover ? coverClearance : (spec.clearance ?? roofLift));
  const pitch = (spec.cover ? coverRise : roofRise) / (back - edge);
  return { edge, rear: back, low, pitch };
}

function canopy(parts: StandParts, shape: Shape): Canopy | undefined {
  const roof = canopyOf(shape);
  if (!roof) return;
  const { edge, rear: back, low } = roof;
  const high = sheetHeight(roof, edge);
  const faces: [number, number][][] = [
    [
      [edge, high + roofThick],
      [back, low + roofThick],
    ],
    [
      [back, low],
      [edge, high],
    ],
    [
      [edge, high],
      [edge, high + roofThick],
    ],
    [
      [back, low + roofThick],
      [back, low],
    ],
  ];
  for (const face of faces) sweep(parts.roof, shape, shape.runs, face, plain);
  purlins(parts, shape, roof);
  const lamp = edge + lampInset;
  const light = sheetHeight(roof, lamp) - 0.04;
  sweep(
    parts.skirt,
    shape,
    shape.runs,
    [
      [lamp + lampWidth, light + 0.06],
      [lamp + lampWidth, light],
      [lamp, light],
      [lamp, light + 0.06],
    ],
    plain,
  );
  sweep(
    parts.glow,
    shape,
    shape.runs,
    [
      [lamp + lampWidth, light - 0.01],
      [lamp, light - 0.01],
    ],
    plain,
  );
  return roof;
}

function seatBacks(parts: StandParts, shape: Shape, colour: string): void {
  const builder = parts.seats.get(colour) ?? new Builder(1);
  parts.seats.set(colour, builder);
  const gaps = aisleSpans(shape);
  const open: [number, number][] = [];
  let start = 0;
  for (const [from, to] of gaps) {
    open.push([start, from]);
    start = to;
  }
  open.push([start, shape.span]);
  for (const [from, to] of open) {
    if (to - from < 1) continue;
    const count = Math.max(2, Math.round((to - from) / step) + 1);
    const rows = Array.from({ length: count }, (_, k) =>
      shape.at(from + ((to - from) * k) / (count - 1)),
    );
    for (let k = 0; k < shape.spec.rows; k++) {
      const lateral = walkway + k * rowDepth + seatInset;
      const height = frontRise + k * shape.rise;
      sweep(
        builder,
        shape,
        rows,
        [
          [lateral, height + seatBack],
          [lateral + 0.04, height - 0.01],
        ],
        (station, _, rise) => [
          (station.s - shape.spec.from) / seatSpacing,
          rise,
        ],
      );
    }
  }
}

function rails(parts: StandParts, shape: Shape): void {
  const posts = bays(shape, railPosts);
  let before: number[] | null = null;
  for (const at of posts) {
    const top = at(0.12, frontRise + railRise);
    beam(parts.rail, at(0.12, frontRise), top, railPost);
    if (before) beam(parts.rail, before, top, railTube);
    before = top;
  }
  const back = walkway + shape.depth;
  for (const [from, to] of aisleSpans(shape))
    for (const offset of [from, to]) {
      const at = spotAt(shape, offset);
      const bottom = at(walkway, frontRise + aisleRail);
      const top = at(back, shape.top + aisleRail);
      beam(parts.rail, bottom, top, railTube);
      for (let k = 0; k <= shape.spec.rows; k += 4) {
        const lateral = walkway + k * rowDepth;
        const floor = frontRise + k * shape.rise;
        beam(
          parts.rail,
          at(lateral, floor),
          at(lateral, floor + aisleRail),
          railPost,
        );
      }
    }
}

function stairTower(parts: StandParts, shape: Shape, outward: number): void {
  const back = walkway + shape.depth;
  const front = back - stairReach;
  const edge = outward < 0 ? -0.4 : shape.span + 0.4;
  const lanes = [0, stairWide + stairGap].map((k) => edge + outward * k);
  const flights = 1 + 2 * Math.ceil((shape.top / stairRise - 1) / 2);
  const rise = shape.top / flights;
  const spot = (offset: number) => spotAt(shape, offset);
  for (let k = 0; k < flights; k++) {
    const lane = lanes[k % 2] ?? edge;
    const near = spot(lane);
    const far = spot(lane + outward * stairWide);
    const [from, to] = k % 2 === 0 ? [front, back] : [back, front];
    const first = parts.aisle.count;
    for (const [at, lateral, height] of [
      [near, from, k * rise],
      [far, from, k * rise],
      [far, to, (k + 1) * rise],
      [near, to, (k + 1) * rise],
    ] as const)
      parts.aisle.vertex(at(lateral, height), [0, 1, 0], [[lateral, height]]);
    if (outward * shape.reads * (to - from) > 0)
      parts.aisle.quad(first, first + 1, first + 2, first + 3);
    else parts.aisle.quad(first, first + 3, first + 2, first + 1);
    beam(
      parts.frame,
      near(to, (k + 1) * rise - 0.08),
      far(to, (k + 1) * rise - 0.08),
      0.19,
    );
    for (const edgeAt of [near, far])
      beam(
        parts.frame,
        edgeAt(from, k * rise - 0.07),
        edgeAt(to, (k + 1) * rise - 0.07),
        0.16,
      );
    beam(
      parts.rail,
      near(from, k * rise + aisleRail),
      near(to, (k + 1) * rise + aisleRail),
      railTube,
    );
  }
  landings(parts, shape, outward, edge, flights);
}

function landings(
  parts: StandParts,
  shape: Shape,
  outward: number,
  edge: number,
  flights: number,
) {
  const back = walkway + shape.depth;
  const front = back - stairReach;
  const rise = shape.top / flights;
  const far = edge + outward * (stairWide + stairGap);
  const spot = (offset: number) => spotAt(shape, offset);
  for (let k = 1; k <= flights; k++) {
    const landing = k % 2 === 1 ? back : front;
    const h = k * rise;
    beam(
      parts.frame,
      spot(edge)(landing, h - 0.1),
      spot(far + outward * stairWide)(landing, h - 0.1),
      0.22,
    );
    if (k === flights)
      beam(
        parts.aisle,
        spot(edge)(landing, h - 0.15),
        spot(outward < 0 ? 0 : shape.span)(back, h - 0.15),
        0.38,
      );
  }

  for (const offset of [edge, far + outward * stairWide]) {
    const section = sectionAt(shape, offset);
    for (const d of [front, back])
      pier(parts, section, d, shape.top + railRise, stairPost);
  }
}

function crestFlags(parts: StandParts, shape: Shape, spacing: number): void {
  const back = walkway + shape.depth;
  const row = signRow("flag");
  const count = Math.max(1, Math.floor(shape.span / spacing));
  const share = flagWide / flagTall / signAspect;

  for (let k = 0; k < count; k++) {
    const offset = (shape.span * (k + 0.5)) / count;
    const pole = spotAt(shape, offset);
    const station = shape.at(offset);
    const normal = [-station.lx * shape.reads, 0, -station.lz * shape.reads];
    beam(
      parts.rail,
      pole(back, shape.top),
      pole(back, shape.top + flagPole),
      0.08,
    );
    const first = parts.sign.count;
    for (let c = 0; c <= flagColumns; c++) {
      const u = c / flagColumns;
      const spot = spotAt(shape, Math.min(shape.span, offset + u * flagWide));
      const wave = Math.sin(u * Math.PI * 1.6 + k * 1.7) * flagWave * u;
      for (const rise of [0, 1])
        parts.sign.vertex(
          spot(back + wave, shape.top + flagPole - flagTall * (1 - rise)),
          normal,
          [[u * share, signV(row, rise)]],
        );
    }
    for (let c = 0; c < flagColumns; c++) {
      const a = first + c * 2;
      parts.sign.quad(a, a + 2, a + 3, a + 1);
    }
  }
}

function crestPanel(parts: StandParts, shape: Shape, name: string): void {
  const back = walkway + shape.depth - 0.045;
  const from = shape.top + backLift;
  signStrip(parts.sign, shape, name, back, from, backTall, 1);
  for (const at of bays(shape, postSpacing))
    beam(
      parts.frame,
      at(back + 0.045, shape.top),
      at(back + 0.045, from + backTall),
      post,
    );
}

function cladding(parts: StandParts, shape: Shape, name: string): void {
  const back = walkway + shape.depth + 0.055;
  const band = Math.min(cladTall, shape.top * 0.45);
  const from = shape.top * cladLift;
  sweep(
    parts.red,
    shape,
    shape.runs,
    [
      [back, -skirtBury],
      [back, from],
    ],
    plain,
  );
  sweep(
    parts.red,
    shape,
    shape.runs,
    [
      [back, from + band],
      [back, shape.top + railRise],
    ],
    plain,
  );
  signStrip(parts.sign, shape, name, back + 0.01, from, band, -1);
}

function build(parts: StandParts, shape: Shape): void {
  const { spec } = shape;
  sweep(parts.deck, shape, shape.runs, steps(spec.rows, shape.rise), plain);
  front(parts, shape);
  const first = shape.runs[0];
  const last = shape.runs.at(-1);
  if (first) end(parts, shape, first);
  if (last) end(parts, shape, last);
  aisles(parts, shape);
  structure(parts, shape);
  dressed(parts, shape);
}

function dressed(parts: StandParts, shape: Shape): void {
  const { spec } = shape;
  if (spec.seat) {
    seatBacks(parts, shape, spec.seat);
    rails(parts, shape);
    if (shape.scaffolded) {
      stairTower(parts, shape, -1);
      stairTower(parts, shape, 1);
    }
  }
  if (spec.crest) crestPanel(parts, shape, spec.crest);
  if (spec.clad) cladding(parts, shape, spec.clad);
  if (spec.flags && spec.seat) crestFlags(parts, shape, spec.flags);
}

export function standParts(
  list: Station[],
  length: number,
  specs: StandSpec[],
  parts: StandParts,
  ground: Ground | null = null,
): void {
  for (const spec of specs) build(parts, shapeOf(list, length, spec, ground));
}

export function tierFrames(
  list: Station[],
  length: number,
  spec: StandSpec,
  parts: StandParts,
  ground: Ground,
  reach: number,
): void {
  const shape = shapeOf(list, length, spec, ground);
  const rear = walkway + shape.depth;
  const rake = rakeOf(shape, true);
  const count = frameCount(shape.span);
  sweep(
    parts.aisle,
    shape,
    shape.runs,
    [
      [rear, shape.top],
      [rear, underside(shape, rear)],
    ],
    plain,
  );
  soffits(parts, soffitBays(shape, count), rake);
  const level = (d: number) => rakerTop(rake, d) - 0.23;
  for (const offset of [0, shape.span]) {
    const section = sectionAt(shape, offset);
    const { at } = section;
    girder(parts, at(0.1, level(walkway)), at(walkway, level(walkway)), 0.46);
    girder(parts, at(walkway, level(walkway)), at(reach, level(reach)), 0.46);
    teeth(parts, section, rake);
    for (const d of [walkway, (walkway + reach) / 2])
      pier(parts, section, d, level(d) - 0.21, 0.36);
  }
}

export function lineStandParts(
  lines: StandLine[],
  parts: StandParts,
  ground: Ground | null = null,
): void {
  for (const line of lines) build(parts, lineShape(line, ground));
}

const bodyDepth = 0.36;
const headRoom = 1;

function seatRow(
  shape: Shape,
  row: number,
  gaps: [number, number][],
  taken: (seat: number) => boolean,
  spots: number[],
): void {
  const { spec } = shape;
  const lateral = walkway + (row + seatAt) * rowDepth;
  const height = frontRise + row * shape.rise;
  const at = (station: Station) =>
    place(
      station,
      spec.side * (shape.base(station) + lateral),
      height + shape.lift(station),
    );
  let seat = 0;
  shape.rows.slice(1).forEach((station, index) => {
    const before = shape.rows[index] ?? station;
    const near = at(before);
    const far = at(station);
    const wide = gapBetween(near, far);
    if (row % rowsApart(shape, wide / Math.abs(station.s - before.s))) return;
    const count = Math.max(1, Math.round(wide / seatSpacing));
    for (let n = 0; n < count; n++) {
      seat += 1;
      const t = (n + 0.5) / count;
      const along = before.s + (station.s - before.s) * t - spec.from;
      if (gaps.some(([from, to]) => along > from && along < to)) continue;
      if (taken(seat))
        spots.push(...near.map((v, k) => v + ((far[k] ?? v) - v) * t));
    }
  });
}

function rowsApart(shape: Shape, stretch: number): number {
  const deep = rowDepth / stretch;
  if (deep >= bodyDepth) return 1;
  const room = Math.ceil(headRoom / shape.rise);
  return Math.min(room, Math.round(bodyDepth / deep));
}

function gapBetween(a: number[], b: number[]): number {
  return Math.hypot((b[0] ?? 0) - (a[0] ?? 0), (b[2] ?? 0) - (a[2] ?? 0));
}

function seated(shape: Shape, index: number, spots: number[]): void {
  const gaps = aisleSpans(shape);
  for (let row = 0; row < shape.spec.rows; row++) {
    const start = spots.length;
    seatRow(
      shape.original ?? shape,
      row,
      gaps,
      (seat) => hash(index * 977 + row * 131 + seat * 0.618) < seatsTaken,
      spots,
    );
    if (shape.original) {
      const count = (spots.length - start) / 3;
      spots.length = start;
      const free = shape.span - gaps.length * aisleWidth;
      for (let i = 0; i < count; i++) {
        let s = (free * (i + 0.5)) / count;
        for (const [from] of gaps) if (s >= from) s += aisleWidth;
        spots.push(
          ...spotAt(shape, s)(
            walkway + (row + seatAt) * rowDepth,
            frontRise + row * shape.rise,
          ),
        );
      }
    }
  }
}

export const benchAhead = 0.14;

export interface StandPlan {
  span: number;
  rows: number;
  rise: number;
  front: number;
  deck: number;
  rails: Rail[];
  aisles: number[];
  at(offset: number, lateral: number, height: number): number[];
  roof?: Shelter;
}

export interface Rail {
  lateral: number;
  height: number;
  top: number;
  back?: number;
  floor?(offset: number, lateral: number): number | null;
}

export interface Shelter {
  from: number;
  to: number;
  foot(offset: number, lateral: number): number;
}

function planOf(shape: Shape): StandPlan {
  const roof = canopyOf(shape);
  return {
    span: shape.span,
    rows: shape.spec.rows,
    rise: shape.rise / rowDepth,
    front: walkway,
    deck: frontRise,
    rails: [{ lateral: 0.12, height: frontRise, top: railRise }],
    aisles: aisleSpans(shape).map(([from, to]) => (from + to) / 2),
    at: (offset, lateral, height) => spotAt(shape, offset)(lateral, height),
    ...(roof && {
      roof: {
        from: roof.edge,
        to: roof.rear,
        foot: (_: number, lateral: number) => trussFoot(roof, lateral),
      },
    }),
  };
}

export function standPlans(
  list: Station[],
  length: number,
  specs: StandSpec[],
  ground: Ground | null = null,
): StandPlan[] {
  return specs.map((spec) => planOf(shapeOf(list, length, spec, ground)));
}

export function lineStandPlans(lines: StandLine[]): StandPlan[] {
  return lines.map((line) => planOf(lineShape(line)));
}

export function standSeats(
  list: Station[],
  length: number,
  specs: StandSpec[],
  ground: Ground | null = null,
): number[] {
  const spots: number[] = [];
  specs.forEach((spec, index) => {
    seated(shapeOf(list, length, spec, ground), index, spots);
  });
  return spots;
}

export function lineStandSeats(lines: StandLine[]): number[] {
  const spots: number[] = [];
  lines.forEach((line, index) => {
    seated(lineShape(line), index + lineSeed, spots);
  });
  return spots;
}
