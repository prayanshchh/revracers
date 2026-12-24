import type { Station } from "./training-layout.ts";

type Span = readonly [from: number, to: number];

export interface PaintGhost {
  from: number;
  to: number;
  lateral: number;
  width: number;
  dash?: Span;
  tone: number;
}

interface RoadCut {
  at: number;
  across: Span;
  length: number;
  tone: number;
}

export interface RoadLook {
  seed: number;
  batches: readonly (readonly [from: number, tone: number])[];
  pavers: { width: number; spread: number; joint: number; run: number };
  mottle: number;
  patches: { perLap: number; tone: Span };
  cracks: number;
  film: {
    straight: number;
    approach?: number;
    braking: number;
    corner: number;
    width: number;
  };
  marks: { lockups: number; scrubs: number; wisps: number; strength: number };
  launches: number;
  dust: { edge: number; offLine: number; patchy: number };
  ghosts?: readonly PaintGhost[];
  cuts?: readonly RoadCut[];
}

export interface RoadRoute {
  length: number;
  list: Pick<Station, "s" | "x" | "z" | "half" | "line">[];
  speed: number[] | null;
  grid: { distance: number; offset: number }[];
}

export interface SheetSize {
  columns: number;
  step: number;
  reach: number;
}

export interface RoadSheet extends SheetSize {
  data: Uint8Array;
  rows: number;
  layers: number;
}

export const layerRows = 2048;
export const guardRows = 32;
export const usableRows = layerRows - 2 * guardRows;
const channels = 4;
const toneFrom = 0.5;
const flat = 128;
const fullBraking = 1.85;
const film = 1;
const dust = 2;
const relief = 3;
const gravity = 9.81;
const frontTrack = 0.79;
const rearTrack = 0.76;
const frontTyre = 0.29;
const rearTyre = 0.36;
const rearAxle = 1.7;
const straightSpeed = 95;

type Random = () => number;
type Curve = (run: number) => number;

function random(seed: number): Random {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash(x: number, y: number, seed: number): number {
  let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1) ^ seed;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function noise(x: number, y: number, seed: number): number {
  const cx = Math.floor(x);
  const cy = Math.floor(y);
  const fx = x - cx;
  const fy = y - cy;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const top = hash(cx, cy, seed) * (1 - u) + hash(cx + 1, cy, seed) * u;
  const low = hash(cx, cy + 1, seed) * (1 - u) + hash(cx + 1, cy + 1, seed) * u;
  return (top * (1 - v) + low * v) * 2 - 1;
}

function clamp(value: number, low = 0, high = 1): number {
  return Math.min(high, Math.max(low, value));
}

function ease(from: number, to: number, value: number): number {
  const t = clamp((value - from) / (to - from));
  return t * t * (3 - 2 * t);
}

function wrapped(value: number, length: number): number {
  return ((value % length) + length) % length;
}

export function sheetRow(row: number): number {
  return (
    Math.floor(row / usableRows) * layerRows + guardRows + (row % usableRows)
  );
}

class Drive {
  readonly line: Float32Array;
  readonly half: Float32Array;
  readonly bend: Float32Array;
  readonly speed: Float32Array;
  readonly push: Float32Array;

  constructor(
    readonly route: RoadRoute,
    readonly rows: number,
    readonly step: number,
  ) {
    const list = route.list;
    const n = list.length;
    const at = (i: number) => list[wrapped(i, n)] ?? list[0];
    const heading = list.map((_, i) => {
      const next = at(i + 1);
      const back = at(i - 1);
      return next && back ? Math.atan2(next.z - back.z, next.x - back.x) : 0;
    });
    const reach = 3;
    const spacing = route.length / n;
    const bend = heading.map((_, i) => {
      const turn =
        (heading[wrapped(i - reach, n)] ?? 0) -
        (heading[wrapped(i + reach, n)] ?? 0);
      return Math.atan2(Math.sin(turn), Math.cos(turn)) / (2 * reach * spacing);
    });
    const speed =
      route.speed ??
      bend.map((k) =>
        Math.min(straightSpeed, Math.sqrt((3 * gravity) / Math.abs(k || 1e-6))),
      );
    this.line = this.spread(list.map((station) => station.line));
    this.half = this.spread(list.map((station) => station.half));
    this.bend = this.spread(bend);
    this.speed = this.spread(speed);
    this.push = this.gain();
  }

  private spread(values: ArrayLike<number>): Float32Array {
    const count = values.length;
    return Float32Array.from({ length: this.rows }, (_, row) => {
      const f = ((row + 0.5) / this.rows) * count;
      const i = Math.floor(f);
      const t = f - i;
      const a = values[i % count] ?? 0;
      return a + ((values[(i + 1) % count] ?? a) - a) * t;
    });
  }

  private gain(): Float32Array {
    const span = Math.max(1, Math.round(6 / this.step));
    return Float32Array.from({ length: this.rows }, (_, row) => {
      const ahead = this.speed[(row + span) % this.rows] ?? 0;
      const back = this.speed[wrapped(row - span, this.rows)] ?? 0;
      return (ahead * ahead - back * back) / (4 * span * this.step) / gravity;
    });
  }

  row(s: number): number {
    return Math.floor(wrapped(s, this.route.length) / this.step) % this.rows;
  }

  at(values: Float32Array, s: number): number {
    return values[this.row(s)] ?? 0;
  }

  load(row: number): number {
    const v = this.speed[row] ?? 0;
    return ((this.bend[row] ?? 0) * v * v) / gravity;
  }

  runs(pick: (row: number) => boolean, shortest: number): Span[] {
    const spans: Span[] = [];
    let first = 0;
    while (first < this.rows && pick(first)) first++;
    let start = -1;
    for (let k = 0; k <= this.rows; k++) {
      const row = (first + k) % this.rows;
      const inside = k < this.rows && pick(row);
      if (inside && start < 0) start = first + k;
      if (inside || start < 0) continue;
      const span: Span = [start * this.step, (first + k) * this.step];
      if (span[1] - span[0] >= shortest) spans.push(span);
      start = -1;
    }
    return spans;
  }
}

interface Stroke {
  from: number;
  length: number;
  centre: Curve;
  width: number;
  strength: Curve;
  streak: number;
}

class Sheet {
  readonly data: Uint8Array;
  readonly lateral: Float32Array;
  readonly pitch: number;

  constructor(
    readonly size: SheetSize,
    readonly drive: Drive,
    readonly layers: number,
  ) {
    this.data = new Uint8Array(size.columns * layerRows * layers * channels);
    this.pitch = (2 * size.reach) / size.columns;
    this.lateral = Float32Array.from(
      { length: size.columns },
      (_, column) => (column + 0.5) * this.pitch - size.reach,
    );
  }

  start(row: number): number {
    return sheetRow(row) * this.size.columns * channels;
  }

  private cover(at: number, channel: number, share: number): void {
    const known = this.data[at + channel] ?? 0;
    this.data[at + channel] = known + (255 - known) * clamp(share);
  }

  private shade(at: number, amount: number): void {
    this.data[at] = clamp((this.data[at] ?? 0) * amount, 0, 255);
  }

  private lift(at: number, amount: number): void {
    const known = this.data[at + relief] ?? flat;
    if (Math.abs(amount) * 127 <= Math.abs(known - flat)) return;
    this.data[at + relief] = clamp(flat + amount * 127, 0, 255);
  }

  stroke(
    { from, length, centre, width, strength, streak }: Stroke,
    write: (at: number, share: number) => void = (at, share) => {
      this.cover(at, film, share);
    },
  ): void {
    const { step, reach, columns } = this.size;
    const count = Math.ceil(length / step);
    const soft = this.pitch * 0.75;
    for (let k = 0; k < count; k++) {
      const run = k * step;
      const amount = strength(run);
      if (amount <= 0.004) continue;
      const middle = centre(run);
      const low = Math.max(
        0,
        Math.floor((middle - width / 2 - soft + reach) / this.pitch),
      );
      const high = Math.min(
        columns - 1,
        Math.ceil((middle + width / 2 + soft + reach) / this.pitch),
      );
      const base = this.start(this.drive.row(from + run));
      for (let column = low; column <= high; column++) {
        const out = (this.lateral[column] ?? 0) - middle;
        const edge = clamp((width / 2 - Math.abs(out)) / soft + 0.5);
        const rib = noise(out * 19 + streak, run * 0.21, 977);
        const shoulder = 0.78 + 0.32 * (Math.abs(out) / width) * 2;
        write(
          base + column * channels,
          amount * edge * shoulder * (1 + rib * 0.42),
        );
      }
    }
  }

  slab(along: Span, across: Span, amount: number, wander: Curve): void {
    const { step } = this.size;
    const count = Math.max(1, Math.round((along[1] - along[0]) / step));
    for (let k = 0; k < count; k++) {
      const base = this.start(this.drive.row(along[0] + k * step));
      const shift = wander(k * step);
      for (let column = 0; column < this.size.columns; column++) {
        const l = (this.lateral[column] ?? 0) - shift;
        if (l < across[0] || l > across[1]) continue;
        this.shade(base + column * channels, amount);
      }
    }
  }

  seal(stroke: Stroke, height: number, darkness: number): void {
    this.stroke(stroke, (at, share) => {
      this.lift(at, share * height);
      this.shade(at, 1 - share * darkness);
    });
  }

  spot(s: number, lateral: number, size: number, amount: number): void {
    this.stroke(
      {
        from: s - size,
        length: size * 2 + this.size.step,
        centre: () => lateral,
        width: size,
        strength: (run) => amount * ease(size * 1.6, 0, Math.abs(run - size)),
        streak: s,
      },
      (at, share) => {
        this.shade(at, 1 - share);
      },
    );
  }

  guard(): void {
    const { columns } = this.size;
    const wide = columns * channels;
    const rows = this.drive.rows;
    for (let layer = 0; layer < this.layers; layer++)
      for (let k = 0; k < layerRows; k++) {
        const local = k - guardRows;
        const row = layer * usableRows + local;
        const inside = local >= 0 && local < usableRows && row < rows;
        if (inside) continue;
        const source = sheetRow(wrapped(row, rows)) * wide;
        this.data.copyWithin(
          (layer * layerRows + k) * wide,
          source,
          source + wide,
        );
      }
  }
}

interface Paver {
  shift: number;
  stops: Float32Array[];
  tones: Float32Array[];
}

function pavers(look: RoadLook, length: number, reach: number): Paver {
  const next = random(look.seed + 11);
  const { width, spread, run } = look.pavers;
  const lanes = Math.ceil((2 * reach) / width) + 2;
  const shift = (next() - 0.5) * width * 0.4;
  const stops: Float32Array[] = [];
  const tones: Float32Array[] = [];
  for (let lane = 0; lane < lanes; lane++) {
    const at: number[] = [0];
    let s = run * next();
    while (s < length - run * 0.2) {
      at.push(s);
      s += run * (0.45 + 1.2 * next());
    }
    stops.push(Float32Array.from(at));
    tones.push(Float32Array.from(at, () => 1 + (next() * 2 - 1) * spread));
  }
  return { shift, stops, tones };
}

function valueAt(stops: ArrayLike<number>, s: number): number {
  let index = 0;
  while (index + 1 < stops.length && (stops[index + 1] ?? 0) <= s) index++;
  return index;
}

interface Row {
  line: number;
  half: number;
  broad: number;
  tracks: number;
  edgeDust: number;
  offDust: number;
  outward: number;
}

interface Work {
  approach: Float32Array;
  braking: Float32Array;
  corner: Float32Array;
  exit: Float32Array;
}

function blurred(values: Float32Array, reach: number): Float32Array {
  const n = values.length;
  const out = new Float32Array(n);
  let sum = 0;
  for (let k = -reach; k <= reach; k++) sum += values[wrapped(k, n)] ?? 0;
  for (let i = 0; i < n; i++) {
    out[i] = sum / (2 * reach + 1);
    sum +=
      (values[(i + reach + 1) % n] ?? 0) - (values[wrapped(i - reach, n)] ?? 0);
  }
  return out;
}

function metresToBraking(drive: Drive): Float32Array {
  const { rows, push, step } = drive;
  const ahead = new Float32Array(rows);
  let metres = Infinity;
  for (let k = 2 * rows - 1; k >= 0; k--) {
    const row = k % rows;
    metres = (push[row] ?? 0) < -fullBraking ? 0 : metres + step;
    ahead[row] = metres;
  }
  return ahead;
}

function workOf(drive: Drive): Work {
  const each = (value: (row: number) => number, metres: number) => {
    const raw = Float32Array.from({ length: drive.rows }, (_, k) => value(k));
    const reach = Math.round(metres / drive.step);
    return blurred(blurred(raw, reach), reach);
  };
  const push = (row: number) => drive.push[row] ?? 0;
  const ahead = metresToBraking(drive);
  return {
    approach: each((row) => ease(170, 50, ahead[row] ?? Infinity), 14),
    braking: each((row) => ease(0.6, 3.1, -push(row)), 24),
    corner: each((row) => ease(0.7, 3.4, Math.abs(drive.load(row))), 12),
    exit: each(
      (row) => ease(0.35, 1, push(row)) * ease(75, 38, drive.speed[row] ?? 0),
      20,
    ),
  };
}

function rowOf(
  drive: Drive,
  work: Work,
  look: RoadLook,
  row: number,
  s: number,
): Row {
  const braking = work.braking[row] ?? 0;
  const corner = work.corner[row] ?? 0;
  const exit = work.exit[row] ?? 0;
  const approach = work.approach[row] ?? 0;
  const drift = 1 + 0.28 * noise(s * 0.021, 3.5, look.seed);
  const { film: rubber, dust: dirt } = look;
  const amount = Math.max(
    rubber.straight,
    (rubber.approach ?? 0) * approach,
    rubber.braking * braking,
    rubber.corner * Math.max(corner, exit * 0.85),
  );
  const swept = 1 - 0.45 * Math.max(corner, braking);
  return {
    line: (drive.line[row] ?? 0) + 0.17 * noise(s * 0.013, 8.5, look.seed + 3),
    half: drive.half[row] ?? 0,
    broad: amount * drift,
    tracks: amount * (0.35 + 0.5 * braking) * drift,
    edgeDust: dirt.edge * (1 - 0.25 * corner),
    offDust: dirt.offLine * (1.25 - 0.4 * swept),
    outward: -Math.sign(drive.bend[row] ?? 0) * corner,
  };
}

class Mottle {
  private readonly cells: number;
  private readonly rowA: Float32Array;
  private readonly rowB: Float32Array;
  private known = -1;

  constructor(
    private readonly reach: number,
    private readonly across: number,
    private readonly along: number,
    private readonly value: (x: number, y: number) => number,
  ) {
    this.cells = Math.ceil((2 * reach) / across) + 2;
    this.rowA = new Float32Array(this.cells);
    this.rowB = new Float32Array(this.cells);
  }

  fill(s: number, lateral: Float32Array, out: Float32Array): void {
    const f = s / this.along;
    const cell = Math.floor(f);
    if (cell !== this.known) {
      for (let k = 0; k < this.cells; k++) {
        const x = k * this.across - this.reach;
        this.rowA[k] = this.value(x, cell * this.along);
        this.rowB[k] = this.value(x, (cell + 1) * this.along);
      }
      this.known = cell;
    }
    const t = f - cell;
    for (let column = 0; column < out.length; column++) {
      const g = ((lateral[column] ?? 0) + this.reach) / this.across;
      const k = Math.floor(g);
      const u = g - k;
      const a = (this.rowA[k] ?? 0) * (1 - u) + (this.rowA[k + 1] ?? 0) * u;
      const b = (this.rowB[k] ?? 0) * (1 - u) + (this.rowB[k + 1] ?? 0) * u;
      out[column] = a * (1 - t) + b * t;
    }
  }
}

function layBase(sheet: Sheet, look: RoadLook): void {
  const { drive, data, lateral } = sheet;
  const { reach, columns, step } = sheet.size;
  const length = drive.route.length;
  const paved = pavers(look, length, reach);
  const work = workOf(drive);
  const seed = look.seed;
  const starts = look.batches.map(([from]) => from);
  const age = new Mottle(
    reach,
    0.45,
    1.1,
    (x, y) =>
      0.45 * noise(x * 0.19, y * 0.034, seed + 5) +
      0.33 * noise(x * 0.62, y * 0.13, seed + 6) +
      0.3 * noise(x * 1.7, y * 0.55, seed + 7),
  );
  const drift = new Mottle(
    reach,
    0.3,
    0.8,
    (x, y) =>
      0.62 * noise(x * 0.42, y * 0.061, seed + 8) +
      0.5 * noise(x * 1.45, y * 0.42, seed + 9),
  );
  const aged = new Float32Array(columns);
  const blown = new Float32Array(columns);
  const width = look.pavers.width;
  for (let row = 0; row < drive.rows; row++) {
    const s = row * step;
    const at = rowOf(drive, work, look, row, s);
    const batch = look.batches[valueAt(starts, s)]?.[1] ?? 1;
    const wander = 0.05 * noise(s * 0.07, 1.5, seed + 1);
    age.fill(s, lateral, aged);
    drift.fill(s, lateral, blown);
    const tones = paved.stops.map(
      (stops, lane) => paved.tones[lane]?.[valueAt(stops, s)] ?? 1,
    );
    const base = sheet.start(row);
    for (let column = 0; column < columns; column++) {
      const l = lateral[column] ?? 0;
      const lane = Math.floor((l + reach - paved.shift - wander) / width) + 1;
      const old = aged[column] ?? 0;
      const wind = blown[column] ?? 0;
      const paint = base + column * channels;
      const level = batch * (tones[lane] ?? 1) * (1 + old * look.mottle);
      data[paint] = clamp((level - toneFrom) * 255, 0, 255);
      data[paint + film] = clamp(
        filmAt(l - at.line, at, look, old) * 255,
        0,
        255,
      );
      data[paint + dust] = clamp(dustAt(l, at, look, wind) * 255, 0, 255);
      data[paint + relief] = flat;
    }
  }
}

function filmAt(d: number, at: Row, look: RoadLook, old: number): number {
  const wide = d / look.film.width;
  const inner = (Math.abs(d) - frontTrack) / 0.31;
  return (
    (at.broad * Math.exp(-wide * wide) * 0.72 +
      at.tracks * Math.exp(-inner * inner) * 0.42) *
    (1 + old * 0.55)
  );
}

function dustAt(l: number, at: Row, look: RoadLook, wind: number): number {
  const away = Math.abs(l - at.line);
  const edge = at.half - Math.abs(l);
  const clean = ease(1.7, 4.4, away);
  const outside = ease(0, at.half, l * Math.sign(at.outward || 1));
  const loose =
    at.offDust * clean * (0.75 + 0.9 * outside * Math.abs(at.outward));
  const blown = clamp(0.55 + wind * look.dust.patchy);
  const bank =
    at.edgeDust *
    Math.exp(-Math.max(0, edge) / 0.62) *
    ease(0.9, 2.6, away) *
    clamp(0.75 + wind * 0.8);
  return loose * blown + bank;
}

function layJoints(sheet: Sheet, look: RoadLook): void {
  const next = random(look.seed + 29);
  const { reach } = sheet.size;
  const { length } = sheet.drive.route;
  const { width, joint } = look.pavers;
  if (joint <= 0) return;
  const paved = pavers(look, length, reach);
  const seed = look.seed;
  paved.stops.forEach((stops, lane) => {
    const edge = lane * width - reach + paved.shift;
    const wander = (s: number) => edge + 0.05 * noise(s * 0.07, 1.5, seed + 1);
    stops.forEach((from, k) => {
      const to = stops[k + 1] ?? length;
      const open = joint * (0.35 + 0.65 * next());
      const height = next() < 0.4 ? 0.6 : -0.6;
      sheet.seal(
        {
          from,
          length: to - from,
          centre: (run) => wander(from + run),
          width: 0.05 + 0.045 * next(),
          strength: (run) =>
            open * (0.72 + 0.34 * noise((from + run) * 0.09, lane, seed)),
          streak: lane * 7 + k,
        },
        height,
        0.24,
      );
      crossJoint(sheet, from, [edge - width, edge], open * 0.8);
    });
  });
}

function crossJoint(sheet: Sheet, s: number, across: Span, open: number): void {
  sheet.stroke(
    {
      from: s,
      length: sheet.size.step * 1.01,
      centre: () => (across[0] + across[1]) / 2,
      width: across[1] - across[0],
      strength: () => open * 0.7,
      streak: s,
    },
    (at, share) => {
      sheet.data[at] = (sheet.data[at] ?? 0) * (1 - share * 0.22);
      sheet.data[at + relief] = flat - share * 60;
    },
  );
}

function layPatches(sheet: Sheet, look: RoadLook): void {
  const next = random(look.seed + 41);
  const { drive } = sheet;
  const { length } = drive.route;
  for (let k = 0; k < look.patches.perLap; k++) {
    const s = next() * length;
    const half = drive.at(drive.half, s);
    const long = 3 + 19 * next() ** 2;
    const wide = 0.9 + 2.7 * next();
    const middle = (next() * 2 - 1) * (half - wide / 2 - 0.3);
    const across: Span = [middle - wide / 2, middle + wide / 2];
    const [low, high] = look.patches.tone;
    const straight = () => 0;
    sheet.slab([s, s + long], across, low + (high - low) * next(), straight);
    for (const edge of across)
      sheet.seal(
        {
          from: s,
          length: long,
          centre: () => edge,
          width: 0.07,
          strength: (run) =>
            0.4 + 0.12 * noise((s + run) * 0.7, edge, look.seed),
          streak: edge,
        },
        0.6,
        0.3,
      );
    crossJoint(sheet, s, across, 0.6);
    crossJoint(sheet, s + long, across, 0.6);
  }
}

function crossCrack(
  sheet: Sheet,
  s: number,
  from: number,
  open: number,
  next: Random,
): void {
  const { step } = sheet.size;
  const { half: halves } = sheet.drive;
  const half = sheet.drive.at(halves, s) - 0.1;
  const reach = -Math.sign(from) * (1.6 + half * next());
  const rows = Math.ceil((0.5 + 1.6 * next()) / step);
  const salt = next() * 1000;
  let left = from;
  for (let k = 0; k < rows; k++) {
    const share = (k + 1 + 0.7 * noise(k * 0.9, salt, 311)) / rows;
    const right = clamp(from + reach * share, -half, half);
    const across: Span = [Math.min(left, right), Math.max(left, right)];
    crossJoint(sheet, s + k * step, across, open * (0.4 + 0.4 * next()));
    left = right;
  }
}

function layCracks(sheet: Sheet, look: RoadLook): void {
  const next = random(look.seed + 53);
  const { drive } = sheet;
  for (let k = 0; k < look.cracks; k++) {
    const s = next() * drive.route.length;
    const half = drive.at(drive.half, s);
    const from = (next() * 2 - 1) * (half - 0.7);
    const open = 0.2 + 0.34 * next() ** 1.6;
    if (next() < 0.45) {
      crossCrack(sheet, s, from, open, next);
      continue;
    }
    const long = 5 + 24 * next() ** 1.3;
    const salt = next() * 1000;
    const fray = 0.5 + 0.9 * next();
    sheet.seal(
      {
        from: s,
        length: long,
        centre: (run) =>
          clamp(
            from +
              0.3 * noise(run * 0.17, salt, look.seed) +
              0.11 * noise(run * 0.8, salt, look.seed + 1) +
              0.05 * noise(run * 2.3, salt, look.seed + 4),
            -half + 0.1,
            half - 0.1,
          ),
        width: 0.03 + 0.02 * next(),
        strength: (run) =>
          open *
          ease(0, fray, run) *
          ease(long, long - fray, run) *
          ease(-0.72, -0.4, noise(run * 0.34, salt, look.seed + 2)) *
          (0.86 + 0.24 * noise(run * 1.3, salt, look.seed + 6)),
        streak: salt,
      },
      0.62,
      0.3,
    );
  }
}

function freePath(
  drive: Drive,
  s: number,
  jitter: number,
  hold: number,
): Curve {
  const step = drive.step;
  const values: number[] = [];
  const line = (at: number) => drive.at(drive.line, at);
  let free = line(s) + jitter;
  let slope = (line(s + 3) - line(s - 3)) / 6;
  return (run) => {
    const wanted = Math.round(run / step);
    while (values.length <= wanted) {
      const at = s + values.length * step;
      values.push(hold * (line(at) + jitter) + (1 - hold) * free);
      slope -= drive.at(drive.bend, at) * step;
      free += slope * step;
    }
    return values[wanted] ?? 0;
  };
}

function gauss(next: Random): number {
  return next() + next() + next() - 1.5;
}

function layLockups(sheet: Sheet, look: RoadLook): void {
  const next = random(look.seed + 67);
  const { drive } = sheet;
  const zones = drive.runs((row) => (drive.push[row] ?? 0) < -1.4, 22);
  for (const [from, to] of zones) {
    const enter = drive.at(drive.speed, from);
    const leave = drive.at(drive.speed, to);
    const weight = clamp((enter - leave) / 55);
    const count = Math.round(look.marks.lockups * weight);
    for (let k = 0; k < count; k++) {
      const s = from + (to - from) * (0.08 + 0.86 * next() ** 0.75);
      const long = 7 + 34 * next() * clamp(drive.at(drive.speed, s) / 70);
      const side = next() < 0.5 ? -1 : 1;
      const path = freePath(drive, s, gauss(next) * 1.7, 0.55 + 0.45 * next());
      const strong = look.marks.strength * (0.24 + 0.62 * next() ** 1.7);
      const both = next() < 0.34;
      const build = long * (0.2 + 0.35 * next());
      const let_go = 0.7 + 2 * next();
      for (const wheel of both ? [-1, 1] : [side])
        sheet.stroke({
          from: s,
          length: long,
          centre: (run) => path(run) + wheel * frontTrack,
          width: frontTyre * (0.86 + 0.2 * next()),
          strength: (run) =>
            strong *
            (wheel === side ? 1 : 0.55) *
            (0.25 + 0.75 * ease(0, build, run)) *
            ease(0, 1.2, run) *
            ease(long, long - let_go, run) *
            (1 + 0.3 * noise((s + run) * 0.6, wheel, look.seed)),
          streak: s + wheel,
        });
    }
  }
}

function layScrubs(sheet: Sheet, look: RoadLook): void {
  const next = random(look.seed + 79);
  const { drive } = sheet;
  const corners = drive.runs((row) => Math.abs(drive.load(row)) > 1.1, 18);
  for (const [from, to] of corners) {
    const middle = drive.row((from + to) / 2);
    const slow = ease(82, 30, drive.speed[middle] ?? 0);
    const count = Math.round(
      look.marks.scrubs *
        (0.35 + 0.65 * slow) *
        clamp((to - from) / 70, 0.4, 1.9),
    );
    for (let k = 0; k < count; k++) {
      const s = from + (to - from) * (next() * 1.05 - 0.12);
      const long = 12 + 46 * next();
      const jitter = gauss(next) * 2.5;
      const path = freePath(drive, s, jitter, 0.72 + 0.32 * next());
      const strong = look.marks.strength * (0.12 + 0.34 * next() ** 1.6);
      const spread = rearTrack * (0.97 + 0.06 * next());
      const uneven = 0.35 + 0.65 * next();
      const heavy = -Math.sign(drive.at(drive.bend, s)) || 1;
      for (const wheel of [-1, 1])
        sheet.stroke({
          from: s,
          length: long,
          centre: (run) => path(run) + wheel * spread,
          width: rearTyre * (0.62 + 0.4 * next()),
          strength: (run) =>
            strong *
            (wheel === heavy ? 1 : uneven) *
            ease(0, long * 0.34, run) *
            ease(long, long * 0.55, run),
          streak: s + wheel * 3,
        });
    }
  }
}

function layWisps(sheet: Sheet, look: RoadLook): void {
  const next = random(look.seed + 83);
  const { drive } = sheet;
  const corners = drive.runs((row) => Math.abs(drive.load(row)) > 1.1, 18);
  for (const [from, to] of corners) {
    const middle = drive.row((from + to) / 2);
    const slow = ease(85, 30, drive.speed[middle] ?? 0);
    const count = Math.round(
      look.marks.wisps * (0.3 + 0.7 * slow) * clamp((to - from) / 70, 0.5, 1.8),
    );
    for (let k = 0; k < count; k++) {
      const s = from - 34 + (to - from + 52) * next();
      const long = 9 + 52 * next() ** 1.5;
      const path = freePath(drive, s, gauss(next) * 6.2, 0.3 + 0.7 * next());
      const strong = look.marks.strength * (0.1 + 0.62 * next() ** 2.4);
      const width = 0.055 + 0.1 * next() ** 2;
      const rise = long * (0.12 + 0.4 * next());
      const shoulders = next() < 0.4 ? [-0.15, 0.15] : [0];
      for (const shoulder of shoulders)
        sheet.stroke({
          from: s,
          length: long,
          centre: (run) => path(run) + shoulder,
          width,
          strength: (run) =>
            strong *
            (shoulder > 0 ? 0.6 : 1) *
            ease(0, rise, run) *
            ease(long, long * 0.6, run) *
            clamp(0.8 + 0.6 * noise((s + run) * 0.35, k, look.seed)),
          streak: s + shoulder,
        });
    }
  }
}

function layLaunches(sheet: Sheet, look: RoadLook): void {
  const next = random(look.seed + 97);
  for (const slot of sheet.drive.route.grid) {
    for (let k = 0; k < look.launches; k++) {
      const long = 5 + 27 * next() ** 1.4;
      const s = slot.distance - rearAxle + (next() - 0.5) * 1.6;
      const aside = slot.offset + gauss(next) * 0.34;
      const sway = 0.03 + 0.16 * next() ** 2;
      const phase = next() * 100;
      const strong = look.marks.strength * (0.3 + 0.66 * next());
      const turn = (next() - 0.5) * 0.03;
      for (const wheel of [-1, 1])
        sheet.stroke({
          from: s,
          length: long,
          centre: (run) =>
            aside +
            wheel * rearTrack +
            turn * run +
            sway * noise(run * 0.24, phase, look.seed) * ease(0, 5, run),
          width: rearTyre,
          strength: (run) =>
            strong *
            ease(0, 0.6, run) *
            Math.exp(-run / (long * 0.5)) *
            ease(long, long * 0.7, run),
          streak: phase + wheel,
        });
    }
    const drops = 2 + Math.floor(next() * 5);
    for (let k = 0; k < drops; k++)
      sheet.spot(
        slot.distance - 2.2 + next() * 2.6,
        slot.offset + gauss(next) * 0.4,
        0.08 + 0.17 * next() ** 2,
        0.2 + 0.4 * next(),
      );
  }
}

function layGhosts(sheet: Sheet, look: RoadLook): void {
  const next = random(look.seed + 101);
  for (const ghost of look.ghosts ?? []) {
    const [on, period] = ghost.dash ?? [ghost.to - ghost.from, Infinity];
    for (let s = ghost.from; s < ghost.to; s += period) {
      const end = Math.min(s + on, ghost.to);
      const shade = 1 + (ghost.tone - 1) * (0.7 + 0.6 * next());
      const slip = (next() - 0.5) * 0.06;
      const middle = ghost.lateral + slip;
      sheet.slab(
        [s, end],
        [middle - ghost.width / 2, middle + ghost.width / 2],
        shade,
        (run) => 0.025 * noise((s + run) * 0.9, ghost.lateral, look.seed),
      );
    }
  }
  for (const cut of look.cuts ?? []) {
    sheet.slab([cut.at, cut.at + cut.length], cut.across, cut.tone, () => 0);
    crossJoint(sheet, cut.at, cut.across, 1);
    crossJoint(sheet, cut.at + cut.length, cut.across, 1);
  }
}

function sheetRows(length: number, step: number): number {
  return Math.round(length / step);
}

export function roadSheet(
  route: RoadRoute,
  look: RoadLook,
  size: SheetSize,
): RoadSheet {
  const rows = sheetRows(route.length, size.step);
  const step = route.length / rows;
  const layers = Math.ceil(rows / usableRows);
  const exact = { ...size, step };
  const sheet = new Sheet(exact, new Drive(route, rows, step), layers);
  layBase(sheet, look);
  layPatches(sheet, look);
  layJoints(sheet, look);
  layCracks(sheet, look);
  layGhosts(sheet, look);
  layScrubs(sheet, look);
  layWisps(sheet, look);
  layLockups(sheet, look);
  layLaunches(sheet, look);
  sheet.guard();
  return { ...exact, data: sheet.data, rows, layers };
}
