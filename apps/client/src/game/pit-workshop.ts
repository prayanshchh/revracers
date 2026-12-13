import { axesOf, painted, type Paint } from "./street-pit.ts";
import { box, wrap } from "./training-layout.ts";
import { type PitLayout, type TeamBox, tileUv, tiles } from "./pit-layout.ts";

const carbon: Paint = { colour: [0.028, 0.036, 0.052], glow: 0.15 };
const alloy: Paint = { colour: [0.36, 0.4, 0.45], glow: 0.12 };
const white: Paint = { colour: [0.79, 0.83, 0.87], glow: 0.24 };
const lamp: Paint = { colour: [0.82, 0.95, 1], glow: 5 };
const ready: Paint = { colour: [0.22, 1, 0.49], glow: 1.9 };
const crimson: Paint = { colour: [0.76, 0.025, 0.02], glow: 0.33 };

function block(
  g: PitLayout,
  paint: Paint,
  s: number,
  l: number,
  bottom: number,
  w: number,
  depth: number,
  height: number,
) {
  const at = g.at(s);
  box(
    g.steel,
    g.point(at, l, bottom + height / 2),
    [w / 2, height / 2, depth / 2],
    axesOf(at),
    painted(paint),
  );
}

function operator(
  g: PitLayout,
  unit: TeamBox,
  s: number,
  l: number,
  lift: number,
  pose: string,
  facing = 0,
) {
  const at = g.at(s);
  g.crew.push({
    s: wrap(s, g.track.length),
    position: g.point(at, l, lift),
    team: unit.team.car,
    pose,
    heading: Math.atan2(-at.lx, -at.lz) + facing,
    garage: false,
  });
}

function platform(
  g: PitLayout,
  unit: TeamBox,
  colour: Paint,
  edge: number,
  span: number,
) {
  const { s, team } = unit;
  const skirt = edge + 1.92;
  block(g, colour, s, skirt, 0.76, span, 0.07, 0.105);
  block(g, alloy, s, skirt, 0.055, span, 0.065, 0.05);
  for (const dir of [-1, 1]) {
    const x = s + dir * 2.55;
    block(g, carbon, x, skirt, 0.15, 1.83, 0.06, 0.55);
    for (let row = 0; row < 5; row++)
      block(g, alloy, x, skirt + 0.04, 0.24 + row * 0.083, 1.24, 0.025, 0.021);
    block(g, ready, x - 0.76, skirt + 0.04, 0.53, 0.067, 0.02, 0.048);
  }
  g.panel(tiles.garage + team.garage, s, skirt + 0.054, 0.16, 2.91, 0.54, true);
  for (let i = 1; i <= 4; i++) {
    const x = s + span / 2 + 0.285 * i - 0.14;
    const h = 0.9 - 0.18 * i;
    block(g, carbon, x, edge + 1.21, 0, 0.28, 1.12, h);
    block(g, alloy, x, edge + 1.21, h, 0.29, 1.12, 0.034);
  }
}

function controlDesk(g: PitLayout, unit: TeamBox, colour: Paint) {
  const { s, team } = unit;
  const spec = g.vegas
    ? {
        edge: 0.65,
        slots: 5,
        span: 7.4,
        desk: 1.9,
        screen: 0.469,
        height: 1.98,
        w: 1.27,
        h: 0.38,
        rim: 2.561,
        top: 3.3,
      }
    : {
        edge: 0.45,
        slots: 7,
        span: 7,
        desk: 2.05,
        screen: 0.376,
        height: 2.13,
        w: 0.86,
        h: 0.39,
        rim: 2.02,
        top: 3.55,
      };
  const { slots, span, desk, top } = spec;
  const edge = g.lane.pitWall + spec.edge;
  for (let k = 0; k < slots; k++) {
    const x = s - span / 2 + ((k + 0.5) * span) / slots;
    for (const row of [0, 1]) {
      const l = edge + spec.screen - row * 0.05;
      const h = spec.height + 0.5 * row;
      const tile = (team.index + row * 3 + k) % 8;
      g.panel(tile, x, l, h, spec.w, spec.h, true, k * 0.12);
    }
    block(g, carbon, x, edge + 0.64, desk, 0.48, 0.19, 0.032);
    block(g, alloy, x, edge + 0.64, desk + 0.033, 0.41, 0.12, 0.01);
    block(g, ready, x + 0.31, edge + 0.65, desk, 0.052, 0.055, 0.03);
  }
  const rim = edge + spec.rim;
  block(g, lamp, s, edge + 1.16, top - 0.06, span - 0.35, 0.065, 0.045);
  block(g, colour, s, rim - 0.04, top - 0.2, span + 0.1, 0.075, 0.33);
  g.panel(
    tiles.garage + team.garage,
    s,
    rim + 0.011,
    top - 0.19,
    2.1,
    0.31,
    true,
  );
  if (!g.vegas) return;
  platform(g, unit, colour, edge, span);
  for (const x of [s - 2.24, s + 0.3, s + 2.21])
    operator(
      g,
      unit,
      x,
      edge + 1.01,
      0.915,
      x > s ? "interact" : "talking",
      -0.09,
    );
  for (const dir of [-1, 1]) {
    const x = s + dir * 3.55;
    block(g, alloy, x, edge + 1.75, top, 0.045, 0.045, 1.22);
    block(g, alloy, x, edge + 1.75, top + 0.97, 0.36, 0.036, 0.034);
    block(g, white, x, edge + 1.83, 0.91, 0.064, 0.062, 1.03);
  }
  for (const h of [1.28, 1.91])
    block(g, alloy, s, edge + 1.84, h, 7.08, 0.052, 0.052);
}

function cart(g: PitLayout, s: number, l: number, colour: Paint, tile: number) {
  block(g, carbon, s, l, 0.1, 1.48, 0.74, 0.88);
  block(g, colour, s, l, 0.88, 1.5, 0.78, 0.1);
  block(g, alloy, s, l, 0.98, 1.54, 0.79, 0.05);
  for (const side of [-1, 1]) {
    block(g, alloy, s + side * 0.7, l - 0.375, 0.1, 0.044, 0.035, 0.8);
    block(g, carbon, s + side * 0.59, l - 0.21, 0.017, 0.145, 0.11, 0.14);
    block(g, alloy, s + side * 0.48, l + 0.26, 1.03, 0.046, 0.05, 0.21);
  }
  for (let i = 0; i < 4; i++)
    block(g, alloy, s, l - 0.381, 0.22 + 0.18 * i, 1.24, 0.025, 0.038);
  block(g, carbon, s, l + 0.2, 1.18, 1.26, 0.114, 0.72);
  g.panel(tile, s, l + 0.135, 1.23, 1.18, 0.62);
  block(g, carbon, s, l - 0.145, 1.03, 0.57, 0.21, 0.04);
  block(g, ready, s + 0.61, l - 0.22, 1.033, 0.05, 0.055, 0.043);
}

function garage(
  g: PitLayout,
  unit: TeamBox,
  colour: Paint,
  x: number,
  sign: number,
) {
  const front = g.lane.garageFront;
  const channel = (unit.team.index + (sign === 1 ? 4 : 1)) % 8;
  const offset = x + sign * (g.vegas ? 3.15 : 1.78);
  cart(g, offset, front + 1.78, colour, channel);
  operator(
    g,
    unit,
    offset - sign * 0.42,
    front + 0.99,
    0.034,
    "interact",
    Math.PI + sign * 0.31,
  );
  if (!g.vegas) {
    for (const d of [-0.62, 0.62])
      g.panel(d < 0 ? 1 : 4, x + d, front + 2.18, 2.6, 1.02, 0.58);
    return;
  }
  suspendedRack(g, x, colour, channel);
  operator(g, unit, x + sign * 2.85, front + 6, 0.032, "talking", sign * 1.1);
  operator(
    g,
    unit,
    x + sign * 3.9,
    front + 5.74,
    0.032,
    "hands_hips",
    -sign * 1.38,
  );
  operator(g, unit, x - sign * 3.84, front + 2.14, 0.034, "crouch", Math.PI);
}

function suspendedRack(
  g: PitLayout,
  x: number,
  colour: Paint,
  channel: number,
) {
  const front = g.lane.garageFront;
  for (const j of [-1, 1]) {
    const side = x + j * 2.08;
    block(g, colour, side, front + 5.2, 3.55, 0.24, 7.1, 0.27);
    block(g, lamp, side, front + 5.2, 3.49, 0.155, 6.91, 0.06);
    for (const d of [1.88, 8.5])
      block(g, alloy, side, front + d, 3.82, 0.045, 0.045, 2.57);
    block(g, carbon, x + j * 0.89, front + 1.92, 2.62, 1.76, 0.134, 0.93);
    g.panel(j < 0 ? channel : 4, x + j * 0.89, front + 1.844, 2.68, 1.65, 0.82);
    block(g, colour, x + j * 5.76, front + 0.46, 0.04, 0.25, 0.36, 5.45);
    block(g, lamp, x + j * 5.76, front + 0.26, 0.1, 0.045, 0.04, 5.28);
    block(g, alloy, x + j * 2.35, front + 5.6, 0.022, 0.048, 8, 0.01);
    block(g, carbon, x + j * 3.42, front + 9.44, 0.03, 2.03, 0.76, 2.23);
    for (let d = 0; d < 6; d++)
      block(
        g,
        alloy,
        x + j * 3.42,
        front + 9.04,
        0.32 + 0.3 * d,
        1.85,
        0.041,
        0.053,
      );
  }
  block(g, carbon, x, front + 1.8, 3.55, 4.36, 0.32, 0.27);
  block(g, lamp, x, front + 1.6, 3.56, 4.32, 0.055, 0.045);
  block(g, alloy, x, front + 8.61, 3.55, 4.36, 0.23, 0.23);
  for (let k = 0; k < 3; k++)
    g.panel(
      (k + channel) % 8,
      x - 1.15 + k * 1.15,
      front + 10.5,
      1.03,
      0.88,
      0.52,
    );
}

export function workshop(g: PitLayout, unit: TeamBox) {
  const value = Number.parseInt(unit.team.colour.slice(1), 16);
  const colour = {
    colour: [16, 8, 0].map((shift) => ((value >> shift) & 255) / 255),
    glow: 0.55,
  };
  controlDesk(g, unit, colour);
  const support = unit.s + (g.vegas ? 2.7 : 3.2);
  const centre = g.lane.boxLateral;
  block(g, carbon, support, centre, 3.64, 0.066, 0.07, 1.02);
  upright(g, support, centre, 3.12, 1.16, 0.54, tiles.stop, unit.s);
  upright(g, support, centre, 3.7, 1.36, 0.24, tiles.garage + unit.team.garage);

  for (const sign of [-1, 1]) {
    const x = unit.s + (sign * unit.spacing) / 2;
    garage(g, unit, colour, x, sign);
    const front = g.lane.garageFront;
    const l = front - 0.32;
    block(g, crimson, x - 2.1, l, 0.06, 0.22, 0.25, 0.72);
    block(g, alloy, x - 2.1, l, 0.76, 0.11, 0.13, 0.15);
    block(g, white, x - 2.1, l - 0.13, 0.35, 0.19, 0.012, 0.2);
    if (!g.vegas) continue;
    block(g, carbon, x, front - 0.41, 6, 4.9, 0.65, 0.22);
    block(g, lamp, x, front - 0.42, 5.94, 4.7, 0.56, 0.06);
    const arm = unit.s + sign * 2.7;
    block(g, carbon, arm, front - 2.1, 4.91, 0.34, 4.22, 0.22);
    block(g, lamp, arm, front - 2.1, 4.64, 0.158, 3.53, 0.06);
    for (let k = 0; k < 4; k++)
      block(g, alloy, arm, front - 0.5 - k, 4.67, 0.26, 0.082, 0.47);
  }
  if (!g.vegas) {
    for (let i = 0; i < 5; i++)
      g.panel(
        (unit.team.index + i) % 8,
        unit.s + (i - 2) * 0.84,
        g.lane.garageFront + 4.09,
        1.13,
        0.68,
        0.42,
      );
  }
}

export function signals(g: PitLayout) {
  const { wallStart, wallEnd, pitWall, entry } = g.lane;
  for (const [s, tile] of [
    [wallStart, tiles.entry],
    [wallEnd - 9, tiles.release],
  ] as const) {
    const l = pitWall + (g.vegas ? 1.12 : 0.92);
    block(g, alloy, s, pitWall + 0.38, 0.03, 0.095, 0.095, 4.35);
    block(g, alloy, s, l - 0.24, 4.25, 0.12, 1.5, 0.11);
    upright(g, s, l, 3.38, 1.65, 0.84, tile);
  }
  if (!g.vegas) return;
  const s = entry + 83;
  const l = g.lane.garageFront - 0.78;
  block(g, carbon, s, l, 10.1, 15.4, 0.62, 3.9);
  g.panel(tiles.welcome, s, l - 0.39, 10.18, 15.22, 3.74);
  for (const h of [10.04, 14])
    block(g, lamp, s, l - 0.06, h, 15.55, 0.65, 0.065);
}

function upright(
  g: PitLayout,
  s: number,
  l: number,
  low: number,
  w: number,
  h: number,
  tile: number,
  station = -1,
) {
  const at = g.at(s);
  block(g, carbon, s, l, low - 0.04, 0.134, w + 0.08, h + 0.08);
  const first = g.signs.count;
  const face = g.at(s - 0.083);
  for (const [x, y] of [
    [0, 1],
    [1, 1],
    [1, 0],
    [0, 0],
  ] as const) {
    const pos = g.point(face, l + (0.5 - x) * w, low + (1 - y) * h);
    g.signs.vertex(pos, [at.lz, 0, -at.lx], [tileUv(tile, x, y), [x, station]]);
  }
  g.signs.quad(first, first + 1, first + 2, first + 3);
}
