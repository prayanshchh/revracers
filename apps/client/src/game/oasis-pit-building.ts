import { chance } from "./crowd-chance.ts";
import { fabricSheet } from "./oasis-pit-fabric.ts";
import { courtyard } from "./oasis-pit-loggia.ts";
import { coreSigns, graphicFace } from "./oasis-pit-signs.ts";
import { podium } from "./oasis-pit-podium.ts";
import {
  type Block,
  type Core,
  kinds,
  type PitPlan,
  plan,
  type Point,
  type Span,
} from "./oasis-pit-plan.ts";
import { litFromWithin } from "./tower-light.ts";
import { Builder } from "./training-layout.ts";

const { storeys: level, facade } = plan;
const back = plan.depth;
const rim = back + 2.8;

export function moduleSpans(pit: PitPlan): Span[] {
  const spans: Span[] = [];
  for (let k = 0; k + 1 < pit.cores.length; k++) {
    const a = pit.cores[k];
    const b = pit.cores[k + 1];
    if (a && b && b.u0 - a.u1 > 1) spans.push({ u0: a.u1, u1: b.u0 });
  }
  return spans;
}

function tentBays(pit: PitPlan): Span[] {
  return moduleSpans(pit).flatMap(({ u0, u1 }) => {
    const count = Math.max(
      1,
      Math.round((u1 - u0) / ((plan.module - 8.5) / plan.bays)),
    );
    return Array.from({ length: count }, (_, k) => ({
      u0: u0 + ((u1 - u0) * k) / count,
      u1: u0 + ((u1 - u0) * (k + 1)) / count,
    }));
  });
}

function balcony(block: Block, { u0, u1 }: Span) {
  const edge = -facade.balcony;
  block.box(
    [u0, u1],
    [edge, facade.setback],
    [level.fascia, level.slab],
    "cream",
    kinds.stone,
  );
  block.box(
    [u0, u1],
    [edge - 0.04, edge + 0.12],
    [level.fascia - 0.12, level.slab + 0.04],
    "white",
  );
  for (const h of [0.24, 0.57, 0.82])
    block.box(
      [u0, u1],
      [edge + 0.04, edge + 0.08],
      [level.slab + h, level.slab + h + 0.037],
      "rail",
      kinds.metal,
    );
  block.box(
    [u0, u1],
    [edge + 0.02, edge + 0.12],
    [level.slab + 1.02, level.slab + 1.1],
    "rail",
    kinds.metal,
  );
  for (let u = u0 + 0.2; u < u1; u += facade.mullion)
    block.box(
      [u - 0.03, u + 0.03],
      [edge + 0.03, edge + 0.11],
      [level.slab, level.slab + 1.05],
      "rail",
      kinds.metal,
    );
}

const guestStep = 0.62;
const guestRows = [0.44, 1.12] as const;

export function balconyGuests(pit: PitPlan): number[] {
  const block = pit.block(new Builder(1));
  return moduleSpans(pit).flatMap(({ u0, u1 }) =>
    guestRows.flatMap((behind, row) => {
      const spots: number[] = [];
      for (let u = u0 + 0.5; u < u1 - 0.5; u += guestStep) {
        const crowdy = chance(Math.floor(u / 6), row, 81);
        if (chance(u, row, 82) > 0.25 + crowdy * (row ? 0.35 : 0.75)) continue;
        const drift = 0.2 * (chance(u, row, 83) - 0.5);
        spots.push(...block.at(u + drift, behind - facade.balcony, level.slab));
      }
      return spots;
    }),
  );
}

function glazing(block: Block, { u0, u1 }: Span, seed: number) {
  const w = facade.setback;
  const count = Math.max(1, Math.round((u1 - u0) / facade.mullion));
  const step = (u1 - u0) / count;
  const low = level.slab;
  const high = level.glazing;
  for (let k = 0; k < count; k++) {
    const a = u0 + k * step;
    const b = a + step;
    const lit = (seed * 7 + Math.floor(k / 3) * 3) % 7 < 3;
    block.quad(
      [
        [a, w + 0.05, low + 0.05],
        [b, w + 0.05, low + 0.05],
        [b, w + 0.05, high],
        [a, w + 0.05, high],
      ],
      lit ? "glassLit" : "glass",
      kinds.glass,
    );
    block.box(
      [a - 0.045, a + 0.045],
      [w - 0.06, w + 0.05],
      [low, high],
      "mullion",
      kinds.metal,
    );
    if (k % 6 === 2) {
      const meeting = (a + b) / 2;
      block.box(
        [meeting - 0.045, meeting + 0.045],
        [w - 0.09, w + 0.04],
        [low, low + 2.35],
        "mullion",
        kinds.metal,
      );
      block.box(
        [meeting - 0.3, meeting + 0.3],
        [w - 0.19, w - 0.08],
        [low + 1.0, low + 1.05],
        "mullion",
        kinds.metal,
      );
    }
  }
  for (const h of [low + 0.12, low + 2.35, high - 0.08])
    block.box(
      [u0, u1],
      [w - 0.07, w + 0.05],
      [h - 0.05, h + 0.05],
      "mullion",
      kinds.metal,
    );
  block.box(
    [u0, u1],
    [-facade.balcony - 0.3, w + 0.4],
    [high, level.eave],
    "cream",
    kinds.stone,
  );
  block.box(
    [u0, u1],
    [-facade.balcony - 0.34, -facade.balcony - 0.26],
    [high + 0.05, level.eave - 0.05],
    "white",
  );
  block.box(
    [u0, u1],
    [-facade.balcony - 0.27, w - 0.1],
    [high - 0.11, high],
    "soffit",
  );
}

function arch(t: number, spring: number, rise: number) {
  return spring + rise * Math.sin(Math.PI * t);
}

function clerestory(block: Block, { u0, u1 }: Span) {
  const w = facade.setback + 0.1;
  const steps = 10;
  for (let k = 0; k < steps; k++) {
    const t0 = k / steps;
    const t1 = (k + 1) / steps;
    const a = u0 + (u1 - u0) * t0;
    const b = u0 + (u1 - u0) * t1;
    block.quad(
      [
        [a, w, level.eave],
        [b, w, level.eave],
        [b, w, arch(t1, level.eave, level.apex - level.eave) - 0.25],
        [a, w, arch(t0, level.eave, level.apex - level.eave) - 0.25],
      ],
      "clerestoryGlass",
      kinds.glass,
    );
  }
  const middle = (u0 + u1) / 2;
  for (const t of [0.12, 0.27, 0.42, 0.58, 0.73, 0.88]) {
    const u = u0 + (u1 - u0) * t;
    block.beam(
      [middle, w - 0.05, level.eave],
      [u, w - 0.05, arch(t, level.eave, level.apex - level.eave) - 0.2],
      0.07,
      "mullion",
      kinds.metal,
    );
  }
}

function roofHem({ u0, u1 }: Span, t: number, rear = false): Point {
  const curve = Math.sin(Math.PI * t);
  const u = u0 + (u1 - u0) * t;
  return rear
    ? [u, rim - 0.6 * (1 - curve), level.rear + 1.5 * curve]
    : [
        u,
        -facade.overhang + 1.28 * (1 - curve),
        arch(t, level.eave, level.apex - level.eave),
      ];
}

function edgeTube(block: Block, span: Span) {
  const { u0, u1 } = span;
  const steps = 10;
  for (let k = 0; k < steps; k++) {
    const t0 = k / steps;
    const t1 = (k + 1) / steps;
    block.beam(roofHem(span, t0), roofHem(span, t1), 0.24, "white");
  }
  for (const t of [0.13, 0.31, 0.5, 0.69, 0.87]) {
    const [u, w, h] = roofHem(span, t);
    block.beam(
      [u, w, h - 0.1],
      [u + (u1 + u0 - 2 * u) * 0.17, facade.setback, h - 0.2],
      0.09,
      "white",
    );
  }
}

function rearRoofEdge(block: Block, span: Span) {
  let last = roofHem(span, 0, true);
  for (let k = 1; k <= 10; k++) {
    const point = roofHem(span, k / 10, true);
    block.beam(last, point, 0.15, "white");
    if (k % 3 === 0)
      block.beam(
        [point[0], point[1], point[2] - 0.09],
        [point[0], back - 1.0, level.rear - 0.28],
        0.09,
        "white",
      );
    last = point;
  }
}

function membraneBay(pit: PitPlan, mesh: Block["mesh"], span: Span) {
  const { u0, u1 } = span;
  const block = pit.block(mesh);
  const [, front] = roofHem(span, 0);
  const [, rear] = roofHem(span, 0, true);
  const peakU = (u0 + u1) / 2;
  const peakW = facade.peakDepth;
  const side = (t: number) => {
    return (
      level.eave +
      (level.rear - level.eave) * t +
      (level.valley - level.eave) * Math.sin(Math.PI * t) * 0.55
    );
  };
  const edge = (c: number): Point => {
    const k = Math.min(3, Math.floor(c));
    const t = c - k;
    if (k === 0) return roofHem(span, t);
    if (k === 1) return [u1, front + (rear - front) * t, side(t)];
    if (k === 2) return roofHem(span, 1 - t, true);
    return [u0, rear - (rear - front) * t, side(1 - t)];
  };
  const ring = 0.55;
  const point = (c: number, r: number): Point => {
    const [bu, bw, bh] = edge(c * 4);
    const du = bu - peakU;
    const dw = bw - peakW;
    const size = Math.hypot(du, dw) || 1;
    const tu = peakU + (du / size) * ring;
    const tw = peakW + (dw / size) * ring;
    const lift = r ** 2.45 - 0.12 * r * (1 - r);
    return block.at(
      bu + (tu - bu) * r,
      bw + (tw - bw) * r,
      bh + (level.peak - bh) * lift,
    );
  };
  fabricSheet(mesh, point);
}

function masts(block: Block, { u0, u1 }: Span) {
  const u = (u0 + u1) / 2;
  const w = facade.peakDepth;
  block.beam(
    [u, w, level.eave],
    [u, w, level.finial],
    0.32,
    "white",
    kinds.metal,
  );
  block.box(
    [u - 0.7, u + 0.7],
    [w - 0.7, w + 0.7],
    [level.peak - 0.15, level.peak + 0.25],
    "white",
  );
  block.beam(
    [u, w, level.peak + 0.2],
    [u, w, level.finial + 0.6],
    0.14,
    "white",
    kinds.metal,
  );
  block.box(
    [u - 0.18, u + 0.18],
    [w - 0.18, w + 0.18],
    [level.finial + 0.5, level.finial + 0.85],
    "white",
  );
  for (const [du, dw] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ] as const)
    block.beam(
      [u, w, level.finial - 1.2],
      [u + du * 2.6, w + dw * 2.6, level.peak + 0.4],
      0.04,
      "steel",
      kinds.metal,
    );
}

function roofDeck(block: Block, { u0, u1 }: Span) {
  block.box(
    [u0, u1],
    [facade.setback, back],
    [level.eave - 0.4, level.eave],
    "plant",
  );
  block.box(
    [u0, u1],
    [back - 0.6, back + 0.6],
    [level.rear - 1.3, level.rear - 0.4],
    "cream",
    kinds.stone,
  );
}

function plantRoom(block: Block, core: Core, index: number) {
  const u = (core.u0 + core.u1) / 2;
  const roof = level.core;
  const w = back - 15.2;
  for (const dx of [-1.55, 1.55]) {
    const x = u + dx;
    block.box(
      [x - 1.25, x + 1.25],
      [w - 0.84, w + 0.84],
      [roof - 0.15, roof + 1.2],
      "soffit",
      kinds.metal,
    );
    for (let k = 0; k < 6; k++) {
      const y = roof + 0.23 + 0.146 * k;
      block.box(
        [x - 1.09, x + 1.09],
        [w - 0.87, w - 0.838],
        [y, y + 0.057],
        "plant",
        kinds.metal,
      );
    }
    for (const off of [-0.54, 0.54]) {
      block.drum(
        [x + off, w],
        [roof + 1.18, roof + 1.32],
        [0.49, 0.46],
        "rail",
        kinds.metal,
      );
      block.drum(
        [x + off, w],
        [roof + 1.32, roof + 1.33],
        [0.45, 0.001],
        "doorDark",
        kinds.metal,
      );
      for (let k = -2; k <= 2; k++)
        block.beam(
          [x + off - 0.4, w + k * 0.135, roof + 1.34],
          [x + off + 0.4, w + k * 0.135, roof + 1.34],
          0.022,
          "steel",
          kinds.metal,
        );
    }
    block.beam(
      [x, w + 0.8, roof + 0.36],
      [x, w + 4.5, roof + 0.36],
      0.13,
      "steel",
      kinds.metal,
    );
  }
  const x = u + (index % 2 === 0 ? 2.95 : -2.95);
  const top = level.tower;
  block.beam(
    [x, back - 3, top - 0.26],
    [x, back - 3, top + 2.47],
    0.055,
    "rail",
    kinds.metal,
  );
  for (const y of [top + 1.62, top + 1.94])
    block.beam(
      [x - 0.59, back - 3, y],
      [x + 0.59, back - 3, y],
      0.029,
      "steel",
      kinds.metal,
    );
  block.drum([x, back - 3], [top + 2.44, top + 2.62], [0.092, 0.07], "capRed");
}

function windTower(block: Block, core: Core) {
  const middle = (core.u0 + core.u1) / 2;
  const half = 4;
  const w0 = back - 11;
  const w1 = w0 + 2 * half;
  const base = level.core;
  const top = level.tower;
  const post = 0.42;
  const first = block.mesh.count;
  const corners: [number, number][] = [
    [middle - half, w0],
    [middle + half, w0],
    [middle + half, w1],
    [middle - half, w1],
  ];
  for (const [u, w] of corners)
    block.box(
      [u - post / 2, u + post / 2],
      [w - post / 2, w + post / 2],
      [base, top],
      "lattice",
      kinds.tower,
    );
  for (const h of [base + 0.3, base + 3.4, top - 5.6, top - 0.2]) {
    block.box(
      [middle - half, middle + half],
      [w0 - 0.15, w0 + 0.15],
      [h - 0.15, h + 0.15],
      "lattice",
      kinds.tower,
    );
    block.box(
      [middle - half, middle + half],
      [w1 - 0.15, w1 + 0.15],
      [h - 0.15, h + 0.15],
      "lattice",
      kinds.tower,
    );
    block.box(
      [middle - half - 0.15, middle - half + 0.15],
      [w0, w1],
      [h - 0.15, h + 0.15],
      "lattice",
      kinds.tower,
    );
    block.box(
      [middle + half - 0.15, middle + half + 0.15],
      [w0, w1],
      [h - 0.15, h + 0.15],
      "lattice",
      kinds.tower,
    );
  }
  const spring = top - 5.6;
  const apex = top - 1.6;
  const faces: [Point, Point][] = [
    [
      [middle - half, w0, 0],
      [middle + half, w0, 0],
    ],
    [
      [middle - half, w1, 0],
      [middle + half, w1, 0],
    ],
    [
      [middle - half, w0, 0],
      [middle - half, w1, 0],
    ],
    [
      [middle + half, w0, 0],
      [middle + half, w1, 0],
    ],
  ];
  for (const [a, b] of faces) {
    const lerp = (t: number): [number, number] => [
      a[0] + (b[0] - a[0]) * t,
      a[1] + (b[1] - a[1]) * t,
    ];
    for (const [t0, t1] of [
      [0, 0.5],
      [0.5, 1],
    ] as const) {
      const [pu, pw] = lerp(t0);
      const [qu, qw] = lerp(t1);
      const [mu, mw] = lerp((t0 + t1) / 2);
      block.beam([pu, pw, spring], [mu, mw, apex], 0.2, "lattice", kinds.tower);
      block.beam([qu, qw, spring], [mu, mw, apex], 0.2, "lattice", kinds.tower);
      block.beam(
        [pu, pw, base + 3.4],
        [mu, mw, spring - 0.4],
        0.09,
        "lattice",
        kinds.tower,
      );
      block.beam(
        [qu, qw, base + 3.4],
        [mu, mw, spring - 0.4],
        0.09,
        "lattice",
        kinds.tower,
      );
    }
    const [cu, cw] = lerp(0.5);
    block.box(
      [cu - 0.15, cu + 0.15],
      [cw - 0.15, cw + 0.15],
      [base, top],
      "lattice",
      kinds.tower,
    );
  }
  for (let k = 0; k < 4; k++) {
    const [au, aw] = corners[k] ?? [0, 0];
    const [bu, bw] = corners[(k + 1) % 4] ?? [0, 0];
    block.quad(
      [
        [au, aw, top],
        [bu, bw, top],
        [middle, (w0 + w1) / 2, top + 3.4],
        [middle, (w0 + w1) / 2, top + 3.4],
      ],
      "lattice",
      kinds.tower,
    );
  }
  block.beam(
    [middle, (w0 + w1) / 2, top + 3.2],
    [middle, (w0 + w1) / 2, top + 6.2],
    0.12,
    "lattice",
    kinds.tower,
  );
  const [x, foot, z] = block.at(middle, (w0 + w1) / 2, base);
  litFromWithin(block.mesh, first, {
    axis: [x, z],
    foot,
    top: foot + top - base,
    slot: [2, 1],
  });
  block.box(
    [middle - 2.2, middle + 2.2],
    [w0 + 1.8, w1 - 1.8],
    [base, base + 4.5],
    "white",
  );
}

function accessStairs(block: Block, u: number) {
  const w = back + 0.82;
  const steps = 17;
  const rise = level.slab / (2 * steps);
  const going = 0.31;
  const far = u + steps * going;
  for (let k = 0; k < steps; k++) {
    const a = u + k * going;
    const b = far - k * going;
    const step = (k + 1) * rise;
    block.box(
      [a, a + going],
      [w, w + 1.45],
      [step - 0.18, step],
      "sandstoneShade",
      kinds.stone,
    );
    block.box(
      [b - going, b],
      [w + 1.54, w + 2.99],
      [level.slab / 2 + step - 0.18, level.slab / 2 + step],
      "sandstoneShade",
      kinds.stone,
    );
  }
  block.box(
    [far, far + 1.45],
    [w, w + 2.99],
    [level.slab / 2 - 0.22, level.slab / 2],
    "cream",
    kinds.stone,
  );
  block.box(
    [u - 1.25, u],
    [w + 0.15, w + 2.99],
    [level.slab - 0.25, level.slab],
    "cream",
    kinds.stone,
  );
  for (const [line, a, b] of [
    [w + 0.04, 0.18, level.slab / 2],
    [w + 2.94, level.slab, level.slab / 2 + 0.18],
  ] as const) {
    block.beam(
      [u, line, a - 0.1],
      [far, line, b - 0.1],
      0.12,
      "steel",
      kinds.metal,
    );
    block.beam(
      [u, line, a + 0.98],
      [far, line, b + 0.98],
      0.055,
      "rail",
      kinds.metal,
    );
    for (let i = 0; i <= 5; i++) {
      const t = i / 5;
      const h = a + (b - a) * t;
      block.beam(
        [u + (far - u) * t, line, h],
        [u + (far - u) * t, line, h + 0.98],
        0.04,
        "rail",
        kinds.metal,
      );
    }
  }
  block.beam(
    [far + 1.44, w, level.slab / 2 + 0.98],
    [far + 1.44, w + 2.99, level.slab / 2 + 0.98],
    0.06,
    "rail",
    kinds.metal,
  );
  for (const rail of [w + 0.04, w + 2.94]) {
    const landing = level.slab / 2;
    block.beam(
      [far + 1.39, rail, landing],
      [far + 1.39, rail, landing + 0.98],
      0.055,
      "rail",
      kinds.metal,
    );
    block.beam(
      [far, rail, landing + 0.98],
      [far + 1.44, rail, landing + 0.98],
      0.055,
      "rail",
      kinds.metal,
    );
  }
}

function coreBody(block: Block, core: Core, ground: number, index: number) {
  const { u0, u1 } = core;
  const top = core.end ? level.core + 1.8 : level.core;
  block.box(
    [u0, u1],
    [-0.45, back + 0.8],
    [ground, top],
    "sandstone",
    kinds.stone,
  );
  block.box(
    [u0 - 0.15, u1 + 0.15],
    [-0.6, back + 1],
    [top - 0.5, top],
    "cream",
    kinds.stone,
  );
  const middle = (u0 + u1) / 2;
  const half = (u1 - u0) / 2 - 1.2;
  const panelTop = top - 2.2;
  const spring = panelTop - 2.4;
  block.box(
    [middle - half, middle + half],
    [-0.5, -0.46],
    [Math.max(ground, level.cap) + 1.4, spring],
    "sandstoneShade",
    kinds.stone,
  );
  for (let k = 0; k < 8; k++) {
    const t0 = k / 8;
    const t1 = (k + 1) / 8;
    const h0 = spring + 2.4 * Math.sin((Math.PI * t0) / 1);
    const h1 = spring + 2.4 * Math.sin((Math.PI * t1) / 1);
    const a = middle - half + 2 * half * t0;
    const b = middle - half + 2 * half * t1;
    block.quad(
      [
        [b, -0.47, spring],
        [a, -0.47, spring],
        [a, -0.47, h0],
        [b, -0.47, h1],
      ],
      "sandstoneShade",
      kinds.stone,
    );
  }
  block.box(
    [middle - 0.5, middle + 0.5],
    [-0.55, -0.45],
    [level.slab, level.glazing],
    "glass",
    kinds.glass,
  );
  for (const du of [-1.6, 1.6])
    block.box(
      [middle + du - 0.35, middle + du + 0.35],
      [-0.56, -0.45],
      [top - 1.4, top - 0.9],
      "plaque",
    );
  block.box(
    [u0 - 0.2, u1 + 0.2],
    [back + 0.8, back + 3.2],
    [0, top - 1],
    "sandstone",
    kinds.stone,
  );
  block.box(
    [u0 + 0.6, u1 - 0.6],
    [back + 3.2, back + 3.3],
    [1.2, top - 2],
    "coreRed",
  );
  for (const h of [3.4, level.slab + 1.2]) {
    const sign = middle + 1.8;
    block.box(
      [sign - 0.9, sign + 0.9],
      [back + 3.3, back + 3.36],
      [h, h + 1.8],
      "plaque",
    );
    block.box(
      [sign - 0.55, sign - 0.35],
      [back + 3.36, back + 3.4],
      [h + 0.35, h + 1.45],
      "signWhite",
    );
    block.box(
      [sign + 0.35, sign + 0.55],
      [back + 3.36, back + 3.4],
      [h + 0.35, h + 1.45],
      "signWhite",
    );
    block.box(
      [sign - 0.35, sign + 0.35],
      [back + 3.36, back + 3.4],
      [h + 0.8, h + 1.0],
      "signWhite",
    );
  }
  if (index % 2 === 0) accessStairs(block, u1 + 0.15);
  for (let k = 0; k < 3; k++)
    block.box(
      [
        u0 + 1 + k * ((u1 - u0 - 2) / 3),
        u0 + 0.6 + (k + 1) * ((u1 - u0 - 2) / 3),
      ],
      [6 + (k % 2) * 4, 9 + (k % 2) * 4],
      [top, top + 1.6 + (index % 2) * 0.6],
      "plant",
      kinds.metal,
    );
}

function results(b: Block, signs: Block, x: number, z: number) {
  for (const dx of [-1.314, 1.314])
    b.box(
      [x + dx - 0.067, x + dx + 0.067],
      [z - 0.98, z + 0.98],
      [1.15, 18],
      "steel",
      kinds.metal,
    );
  for (let i = 0; i < 6; i++) {
    const h = 1.41 + i * 2.7;
    for (const [offset, dir] of [
      [-0.928, -1],
      [0.928, 1],
    ] as const) {
      const w = z + offset;
      b.box(
        [x - 1.185, x + 1.185],
        [w - 0.034, w + 0.034],
        [h, h + 2.61],
        "screen",
      );
      for (let j = 0; j < 3; j++) {
        const a = h + 0.1 + j * 0.82;
        const from = x - 1.133 * dir,
          to = x + 1.133 * dir;
        graphicFace(
          signs.mesh,
          [
            b.at(from, w + 0.05 * dir, a),
            b.at(to, w + 0.05 * dir, a),
            b.at(to, w + 0.05 * dir, a + 0.743),
            b.at(from, w + 0.05 * dir, a + 0.743),
          ],
          j === 2 ? "event" : "timing",
        );
      }
    }
    b.box(
      [x - 1.39, x + 1.39],
      [z - 0.984, z + 0.984],
      [h - 0.09, h],
      "steel",
      kinds.metal,
    );
    for (let k = 0; k < 4; k++) {
      const h0 = h + 0.23 + k * 0.606;
      b.box(
        [x - 1.329, x - 1.288],
        [z - 0.724, z + 0.71],
        [h0, h0 + 0.334],
        "pylonScreen",
      );
      b.box(
        [x - 1.345, x - 1.323],
        [z - 0.691, z - 0.42],
        [h0 + 0.017, h0 + 0.28],
        k === 0 ? "exitGreen" : "boxLine",
      );
      b.box(
        [x - 1.342, x - 1.327],
        [z - 0.23, z + 0.35 + 0.22 * Math.sin(i + k)],
        [h0 + 0.11, h0 + 0.185],
        "lamp",
      );
    }
  }
}

function pylon(block: Block, core: Core, signs: Block) {
  const u = core.u1 + plan.ends.north.beyond + 8;
  const w = 2.5;
  results(block, signs, u, w);
  block.box(
    [u - 1.3, u + 1.3],
    [w - 0.9, w + 0.9],
    [0, 18],
    "pylon",
    kinds.metal,
  );
  block.box(
    [u - 1.5, u + 1.5],
    [w - 1.1, w + 1.1],
    [0, 1.2],
    "sandstone",
    kinds.stone,
  );
  block.box(
    [u - 3.2, u + 3.2],
    [w - 1.2, w + 1.2],
    [18, 24.5],
    "pylon",
    kinds.metal,
  );
  for (const face of [-1.25, 1.21])
    block.box(
      [u - 2.9, u + 2.9],
      [w + face, w + face + 0.04],
      [18.4, 24.1],
      "pylonScreen",
      kinds.glass,
    );
  block.box(
    [u - 3.3, u + 3.3],
    [w - 1.3, w + 1.3],
    [24.5, 24.8],
    "steel",
    kinds.metal,
  );
  block.box(
    [u - 0.15, u + 0.15],
    [w - 0.15, w + 0.15],
    [24.8, 27],
    "steel",
    kinds.metal,
  );
  block.box([u - 0.2, u + 0.2], [w - 0.2, w + 0.2], [27, 27.35], "capRed");
  for (let h = 2; h < 17; h += 3)
    block.box(
      [u - 1.32, u + 1.32],
      [w - 0.95, w + 0.95],
      [h, h + 0.08],
      "steel",
      kinds.metal,
    );
}

function endBlock(block: Block, core: Core, north: boolean) {
  const { u0, u1 } = core;
  const height = north ? plan.ends.north.height : plan.ends.south.height;
  const beyond = north ? plan.ends.north.beyond : plan.ends.south.beyond;
  const outer: [number, number] = north ? [u0, u1 + beyond] : [u0 - beyond, u1];
  block.box(outer, [-0.5, back + 3], [0, height - 3], "sandstone", kinds.stone);
  const inner: [number, number] = north
    ? [u0 + 1.5, u1 + beyond - 2]
    : [u0 - beyond + 2, u1 - 1.5];
  block.box(
    inner,
    [2, back - 2],
    [height - 3, height],
    "sandstone",
    kinds.stone,
  );
  block.box(
    [outer[0] - 0.15, outer[1] + 0.15],
    [-0.65, back + 3.15],
    [height - 3.4, height - 3],
    "cream",
    kinds.stone,
  );
  const face = north ? outer[1] : outer[0];
  const out = north ? 1 : -1;
  for (let k = 0; k < 3; k++) {
    const w = 6 + k * 9;
    block.box(
      [face - 0.06 * out - 0.05, face + 0.06 * out + 0.05],
      [w, w + 4.5],
      [0, 3.6],
      "doorDark",
    );
    block.box(
      [face - 0.1 * out - 0.05, face + 0.1 * out + 0.05],
      [w - 0.4, w + 4.9],
      [3.6, 4.1],
      "cream",
      kinds.stone,
    );
    block.box(
      [face - 0.06 * out - 0.05, face + 0.06 * out + 0.05],
      [w + 0.6, w + 3.9],
      [6.4, 9.6],
      "glass",
      kinds.glass,
    );
  }
  block.box(
    [face - 0.08, face + 0.08],
    [1, back],
    [height - 5, height - 4.6],
    "capRed",
  );
}

function groundSpans(core: Core, pit: PitPlan): Span[] {
  const cuts = pit.bays
    .filter((bay) => bay.u1 > core.u0 && bay.u0 < core.u1)
    .sort((a, b) => a.u0 - b.u0);
  const spans: Span[] = [];
  let from = core.u0;
  for (const bay of cuts) {
    if (bay.u0 - 0.5 > from) spans.push({ u0: from, u1: bay.u0 - 0.5 });
    from = Math.max(from, bay.u1 + 0.5);
  }
  if (core.u1 > from) spans.push({ u0: from, u1: core.u1 });
  return spans;
}

function profiledLintel(block: Block, a: number, b: number, top: number) {
  const front = back + 0.42;
  const inner = back - 0.45;
  const spring = top - 1.44;
  const shape = (t: number) =>
    spring +
    Math.sin(Math.PI * t) ** 0.52 * 0.95 +
    Math.sin(3 * Math.PI * t) ** 2 * 0.13;
  for (let k = 0; k < 10; k++) {
    const u = a + ((b - a) * k) / 10;
    const v = a + ((b - a) * (k + 1)) / 10;
    const hu = shape(k / 10);
    const hv = shape((k + 1) / 10);
    block.quad(
      [
        [u, front, hu],
        [v, front, hv],
        [v, front, top],
        [u, front, top],
      ],
      "sandstone",
      kinds.stone,
    );
    block.quad(
      [
        [u, inner, hu],
        [v, inner, hv],
        [v, front, hv],
        [u, front, hu],
      ],
      "sandstoneShade",
      kinds.stone,
    );
  }
}

function arcadeLight(block: Block, u: number, w: number, h: number) {
  block.box([u - 0.28, u + 0.28], [w - 0.18, w + 0.18], [h - 0.11, h], "steel");
  block.box(
    [u - 0.22, u + 0.22],
    [w - 0.13, w + 0.13],
    [h - 0.13, h - 0.11],
    "lamp",
  );
}

function rearFacade(block: Block, { u0, u1 }: Span) {
  const wall = back - facade.arcade;
  block.box(
    [u0, u1],
    [wall - 0.3, wall],
    [0, level.rear],
    "sandstoneShade",
    kinds.stone,
  );
  const count = Math.max(1, Math.round((u1 - u0) / facade.rearPier));
  const step = (u1 - u0) / count;
  for (let k = 0; k <= count; k++) {
    const u = u0 + k * step;
    block.box(
      [u - 0.55, u + 0.55],
      [back - 0.55, back + 0.55],
      [0, level.rear],
      "sandstone",
      kinds.stone,
    );
  }
  for (const [h0, h1] of [
    [0, level.slab],
    [level.slab, level.rear],
  ] as const) {
    block.box(
      [u0, u1],
      [wall, back + 0.6],
      [h1 - 0.45, h1],
      "cream",
      kinds.stone,
    );
    for (let k = 0; k < count; k++) {
      const a = u0 + k * step + 0.55;
      const b = u0 + (k + 1) * step - 0.55;
      const middle = (a + b) / 2;
      if (!h0) courtyard(block, middle, step, back + 0.34, wall, k);
      profiledLintel(block, a, b, h1 - 0.45);
      arcadeLight(block, middle, back - 1.45, h1 - 0.45);
      const window: [number, number] = [middle - 1.1, middle + 1.1];
      const glassTop = h1 - 1.6;
      const glassLow = h0 === 0 ? 0.05 : h0 + 0.9;
      block.box(
        window,
        [wall, wall + 0.06],
        [glassLow, glassTop],
        (k + h0) % 3 === 0 ? "glassLit" : "glass",
        kinds.glass,
      );
      block.box(
        [window[0] - 0.12, window[1] + 0.12],
        [wall, wall + 0.1],
        [glassTop, glassTop + 0.18],
        "cream",
        kinds.stone,
      );
      if (h0 > 0) {
        for (const lift of [0.24, 0.43, 0.62, 0.81, 1.06]) {
          const h = h0 + lift;
          block.box(
            [a, b],
            [back + 0.32, back + 0.38],
            [h - 0.03, h + 0.03],
            "rail",
            kinds.metal,
          );
        }
        for (let u = a + 0.9; u < b; u += 1.8)
          block.box(
            [u - 0.03, u + 0.03],
            [back + 0.3, back + 0.4],
            [h0, h0 + 1.1],
            "rail",
            kinds.metal,
          );
      }
    }
  }
  block.box(
    [u0, u1],
    [back - 0.6, back + 0.7],
    [level.rear - 0.1, level.rear + 0.5],
    "cream",
    kinds.stone,
  );
}

export function buildingParts(
  pit: PitPlan,
  mesh: Block["mesh"],
  fabric: Block["mesh"],
  signage: Block["mesh"],
) {
  const block = pit.block(mesh);
  const signs = pit.block(signage);
  podium(pit, block, signs);
  const spans = moduleSpans(pit);
  spans.forEach((span, k) => {
    balcony(block, span);
    glazing(block, span, k);
    rearFacade(block, span);
    block.box(
      [span.u0, span.u1],
      [facade.setback, back - facade.arcade],
      [level.slab - 0.3, level.slab],
      "plant",
    );
  });
  for (const bay of tentBays(pit)) {
    clerestory(block, bay);
    edgeTube(block, bay);
    rearRoofEdge(block, bay);
    membraneBay(pit, fabric, bay);
    masts(block, bay);
    roofDeck(block, bay);
  }
  pit.cores.forEach((core, index) => {
    const first = index === 0;
    const last = index === pit.cores.length - 1;
    if (first || last) {
      endBlock(block, core, last);
      if (last) {
        coreSigns(block, signs, core, index);
        pylon(block, core, signs);
      }
      return;
    }
    for (const span of groundSpans(core, pit))
      block.box(
        [span.u0, span.u1],
        [-0.45, back + 0.8],
        [0, level.fascia],
        "sandstone",
        kinds.stone,
      );
    coreBody(block, core, level.fascia, index);
    coreSigns(block, signs, core, index);
    windTower(block, core);
    plantRoom(block, core, index);
  });
}
