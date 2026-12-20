import {
  hash,
  type Kit,
  local,
  type Site2,
  type Vec,
} from "./oasis-stands-kit.ts";
import { flight } from "./oasis-stands-ends.ts";
import { frameOf, type SeatRow, spans } from "./oasis-stands-main.ts";
import {
  blue,
  dark,
  galvanised,
  lamp,
  membrane,
  navy,
  scrim,
  seam,
  underside,
  white,
} from "./oasis-stands-paint.ts";

export interface LightSpec {
  front: [number, number][];
  back: [number, number];
  style: "aframe" | "portal";
  full: number;
}

export interface LightShape {
  spec: LightSpec;
  frame: Site2;
  length: number;
  depth: number;
  frames: number[];
  rows: SeatRow[];
  lift: number;
  rise: number;
  top: number;
  roofFront: number;
  roofBack: number;
  roofLow: number;
  roofHigh: number;
}

const rowDepth = 0.8;
const firstRow = 1.8;

export function lightShape(
  spec: LightSpec,
  index: number,
  ground: (x: number, z: number) => number,
): LightShape {
  const { frame, length, depth } = frameOf(spec.front, spec.back, ground);
  const count = Math.max(2, Math.round(length / 6.2));
  const frames = Array.from(
    { length: count + 1 },
    (_, i) => (i * length) / count,
  );
  const lift = spec.style === "portal" ? 2.2 : 1.6;
  const rise = spec.style === "portal" ? 0.48 : 0.44;
  const rowCount = Math.min(
    30,
    Math.floor((depth - firstRow - 1.2) / rowDepth),
  );
  const gaps: [number, number][] = frames
    .filter((_, i) => i % 4 === 2)
    .map((a) => [a - 0.6, a + 0.6]);
  const rows: SeatRow[] = Array.from({ length: rowCount }, (_, i) => ({
    frame,
    from: 0.5,
    to: length - 0.5,
    d: firstRow + i * rowDepth,
    h: lift + i * rise,
    gaps,
    full: spec.full,
    seed: 100 + index * 50 + i,
  }));
  const top = lift + (rowCount - 1) * rise;
  const roofLow = top + (spec.style === "portal" ? 4.2 : 3.4);
  const roofFront =
    spec.style === "portal"
      ? firstRow - 0.6
      : firstRow + rowDepth * rowCount * 0.38;
  return {
    spec,
    frame,
    length,
    depth,
    frames,
    rows,
    lift,
    rise,
    top,
    roofFront,
    roofBack: depth + 0.4,
    roofLow,
    roofHigh: roofLow + (spec.style === "portal" ? 0.4 : 0.9),
  };
}

const seatPalette = (k: number) => (hash(k) < 0.12 ? blue : navy);

function axes(frame: Site2): Vec[] {
  return [
    [frame.along[0], 0, frame.along[1]],
    [0, 1, 0],
    [frame.back[0], 0, frame.back[1]],
  ];
}

function deck(kit: Kit, shape: LightShape) {
  const { frame, length, rows } = shape;
  const run = (
    d0: number,
    d1: number,
    h0: number,
    h1: number,
    coat = galvanised,
  ) => {
    spans(length, (a0, a1) => {
      kit.block(
        local(frame, (a0 + a1) / 2, (d0 + d1) / 2, (h0 + h1) / 2),
        [(a1 - a0) / 2, (h1 - h0) / 2, (d1 - d0) / 2],
        axes(frame),
        coat,
      );
    });
  };
  run(0, firstRow, shape.lift - 0.62, shape.lift - 0.5);
  for (const row of rows) {
    run(row.d, row.d + rowDepth, row.h - 0.1, row.h);
    for (const [start, end] of row.gaps)
      kit.beam(
        local(frame, start + 0.13, row.d - 0.037, row.h - 0.08),
        local(frame, end - 0.13, row.d - 0.037, row.h - 0.08),
        0.046,
        lamp,
      );
    run(row.d - 0.02, row.d + 0.03, row.h - shape.rise, row.h, dark);
  }
  run(-0.03, 0.05, shape.lift - 0.5, shape.lift + 0.6, white);
  const top: Vec[] = [];
  const mid: Vec[] = [];
  for (let a = 0; a <= length + 0.01; a += length / Math.round(length / 2)) {
    kit.beam(
      local(frame, a, 0.1, shape.lift + 0.6),
      local(frame, a, 0.1, shape.lift + 1.1),
      0.05,
      galvanised,
    );
    top.push(local(frame, a, 0.1, shape.lift + 1.1));
    mid.push(local(frame, a, 0.1, shape.lift + 0.85));
  }
  kit.path(top, 0.05, galvanised);
  kit.path(mid, 0.03, galvanised);
  const backRail: Vec[] = [];
  for (let a = 0; a <= length + 0.01; a += length / Math.round(length / 2)) {
    const d = shape.depth - 0.5;
    kit.beam(
      local(frame, a, d, shape.top),
      local(frame, a, d, shape.top + 1.1),
      0.05,
      galvanised,
    );
    backRail.push(local(frame, a, d, shape.top + 1.1));
  }
  kit.path(backRail, 0.05, galvanised);
}

function scaffold(kit: Kit, shape: LightShape) {
  const { frame, frames, depth } = shape;
  const raker = (d: number) =>
    shape.lift - 0.6 + ((d - firstRow) / rowDepth) * shape.rise;
  const lines = [0.3, depth * 0.34, depth * 0.67, depth - 0.4];
  frames.forEach((a, i) => {
    kit.beam(
      local(frame, a, 0.3, shape.lift - 0.62),
      local(frame, a, depth - 0.4, raker(depth - 0.4)),
      0.22,
      galvanised,
      0.42,
    );
    for (const d of lines) {
      const h = Math.max(shape.lift - 0.62, raker(d));
      kit.beam(
        local(frame, a, d, -0.3),
        local(frame, a, d, h),
        0.2,
        galvanised,
      );
    }
    for (let k = 1; k < lines.length; k++) {
      const d0 = lines[k - 1] ?? 0;
      const d1 = lines[k] ?? 0;
      kit.beam(
        local(frame, a, d0, 0.25),
        local(frame, a, d1, Math.max(shape.lift - 0.62, raker(d1)) - 0.2),
        0.08,
        galvanised,
      );
    }
    const next = frames[i + 1];
    if (next === undefined || i % 2 === 1) return;
    for (const d of [lines[0] ?? 0, lines[3] ?? 0]) {
      const h = Math.max(shape.lift - 0.62, raker(d)) - 0.1;
      kit.beam(
        local(frame, a, d, 0.2),
        local(frame, next, d, h),
        0.07,
        galvanised,
      );
      kit.beam(
        local(frame, next, d, 0.2),
        local(frame, a, d, h),
        0.07,
        galvanised,
      );
    }
  });
}

function roofAt(shape: LightShape, u: number, v: number): number {
  const base = shape.roofHigh + (shape.roofLow - shape.roofHigh) * v;
  if (shape.spec.style === "portal")
    return (
      base + 1.3 * (1 - Math.abs(2 * v - 1)) - 0.35 * Math.sin(Math.PI * u)
    );
  return base + 0.95 * Math.sin(Math.PI * u) * (0.45 + 0.55 * (1 - v));
}

function roof(kit: Kit, shape: LightShape) {
  const { frame, frames, roofFront, roofBack } = shape;
  const dOf = (v: number) => roofFront + (roofBack - roofFront) * v;
  frames.forEach((a, i) => {
    const next = frames[i + 1];
    if (next !== undefined) bay(kit, shape, a, next);
    const top: Vec[] = [];
    const bottom: Vec[] = [];
    for (let k = 0; k <= 8; k++) {
      const v = k / 8;
      const h = roofAt(shape, 0, v) - 0.08;
      top.push(local(frame, a, dOf(v), h));
      bottom.push(
        local(frame, a, dOf(v), h - 0.45 - 0.5 * Math.sin(Math.PI * v)),
      );
    }
    kit.truss(top, bottom, 0.14, 0.06, white);
    const backTop = roofAt(shape, 0, 1) - 0.08;
    kit.beam(
      local(frame, a, roofBack, -0.3),
      local(frame, a, roofBack, backTop),
      0.28,
      white,
    );
    const frontCol = dOf(0.06);
    const tread =
      shape.lift +
      Math.max(0, Math.floor((frontCol - firstRow) / rowDepth)) * shape.rise;
    if (shape.spec.style === "aframe")
      kit.beam(
        local(frame, a, frontCol, tread),
        local(frame, a, frontCol, roofAt(shape, 0, 0.06) - 0.5),
        0.18,
        white,
      );
    else
      kit.beam(
        local(frame, a, roofFront + 0.1, -0.3),
        local(frame, a, roofFront + 0.1, roofAt(shape, 0, 0) - 0.1),
        0.22,
        white,
      );
    if (shape.spec.style === "aframe") aFrame(kit, shape, a);
    else gable(kit, shape, a);
    const lampH = roofAt(shape, 0, 0.1) - 0.7;
    kit.glow(local(frame, a, dOf(0.1), lampH - 0.12), 3.6, 0.91, 0.67);
    kit.face(
      [
        local(frame, a - 0.5, dOf(0.1) - 0.2, lampH),
        local(frame, a + 0.5, dOf(0.1) - 0.2, lampH),
        local(frame, a + 0.5, dOf(0.1) + 0.2, lampH),
        local(frame, a - 0.5, dOf(0.1) + 0.2, lampH),
      ].reverse(),
      lamp,
    );
  });
  const front: Vec[] = [];
  const low: Vec[] = [];
  const steps = frames.length * 4;
  for (let k = 0; k <= steps; k++) {
    const a = (k / steps) * shape.length;
    const u = (k % 4) / 4;
    front.push(local(frame, a, roofFront, roofAt(shape, u, 0)));
    low.push(local(frame, a, roofFront + 0.6, roofAt(shape, 0, 0) - 1.1));
  }
  kit.truss(front, low, 0.16, 0.06, white);
}

function bay(kit: Kit, shape: LightShape, a: number, next: number) {
  const { frame, roofFront, roofBack } = shape;
  const span = roofBack - roofFront;
  const point = (u: number, v: number, lift = 0): Vec => {
    const bite = Math.sin(Math.PI * u) * 0.9;
    const d = roofFront + bite + (span - 2 * bite) * v;
    return local(
      frame,
      a + (next - a) * u,
      d,
      roofAt(shape, u, (d - roofFront) / span) + lift,
    );
  };
  kit.surface((u, v) => point(1 - u, v), 10, 10, membrane, underside);
  for (const v of [0, 1]) {
    const edge: Vec[] = [];
    for (let k = 0; k <= 10; k++) edge.push(point(k / 10, v, 0.02));
    kit.path(edge, 0.05, galvanised);
  }
  for (const u of [0.2, 0.35, 0.5, 0.65, 0.8]) {
    const line: Vec[] = [];
    for (let k = 0; k <= 8; k++) line.push(point(u, k / 8, 0.025));
    kit.path(line, u === 0.5 ? 0.09 : 0.04, u === 0.5 ? white : seam);
  }
}

function gutter(kit: Kit, shape: LightShape) {
  const { frame, frames, roofBack, length } = shape;
  const low = roofAt(shape, 0, 1) - 0.25;
  spans(length, (a0, a1) => {
    kit.beam(
      local(frame, a0, roofBack + 0.15, low),
      local(frame, a1, roofBack + 0.15, low),
      0.28,
      galvanised,
      0.22,
    );
  });
  frames.forEach((a, i) => {
    if (i % 2 === 1) return;
    kit.beam(
      local(frame, a + 0.35, roofBack + 0.3, low),
      local(frame, a + 0.35, roofBack + 0.3, -0.2),
      0.12,
      galvanised,
    );
  });
}

function backScreens(kit: Kit, shape: LightShape) {
  const { frame, frames, depth, top } = shape;
  const d = depth - 0.3;
  frames.forEach((a, i) => {
    const next = frames[i + 1];
    if (next === undefined) return;
    kit.face(
      [
        local(frame, a + 0.15, d, 0.6),
        local(frame, next - 0.15, d, 0.6),
        local(frame, next - 0.15, d, top - 0.3),
        local(frame, a + 0.15, d, top - 0.3),
      ],
      scrim,
    );
    kit.face(
      [
        local(frame, a + 0.15, d, top - 0.3),
        local(frame, next - 0.15, d, top - 0.3),
        local(frame, next - 0.15, d, 0.6),
        local(frame, a + 0.15, d, 0.6),
      ],
      scrim,
    );
    for (const h of [0.6, top * 0.5, top - 0.3])
      kit.beam(
        local(frame, a, d + 0.1, h),
        local(frame, next, d + 0.1, h),
        0.06,
        galvanised,
      );
  });
  const stairsAt =
    shape.length > 120
      ? [shape.length / 3, (2 * shape.length) / 3]
      : [shape.length / 2];
  for (const a of stairsAt) {
    const mid = top / 2;
    flight(
      kit,
      local(frame, a - 5, depth + 1.1, 0),
      local(frame, a + 5, depth + 1.1, mid),
      1.4,
      galvanised,
    );
    flight(
      kit,
      local(frame, a + 5, depth + 2.7, mid),
      local(frame, a - 5, depth + 2.7, top),
      1.4,
      galvanised,
    );
    for (const [da, dd] of [
      [5.8, 1.9],
      [-5.8, 1.9],
    ] as const) {
      kit.block(
        local(frame, a + da, depth + dd, da > 0 ? mid - 0.1 : top - 0.1),
        [0.9, 0.1, 1.7],
        axes(frame),
        galvanised,
      );
      kit.beam(
        local(frame, a + da, depth + dd + 1.5, -0.3),
        local(frame, a + da, depth + dd + 1.5, da > 0 ? mid : top),
        0.14,
        galvanised,
      );
    }
  }
}

function aFrame(kit: Kit, shape: LightShape, a: number) {
  const { frame, roofBack } = shape;
  const base = roofAt(shape, 0, 1);
  const apex = local(frame, a, roofBack - 1.8, base + 4.6);
  kit.beam(local(frame, a - 1.4, roofBack, base), apex, 0.2, white);
  kit.beam(local(frame, a + 1.4, roofBack, base), apex, 0.2, white);
  kit.beam(
    local(frame, a - 0.9, roofBack - 0.6, base + 1.6),
    local(frame, a + 0.9, roofBack - 0.6, base + 1.6),
    0.12,
    white,
  );
  kit.beam(
    apex,
    local(
      frame,
      a,
      shape.roofFront + (roofBack - shape.roofFront) * 0.35,
      roofAt(shape, 0, 0.35),
    ),
    0.05,
    galvanised,
  );
  kit.beam(apex, local(frame, a, roofBack + 3.2, -0.2), 0.05, galvanised);
}

function gable(kit: Kit, shape: LightShape, a: number) {
  const { frame, roofFront, roofBack } = shape;
  const mid = (roofFront + roofBack) / 2;
  const top: Vec[] = [];
  const bottom: Vec[] = [];
  for (let k = 0; k <= 8; k++) {
    const v = k / 8;
    const d = roofFront + (roofBack - roofFront) * v;
    const h = roofAt(shape, 0, v);
    bottom.push(local(frame, a, d, h + 0.05));
    top.push(local(frame, a, d, h + 0.25 + 1.6 * (1 - Math.abs(2 * v - 1))));
  }
  kit.truss(top, bottom, 0.14, 0.06, white);
  kit.beam(
    local(frame, a, mid, roofAt(shape, 0, 0.5) + 1.85),
    local(frame, a, mid, roofAt(shape, 0, 0.5) + 2.6),
    0.12,
    white,
  );
}

function stairs(kit: Kit, shape: LightShape) {
  const { frame, length } = shape;
  const h = shape.lift - 0.5;
  for (const [a0, a1] of [
    [-6.5, -0.1],
    [length + 6.5, length + 0.1],
  ] as const) {
    kit.beam(
      local(frame, a0, 0.9, 0),
      local(frame, a1, 0.9, h),
      1.3,
      galvanised,
      0.2,
    );
    kit.beam(
      local(frame, a0, 0.2, 1),
      local(frame, a1, 0.2, h + 1),
      0.072,
      lamp,
    );
    kit.beam(
      local(frame, a0, 1.6, 1),
      local(frame, a1, 1.6, h + 1),
      0.05,
      galvanised,
    );
    kit.beam(
      local(frame, a1, 0.9, -0.3),
      local(frame, a1, 0.9, h),
      0.15,
      galvanised,
    );
  }
}

export function lightStand(kit: Kit, shape: LightShape) {
  deck(kit, shape);
  scaffold(kit, shape);
  roof(kit, shape);
  stairs(kit, shape);
  gutter(kit, shape);
  backScreens(kit, shape);
}

export { seatPalette };
