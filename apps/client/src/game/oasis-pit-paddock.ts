import { lampGains, type LampSpot } from "./desert-lamps.ts";
import {
  type Block,
  kinds,
  type PitPlan,
  plan,
  type Point,
} from "./oasis-pit-plan.ts";
import { sheet } from "./oasis-structure.ts";
import type { Paint } from "./street-pit.ts";
import { Builder } from "./training-layout.ts";

const pad = plan.paddock;
const back = plan.depth;

function hashed(value: number): number {
  const x = Math.sin(value * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

function frond(
  leaves: Block,
  base: Point,
  angle: number,
  droop: number,
  size: number,
  paint: "frond" | "frondDry",
) {
  const strips = 5;
  const du = Math.cos(angle);
  const dw = Math.sin(angle);
  const first = leaves.mesh.count;
  for (let k = 0; k <= strips; k++) {
    const t = k / strips;
    const reach = size * t;
    const bend = 0.51 - 2 * droop * t;
    const length = Math.hypot(bend, 1);
    const nx = (-du * bend) / length;
    const nz = (-dw * bend) / length;
    const normal = [
      leaves.along[0] * nx + leaves.inward[0] * nz,
      1 / length,
      leaves.along[1] * nx + leaves.inward[1] * nz,
    ];
    for (const v of [0, 0.5, 1]) {
      const across = (v - 0.5) * size * 0.32;
      const h =
        base[2] + size * (0.51 * t - droop * t * t) - Math.abs(across) * 0.27;
      leaves.mesh.vertex(
        leaves.at(
          base[0] + du * reach - dw * across,
          base[1] + dw * reach + du * across,
          h,
        ),
        normal,
        [
          [t, v],
          [paint === "frondDry" ? 1 : 0, (Math.sin(angle * 12.1) + 1) * 0.5],
        ],
      );
    }
  }
  leaves.mesh.grid(strips + 1, 3, first, true);
}

function palm(block: Block, leaves: Block, u: number, w: number, seed: number) {
  const height = 6.5 + hashed(seed) * 2.2;
  block.drum([u, w], [0, height], [0.32, 0.24], "trunk");
  for (let h = 0.5; h < height - 0.3; h += 0.32)
    block.drum([u, w], [h, h + 0.16], [0.3, 0.27], "trunk");
  block.drum([u, w], [height - 0.4, height + 0.5], [0.42, 0.2], "trunk");
  const top: Point = [u, w, height + 0.2];
  for (let k = 0; k < 25; k++) {
    const tier = k % 3;
    const angle = (k / 25) * Math.PI * 2 + hashed(seed + k) * 0.25;
    const dry = tier === 2 && hashed(seed + k * 3) < 0.5;
    frond(
      leaves,
      top,
      angle,
      dry ? 1.3 : 0.35 + tier * 0.35 + hashed(seed + k * 7) * 0.3,
      dry ? 2.2 : 3.0 + hashed(seed + k * 5) * 1.1,
      dry ? "frondDry" : "frond",
    );
  }
  block.box(
    [u - 1.1, u + 1.1],
    [w - 1.1, w + 1.1],
    [0, 0.45],
    "sandstone",
    kinds.stone,
  );
  block.box([u - 0.95, u + 0.95], [w - 0.95, w + 0.95], [0.45, 0.5], "hedge");
  for (const side of [-1, 1])
    block.box(
      [u + side * 0.55 - 0.12, u + side * 0.55 + 0.12],
      [w - 0.7, w - 0.5],
      [0.5, 0.62],
      "lamp",
      kinds.metal,
    );
}

function lampPost(block: Block, u: number, w: number) {
  const top = pad.lampHeight;
  block.box([u - 0.35, u + 0.35], [w - 0.35, w + 0.35], [0, 0.4], "steel");
  block.drum([u, w], [0.4, top], [0.09, 0.06], "steel", kinds.metal);
  for (const side of [-1, 1]) {
    block.beam(
      [u, w, top - 0.3],
      [u + side * 0.9, w, top + 0.05],
      0.05,
      "steel",
      kinds.metal,
    );
    block.box(
      [u + side * 0.9 - 0.28, u + side * 0.9 + 0.28],
      [w - 0.18, w + 0.18],
      [top - 0.1, top + 0.12],
      "steel",
      kinds.metal,
    );
    block.box(
      [u + side * 0.9 - 0.24, u + side * 0.9 + 0.24],
      [w - 0.14, w + 0.14],
      [top - 0.14, top - 0.1],
      "lamp",
    );
  }
}

function lampRows(block: Block): number[] {
  const [, palmB] = block.local(pad.palms[1] as number, 40);
  return [back + 4.5, palmB + 2.6];
}

function lamps(block: Block, [first, last]: [number, number]) {
  for (const w of lampRows(block))
    for (let u = first + 6; u < last - 4; u += pad.lampEvery)
      lampPost(block, u, w);
}

function reach(pit: PitPlan): [number, number] {
  return [
    (pit.cores[0]?.u0 ?? 0) - 14,
    (pit.cores[pit.cores.length - 1]?.u1 ?? pit.length) + 14,
  ];
}

export function paddockLamps(pit: PitPlan): LampSpot[] {
  const block = pit.block(new Builder(1));
  const [first, last] = reach(pit);
  const out: LampSpot[] = [];
  for (const w of lampRows(block))
    for (let u = first + 6; u < last - 4; u += pad.lampEvery)
      out.push({
        head: block.at(u, w, pad.lampHeight - 0.2),
        aim: block.at(u, w + 2, 0),
        gain: lampGains.lot,
        reach: pad.lampReach,
      });
  return out;
}

function hedge(block: Block, [u0, u1]: [number, number], w: number) {
  const rows = Math.ceil((u1 - u0) / 0.64);
  const facets = 8;
  for (let r = 0; r < rows; r++) {
    const point = (j: number, k: number): Point => {
      const u = u0 + ((u1 - u0) * j) / rows;
      const taper = Math.min(1, j * 0.6, (rows - j) * 0.6) * 0.95 + 0.05;
      const rough = 0.92 + hashed(u * 6.7 + w * 2.1 + k * 3.2) * 0.19;
      const angle = (Math.PI * k) / facets;
      return [
        u,
        w + Math.cos(angle) * 0.69 * taper * rough,
        0.18 + Math.sin(angle) ** 0.68 * 0.91 * taper * rough,
      ];
    };
    for (let k = 0; k < facets; k++)
      block.quad(
        [point(r, k), point(r + 1, k), point(r + 1, k + 1), point(r, k + 1)],
        "hedge",
        kinds.leaves,
      );
  }
}

function tentPeak(
  block: Block,
  u: number,
  w: number,
  base: number,
  half: number,
  rise: number,
) {
  const corners: [number, number][] = [
    [u - half, w - half],
    [u + half, w - half],
    [u + half, w + half],
    [u - half, w + half],
  ];
  const point = (s: number, t: number): Point => {
    const edge = Math.min(3, Math.floor(4 * s));
    const f = 4 * s - edge;
    const [au, aw] = corners[edge] ?? [u, w];
    const [bu, bw] = corners[(edge + 1) % 4] ?? [u, w];
    const sag = Math.sin(Math.PI * f);
    const inset = 1 - Math.min(0.96, t) - 0.09 * sag * (1 - t);
    return block.at(
      u + (au + (bu - au) * f - u) * inset,
      w + (aw + (bw - aw) * f - w) * inset,
      base + 0.37 * sag * (1 - t) + rise * t ** 2.25,
    );
  };
  const outer: Paint = { colour: [0.85, 0.84, 0.8], glow: 0.15 };
  const inner: Paint = { colour: [0.73, 0.68, 0.55], glow: 0.24 };
  sheet(block.mesh, point, 16, 4, outer, inner);
  block.beam(
    [u, w, base + rise - 0.4],
    [u, w, base + rise + 1.6],
    0.1,
    "white",
    kinds.metal,
  );
}

function teamBuilding(
  block: Block,
  u: number,
  w: number,
  along: number,
  across: number,
  index: number,
) {
  const u0 = u - along / 2;
  const u1 = u + along / 2;
  const w0 = w - across / 2;
  const w1 = w + across / 2;
  const floor = pad.storey;
  const top = pad.storeys * floor;
  block.box([u0, u1], [w0 + 1.6, w1], [0, top], "sandstone", kinds.stone);
  block.box(
    [u0 - 0.2, u1 + 0.2],
    [w0 - 0.2, w1 + 0.2],
    [top, top + 0.9],
    "sandstone",
    kinds.stone,
  );
  block.box(
    [u0 - 0.3, u1 + 0.3],
    [w0 - 0.3, w1 + 0.3],
    [top + 0.9, top + 1.05],
    "cream",
    kinds.stone,
  );
  block.box(
    [u0, u1],
    [w0, w0 + 1.6],
    [floor - 0.3, floor],
    "cream",
    kinds.stone,
  );
  const bays = Math.round(along / 4.4);
  for (let k = 0; k < bays; k++) {
    const a = u0 + (k * along) / bays;
    const b = a + along / bays;
    block.box(
      [a - 0.3, a + 0.3],
      [w0, w0 + 0.6],
      [0, top],
      "sandstone",
      kinds.stone,
    );
    block.box(
      [a + 0.35, b - 0.35],
      [w0 + 1.58, w0 + 1.62],
      [0.1, floor - 0.5],
      (k + index) % 4 === 0 ? "glassLit" : "glass",
      kinds.glass,
    );
    block.box(
      [a + 0.35, b - 0.35],
      [w0 + 1.58, w0 + 1.62],
      [floor + 0.4, top - 0.5],
      (k + index) % 3 === 0 ? "glassLit" : "glass",
      kinds.glass,
    );
    block.box(
      [(a + b) / 2 - 0.04, (a + b) / 2 + 0.04],
      [w0 + 1.5, w0 + 1.58],
      [0.1, top - 0.5],
      "mullion",
      kinds.metal,
    );
    for (const h of [floor + 0.35, floor + 0.7, floor + 1.05])
      block.box(
        [a + 0.3, b - 0.3],
        [w0 + 0.05, w0 + 0.1],
        [h - 0.025, h + 0.025],
        "rail",
        kinds.metal,
      );
  }
  block.box([u1 - 4, u1 - 0.4], [w1, w1 + 0.08], [0.5, top - 0.5], "coreRed");
  block.box(
    [u0, u1],
    [w1 + 0.0, w1 + 0.05],
    [floor - 0.1, floor + 0.1],
    "cream",
  );
  const { peaks } = pad;
  for (let k = 0; k < peaks; k++)
    tentPeak(
      block,
      u0 + (along * (k + 0.5)) / peaks,
      w,
      top + 1.05,
      Math.min(along / peaks, across) / 2 - 0.3,
      5.2,
    );
}

function hospitality(block: Block) {
  const [hx, hz] = pad.hospitality.at as [number, number];
  const [hu, hw] = block.local(hx, hz);
  const { along, across } = pad.hospitality;
  const span: [number, number] = [hu - along / 2, hu + along / 2];
  block.box(span, [hw - across / 2, hw + across / 2], [0, 4.6], "white");
  block.box(
    span,
    [hw - across / 2 - 0.05, hw - across / 2],
    [0.3, 3.6],
    "glass",
    kinds.glass,
  );
  for (let k = 0; k < 4; k++)
    for (const side of [-1, 1])
      tentPeak(
        block,
        hu - along / 2 + (along * (k + 0.5)) / 4,
        hw + (side * across) / 4,
        4.6,
        across / 4 - 0.2,
        4.2,
      );
}

function avenue(block: Block, leaves: Block, [first, last]: [number, number]) {
  const [palmX, palmY] = pad.palms as [number, number];
  const [, palmA] = block.local(palmX, 40);
  const [, palmB] = block.local(palmY, 40);
  block.box(
    [first, last],
    [palmA - 1.6, palmB + 1.6],
    [0, 0.18],
    "cream",
    kinds.stone,
  );
  block.box([first, last], [palmA - 1.4, palmB + 1.4], [0.18, 0.2], "lawn");
  let seed = 1;
  for (let u = first + 4; u < last - 4; u += pad.palmEvery) {
    palm(block, leaves, u, palmA, seed++);
    palm(block, leaves, u + pad.palmEvery / 2, palmB, seed++);
    hedge(block, [u + 1.6, u + pad.palmEvery - 1.6], palmA);
    hedge(block, [u + 1.6, u + pad.palmEvery - 1.6], palmB);
  }
}

export function paddockParts(
  pit: PitPlan,
  mesh: Block["mesh"],
  ground: Block["mesh"],
  fronds: Block["mesh"],
) {
  const block = pit.block(mesh);
  const floor = pit.block(ground);
  const [first, last] = reach(pit);
  const [, roadIn] = block.local(pad.road[0] as number, 40);
  floor.box(
    [first, last],
    [back - plan.facade.arcade - 0.02, pad.reach],
    [-0.05, 0.02],
    "pavers",
    kinds.pavers,
  );
  floor.box([first, last], [roadIn - 7, roadIn], [-0.05, 0.035], "paddockRoad");
  for (const edge of [roadIn - 7, roadIn])
    floor.box([first, last], [edge - 0.1, edge + 0.1], [0.025, 0.062], "steel");
  for (let u = first + 9; u < last - 3; u += 13.5)
    floor.box(
      [u - 0.32, u + 0.32],
      [roadIn - 0.67, roadIn - 0.2],
      [0.028, 0.044],
      "plaque",
    );
  avenue(block, pit.block(fronds), [first, last]);
  lamps(block, [first, last]);
  pad.teams.forEach((team, index) => {
    const [x, z] = team.at as [number, number];
    const [u, w] = block.local(x, z);
    teamBuilding(block, u, w, team.along, team.across, index);
  });
  hospitality(block);
}
