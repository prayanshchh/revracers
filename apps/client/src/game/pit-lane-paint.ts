import {
  Builder,
  type Part,
  place,
  sided,
  type Station,
  stationAt,
  up,
  wrap,
} from "./training-layout.ts";

type Trace = number[][];

export interface LanePaintData {
  side?: string;
  garageStart: number;
  garageEnd: number;
  garageFront?: number;
  fastLane: number;
  fastLaneWidth?: number;
  bandWidth?: number;
  lines?: Trace[];
  dashes?: Trace[];
  mouth?: [number, number];
  fields?: { near: Trace; far: Trace }[];
  entry: number;
  pavedFrom?: number;
  exit: number;
  rejoin?: number;
  gores?: { near: Trace; far: Trace }[];
  limits?: Trace;
  drain?: number[];
}

interface LaneLook {
  line: string;
  floor: string;
  gore: string;
  band?: string;
  drain?: string;
  field?: string;
  boxes?: { centres: number[]; lateral: number };
  asphalt?: { name: string; edges: (station: Station) => [number, number] };
  lift?: number;
}

type Locate = (s: number) => Station;

const lineWidth = 0.18;
const limitWidth = 0.4;
const every = 1;
const slab = 3;
const asphalt = 2;
const asphaltLift = 0.002;
const floorLift = 0.004;
const paintAbove = 0.004;
const doorway = 0.3;
const bandLength = 12.2;
const chevronPitch = 2.4;
const dash = 1;
const chevronSweep = 1.6;
const boxLong = 6;
const boxWide = 2.6;

export function traced(trace: Trace, s: number): number {
  const next = trace.findIndex(([at = 0]) => at >= s);
  const [s1 = 0, l1 = 0] = trace.at(next) ?? [];
  const [s0 = s1, l0 = l1] = next > 0 ? (trace[next - 1] ?? []) : [];
  return s1 > s0 ? l0 + ((l1 - l0) * (s - s0)) / (s1 - s0) : l1;
}

export function laneSpan(pit: LanePaintData): {
  inner: number;
  outer: number;
  band: number;
} {
  const half = (pit.fastLaneWidth ?? 0) / 2;
  const outer = pit.fastLane + half;
  return {
    inner: pit.fastLane - half,
    outer,
    band: outer + (pit.bandWidth ?? 0),
  };
}

function rows(from: number, to: number, step = every): number[] {
  const count = Math.max(1, Math.ceil((to - from) / step));
  return Array.from(
    { length: count + 1 },
    (_, k) => from + ((to - from) * k) / count,
  );
}

function ribbon(
  builder: Builder,
  at: Locate,
  span: number[],
  edges: (s: number) => [number, number],
  lift: number,
  uv: (s: number, lateral: number, far: boolean) => number[],
  flip: boolean,
): void {
  const first = builder.count;
  for (const s of span)
    for (const [k, lateral] of edges(s).entries())
      builder.vertex(place(at(s), lateral, lift), up, [
        uv(s, lateral, k === 1),
        [0, 0],
      ]);
  builder.grid(span.length, 2, first, flip);
}

const planar = (s: number, lateral: number) => [lateral / slab, s / slab];

function paintedLine(
  builder: Builder,
  at: Locate,
  trace: Trace,
  lift: number,
  flip: boolean,
  from = trace[0]?.[0] ?? 0,
  to = trace.at(-1)?.[0] ?? from,
): void {
  const edges = (s: number): [number, number] => {
    const slope = (traced(trace, s + 1) - traced(trace, s - 1)) / 2;
    const half = (lineWidth / 2) * Math.hypot(1, slope);
    const middle = traced(trace, s);
    return [middle - half, middle + half];
  };
  ribbon(builder, at, rows(from, to), edges, lift, planar, flip);
}

function chevrons(
  builder: Builder,
  at: Locate,
  gore: { near: Trace; far: Trace },
  lift: number,
  flip: boolean,
): void {
  const from = gore.near[0]?.[0] ?? 0;
  const to = gore.near.at(-1)?.[0] ?? from;
  for (
    let s = from;
    s + chevronSweep + chevronPitch / 2 < to;
    s += chevronPitch
  ) {
    const low = traced(gore.near, s);
    const high = traced(gore.far, s);
    const middle = (low + high) / 2;
    if (high - low < 0.5) continue;
    for (const edge of [low, high]) {
      const first = builder.count;
      for (const [along, lateral] of [
        [s, edge],
        [s + chevronPitch / 2, edge],
        [s + chevronSweep, middle],
        [s + chevronSweep + chevronPitch / 2, middle],
      ] as const)
        builder.vertex(place(at(along), lateral, lift), up, [
          planar(along, lateral),
          [0, 0],
        ]);
      builder.grid(2, 2, first, flip !== (edge === low));
    }
  }
}

function boxOutline(
  builder: Builder,
  at: Locate,
  centre: number,
  lateral: number,
  lift: number,
  flip: boolean,
): void {
  const [back, ahead] = [centre - boxLong / 2, centre + boxLong / 2];
  const [near, far] = [lateral - boxWide / 2, lateral + boxWide / 2];
  for (const [span, edge] of [
    [
      [back, back + lineWidth],
      [near, far],
    ],
    [
      [ahead - lineWidth, ahead],
      [near, far],
    ],
    [rows(back, ahead), [near, near + lineWidth]],
    [rows(back, ahead), [far - lineWidth, far]],
  ] as [number[], [number, number]][])
    ribbon(builder, at, span, () => edge, lift, planar, flip);
}

function workingLane(
  list: Station[],
  length: number,
  pit: LanePaintData,
  look: LaneLook,
  lift: number,
): Part[] {
  if (pit.garageFront === undefined) return [];
  const flip = pit.side === "right";
  const at = locate(list, length, pit);
  const { outer, band } = laneSpan(pit);
  const from = pit.garageStart;
  const span = rows(from, from + wrap(pit.garageEnd - from, length), 2);
  const front = pit.garageFront - doorway;
  const floor = new Builder(2);
  ribbon(floor, at, span, () => [band, front], lift, planar, flip);
  const slabs = floor.part("pit working lane", look.floor);
  if (!look.band) return [slabs];
  const strip = new Builder(2);
  const letters = (s: number, _: number, far: boolean) => [
    ((flip ? 1 : -1) * (s - from)) / bandLength,
    far === flip ? 1 : 0,
  ];
  const above = lift + paintAbove;
  ribbon(strip, at, span, () => [outer, band], above, letters, flip);
  return [slabs, strip.part("pit lane band", look.band)];
}

function laneAsphalt(
  list: Station[],
  length: number,
  pit: LanePaintData,
  look: LaneLook,
): Part[] {
  if (!look.asphalt) return [];
  const { name, edges } = look.asphalt;
  const at = locate(list, length, pit);
  const from = pit.pavedFrom ?? pit.entry;
  const span = rows(from, from + wrap((pit.rejoin ?? pit.exit) - from, length));
  const builder = new Builder(2);
  ribbon(
    builder,
    at,
    span,
    (s) => edges(stationAt(list, length, wrap(s, length))),
    (look.lift ?? 0) + asphaltLift,
    (s, lateral) => [lateral / asphalt, s / asphalt],
    pit.side === "right",
  );
  return [builder.part("pit lane", name)];
}

function locate(list: Station[], length: number, pit: LanePaintData): Locate {
  const sign = pit.side === "right" ? -1 : 1;
  return (s) => sided(stationAt(list, length, wrap(s, length)), sign);
}

function drainStrip(at: Locate, pit: LanePaintData, lift: number): Builder {
  const strip = new Builder(2);
  const [from = 0, to = 0, near = 0, far = 0] = pit.drain ?? [];
  if (to > from)
    ribbon(
      strip,
      at,
      rows(from, to, 2),
      () => [near, far],
      lift,
      planar,
      pit.side === "right",
    );
  return strip;
}

function dashedLine(
  builder: Builder,
  at: Locate,
  trace: Trace,
  lift: number,
  flip: boolean,
): void {
  const end = trace.at(-1)?.[0] ?? 0;
  for (let s = trace[0]?.[0] ?? end; s + dash < end; s += 2 * dash)
    paintedLine(builder, at, trace, lift, flip, s, s + dash);
}

function paintedFields(
  at: Locate,
  { fields = [], side }: LanePaintData,
  lift: number,
): Builder {
  const builder = new Builder(2);
  for (const { near, far } of fields) {
    const from = near[0]?.[0] ?? 0;
    const span = rows(from, near.at(-1)?.[0] ?? from);
    const edges = (s: number): [number, number] => [
      traced(near, s),
      traced(far, s),
    ];
    ribbon(builder, at, span, edges, lift, planar, side === "right");
  }
  return builder;
}

function limitLines(
  builder: Builder,
  at: Locate,
  limits: Trace,
  lift: number,
  flip: boolean,
): void {
  for (const [s = 0, near = 0, far = 0] of limits) {
    const across = [s, s + limitWidth];
    ribbon(builder, at, across, () => [near, far], lift, planar, flip);
  }
}

function whitePaint(
  at: Locate,
  pit: LanePaintData,
  boxes: LaneLook["boxes"],
  lift: number,
): Builder {
  const flip = pit.side === "right";
  const line = new Builder(2);
  const { centres, lateral } = boxes ?? { centres: [], lateral: 0 };
  for (const trace of pit.lines ?? []) paintedLine(line, at, trace, lift, flip);
  for (const trace of pit.dashes ?? []) dashedLine(line, at, trace, lift, flip);
  limitLines(line, at, pit.limits ?? [], lift, flip);
  for (const centre of centres)
    boxOutline(line, at, centre, lateral, lift, flip);
  return line;
}

export function lanePaintParts(
  list: Station[],
  length: number,
  pit: LanePaintData,
  look: LaneLook,
): Part[] {
  const at = locate(list, length, pit);
  const lift = (look.lift ?? 0) + floorLift;
  const above = lift + paintAbove;
  const gore = new Builder(2);
  for (const field of pit.gores ?? [])
    chevrons(gore, at, field, above, pit.side === "right");
  return [
    ...laneAsphalt(list, length, pit, look),
    ...workingLane(list, length, pit, look, lift),
    paintedFields(at, pit, lift).part(
      "pit entry field",
      look.field ?? look.gore,
    ),
    whitePaint(at, pit, look.boxes, above).part("pit lane paint", look.line),
    gore.part("pit lane gore", look.gore),
    drainStrip(at, pit, above).part("pit lane drain", look.drain ?? look.gore),
  ].filter((part) => part.index.length > 0);
}
