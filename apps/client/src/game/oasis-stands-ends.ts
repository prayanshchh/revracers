import {
  type Coat,
  type Kit,
  local,
  pier,
  type Vec,
} from "./oasis-stands-kit.ts";
import { levels, type MainShape, strip } from "./oasis-stands-main.ts";
import {
  concrete,
  dark,
  galvanised,
  glass,
  ivoryPaint,
  lamp,
  sandstone,
  signBlue,
  slab,
  white,
} from "./oasis-stands-paint.ts";

export type Plane = (u: number, h: number, t: number) => Vec;

const {
  lowerFront,
  lowerLift,
  walkFront,
  walkLift,
  boxFloor,
  deckFront,
  deckTop,
  backLine,
} = levels;
const arcadeDepth = 4.2;
const arcadeTop = 7.2;
const coreDepth = 9;
const coreWidth = 8;
const deckReach = 6.4;

function quad(kit: Kit, corners: Vec[], coat: Coat, both = true) {
  kit.face(corners, coat);
  if (both) kit.face([...corners].reverse(), coat);
}

function pointedArch(
  centre: number,
  half: number,
  spring: number,
  steps = 6,
): [number, number][] {
  const r = half * 1.4;
  const end = Math.acos(-0.4 / 1.4);
  const left: [number, number][] = [];
  for (let k = 0; k <= steps; k++) {
    const t = Math.PI + ((end - Math.PI) * k) / steps;
    left.push([
      centre + half * 0.4 + r * Math.cos(t),
      spring + r * Math.sin(t),
    ]);
  }
  const right = left
    .slice(0, -1)
    .reverse()
    .map(([u, h]): [number, number] => [2 * centre - u, h]);
  return [...left, ...right];
}

function archWall(
  kit: Kit,
  plane: Plane,
  [u0, u1]: [number, number],
  [spring, top]: [number, number],
  coat: Coat,
  thick: number,
) {
  const curve = pointedArch((u0 + u1) / 2, (u1 - u0) / 2, spring);
  for (let k = 1; k < curve.length; k++) {
    const [ua = 0, ha = 0] = curve[k - 1] ?? [];
    const [ub = 0, hb = 0] = curve[k] ?? [];
    for (const t of [thick / 2, -thick / 2])
      quad(
        kit,
        [
          plane(ua, ha, t),
          plane(ub, hb, t),
          plane(ub, top, t),
          plane(ua, top, t),
        ],
        coat,
      );
    quad(
      kit,
      [
        plane(ua, ha, thick / 2),
        plane(ub, hb, thick / 2),
        plane(ub, hb, -thick / 2),
        plane(ua, ha, -thick / 2),
      ],
      coat,
    );
  }
}

export function flight(
  kit: Kit,
  bottom: Vec,
  top: Vec,
  width: number,
  coat: Coat = concrete,
) {
  const dx = top[0] - bottom[0];
  const dz = top[2] - bottom[2];
  const run = Math.hypot(dx, dz) || 1;
  const side: Vec = [(-dz / run) * width * 0.5, 0, (dx / run) * width * 0.5];
  const at = (t: number, s: number, lift: number): Vec => [
    bottom[0] + dx * t + side[0] * s,
    bottom[1] + (top[1] - bottom[1]) * t + lift,
    bottom[2] + dz * t + side[2] * s,
  ];
  kit.beam(at(0, 0, -0.25), at(1, 0, -0.25), width, coat, 0.35);
  const steps = Math.max(2, Math.round((top[1] - bottom[1]) / 0.18));
  for (let k = 0; k < steps; k++) {
    const t = (k + 0.5) / steps;
    kit.beam(at(t, -1, 0), at(t, 1, 0), 0.24, coat, 0.16);
  }
  for (const s of [-1, 1]) {
    const rail: Vec[] = [];
    for (let k = 0; k <= 4; k++) {
      const t = k / 4;
      kit.beam(at(t, s, 0), at(t, s, 1.0), 0.05, galvanised);
      rail.push(at(t, s, 1.0));
    }
    kit.path(rail, 0.065, lamp);
    if (top[1] - bottom[1] > 2) kit.glow(at(0.92, s, 1.035), 1.97, 0.48, 0.13);
  }
}

function railing(kit: Kit, points: Vec[]) {
  const top: Vec[] = [];
  const mid: Vec[] = [];
  for (const p of points) {
    kit.beam(p, [p[0], p[1] + 1.05, p[2]], 0.05, galvanised);
    top.push([p[0], p[1] + 1.05, p[2]]);
    mid.push([p[0], p[1] + 0.5, p[2]]);
  }
  kit.path(top, 0.06, galvanised);
  kit.path(mid, 0.03, galvanised);
}

function sign(kit: Kit, plane: Plane, u: number, h: number) {
  quad(
    kit,
    [
      plane(u - 1.6, h, 0.06),
      plane(u + 1.6, h, 0.06),
      plane(u + 1.6, h + 1.3, 0.06),
      plane(u - 1.6, h + 1.3, 0.06),
    ],
    signBlue,
    false,
  );
  for (const [a, b, c] of [
    [0.25, 0.4, 0.55],
    [0.62, 0.72, 0.8],
  ] as const)
    quad(
      kit,
      [
        plane(u - 1.3, h + a * 1.3, 0.08),
        plane(u + 1.3 * b, h + a * 1.3, 0.08),
        plane(u + 1.3 * b, h + c * 1.3, 0.08),
        plane(u - 1.3, h + c * 1.3, 0.08),
      ],
      white,
      false,
    );
}

function opening(
  kit: Kit,
  plane: Plane,
  c: number,
  half: number,
  floor: number,
) {
  const outline: [number, number][] = [
    [c - half, floor],
    ...pointedArch(c, half, floor + 2.2),
    [c + half, floor],
    [c - half, floor],
  ];
  for (let i = 1; i < outline.length; i++) {
    const [ua = 0, ha = 0] = outline[i - 1] ?? [];
    const [ub = 0, hb = 0] = outline[i] ?? [];
    const mid = plane(c, floor + 1.2, 0.03);
    quad(
      kit,
      [mid, plane(ua, ha, 0.03), plane(ub, hb, 0.03), mid],
      floor < 1 || floor === arcadeTop + 1.6 ? dark : glass,
    );
  }
}

function openings(kit: Kit, plane: Plane, u0: number, u1: number) {
  const count = Math.max(1, Math.round((u1 - u0) / 3.4));
  for (let k = 0; k < count; k++) {
    const c = u0 + ((k + 0.5) * (u1 - u0)) / count;
    const half = Math.min(1.1, ((u1 - u0) / count) * 0.32);
    for (const floor of [0.4, lowerLift + 3.4, boxFloor + 0.6])
      opening(kit, plane, c, half, floor);
  }
}

function core(kit: Kit, shape: MainShape, end: number, s: number) {
  const { frame } = shape;
  const a0 = end;
  const a1 = end + s * coreWidth;
  const d0 = backLine - coreDepth;
  const d1 = backLine + arcadeDepth;
  const top = deckTop + 2.6;
  kit.block(
    local(frame, (a0 + a1) / 2, (d0 + d1) / 2, top / 2 - 0.2),
    [coreWidth / 2, top / 2 + 0.2, (d1 - d0) / 2],
    [
      [frame.along[0], 0, frame.along[1]],
      [0, 1, 0],
      [frame.back[0], 0, frame.back[1]],
    ],
    sandstone,
  );
  kit.block(
    local(frame, (a0 + a1) / 2, (d0 + d1) / 2, top + 0.2),
    [coreWidth / 2 + 0.3, 0.2, (d1 - d0) / 2 + 0.3],
    [
      [frame.along[0], 0, frame.along[1]],
      [0, 1, 0],
      [frame.back[0], 0, frame.back[1]],
    ],
    ivoryPaint,
  );
  const side: Plane = (u, h, t) => local(frame, a1 + s * t, u, h);
  const back: Plane = (u, h, t) => local(frame, u, d1 + t, h);
  for (const [plane, u0, u1] of [
    [side, d0 + 1.2, d1 - 1.2],
    [back, Math.min(a0, a1) + 1.2, Math.max(a0, a1) - 1.2],
  ] as const) {
    openings(kit, plane, u0, u1);
    sign(kit, plane, (u0 + u1) / 2, lowerLift + 0.6);
  }
}

function endDeck(kit: Kit, shape: MainShape, end: number, s: number) {
  const { frame } = shape;
  const reach = end + s * deckReach;
  const d1 = backLine - coreDepth - 0.3;
  kit.block(
    local(frame, end + (s * deckReach) / 2, d1 / 2, lowerLift - 0.2),
    [deckReach / 2, 0.2, d1 / 2],
    [
      [frame.along[0], 0, frame.along[1]],
      [0, 1, 0],
      [frame.back[0], 0, frame.back[1]],
    ],
    concrete,
  );
  for (let d = 0.6; d < d1; d += (d1 - 1.2) / 3) {
    const a = reach - s * 0.5;
    pier(kit, frame, a, d, lowerLift - 0.43, 0.55, "cast");
    kit.beam(
      local(frame, a, d, lowerLift - 0.66),
      local(frame, end, d, lowerLift - 0.66),
      0.48,
      concrete,
      0.54,
    );
  }
  const edge: Vec[] = [];
  for (let d = 0.2; d <= d1; d += (d1 - 0.2) / 8)
    edge.push(local(frame, reach - s * 0.1, d, lowerLift));
  railing(kit, edge);
  const front: Vec[] = [];
  for (let k = 0; k <= 3; k++)
    front.push(
      local(frame, end + (s * k * (deckReach - 0.1)) / 3, 0.2, lowerLift),
    );
  railing(kit, front);
  flight(
    kit,
    local(frame, reach + s * 1.0, d1 - 0.5, 0),
    local(frame, reach + s * 1.0, d1 - 0.5 - 7, lowerLift),
    1.8,
  );
  flight(
    kit,
    local(frame, end + s * 1.3, lowerFront + 1.6, lowerLift),
    local(frame, end + s * 1.3, walkFront - 0.2, walkLift),
    2,
  );
}

function stepRail(kit: Kit, shape: MainShape, end: number, s: number) {
  const { frame } = shape;
  const lower: Vec[] = [];
  const upper: Vec[] = [];
  for (const row of shape.rows) {
    const p = local(frame, end + s * 0.15, row.d + 0.4, row.h);
    (row.d < walkFront ? lower : upper).push(p);
  }
  railing(kit, lower);
  railing(kit, upper);
  kit.beam(
    local(frame, end + s * 0.2, lowerFront, lowerLift - 1.4),
    local(frame, end + s * 0.2, walkFront, walkLift - 1.6),
    0.6,
    concrete,
    1.4,
  );
}

function hospitalityEnd(kit: Kit, shape: MainShape, end: number, s: number) {
  const { frame } = shape;
  const plane: Plane = (u, h, t) => local(frame, end + s * t, u, h);
  quad(
    kit,
    [
      plane(deckFront, boxFloor - 0.45, 0),
      plane(backLine - coreDepth, boxFloor - 0.45, 0),
      plane(backLine - coreDepth, deckTop, 0),
      plane(deckFront, deckTop, 0),
    ],
    sandstone,
  );
  quad(
    kit,
    [
      plane(deckFront + 0.6, boxFloor + 0.3, 0.04),
      plane(backLine - coreDepth - 0.6, boxFloor + 0.3, 0.04),
      plane(backLine - coreDepth - 0.6, boxTopOf(), 0.04),
      plane(deckFront + 0.6, boxTopOf(), 0.04),
    ],
    glass,
    false,
  );
}

const boxTopOf = () => deckTop - 1.4;

export function mainEnds(kit: Kit, shape: MainShape) {
  for (const [end, s] of [
    [0, -1],
    [shape.length, 1],
  ] as const) {
    core(kit, shape, end, s);
    endDeck(kit, shape, end, s);
    stepRail(kit, shape, end, s);
    hospitalityEnd(kit, shape, end, s);
  }
}

function upperFacade(kit: Kit, shape: MainShape) {
  const { frame, bays } = shape;
  const wall: Plane = (u, h, t) => local(frame, u, backLine + t + 0.092, h);
  const axes: Vec[] = [
    [frame.along[0], 0, frame.along[1]],
    [0, 1, 0],
    [frame.back[0], 0, frame.back[1]],
  ];
  bays.forEach((a, i) => {
    kit.block(
      local(frame, a, backLine + 0.35, (arcadeTop + deckTop) / 2),
      [0.5, (deckTop - arcadeTop) / 2, 0.35],
      axes,
      sandstone,
    );
    const next = bays[i + 1];
    if (next === undefined) return;
    for (const h of [walkLift + 0.4, deckTop - 1.2])
      kit.block(
        local(frame, (a + next) / 2, backLine + 0.25, h),
        [(next - a) / 2, 0.22, 0.25],
        axes,
        ivoryPaint,
      );
    for (const k of [0.27, 0.73]) {
      const c = a + (next - a) * k;
      opening(kit, wall, c, 1.15, walkLift + 0.9);
      opening(kit, wall, c, 1.15, arcadeTop + 1.6);
      for (const y of [walkLift + 0.9, arcadeTop + 1.6]) {
        kit.beam(
          wall(c - 1.24, y, 0.106),
          wall(c + 1.24, y, 0.106),
          0.16,
          ivoryPaint,
        );
        kit.beam(
          wall(c, y, 0.056),
          wall(c, y + 3.11, 0.056),
          0.065,
          ivoryPaint,
        );
        kit.beam(
          wall(c - 1.15, y + 1.81, 0.057),
          wall(c + 1.15, y + 1.81, 0.057),
          0.068,
          ivoryPaint,
        );
      }
    }
  });
}

export function arcade(kit: Kit, shape: MainShape) {
  upperFacade(kit, shape);
  const { frame, length } = shape;
  const outer = backLine + arcadeDepth;
  const plane: Plane = (u, h, t) => local(frame, u, outer + t, h);
  const count = Math.round(length / 3.75);
  const pitch = length / count;
  for (let k = 0; k <= count; k++) {
    const a = k * pitch;
    kit.block(
      local(frame, a, outer, arcadeTop / 2 - 0.2),
      [0.45, arcadeTop / 2 + 0.2, 0.4],
      [
        [frame.along[0], 0, frame.along[1]],
        [0, 1, 0],
        [frame.back[0], 0, frame.back[1]],
      ],
      sandstone,
    );
    if (k < count)
      archWall(
        kit,
        plane,
        [a + 0.45, a + pitch - 0.45],
        [3.4, arcadeTop],
        sandstone,
        0.6,
      );
  }
  const run = (d0: number, d1: number, h0: number, h1: number, coat: Coat) => {
    strip(kit, shape, [d0, d1], [h0, h1], coat);
  };
  run(backLine, outer + 0.5, arcadeTop, arcadeTop + 0.35, ivoryPaint);
  run(outer + 0.3, outer + 0.5, arcadeTop + 0.35, arcadeTop + 1.3, sandstone);
  run(backLine, outer + 0.4, -0.3, 0.12, slab);
  for (let k = 0; k < count; k++) {
    const a = (k + 0.5) * pitch;
    const door = k % 2 === 0 ? glass : dark;
    quad(
      kit,
      [
        local(frame, a - 1.1, backLine + 0.08, 0.1),
        local(frame, a + 1.1, backLine + 0.08, 0.1),
        local(frame, a + 1.1, backLine + 0.08, 2.9),
        local(frame, a - 1.1, backLine + 0.08, 2.9),
      ],
      door,
    );
  }
  quadSpans(kit, shape, (a0, a1) => [
    local(frame, a0, backLine + 0.05, 0),
    local(frame, a1, backLine + 0.05, 0),
    local(frame, a1, backLine + 0.05, lowerLift - 0.4),
    local(frame, a0, backLine + 0.05, lowerLift - 0.4),
  ]);
}

function quadSpans(
  kit: Kit,
  shape: MainShape,
  corners: (a0: number, a1: number) => Vec[],
) {
  const n = Math.ceil(shape.length / 30);
  for (let i = 0; i < n; i++)
    kit.face(
      corners((i * shape.length) / n, ((i + 1) * shape.length) / n),
      sandstone,
    );
}
