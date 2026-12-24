import type { Structure } from "./stand-footing.ts";
import { finishKind, marked, offset, seedAt } from "./stand-members.ts";
import type { Section } from "./stand-structure.ts";
import { type Builder, up } from "./training-layout.ts";

export interface Rake {
  rows: number;
  rise: number;
  depth: number;
  start: number;
  level: number;
  cast: boolean;
}

export type Bay = Section[];
type Point = [number, number];

const slab = 0.12;
const behind = 0.1;
const plank = 0.05;
const lip = 0.13;
const slit = 0.034;
const boarded = 0.17;
const castWidth = 0.38;
const down = [0, -1, 0];

function edgeAt(rake: Rake, k: number) {
  return rake.start + k * rake.depth;
}

function levelAt(rake: Rake, k: number) {
  return rake.level + (k - 1) * rake.rise;
}

export function rakerTop(rake: Rake, d: number) {
  const under = rake.cast ? slab : lip;
  const reach = rake.cast ? behind : -plank;
  const steps = Math.max(0, d - reach - rake.start) / rake.depth;
  return rake.level - under + (steps - 1) * rake.rise;
}

function lengthsOf(bay: Bay, d: number) {
  const spots = bay.map(({ at }) => at(d, 0));
  const lengths = [0];
  spots.slice(1).forEach((spot, i) => {
    const before = spots[i] ?? spot;
    const [dx = 0, dz = 0] = [0, 2].map(
      (k) => (spot[k] ?? 0) - (before[k] ?? 0),
    );
    lengths.push((lengths[i] ?? 0) + Math.hypot(dx, dz));
  });
  return lengths;
}

function strip(
  builder: Builder,
  bay: Bay,
  [from, to]: [Point, Point],
  normal: (section: Section) => number[],
  data: (along: number, length: number, end: number) => number[][],
) {
  const first = builder.count;
  const lengths = lengthsOf(bay, from[0]);
  const length = lengths.at(-1) ?? 1;
  bay.forEach((section, i) => {
    [from, to].forEach(([d, h], end) => {
      builder.vertex(
        section.at(d, h),
        normal(section),
        data(lengths[i] ?? 0, length, end),
      );
    });
  });
  builder.grid(bay.length, 2, first);
}

function slabs(parts: Structure, bay: Bay, rake: Rake, seed: number) {
  const face = (
    span: [Point, Point],
    normal: (section: Section) => number[],
    mark: number,
    below: Point,
  ) => {
    const size = Math.hypot(span[1][0] - span[0][0], span[1][1] - span[0][1]);
    strip(parts.slab, bay, span, normal, (along, length, end) => [
      [along / length, 3 + end * size],
      [below[end] ?? 0, mark],
      [length, along],
    ]);
  };
  for (let k = 0; k < rake.rows; k++) {
    const mark = marked({
      site: parts.site,
      seed: seedAt([seed, k * 1.37, k]),
      kind: 0,
    });
    const low = levelAt(rake, k + 1) - slab;
    const from = k === 0 ? 0 : edgeAt(rake, k) + behind;
    const to = edgeAt(rake, k + 1) + (k + 1 === rake.rows ? 0 : behind);
    face(
      [
        [from, low],
        [to, low],
      ],
      () => down,
      mark,
      [0.5, 1.6],
    );
    if (k + 1 < rake.rows)
      face(
        [
          [to, low],
          [to, low + rake.rise],
        ],
        ({ out }) => out,
        mark,
        [rake.rise, 0],
      );
  }
}

function planks(parts: Structure, bay: Bay, rake: Rake, seed: number) {
  const face = (
    span: [Point, Point],
    normal: (section: Section) => number[],
    salt: number,
  ) => {
    const mark = marked({
      site: parts.site,
      seed: seedAt([seed, salt * 0.71, salt]),
      kind: 0,
    });
    const size = Math.hypot(span[1][0] - span[0][0], span[1][1] - span[0][1]);
    strip(parts.plank, bay, span, normal, (along, length, end) => [
      [end * size, along],
      [length - along, mark],
      [length, finishKind.fitting],
    ]);
  };
  for (let k = 0; k < rake.rows; k++) {
    const level = levelAt(rake, k + 1);
    const from = k === 0 ? 0 : edgeAt(rake, k) + 0.02;
    const to = edgeAt(rake, k + 1) - plank;
    const middle = (from + to) / 2;
    const boards: [number, number][] = [
      [from, middle - slit / 2],
      [middle + slit / 2, to],
    ];
    boards.forEach(([a, b], i) => {
      face(
        [
          [a, level - plank],
          [b, level - plank],
        ],
        () => down,
        k * 4 + i,
      );
    });
    face(
      [
        [to, level - lip],
        [to, level - 0.01],
      ],
      ({ out }) => out,
      k * 4 + 1,
    );
    if (k + 1 < rake.rows)
      face(
        [
          [to + boarded, level - 0.02],
          [to + boarded, level + rake.rise - plank - slit],
        ],
        ({ out }) => out,
        k * 4 + 2,
      );
  }
}

export function soffits(parts: Structure, bays: Bay[], rake: Rake) {
  for (const bay of bays) {
    const seed = seedAt(bay[0]?.at(0, 0) ?? []) * 91;
    if (rake.cast) slabs(parts, bay, rake, seed);
    else planks(parts, bay, rake, seed);
  }
}

export function teeth(parts: Structure, section: Section, rake: Rake) {
  const builder = rake.cast ? parts.slab : parts.plank;
  const half = rake.cast ? castWidth / 2 : 0.006;
  const { at, side } = section;
  const mark = marked({
    site: parts.site,
    seed: seedAt(at(0, 0)),
    kind: 0,
  });
  for (let k = 1; k < rake.rows; k++) {
    const d = edgeAt(rake, k) + (rake.cast ? behind : -plank);
    const low = levelAt(rake, k) - (rake.cast ? slab : lip);
    const high = low + rake.rise + (rake.cast ? 0 : lip - plank);
    const corners: Point[] = [
      [d, low],
      [d, high],
      [d + rake.depth, high],
    ];
    for (const face of [-1, 1]) {
      const first = builder.count;
      for (const [x, h] of corners)
        builder.vertex(
          offset(at(x, h), [[side, face * half]]),
          side.map((v) => v * face),
          rake.cast
            ? [
                [(x - d) / 2, 3 + h - low],
                [high - h, mark],
                [2, x],
              ]
            : [
                [x - d, h - low],
                [1, mark],
                [1, finishKind.section],
              ],
        );
      builder.index.push(first, first + 1, first + 2);
    }
  }
}

export function castBeam(
  parts: Structure,
  from: number[],
  to: number[],
  side: number[],
  depth: number,
) {
  const length = Math.hypot(...to.map((v, i) => v - (from[i] ?? 0)));
  const mark = marked({ site: parts.site, seed: seedAt(from), kind: 0 });
  const half = castWidth / 2;
  const faces: [Point, Point, number[]][] = [
    [[-half, 0], [-half, -depth], side.map((v) => -v)],
    [[half, 0], [half, -depth], side],
    [[-half, -depth], [half, -depth], down],
    [[-half, 0], [half, 0], up],
  ];
  for (const [a, b, normal] of faces) {
    const first = parts.slab.count;
    for (const [end, along] of [
      [from, 0],
      [to, length],
    ] as const)
      for (const [x, h] of [a, b])
        parts.slab.vertex(
          offset(end, [
            [side, x],
            [up, h],
          ]),
          normal,
          [
            [along / length, 3 - h + x],
            [a[1] === b[1] ? 0.7 : -h, mark],
            [length, along],
          ],
        );
    parts.slab.grid(2, 2, first);
  }
}
