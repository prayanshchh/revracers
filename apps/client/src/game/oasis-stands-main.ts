import {
  type Coat,
  hash,
  type Kit,
  local,
  pier,
  type Site2,
  type Vec,
} from "./oasis-stands-kit.ts";
import {
  concrete,
  dark,
  galvanised,
  glass,
  ivoryPaint,
  lamp,
  membrane,
  pink,
  portal,
  redSeat,
  sandstone,
  skyBlue,
  slab,
  teal,
  underside,
  white,
  yellow,
} from "./oasis-stands-paint.ts";
import type { Rail, Shelter, StandPlan } from "./grandstand.ts";
import { litFromWithin } from "./tower-light.ts";

export interface SeatRow {
  frame: Site2;
  from: number;
  to: number;
  d: number;
  h: number;
  gaps: [number, number][];
  full: number;
  seed: number;
}

export interface MainSpec {
  front: [number, number][];
  depth: number;
  masts: number[];
}

export interface MainShape {
  frame: Site2;
  length: number;
  masts: number[];
  bays: number[];
  rows: SeatRow[];
}

const lowerRows = 18;
const upperRows = 7;
const rowDepth = 0.8;
const lowerFront = 2.2;
const lowerLift = 3.6;
const lowerRise = 0.42;
const walkFront = 16.6;
const walkLift = 11.2;
const upperFront = 18.2;
const upperRise = 0.46;
const boxFloor = 15;
const boxFront = 24.6;
const deckFront = 23.8;
const boxTop = 18.6;
const deckTop = 19.6;
const backLine = 29.4;
const roofBack = 30.6;
const mastLine = 25.5;
const mastHalf = 2.75;
const mastTop = 42;
const mastWaist = 27;
const cageFloor = 35;
const aisleEvery = 2;
const aisleHalf = 0.6;
const seatPitch = 0.5;

export const levels = {
  lowerFront,
  lowerLift,
  walkFront,
  walkLift,
  upperFront,
  boxFloor,
  deckFront,
  deckTop,
  backLine,
  rowDepth,
};

export function frameOf(
  front: [number, number][],
  backCorner: [number, number] | null,
  ground: (x: number, z: number) => number,
): { frame: Site2; length: number; depth: number } {
  const [a = [0, 0], b = [0, 0]] = front;
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const length = Math.hypot(dx, dz);
  const along: [number, number] = [dx / length, dz / length];
  let back: [number, number] = [-along[1], along[0]];
  let depth = 0;
  if (backCorner) {
    const cx = backCorner[0] - a[0];
    const cz = backCorner[1] - a[1];
    depth = cx * back[0] + cz * back[1];
    if (depth < 0) {
      back = [-back[0], -back[1]];
      depth = -depth;
    }
  }
  const corners = [
    a,
    b,
    [a[0] + back[0] * depth, a[1] + back[1] * depth],
    [b[0] + back[0] * depth, b[1] + back[1] * depth],
  ];
  const pad = Math.min(...corners.map(([x = 0, z = 0]) => ground(x, z)));
  return {
    frame: { origin: [a[0], pad, a[1]], along, back, ground },
    length,
    depth,
  };
}

export function mainShape(
  spec: MainSpec,
  ground: (x: number, z: number) => number,
): MainShape {
  const { frame, length } = frameOf(spec.front, null, ground);
  const [ax = 0, az = 0] = spec.front[0] ?? [];
  frame.back = [-frame.along[1], frame.along[0]];
  const probe = local(frame, 0, 1, 0);
  if (probe[0] - ax > 0) frame.back = [-frame.back[0], -frame.back[1]];
  const masts = spec.masts.map((z) => (z - az) / frame.along[1]);
  const count = Math.round(length / 7.5);
  const bays = Array.from(
    { length: count + 1 },
    (_, i) => (i * length) / count,
  );
  const gaps: [number, number][] = bays
    .filter((_, i) => i % aisleEvery === 1)
    .map((a) => [a - aisleHalf, a + aisleHalf]);
  const rows: SeatRow[] = [];
  for (let i = 0; i < lowerRows; i++)
    rows.push({
      frame,
      from: 0.6,
      to: length - 0.6,
      d: lowerFront + i * rowDepth,
      h: lowerLift + i * lowerRise,
      gaps,
      full: 0.93,
      seed: i,
    });
  for (let j = 0; j < upperRows; j++)
    rows.push({
      frame,
      from: 0.6,
      to: length - 0.6,
      d: upperFront + j * rowDepth,
      h: walkLift + 0.5 + j * upperRise,
      gaps,
      full: 0.9,
      seed: 40 + j,
    });
  return { frame, length, masts, bays, rows };
}

export function strip(
  kit: Kit,
  { frame, length }: { frame: Site2; length: number },
  [d0, d1]: [number, number],
  [h0, h1]: [number, number],
  coat: Coat,
) {
  spans(length, (a0, a1) => {
    kit.block(
      local(frame, (a0 + a1) / 2, (d0 + d1) / 2, (h0 + h1) / 2),
      [(a1 - a0) / 2, (h1 - h0) / 2, (d1 - d0) / 2],
      [
        [frame.along[0], 0, frame.along[1]],
        [0, 1, 0],
        [frame.back[0], 0, frame.back[1]],
      ],
      coat,
    );
  });
}

export function spans(length: number, each: (a0: number, a1: number) => void) {
  const count = Math.ceil(length / 30);
  for (let i = 0; i < count; i++)
    each((i * length) / count, ((i + 1) * length) / count);
}

function crowdFill(row: SeatRow, a: number, rank: number, emptyTop: number) {
  const edge = Math.min(a - row.from, row.to - a) / (row.to - row.from);
  const ends = 0.5 + 0.5 * Math.min(1, edge / 0.2) ** 0.8;
  const top = rank > 0.65 ? 1 - ((rank - 0.65) / 0.35) * emptyTop : 1;
  const block =
    0.78 + 0.22 * hash(Math.floor(a / 6.5) * 17.3 + row.seed * 0.71);
  return row.full * ends * top * block;
}

export function seatSpots(rows: SeatRow[], spots: number[], emptyTop = 0) {
  rows.forEach((row, i) => {
    const rank = rows.length > 1 ? i / (rows.length - 1) : 0;
    let n = 0;
    for (let a = row.from + seatPitch / 2; a < row.to; a += seatPitch, n++) {
      if (row.gaps.some(([lo, hi]) => a > lo - 0.25 && a < hi + 0.25)) continue;
      if (hash(row.seed * 7919 + n * 0.37) > crowdFill(row, a, rank, emptyTop))
        continue;
      spots.push(...local(row.frame, a, row.d + 0.45, row.h));
    }
  });
}

export function seatPlan(
  rows: SeatRow[],
  length: number,
  rail: Rail,
  roof: Shelter,
): StandPlan | null {
  const [first, second] = rows;
  if (!first || !second) return null;
  return {
    span: length,
    rows: rows.length,
    rise: (second.h - first.h) / (second.d - first.d),
    front: first.d,
    deck: first.h,
    rails: [rail],
    aisles: first.gaps
      .filter(([from]) =>
        rows.every(({ gaps }) => gaps.some(([start]) => start === from)),
      )
      .map(([from, to]) => (from + to) / 2),
    roof,
    at: (offset, lateral, height) =>
      local(first.frame, offset, lateral, height),
  };
}

const seatCoat = (k: number) => {
  const r = hash(k);
  if (r < 0.05) return yellow;
  if (r < 0.085) return redSeat;
  if (r < 0.115) return pink;
  if (r < 0.16) return teal;
  return skyBlue;
};

export function seats(kit: Kit, rows: SeatRow[], palette = seatCoat) {
  for (const row of rows) {
    let n = 0;
    for (let a = row.from + seatPitch / 2; a < row.to; a += seatPitch, n++) {
      if (row.gaps.some(([lo, hi]) => a > lo - 0.25 && a < hi + 0.25)) continue;
      const original = palette(row.seed * 1009 + n);
      const bleach = hash(n * 3.41 + row.seed * 31.12);
      const [r, g, b] = original.colour;
      const shade = 0.82 + 0.2 * bleach;
      const coat: Coat = {
        ...original,
        colour: [
          r * shade + 0.032 * bleach,
          g * shade + 0.03 * bleach,
          b * shade + 0.025 * bleach,
        ],
      };
      const p = (da: number, dd: number, dh: number) =>
        local(row.frame, a + da, row.d + dd, row.h + dh);
      kit.face(
        [
          p(-0.22, 0.22, 0.4),
          p(-0.22, 0.6, 0.42),
          p(0.22, 0.6, 0.42),
          p(0.22, 0.22, 0.4),
        ],
        coat,
      );
      kit.face(
        [
          p(-0.22, 0.62, 0.42),
          p(-0.204, 0.68, 0.84),
          p(0.204, 0.68, 0.84),
          p(0.22, 0.62, 0.42),
        ],
        coat,
      );
      kit.face(
        [
          p(-0.204, 0.68, 0.84),
          p(-0.19, 0.641, 0.875),
          p(0.19, 0.641, 0.875),
          p(0.204, 0.68, 0.84),
        ],
        coat,
      );
    }
  }
}

function terraces(kit: Kit, shape: MainShape) {
  const { frame, length } = shape;
  const at = (a: number, d: number, h: number) => local(frame, a, d, h);
  const run = (
    d0: number,
    d1: number,
    h0: number,
    h1: number,
    coat = concrete,
  ) => {
    strip(kit, shape, [d0, d1], [h0, h1], coat);
  };
  run(0, 0.45, 0, lowerLift + 0.1);
  run(-0.05, 0.5, lowerLift + 0.1, lowerLift + 0.25, slab);
  run(0.45, lowerFront, lowerLift - 0.35, lowerLift);
  for (let i = 0; i < lowerRows; i++) {
    const d = lowerFront + i * rowDepth;
    const h = lowerLift + i * lowerRise;
    run(d, d + rowDepth, h - 0.5, h);
  }
  run(walkFront, upperFront, walkLift - 0.5, walkLift);
  run(walkFront - 0.08, walkFront + 0.12, walkLift, walkLift + 0.95, slab);
  for (let j = 0; j < upperRows; j++) {
    const d = upperFront + j * rowDepth;
    const h = walkLift + 0.5 + j * upperRise;
    run(d, d + rowDepth, h - 0.6, h);
  }
  run(deckFront, backLine, boxFloor - 0.45, boxFloor);
  run(deckFront - 0.05, backLine + 0.1, boxTop, deckTop, slab);
  run(deckFront - 0.12, deckFront + 0.05, boxTop - 0.1, deckTop + 0.25, slab);
  const soffit = (d0: number, h0: number, d1: number, h1: number) => {
    spans(length, (a0, a1) => {
      kit.face(
        [at(a0, d0, h0), at(a1, d0, h0), at(a1, d1, h1), at(a0, d1, h1)],
        concrete,
      );
    });
  };
  for (const [from, to] of rakeRuns)
    soffit(from, soffitAt(from), to, soffitAt(to));
}

function aisles(kit: Kit, shape: MainShape) {
  const { frame } = shape;
  for (const [lo, hi] of shape.rows[0]?.gaps ?? []) {
    const a = (lo + hi) / 2;
    for (const row of shape.rows) {
      const rise = row.d < walkFront ? lowerRise : upperRise;
      for (const sign of [-1, 1])
        kit.beam(
          local(frame, a + sign * 0.32, row.d + 0.384, row.h + rise * 0.4),
          local(frame, a + sign * 0.55, row.d + 0.384, row.h + rise * 0.4),
          0.047,
          lamp,
        );
      kit.block(
        local(frame, a, row.d + 0.6, row.h + rise / 4),
        [aisleHalf, rise / 4, 0.2],
        [
          [frame.along[0], 0, frame.along[1]],
          [0, 1, 0],
          [frame.back[0], 0, frame.back[1]],
        ],
        concrete,
      );
    }
    const rail = (d0: number, h0: number, d1: number, h1: number) => {
      const posts: Vec[] = [];
      for (let t = 0; t <= 1.0001; t += 0.25) {
        const d = d0 + (d1 - d0) * t;
        const h = h0 + (h1 - h0) * t;
        posts.push(local(frame, a, d, h + 0.95));
        kit.beam(
          local(frame, a, d, h),
          local(frame, a, d, h + 0.95),
          0.05,
          galvanised,
        );
      }
      kit.path(posts, 0.05, galvanised);
    };
    rail(lowerFront + 0.4, lowerLift, walkFront - 0.4, walkLift - 0.3);
    rail(upperFront + 0.4, walkLift + 0.5, deckFront - 0.4, boxFloor - 0.4);
    const portalAt = (s: number) =>
      local(frame, a + s, walkFront + 0.14, walkLift - 2.2);
    kit.face(
      [
        portalAt(-1.1),
        local(frame, a - 1.1, walkFront + 0.14, walkLift - 0.05),
        local(frame, a + 1.1, walkFront + 0.14, walkLift - 0.05),
        portalAt(1.1),
      ],
      portal,
    );
  }
}

function railings(kit: Kit, shape: MainShape) {
  const { frame, length } = shape;
  const line = (d: number, h: number, step: number) => {
    const top: Vec[] = [];
    const mid: Vec[] = [];
    for (let a = 0; a <= length + 0.01; a += step) {
      kit.beam(
        local(frame, a, d, h),
        local(frame, a, d, h + 1.1),
        0.06,
        galvanised,
      );
      top.push(local(frame, a, d, h + 1.1));
      mid.push(local(frame, a, d, h + 0.55));
    }
    kit.path(top, 0.06, galvanised);
    kit.path(mid, 0.035, galvanised);
  };
  line(0.2, lowerLift + 0.25, length / Math.round(length / 2.4));
  line(boxFront - 0.55, boxFloor, length / Math.round(length / 2.4));
}

function hospitality(kit: Kit, shape: MainShape) {
  const { frame, length, bays } = shape;
  const at = (a: number, d: number, h: number) => local(frame, a, d, h);
  bays.forEach((a, i) => {
    kit.beam(
      at(a, boxFront - 0.1, boxFloor),
      at(a, boxFront - 0.1, boxTop),
      0.55,
      ivoryPaint,
    );
    const next = bays[i + 1];
    if (next === undefined) return;
    kit.face(
      [
        at(a, boxFront, boxFloor),
        at(a, boxFront, boxTop),
        at(next, boxFront, boxTop),
        at(next, boxFront, boxFloor),
      ],
      glass,
    );
    const panes = 5;
    for (let k = 1; k < panes; k++) {
      const m = a + ((next - a) * k) / panes;
      kit.beam(
        at(m, boxFront - 0.04, boxFloor),
        at(m, boxFront - 0.04, boxTop),
        0.07,
        slab,
      );
    }
    kit.beam(
      at(a, boxFront - 0.05, boxFloor + 2.6),
      at(next, boxFront - 0.05, boxFloor + 2.6),
      0.06,
      slab,
    );
  });
  spans(length, (a0, a1) => {
    kit.face(
      [
        at(a0, backLine, boxFloor),
        at(a1, backLine, boxFloor),
        at(a1, backLine, boxTop),
        at(a0, backLine, boxTop),
      ],
      sandstone,
    );
  });
}

const rakeRuns = [
  [lowerFront, walkFront],
  [walkFront, upperFront],
  [upperFront, deckFront],
] as const;

function soffitAt(d: number) {
  if (d < walkFront)
    return lowerLift - 0.54 + ((d - lowerFront) * lowerRise) / rowDepth;
  return walkLift - 0.58 + (Math.max(0, d - upperFront) * upperRise) / rowDepth;
}

function undercroft(kit: Kit, shape: MainShape) {
  const { frame, bays } = shape;
  const at = (a: number, d: number, h: number) => local(frame, a, d, h);
  for (const [index, a] of bays.entries()) {
    const next = bays[index + 1];
    if (next !== undefined) {
      for (const z of [walkFront + 0.19, walkFront + 0.43]) {
        kit.beam(
          at(a, z, walkLift - 1.19),
          at(next, z, walkLift - 1.19),
          0.105,
          galvanised,
        );
        kit.beam(
          at(a, z, walkLift - 0.7),
          at(a, z, walkLift - 1.22),
          0.046,
          galvanised,
        );
      }
      const mid = 0.5 * (a + next);
      kit.beam(
        at(mid - 1.37, 9, soffitAt(9) - 0.52),
        at(mid + 1.37, 9, soffitAt(9) - 0.52),
        0.125,
        lamp,
      );
      for (const x of [mid - 1.22, mid + 1.22])
        kit.beam(
          at(x, 9, soffitAt(9) - 0.52),
          at(x, 9, soffitAt(9) + 0.24),
          0.035,
          dark,
        );
    }
    for (const d of [
      lowerFront + 0.4,
      9,
      walkFront,
      deckFront + 0.3,
      backLine - 0.3,
    ]) {
      const rear = d > deckFront;
      const head = rear ? boxFloor - 0.74 : soffitAt(d) - 0.92;
      pier(kit, frame, a, d, rear ? deckTop : head + 0.18, 0.65, "cast");
      if (next !== undefined)
        kit.beam(at(a, d, head), at(next, d, head), 0.54, concrete, 0.68);
    }
    for (const [d0, d1] of [[0.35, lowerFront], ...rakeRuns] as const) {
      const y = (d: number) => soffitAt(Math.max(d, lowerFront)) - 0.32;
      kit.beam(at(a, d0, y(d0)), at(a, d1, y(d1)), 0.58, concrete, 0.74);
    }
  }
}

function backFacade(kit: Kit, shape: MainShape) {
  const { frame, length, bays, masts } = shape;
  const at = (a: number, d: number, h: number) => local(frame, a, d, h);
  const d = backLine + 0.05;
  spans(length, (a0, a1) => {
    kit.face(
      [
        at(a0, d, lowerLift - 0.4),
        at(a1, d, lowerLift - 0.4),
        at(a1, d, walkLift + 0.4),
        at(a0, d, walkLift + 0.4),
      ],
      sandstone,
    );
  });
  bays.forEach((a, i) => {
    const next = bays[i + 1];
    if (next === undefined) return;
    kit.face(
      [
        at(a, d, walkLift + 0.4),
        at(next, d, walkLift + 0.4),
        at(next, d, boxFloor),
        at(a, d, boxFloor),
      ],
      sandstone,
    );
  });
  for (let k = 0; k + 1 < masts.length; k++) {
    const m = ((masts[k] ?? 0) + (masts[k + 1] ?? 0)) / 2;
    stairs(kit, shape, m);
  }
}

function landing(kit: Kit, shape: MainShape, a: number, h: number) {
  const at = (x: number, d: number, y: number) =>
    local(shape.frame, a + x, backLine + d, h + y);
  kit.beam(at(0, 0, -0.15), at(0, 5, -0.15), 1.63, concrete, 0.31);
  for (const x of [-0.771, 0.771]) {
    for (const y of [0.51, 1.06])
      kit.beam(at(x, 0, y), at(x, 5, y), 0.051, galvanised);
    for (const d of [0.38, 1.84, 3.35, 4.91])
      kit.beam(at(x, d, -0.1), at(x, d, 1.07), 0.055, galvanised);
  }
  kit.block(
    at(0, 0.158, 1.21),
    [0.949, 1.21, 0.092],
    axesOf(shape.frame),
    dark,
  );
  kit.block(at(0, 0.27, 2.52), [1.13, 0.063, 0.136], axesOf(shape.frame), lamp);
}
function stairPosts(
  kit: Kit,
  at: (x: number, d: number, h: number) => Vec,
  out: number,
) {
  for (const x of [-3.4, 3.4]) {
    for (const d of [out + 0.2, out + 3.4])
      kit.beam(at(x, d, -0.68), at(x, d, boxFloor + 1.22), 0.34, concrete);
    kit.beam(
      at(x, out + 0.2, boxFloor + 1.04),
      at(x, out + 3.4, boxFloor + 1.04),
      0.24,
      concrete,
    );
    for (const h of [lowerLift, walkLift, boxFloor])
      kit.beam(
        at(x, out + 0.2, h - 0.1),
        at(x, out + 3.4, h - 0.1),
        0.18,
        concrete,
      );
  }
}
function stairs(kit: Kit, shape: MainShape, a: number) {
  const { frame } = shape;
  const at = (da: number, d: number, h: number) => local(frame, a + da, d, h);
  const levels = [
    0,
    lowerLift,
    (lowerLift + walkLift) / 2,
    walkLift,
    (walkLift + boxFloor) / 2,
    boxFloor,
  ];
  const out = backLine + 4.6;
  stairPosts(kit, at, out);
  for (let f = 1; f < levels.length; f++) {
    const h0 = levels[f - 1] ?? 0;
    const h1 = levels[f] ?? 0;
    const dir = f % 2 === 0 ? -1 : 1;
    const lane = f % 2 === 0 ? out + 2.6 : out + 0.9;
    const a0 = -dir * 3.4;
    const a1 = dir * 3.4;
    kit.beam(
      at(a0, lane, h0 - 0.2),
      at(a1, lane, h1 - 0.2),
      1.5,
      concrete,
      0.3,
    );
    const steps = Math.round((h1 - h0) / 0.18);
    for (let s = 0; s < steps; s++) {
      const t = (s + 0.5) / steps;
      kit.beam(
        at(a0 + (a1 - a0) * t - 0.15, lane, h0 + (h1 - h0) * t),
        at(a0 + (a1 - a0) * t + 0.15, lane, h0 + (h1 - h0) * t),
        1.4,
        concrete,
        0.12,
      );
    }
    const rail = lane + (f % 2 === 0 ? 0.75 : -0.75);
    for (let k = 0; k <= 6; k++) {
      const x = a0 + ((a1 - a0) * k) / 6,
        y = h0 + ((h1 - h0) * k) / 6;
      kit.beam(at(x, rail, y - 0.22), at(x, rail, y + 0.93), 0.048, galvanised);
    }
    kit.beam(at(a0, rail, h0 + 0.9), at(a1, rail, h1 + 0.9), 0.05, galvanised);
    kit.beam(
      at(a1, out + 0.2, h1 - 0.15),
      at(a1, out + 3.4, h1 - 0.15),
      1.6,
      concrete,
      0.3,
    );
    if (f % 2 === 1) landing(kit, shape, a + a1, h1);
  }
}

function roofHeight(shape: MainShape, a: number, d: number): number {
  let cone = 0;
  let edge = 0;
  for (const m of shape.masts) {
    cone = Math.max(
      cone,
      Math.exp(-((a - m) ** 2) / 98 - (d - mastLine) ** 2 / 170),
    );
    edge = Math.max(edge, Math.exp(-((a - m) ** 2) / 260));
  }
  return 25.2 + 0.02 * d + 5.2 * cone ** 1.3 + 0.6 * edge * (1 - d / 40);
}

export function mainRoof(shape: MainShape): Shelter {
  return {
    from: 0,
    to: backLine,
    foot: (a, d) => roofHeight(shape, a, d) - 2,
  };
}

function scallop(shape: MainShape, a: number): number {
  const first = shape.masts[0] ?? 0;
  const second = shape.masts[1] ?? first + 45;
  const half = (second - first) / 2;
  return Math.abs(Math.sin((Math.PI * (a - first)) / half));
}

function frontEdge(shape: MainShape, a: number): number {
  return -3.4 + 2.6 * scallop(shape, a) ** 1.5;
}

const oculusRadius = 1.7;
const collar = 1.9;
const oculusLine = 22;

function oculi(shape: MainShape): number[] {
  const out: number[] = [];
  for (let k = 0; k + 1 < shape.masts.length; k++)
    out.push(((shape.masts[k] ?? 0) + (shape.masts[k + 1] ?? 0)) / 2);
  return out;
}

function roofAt(shape: MainShape, a: number, d: number, lift = 0): Vec {
  const front = frontEdge(shape, a);
  const v = (d - front) / (roofBack - front);
  const sag = 0.5 * scallop(shape, a) * (1 - v) ** 3;
  return local(shape.frame, a, d, roofHeight(shape, a, d) - sag + lift);
}

function oculus(kit: Kit, shape: MainShape, a: number) {
  const ring = (r: number, lift: number, k: number) => {
    const t = (k / 24) * Math.PI * 2;
    return roofAt(
      shape,
      a + Math.cos(t) * r,
      oculusLine + Math.sin(t) * r,
      lift,
    );
  };
  const outer = oculusRadius + collar;
  const rim: Vec[] = [];
  for (let k = 0; k < 24; k++) {
    kit.facing(
      [
        ring(oculusRadius, 0.07, k),
        ring(oculusRadius, 0.07, k + 1),
        ring(outer, 0.07, k + 1),
        ring(outer, 0.07, k),
      ],
      membrane,
      true,
    );
    kit.facing(
      [
        ring(oculusRadius, -0.07, k),
        ring(oculusRadius, -0.07, k + 1),
        ring(outer, -0.07, k + 1),
        ring(outer, -0.07, k),
      ],
      underside,
      false,
    );
    kit.face(
      [
        ring(oculusRadius, 0.07, k),
        ring(oculusRadius, 0.07, k + 1),
        ring(oculusRadius, -0.07, k + 1),
        ring(oculusRadius, -0.07, k),
      ],
      white,
    );
    rim.push(ring(oculusRadius, -0.12, k));
  }
  rim.push(ring(oculusRadius, -0.12, 24));
  kit.path(rim, 0.16, white);
}

function roof(kit: Kit, shape: MainShape) {
  const { length } = shape;
  const surface = (u: number, v: number): Vec => {
    const a = u * length;
    const front = frontEdge(shape, a);
    return roofAt(shape, a, front + (roofBack - front) * v);
  };
  const holes = oculi(shape);
  kit.surface(
    surface,
    Math.round(length / 1.1),
    26,
    membrane,
    underside,
    (u, v) => {
      const a = u * length;
      const front = frontEdge(shape, a);
      const d = front + (roofBack - front) * v;
      return holes.every(
        (m) => Math.hypot(a - m, d - oculusLine) > oculusRadius + 0.95,
      );
    },
  );
  for (const m of holes) oculus(kit, shape, m);
  const edge: Vec[] = [];
  for (let k = 0; k <= Math.round(length / 1.1); k++)
    edge.push(surface(k / Math.round(length / 1.1), 0));
  kit.path(edge, 0.26, white);
  const back: Vec[] = [];
  for (let k = 0; k <= 60; k++) back.push(surface(k / 60, 1));
  kit.path(back, 0.3, white);
  for (const d of [6, 15]) {
    const purlin: Vec[] = [];
    for (let k = 0; k <= 120; k++) {
      const a = (k / 120) * length;
      purlin.push(roofAt(shape, a, d, -0.07));
    }
    kit.path(purlin, 0.16, white);
  }
  for (const a of shape.bays) rib(kit, shape, a);
  fittings(kit, shape);
}

function rib(kit: Kit, shape: MainShape, a: number) {
  const { frame } = shape;
  const top: Vec[] = [];
  const bottom: Vec[] = [];
  const front = frontEdge(shape, a);
  const steps = 14;
  for (let k = 0; k <= steps; k++) {
    const t = k / steps;
    const d = front + 0.2 + (backLine - front - 0.2) * t;
    const joint = roofAt(shape, a, d, -0.2);
    const h = joint[1] - frame.origin[1];
    top.push(joint);
    const deep = 0.4 + 0.9 * Math.sin(Math.PI * Math.min(1, t * 1.15)) ** 0.7;
    bottom.push(local(frame, a, d, Math.max(deckTop, h - deep)));
  }
  kit.truss(top, bottom, 0.2, 0.08, white);
  const knee = bottom[steps - 2];
  if (knee)
    kit.beam(local(frame, a, backLine - 0.3, deckTop + 1.1), knee, 0.32, white);
  kit.beam(
    local(frame, a, backLine - 0.3, deckTop),
    top[steps] ?? local(frame, a, backLine, deckTop),
    0.3,
    white,
  );
}

function axesOf(frame: Site2, tilt = 0): Vec[] {
  const c = Math.cos(tilt);
  const s = Math.sin(tilt);
  return [
    [frame.along[0], 0, frame.along[1]],
    [frame.back[0] * s, c, frame.back[1] * s],
    [frame.back[0] * c, -s, frame.back[1] * c],
  ];
}

function floodlight(kit: Kit, shape: MainShape, a: number, d: number) {
  const { frame } = shape;
  const hang = roofAt(shape, a, d, -1.0);
  const h = hang[1] - frame.origin[1];
  kit.glow(local(frame, a, d - 0.48, h - 0.36), 4.4, 1.19, 0.64);
  for (const side of [-0.29, 0.29]) {
    const anchor = roofAt(shape, a + side, d);
    const pin = local(frame, a + side, d, h - 0.21);
    kit.beam(anchor, pin, 0.054, dark);
    kit.beam(pin, hang, 0.048, galvanised);
    kit.block(anchor, [0.09, 0.041, 0.108], axesOf(frame), galvanised);
  }
  kit.block(
    local(frame, a, d, h - 0.25),
    [0.32, 0.22, 0.4],
    axesOf(frame, 0.35),
    dark,
  );
  for (const x of [-0.204, 0, 0.204]) {
    kit.block(
      local(frame, a + x, d - 0.394, h - 0.194),
      [0.093, 0.135, 0.042],
      axesOf(frame, 0.35),
      { colour: [0.93, 0.96, 1], glow: 5.3 },
    );
  }
  kit.facing(
    [
      local(frame, a - 0.28, d - 0.32, h - 0.49),
      local(frame, a + 0.28, d - 0.32, h - 0.49),
      local(frame, a + 0.28, d + 0.32, h - 0.49),
      local(frame, a - 0.28, d + 0.32, h - 0.49),
    ],
    lamp,
    false,
  );
}

function speaker(kit: Kit, shape: MainShape, a: number, d: number) {
  const { frame } = shape;
  const top = roofAt(shape, a, d, -0.8)[1] - frame.origin[1];
  for (const side of [-0.35, 0.35])
    kit.beam(
      roofAt(shape, a + side, d, -0.2),
      local(frame, a + side, d, top),
      0.03,
      dark,
    );
  for (let k = 0; k < 4; k++)
    kit.block(
      local(frame, a, d - 0.08 * k * k, top - 0.3 - k * 0.56),
      [0.55, 0.26, 0.4],
      axesOf(frame, 0.12 + k * 0.12),
      dark,
    );
}

function fittings(kit: Kit, shape: MainShape) {
  shape.bays.forEach((a, i) => {
    const front = frontEdge(shape, a);
    floodlight(kit, shape, a, front + 1.3);
    floodlight(kit, shape, a, 10.5);
    const next = shape.bays[i + 1];
    if (next !== undefined) {
      const curve = (t: number) =>
        roofAt(
          shape,
          a + (next - a) * t,
          frontEdge(shape, a + (next - a) * t) + 0.24,
          -0.48 - Math.sin(t * Math.PI) * 0.27,
        );
      kit.path([0, 0.25, 0.5, 0.75, 1].map(curve), 0.095, {
        colour: [0.91, 0.867, 0.725],
        glow: 1.76,
      });
      for (const [depth, y] of [
        [walkFront - 0.126, walkLift + 0.86],
        [deckFront - 0.16, boxTop + 0.03],
      ] as const)
        kit.beam(
          local(shape.frame, a, depth, y),
          local(shape.frame, next, depth, y),
          0.09,
          lamp,
        );
      kit.beam(curve(0), roofAt(shape, a, front + 0.24), 0.061, galvanised);
      const mid = (a + next) / 2;
      floodlight(kit, shape, mid, frontEdge(shape, mid) + 1.34);
    }
    if (i % 2 === 1 && i < shape.bays.length - 1) {
      const mid = a - 3.75;
      speaker(kit, shape, mid, frontEdge(shape, mid) + 2.6);
      speaker(kit, shape, mid, 13.5);
    }
  });
}

function arch(kit: Kit, shape: MainShape, m: number, side: number) {
  const { frame } = shape;
  const d = deckFront + 0.3;
  const top: Vec[] = [];
  const bottom: Vec[] = [];
  const span = 18;
  for (let k = 0; k <= 12; k++) {
    const t = k / 12;
    const a = m + side * (mastHalf + span * (1 - t));
    const peak = roofHeight(shape, a, d) - 0.5;
    const h = deckTop + (peak - deckTop) * Math.sin((t * Math.PI) / 2) ** 0.8;
    top.push(local(frame, a, d, Math.min(peak, h + 0.9)));
    bottom.push(local(frame, a, d, h));
  }
  kit.truss(top, bottom, 0.22, 0.09, white);
}

function cageArch(
  kit: Kit,
  at: (da: number, dd: number, h: number) => Vec,
  [sx, sz, ex, ez]: [number, number, number, number],
) {
  const cx = (sx + ex) / 2;
  const cz = (sz + ez) / 2;
  const curve: Vec[] = [];
  for (let s = 0; s <= 10; s++) {
    const t = s / 10;
    const first = t < 0.5;
    const u = first ? t * 2 : (1 - t) * 2;
    const lift = Math.sin((u * Math.PI) / 2) ** 0.75;
    const ox = first ? sx : ex;
    const oz = first ? sz : ez;
    curve.push(
      at(
        ox + (cx - ox) * lift ** 1.6,
        oz + (cz - oz) * lift ** 1.6,
        cageFloor + 2.4 + 2.5 * lift,
      ),
    );
  }
  kit.path(curve, 0.2, white);
}

function windTower(kit: Kit, shape: MainShape, m: number) {
  const { frame } = shape;
  const first = kit.mesh.count;
  const at = (da: number, dd: number, h: number) =>
    local(frame, m + da, mastLine + dd, h);
  const corners: [number, number][] = [
    [-mastHalf, -mastHalf],
    [mastHalf, -mastHalf],
    [mastHalf, mastHalf],
    [-mastHalf, mastHalf],
  ];
  for (const [x, z] of corners) {
    kit.beam(
      at(x * 1.067, z * 1.067, cageFloor),
      at(x * 1.067, z * 1.067, mastTop + 0.09),
      0.126,
      lamp,
    );
    kit.glow(at(x, z, mastTop), 2.8, 0.59, 0.16);
    kit.beam(at(x, z, deckTop), at(x, z, mastTop), 0.5, white);
    kit.beam(at(x, z, mastTop), at(x, z, mastTop + 1.1), 0.32, white);
    kit.block(
      at(x, z, mastTop + 1.35),
      [0.22, 0.22, 0.22],
      [
        [frame.along[0], 0, frame.along[1]],
        [0, 1, 0],
        [frame.back[0], 0, frame.back[1]],
      ],
      white,
    );
  }
  for (let k = 0; k < 4; k++) {
    const [x0, z0] = corners[k] ?? [0, 0];
    const [x1, z1] = corners[(k + 1) % 4] ?? [0, 0];
    for (const h of [
      deckTop + 0.3,
      mastWaist,
      cageFloor,
      cageFloor + 3.6,
      mastTop,
    ])
      kit.beam(at(x0, z0, h), at(x1, z1, h), h === mastTop ? 0.4 : 0.26, white);
    kit.beam(at(x0, z0, deckTop + 0.3), at(x1, z1, mastWaist), 0.14, white);
    kit.beam(at(x1, z1, deckTop + 0.3), at(x0, z0, mastWaist), 0.14, white);
    kit.beam(at(x0, z0, mastWaist), at(x1, z1, cageFloor), 0.14, white);
    kit.beam(at(x1, z1, mastWaist), at(x0, z0, cageFloor), 0.14, white);
    const mx = (x0 + x1) / 2;
    const mz = (z0 + z1) / 2;
    kit.beam(at(mx, mz, cageFloor), at(mx, mz, mastTop), 0.22, white);
    cageArch(kit, at, [x0, z0, mx, mz]);
    cageArch(kit, at, [mx, mz, x1, z1]);
  }
  kit.beam(
    at(0, 0, deckTop),
    at(0, 0, roofHeight(shape, m, mastLine) + 1),
    0.6,
    white,
  );
  const ringH = roofHeight(shape, m, mastLine) + 0.2;
  const ring: Vec[] = [];
  for (let k = 0; k <= 12; k++) {
    const t = (k / 12) * Math.PI * 2;
    ring.push(at(Math.cos(t) * 2.1, Math.sin(t) * 2.1, ringH));
  }
  kit.path(ring, 0.3, white);
  const [x, foot, z] = at(0, 0, roofHeight(shape, m, mastLine) + 1);
  litFromWithin(kit.mesh, first, {
    axis: [x, z],
    foot,
    top: at(0, 0, mastTop)[1],
    slot: [0, 1],
  });
  for (const side of [-1, 1]) {
    const target = m + side * 11.2;
    const d = frontEdge(shape, target);
    kit.beam(
      at(side * mastHalf, -mastHalf, mastTop - 0.4),
      local(
        frame,
        target,
        d,
        roofHeight(shape, target, d) - 0.7 * scallop(shape, target),
      ),
      0.06,
      galvanised,
    );
  }
  kit.beam(
    at(0, -mastHalf, mastTop - 0.4),
    local(
      frame,
      m,
      frontEdge(shape, m),
      roofHeight(shape, m, frontEdge(shape, m)),
    ),
    0.07,
    galvanised,
  );
}

export function mainStand(kit: Kit, shape: MainShape) {
  terraces(kit, shape);
  aisles(kit, shape);
  railings(kit, shape);
  hospitality(kit, shape);
  undercroft(kit, shape);
  backFacade(kit, shape);
  roof(kit, shape);
  for (const m of shape.masts) {
    arch(kit, shape, m, -1);
    arch(kit, shape, m, 1);
    windTower(kit, shape, m);
  }
}
