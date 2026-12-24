import { doneAt, type KerbTrack, kerbWalk, walkedAt } from "./kerb-path.ts";

export interface KerbSpan {
  kind: string;
  side: string;
  from: number;
  to: number;
  width: number;
  away?: [number, number][];
}

interface KerbEnd {
  cap: number;
  splay: number;
  tip: number;
  red: boolean;
}

export interface KerbRun extends KerbSpan {
  length: number;
  walked: number[];
  start: KerbEnd;
  end: KerbEnd;
  blocks: number;
  lined: Range[];
  line: number;
  framed: Range[];
  pattern: number;
  ribbed: boolean | null;
  path: KerbPlace[];
}

export interface KerbSpot {
  share: number;
  rise: number;
  past: number;
  block: number;
  lined: number;
  pattern: number;
}

export interface KerbPlace {
  done: number;
  along: number;
  away: number;
  lean: number;
}

type Range = [number, number];
type BySide<T> = Record<string, T>;

const setLine = 1;
export const flushLine = 2;
export const framedPattern = 1;
export const toothedPattern = 2;
export const suitedPattern = 3;
export const faintPattern = 4;

interface EndStyle {
  cap: Range;
  splay: Range;
  blunt: Range;
  block?: number;
  alongKerb?: boolean;
  chamfer?: boolean;
  caps?: BySide<Record<number, number>>;
  red?: BySide<number[]>;
  square?: BySide<number[]>;
  lined?: BySide<Range[]>;
  flush?: BySide<number[]>;
  framed?: BySide<Range[]>;
  toothed?: BySide<number[]>;
  suited?: BySide<number[]>;
  faint?: BySide<number[]>;
  ribbed?: BySide<number[]>;
  splays?: BySide<Record<number, number>>;
  counts?: BySide<Record<number, number>>;
}

const defaultBlock = 2.5;
const shoulder = 0.3;
const lead = 1.5;
const splayStep = 0.5;
const squareSplay = 0.3;
const sameStop = 0.05;
const pathStep = 0.25;

const grass: EndStyle = {
  cap: [7.7, 11.4],
  splay: [5.3, 6.7],
  blunt: [0.015, 0.03],
};

const styles: Record<string, EndStyle> = {
  "hill-country": {
    ...grass,
    block: 2.4,
    alongKerb: true,
    caps: {
      left: {
        619: 13,
        687: 8.4,
        753: 11.8,
        852: 9.5,
        968: 9.0,
        1083: 8.0,
        1123: 9.5,
        1204: 13.2,
        1302: 9.5,
        1397: 8.4,
        1496: 8,
        1530: 0.6,
        1574: 9.5,
        1656: 9.5,
        1694: 10.7,
        1740: 9.4,
        1945: 8.5,
        2005: 10.5,
        2156: 7.5,
        2204: 9.6,
        2545: 12.5,
        2609: 9.3,
        2764: 6.7,
        2917: 10.2,
        3746: 14.2,
        3787: 13.5,
        3870: 11.5,
        3969: 5.5,
        4010: 9.3,
        4063: 7.8,
        4117: 13.0,
        4171: 14,
        4190: 9.5,
        4297: 11,
        4373: 10,
        4467: 9.0,
        4511: 8.2,
        4659: 8.8,
        4816: 9.8,
        4907: 11.5,
        4992: 10.3,
        5046: 7,
        5285: 9.8,
        5356: 9.6,
      },
      right: {
        376: 10.9,
        634: 6.4,
        673: 11.5,
        762: 7.5,
        813: 10.0,
        979: 11.2,
        1033: 8.5,
        1147: 10.4,
        1217: 10.5,
        1303: 6.8,
        1389: 9.7,
        1612: 10.2,
        1641: 9.4,
        1705: 8.8,
        1730: 8.7,
        1823: 9,
        1832: 10.2,
        1944: 10.5,
        1993: 10.0,
        2170: 10.0,
        2192: 10.0,
        2555: 6.8,
        2597: 9.5,
        2763: 9.8,
        3300: 8.5,
        3403: 7.7,
        3480: 10.3,
        3757: 6.2,
        3773: 5.6,
        3906: 9,
        3951: 10,
        4022: 6.5,
        4049: 10.5,
        4113: 8.8,
        4159: 8,
        4261: 6.5,
        4276: 5.5,
        4385: 7.5,
        4430: 10.3,
        4609: 9.8,
        4648: 11.0,
        4828: 6.5,
        4881: 8.2,
        5003: 10.5,
        5034: 9.8,
        5308: 9.5,
        5334: 6.4,
        5476: 9.6,
      },
    },
    ribbed: {
      left: [753, 1574, 3870, 4010, 4373, 4511],
      right: [
        376, 673, 1641, 1730, 1993, 2192, 2597, 3480, 3773, 4159, 4276, 4881,
        5034, 5334,
      ],
    },
  },
  "dune-bay": {
    cap: [13, 16],
    splay: [20, 20],
    blunt: [0.015, 0.03],
    block: 2.43,
    alongKerb: true,
    caps: {
      left: {
        566: 15.8,
        770: 15,
        907: 12.4,
        1019: 17.2,
        1079: 14.8,
        1236: 14.7,
        1288: 15.6,
        1355: 14.9,
        1419: 17.4,
        1751: 15.7,
        1830: 12.8,
        1926: 13.7,
        2005: 13.7,
        2126: 13.2,
        2212: 18.1,
        2323: 16.4,
        2472: 12.7,
        2593: 13.2,
        2767: 12.6,
        2977: 14.3,
        3024: 13.8,
        3144: 14.2,
        3188: 18,
        3612: 16.7,
        3691: 14.6,
        3815: 15.1,
        3919: 15.5,
        4025: 14.5,
        4086: 14.2,
        4234: 14.7,
        4304: 13.5,
        4454: 13.5,
        4535: 14.6,
        4642: 14.3,
        4867: 13.1,
        4995: 14.9,
        5113: 13.5,
        5291: 15.1,
      },
      right: {
        754: 15.1,
        944: 13.2,
        1036: 11.3,
        1094: 14.7,
        1221: 13.2,
        1299: 13.9,
        1340: 15.8,
        1436: 15.4,
        1735: 15.1,
        1858: 13.4,
        1907: 13.3,
        2029: 14,
        2127: 14,
        2229: 13.7,
        2307: 14.6,
        2435: 13.6,
        2591: 16.6,
        2768: 16.1,
        2961: 14.5,
        3063: 14.5,
        3272: 12,
        3386: 13.9,
        3798: 14.6,
        3936: 15.6,
        4008: 16,
        4103: 16.4,
        4218: 13.6,
        4318: 14.3,
        4429: 13.5,
        4551: 14,
        4618: 12.6,
        4794: 15.2,
        4991: 15.2,
        5126: 14,
      },
    },
    lined: {
      left: [
        [1436, 1735.2],
        [1842.3, 1912.6],
        [2018.1, 2113.1],
        [2779.5, 2962.3],
        [3934.3, 4010.1],
        [4100.3, 4219],
        [4317.1, 4440.9],
        [5126.8, 5275.5],
      ],
      right: [
        [1234.3, 1284.8],
        [2321.8, 2421.5],
        [3284.2, 3372],
        [4630.5, 4779.1],
      ],
    },
    flush: { left: [2767], right: [] },
    ribbed: {
      left: [1079, 1288, 2212, 2472, 3188, 3691, 4535, 4867],
      right: [
        754, 1036, 1340, 1735, 1907, 2127, 2591, 2961, 3798, 4008, 4218, 4429,
        4991,
      ],
    },
  },
  "pearl-oasis": {
    cap: [4.6, 6.6],
    splay: [4.4, 6],
    blunt: [0.03, 0.2],
    block: 2.4,
    alongKerb: true,
    caps: {
      left: {
        606: 5.8,
        736: 4.8,
        761: 7.8,
        854: 7.5,
        1001: 4.6,
        1081: 5.6,
        1449: 5.4,
        1523: 3.8,
        1591: 2.7,
        1694: 5.8,
        1817: 0,
        1859: 5,
        1971: 6.5,
        2087: 4.4,
        2170: 5.2,
        2257: 2.3,
        2300: 4.4,
        2430: 5,
        2604: 6.6,
        2692: 4,
        2728: 4.2,
        2759: 8,
        3436: 5.2,
        3492: 4.8,
        3605: 5,
        3683: 5.2,
        3948: 5,
        4125: 3.4,
        4173: 4.2,
        4368: 4.3,
        4814: 4.1,
        4920: 3.9,
        4954: 5,
        5172: 4.8,
      },
      right: {
        721: 7.5,
        761: 5.8,
        858: 5.5,
        980: 6,
        1507: 6.5,
        1565: 6.5,
        1713: 5.2,
        1792: 4.3,
        1822: 4.8,
        1858: 3.5,
        1864: 3.8,
        1948: 3.5,
        2072: 5.9,
        2148: 5.2,
        2262: 5,
        2292: 3.3,
        2494: 5.5,
        2609: 6.5,
        2684: 5.2,
        2739: 3.7,
        2753: 2.7,
        2907: 4.2,
        3311: 4.6,
        3443: 3.2,
        3496: 4.9,
        3603: 6.2,
        3737: 4.6,
        3952: 4,
        4122: 6.7,
        4162: 4.7,
        4917: 6,
        4959: 5,
      },
    },
    red: {
      left: [1523, 1694, 1859, 2087, 2257, 2759, 4125, 5172],
      right: [761, 1858, 1948, 2907, 3443, 4122, 4162],
    },
    square: { left: [1817, 4368, 5172], right: [] },
    lined: {
      left: [
        [1449, 1524],
        [1591, 1695],
        [1817, 1859],
        [1971, 2087],
        [3948, 4125],
        [4173, 4369],
        [4814, 4920],
        [4953, 5172],
      ],
      right: [
        [857, 980],
        [2072, 2149],
        [2752, 2801],
      ],
    },
    toothed: { left: [2300], right: [] },
  },
  monza: {
    cap: [3.6, 5],
    splay: [2.3, 3.4],
    blunt: [0.08, 0.16],
    block: 2.43,
    alongKerb: true,
    caps: {
      left: {
        954: 6.3,
        993: 3.8,
        2138: 3.9,
        2161: 3,
        2202: 3.8,
        2286: 4.3,
        2619: 3.8,
        2737: 3.9,
        2901: 4,
        3016: 4.5,
        3247: 4.8,
        3359: 4.8,
        3941: 4.3,
        3976: 5.6,
        4120: 4.9,
        4162: 6,
        5453: 3.3,
        5553: 6.2,
      },
      right: {
        923: 3.6,
        948: 5,
        994: 4.7,
        1104: 5.4,
        1317: 3.4,
        1536: 3.4,
        2181: 2.8,
        2197: 3.4,
        2496: 4.1,
        2595: 4.2,
        2861: 4.6,
        2907: 4,
        3977: 5.1,
        4118: 3.6,
        4176: 5.1,
        4281: 4.9,
        5115: 5,
        5252: 4.2,
      },
    },
    counts: { left: {}, right: { 923: 7 } },
    square: { left: [5453], right: [] },
    ribbed: { left: [2202, 2619, 2901, 5453], right: [994, 4176] },
    lined: {
      left: [
        [954, 993],
        [2138, 2161],
        [2201, 2286],
        [2619, 2738],
        [2901, 3016],
        [3940, 3976],
        [4120, 4162],
      ],
      right: [
        [922, 948],
        [994, 1105],
        [2180, 2197],
        [3977, 4118],
        [4175, 4282],
      ],
    },
    framed: {
      left: [
        [3247, 3359],
        [5452, 5553],
      ],
      right: [
        [1084.5, 1105],
        [1317, 1537],
        [2496, 2596],
        [2861, 2907],
        [4245, 4282],
        [5115, 5253],
      ],
    },
  },
  "neon-boulevard": {
    cap: [2.05, 2.05],
    splay: [0.3, 0.3],
    blunt: [0, 0],
    chamfer: true,
    block: 2.05,
    alongKerb: true,
    caps: { left: { 1756: 4.5, 2034: 3 }, right: {} },
    splays: { left: { 1756: 4.5, 2034: 3 }, right: { 527: 1.8, 687: 2 } },
    counts: {
      left: { 297: 11, 2066: 7, 2243: 8, 3254: 6, 5217: 9 },
      right: { 1581: 7, 2103: 12, 5259: 5 },
    },
    suited: {
      left: [297, 2066, 2243, 3254, 5217],
      right: [194, 1581, 2103, 5259],
    },
    faint: { left: [], right: [349] },
    lined: {
      left: [
        [297, 326],
        [2066, 2085],
        [2243, 2264],
        [3254, 3274],
        [5217, 5239],
      ],
      right: [
        [1580, 1598],
        [2102, 2136],
        [5259, 5272],
      ],
    },
  },
};

function wrap(value: number, length: number): number {
  return ((value % length) + length) % length;
}

function hashed(at: number, salt: number): number {
  let h = Math.imul(Math.round(at * 10) ^ (salt * 0x9e3779b1), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 2 ** 32;
}

function between([low, high]: Range, share: number): number {
  return low + (high - low) * share;
}

function endOf(
  style: EndStyle,
  span: KerbSpan,
  at: number,
  most: number,
): KerbEnd {
  const salt = span.side === "left" ? 1 : 5;
  const pick = (range: Range, k: number) =>
    between(range, hashed(at, salt * 8 + k));
  const spot = Math.round(at);
  const listed = (ends?: BySide<number[]>) =>
    ends?.[span.side]?.includes(spot) ?? false;
  const own = (ends?: BySide<Record<number, number>>) =>
    ends?.[span.side]?.[spot];
  const cap = own(style.caps) ?? pick(style.cap, 1);
  const splay = listed(style.square)
    ? squareSplay
    : (own(style.splays) ?? Math.min(pick(style.splay, 2), cap));
  const tip = style.chamfer
    ? Math.max(0, 1 - splay / span.width)
    : pick(style.blunt, 3);
  const fit = Math.min(1, most / Math.max(cap, splay));
  return {
    cap: cap * fit,
    splay: splay * fit,
    tip,
    red: listed(style.red),
  };
}

function awayAt(points: [number, number][], at: number) {
  const slope = (k: number) => {
    const [a, b] = [points[k], points[k + 1]];
    return a && b ? (b[1] - a[1]) / (b[0] - a[0]) : 0;
  };
  const tangent = (k: number) =>
    k === 0 ? 0 : (slope(k - 1) + slope(k)) / (points[k + 1] ? 2 : 1);
  const next = points.findIndex(([s]) => s >= at);
  const [s0, a0] = points[next - 1] ?? [at, 0];
  const [s1, a1] = points[next] ?? [at, 0];
  if (next < 1) return 0;
  const span = s1 - s0;
  const t = (at - s0) / span;
  const rest = 1 - t;
  return (
    a0 * (1 + 2 * t) * rest * rest +
    a1 * t * t * (3 - 2 * t) +
    span * t * rest * (tangent(next - 1) * rest - tangent(next) * t)
  );
}

function pathOf(span: KerbSpan, length: number): KerbPlace[] {
  const { away } = span;
  if (!away) return [];
  const count = Math.ceil(length / pathStep);
  const step = length / count;
  let done = 0;
  return Array.from({ length: count + 1 }, (_, k) => {
    const at = (i: number) => awayAt(away, span.from + i * step);
    if (k > 0) done += Math.hypot(step, at(k) - at(k - 1));
    const lean = Math.atan2(at(k + 0.5) - at(k - 0.5), step);
    return { done, along: k * step, away: at(k), lean };
  });
}

function onPath(run: KerbRun, key: "done" | "along", value: number): KerbPlace {
  const straight = { done: value, along: value, away: 0, lean: 0 };
  const next = run.path.findIndex((place) => place[key] >= value);
  const at = Math.max(1, next < 0 ? run.path.length - 1 : next);
  const [a, b] = [run.path[at - 1], run.path[at]];
  if (!a || !b) return straight;
  const t = Math.min(1, Math.max(0, (value - a[key]) / (b[key] - a[key])));
  const mix = (name: keyof KerbPlace) => a[name] + (b[name] - a[name]) * t;
  return {
    done: mix("done"),
    along: mix("along"),
    away: mix("away"),
    lean: mix("lean"),
  };
}

export function kerbPlace(run: KerbRun, done: number): KerbPlace {
  return onPath(run, "done", done);
}

export function kerbBeside(run: KerbRun, along: number): KerbPlace {
  return onPath(run, "along", along);
}

function bodyBlocks(pairs: number, sameEnds: boolean): number {
  return sameEnds
    ? 2 * Math.max(0, Math.round(pairs - 0.5)) + 1
    : 2 * Math.max(1, Math.round(pairs));
}

function designOf(
  style: EndStyle,
  { side, from }: KerbSpan,
): Pick<KerbRun, "lined" | "line" | "framed" | "pattern" | "ribbed"> {
  const starts = (kerbs?: BySide<number[]>) =>
    kerbs?.[side]?.includes(Math.round(from));
  const patterns: [BySide<number[]> | undefined, number][] = [
    [style.toothed, toothedPattern],
    [style.suited, suitedPattern],
    [style.faint, faintPattern],
  ];
  return {
    lined: style.lined?.[side] ?? [],
    line: starts(style.flush) ? flushLine : setLine,
    framed: style.framed?.[side] ?? [],
    pattern: patterns.find(([kerbs]) => starts(kerbs))?.[1] ?? 0,
    ribbed: starts(style.ribbed) ?? null,
  };
}

function countedEnds(
  count: number,
  walk: Pick<KerbRun, "length" | "walked">,
  start: KerbEnd,
  end: KerbEnd,
) {
  const block = walkedAt(walk, walk.length) / count;
  const last = doneAt(walk, block * (count - 1));
  return {
    start: { ...start, cap: doneAt(walk, block) },
    end: { ...end, cap: walk.length - last, red: count % 2 === 0 },
    blocks: count - 2,
  };
}

function bodyOf({
  start,
  end,
  ...walk
}: Pick<KerbRun, "length" | "walked" | "start" | "end">) {
  const from = walkedAt(walk, start.cap);
  return { from, length: walkedAt(walk, walk.length - end.cap) - from };
}

export function kerbRuns(
  track: KerbTrack & { id?: string; surfaces: KerbSpan[] },
): KerbRun[] {
  const style = styles[track.id ?? ""] ?? grass;
  const block = style.block ?? defaultBlock;
  return track.surfaces
    .filter((span) => span.kind === "kerb")
    .map((span) => {
      const path = pathOf(span, wrap(span.to - span.from, track.length));
      const length =
        path.at(-1)?.done ?? wrap(span.to - span.from, track.length);
      const most = Math.max(0.1, (length - block) / 2);
      const start = endOf(style, span, span.from, most);
      const end = endOf(style, span, span.to, most);
      const count = style.counts?.[span.side]?.[Math.round(span.from)];
      const walked =
        style.alongKerb && !span.away
          ? kerbWalk(track, span, length)
          : [0, length];
      const walk = { length, walked };
      const pairs = bodyOf({ ...walk, start, end }).length / block / 2;
      const layout = count
        ? countedEnds(count, walk, start, end)
        : { start, end, blocks: bodyBlocks(pairs, start.red === end.red) };
      return { ...span, ...walk, ...layout, ...designOf(style, span), path };
    });
}

function endShare(end: KerbEnd, metres: number): number {
  if (metres >= end.splay) return 1;
  const t = Math.max(0, metres) / end.splay;
  const slope = 1 / (1 - shoulder / 2);
  const open =
    t < 1 - shoulder
      ? slope * t
      : 1 - ((1 - t) * (1 - t) * slope) / (2 * shoulder);
  return end.tip + (1 - end.tip) * open;
}

function blockAt(run: KerbRun, done: number): number {
  const { start, end, blocks, length } = run;
  const first = start.red ? 1 : 0;
  const left = length - done;
  if (start.red && done < start.cap) return done / start.cap;
  if (end.red && left < end.cap) return first + blocks + 1 - left / end.cap;
  const body = bodyOf(run);
  return first + ((walkedAt(run, done) - body.from) * blocks) / body.length;
}

function within(ranges: Range[], s: number): boolean {
  return ranges.some(([from, to]) => s >= from && s <= to);
}

export function kerbSpot(run: KerbRun, done: number): KerbSpot {
  const left = run.length - done;
  const s = run.from + done;
  const share = Math.min(endShare(run.start, done), endShare(run.end, left));
  return {
    share,
    rise: share * Math.min(1, Math.max(0, Math.min(done, left)) / lead),
    past: Math.max(
      run.start.red ? -1 : run.start.cap - done,
      run.end.red ? -1 : run.end.cap - left,
    ),
    block: blockAt(run, done),
    lined: within(run.lined, s) ? run.line : 0,
    pattern: within(run.framed, s) ? framedPattern : run.pattern,
  };
}

export function kerbStops(run: KerbRun, step: number): number[] {
  const { length, start, end } = run;
  const fixed = [0, start.cap, length - end.cap, length];
  const loose: number[] = [];
  const count = Math.max(1, Math.round(length / step));
  for (let k = 1; k < count; k++) loose.push((k * length) / count);
  for (const { splay, way, from } of [
    { splay: Math.max(start.splay, lead), way: 1, from: 0 },
    { splay: Math.max(end.splay, lead), way: -1, from: length },
  ])
    for (let d = splayStep; d < splay + splayStep; d += splayStep)
      loose.push(from + way * Math.min(d, splay));
  const apart = (list: number[], at: number) =>
    list.every((other) => Math.abs(other - at) > sameStop);
  return loose
    .reduce((kept, at) => (apart(kept, at) ? [...kept, at] : kept), fixed)
    .filter((at) => at >= 0 && at <= length)
    .sort((a, b) => a - b);
}
