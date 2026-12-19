import {
  cable,
  cloth,
  creamLight,
  ivory,
  lining,
  pane,
  red,
  redLight,
  screen,
  sheet,
  steel,
  venueFrame,
} from "./oasis-structure.ts";
import type { OasisSite } from "./oasis-site.ts";
import { charcoal, Frame, pearl, type Point } from "./desert-frame.ts";
import { lampGains, type LampSpot } from "./desert-lamps.ts";
import { type Paint, painted } from "./street-pit.ts";
import { Builder, type Part } from "./training-layout.ts";

const circle = 2 * Math.PI;
const segments = 72;
const windowCount = 36;
const floorHeight = 4.3;
const lobbyHeight = 6.15;
const roofHeight = lobbyHeight + 7 * floorHeight;
const glass: Paint = { colour: [0.036, 0.057, 0.081], glow: 0.54 };
const litGlass: Paint = { colour: [0.38, 0.19, 0.067], glow: 0.97 };
const dimGlass: Paint = { colour: [0.16, 0.093, 0.052], glow: 0.72 };
const soffit: Paint = { colour: [0.54, 0.29, 0.12], glow: 0.74 };
const whiteLight: Paint = { colour: [0.98, 0.91, 0.81], glow: 0.96 };

const polar = (a: number, r: number, y: number): Point => [
  r * Math.cos(a),
  y,
  r * Math.sin(a),
];

function ring(
  mesh: Builder,
  frame: Frame,
  profile: [number, number][],
  paint: Paint,
) {
  const finish = painted(paint);
  for (let band = 1; band < profile.length; band++) {
    const [r0, y0] = profile[band - 1] ?? [0, 0];
    const [r1, y1] = profile[band] ?? [0, 0];
    const dr = r1 - r0;
    const dy = y1 - y0;
    const size = Math.hypot(dr, dy);
    const first = mesh.count;
    for (let i = 0; i <= segments; i++) {
      const a = (i * circle) / segments;
      const [x, , z] = polar(a, dy / size, 0);
      const [ox, , oz] = frame.at(0, 0, 0);
      const [nx, , nz] = frame.at(x, 0, z);
      const normal = [nx - ox, -dr / size, nz - oz];
      mesh.vertex(frame.at(...polar(a, r0, y0)), normal, finish);
      mesh.vertex(frame.at(...polar(a, r1, y1)), normal, finish);
    }
    mesh.grid(segments + 1, 2, first, true);
  }
}

function windows(
  mesh: Builder,
  frame: Frame,
  radius: number,
  bottom: number,
  top: number,
  level: number,
) {
  const turn = circle / windowCount;
  const [ox, , oz] = frame.at(0, 0, 0);
  for (let i = 0; i < windowCount; i++) {
    const a = turn * i;
    const b = a + turn;
    const [nx, , nz] = frame.at(...polar((a + b) / 2, 1, 0));
    const light = (i * 13 + Math.floor(i / 3) * 5 + level * 7) % 19;
    const finish = light < 3 ? glass : light < 9 ? dimGlass : litGlass;
    const point = (angle: number, y: number) =>
      frame.at(...polar(angle, radius, y));
    pane(
      mesh,
      [point(a, bottom), point(b, bottom), point(b, top), point(a, top)],
      [nx - ox, 0, nz - oz],
      finish,
    );
    const [x, , z] = polar(a, radius + 0.025, 0);
    frame.bar(x, (bottom + top) / 2, z, 0.11, top - bottom, 0.11, steel);
  }
}

function plinth(mesh: Builder, frame: Frame) {
  ring(
    mesh,
    frame,
    [
      [0.05, -0.7],
      [10.6, -0.7],
      [10.6, 0.11],
      [0.05, 0.11],
    ],
    steel,
  );
  ring(
    mesh,
    frame,
    [
      [0.05, 0.11],
      [9.85, 0.11],
      [9.85, 0.29],
      [0.05, 0.29],
    ],
    ivory,
  );
  ring(
    mesh,
    frame,
    [
      [0.05, 0.29],
      [9.34, 0.29],
      [9.34, 0.46],
      [0.05, 0.46],
    ],
    pearl,
  );
  ring(
    mesh,
    frame,
    [
      [5.45, 4.65],
      [8.7, 5.06],
      [8.78, 5.43],
      [5.45, 5.61],
    ],
    ivory,
  );
  ring(
    mesh,
    frame,
    [
      [8.58, 5.01],
      [8.58, 5.15],
    ],
    creamLight,
  );
  windows(mesh, frame, 5.48, 0.52, 5.02, 0);
  for (let i = 0; i < 12; i++) {
    const a = (i * circle) / 12;
    const [x, , z] = polar(a, 6.87, 0);
    frame.bar(x, 2.61, z, 0.36, 4.3, 0.36, ivory);
    frame.beam(polar(a, 4.2, 0.48), polar(a, 6.88, 4.9), 0.29, steel);
    frame.bar(x, 0.56, z, 0.39, 0.19, 0.39, creamLight);
  }
  frame.bar(0, 2.76, -5.02, 4.62, 4.6, 1.08, charcoal);
  frame.bar(0, 4.94, -5.59, 4.62, 0.13, 0.17, creamLight);
  for (const side of [-1, 1]) {
    frame.bar(side * 2.24, 2.68, -5.55, 0.23, 4.3, 0.25, ivory);
    frame.bar(side * 0.91, 1.91, -5.6, 1.7, 2.71, 0.11, dimGlass);
    frame.bar(side * 0.23, 1.96, -5.7, 0.066, 0.64, 0.042, ivory);
  }
}

function balcony(
  mesh: Builder,
  frame: Frame,
  radius: number,
  y: number,
  level: number,
) {
  const inner = radius - 1.92;
  const rim = radius + 0.05;
  windows(mesh, frame, inner, y + 0.23, y + floorHeight - 0.35, level);
  ring(
    mesh,
    frame,
    [
      [inner - 0.12, y - 0.4],
      [radius - 0.17, y - 0.4],
      [rim, y - 0.18],
      [rim, y + 0.12],
      [inner - 0.12, y + 0.12],
    ],
    ivory,
  );
  ring(
    mesh,
    frame,
    [
      [inner - 0.04, y + 0.3],
      [inner - 0.04, y + 0.12],
      [radius - 0.89, y + 0.12],
    ],
    steel,
  );
  ring(
    mesh,
    frame,
    [
      [inner, y + floorHeight - 0.37],
      [radius - 0.31, y + floorHeight - 0.42],
    ],
    soffit,
  );
  ring(
    mesh,
    frame,
    [
      [radius - 0.32, y - 0.45],
      [radius - 0.32, y - 0.38],
    ],
    creamLight,
  );
  ring(
    mesh,
    frame,
    [
      [rim + 0.01, y - 0.17],
      [rim + 0.01, y + 0.27],
    ],
    redLight,
  );
  ring(
    mesh,
    frame,
    [
      [rim + 0.025, y + 0.27],
      [rim + 0.025, y + 0.43],
    ],
    whiteLight,
  );
  ring(
    mesh,
    frame,
    [
      [radius - 0.09, y + 1.1],
      [radius, y + 1.1],
      [radius, y + 1.15],
      [radius - 0.09, y + 1.15],
    ],
    ivory,
  );
  for (let i = 0; i < windowCount; i++) {
    const a = (i * circle) / windowCount;
    const b = ((i + 1) * circle) / windowCount;
    const [x, , z] = polar(a, radius - 0.24, 0);
    frame.bar(x, y + 0.69, z, 0.075, 0.88, 0.075, ivory);
    frame.beam(
      polar(a, radius - 0.245, y + 0.39),
      polar(b, radius - 0.245, y + 1.08),
      0.047,
      steel,
    );
    frame.beam(
      polar(a, radius - 0.245, y + 1.08),
      polar(b, radius - 0.245, y + 0.39),
      0.047,
      steel,
    );
    if (i % 3 === 0) {
      frame.beam(
        polar(a - 0.052, inner + 0.08, y + 0.25),
        polar(a, inner + 0.53, y + 3.85),
        0.16,
        pearl,
      );
      frame.beam(
        polar(a + 0.052, inner + 0.08, y + 0.25),
        polar(a, inner + 0.53, y + 3.85),
        0.16,
        pearl,
      );
    }
  }
}

function flag(mesh: Builder, frame: Frame, [x, base, z]: Point, scale: number) {
  const top = base + 13.7 * scale;
  frame.bar(x, base + 6.9 * scale, z, 0.19, 13.8 * scale, 0.19, ivory);
  frame.bar(x, top + 0.12, z, 0.24, 0.18, 0.24, creamLight);
  const flagPoint = (u: number, v: number) => {
    const wave = Math.sin(u * 11 - v * 1.9) * 0.59 * u;
    return frame.at(
      x + 6.4 * u * scale + 0.09,
      top - (0.27 + 3.84 * v + 0.32 * u) * scale,
      z + (2.4 * u + wave) * scale,
    );
  };
  for (let i = 0; i < 10; i++) {
    const cut = (v: number) => 0.26 + 0.14 * (i % 2 === 0 ? v : 1 - v);
    sheet(
      mesh,
      (u, v) => flagPoint(u * cut(v), (i + v) / 10),
      5,
      2,
      cloth,
      cloth,
    );
    sheet(
      mesh,
      (u, v) => flagPoint(cut(v) + (1 - cut(v)) * u, (i + v) / 10),
      10,
      2,
      red,
      red,
    );
  }
}

function crown(mesh: Builder, frame: Frame, radius: number) {
  const world = new Frame(mesh, [0, 0, 0], 1, 0);
  const y = roofHeight;
  const roof = radius + 0.38;
  const sails = 8;
  ring(
    mesh,
    frame,
    [
      [0.05, y - 0.52],
      [radius - 0.17, y - 0.52],
      [radius, y - 0.21],
      [radius, y + 0.1],
      [0.05, y + 0.1],
    ],
    ivory,
  );
  ring(
    mesh,
    frame,
    [
      [radius + 0.01, y - 0.31],
      [radius + 0.01, y + 0.07],
    ],
    redLight,
  );
  ring(
    mesh,
    frame,
    [
      [radius - 0.1, y + 0.17],
      [radius - 0.1, y + 0.29],
    ],
    steel,
  );
  ring(
    mesh,
    frame,
    [
      [radius - 0.09, y + 1.13],
      [radius - 0.03, y + 1.13],
      [radius - 0.03, y + 1.21],
    ],
    ivory,
  );
  for (let i = 0; i < windowCount; i++) {
    const a = (i * circle) / windowCount;
    const next = ((i + 1) * circle) / windowCount;
    const [x, , z] = polar(a, radius - 0.16, 0);
    frame.bar(x, y + 0.65, z, 0.077, 1.07, 0.077, ivory);
    frame.beam(
      polar(a, radius - 0.16, y + 0.28),
      polar(next, radius - 0.16, y + 1.13),
      0.056,
      steel,
    );
  }
  ring(
    mesh,
    frame,
    [
      [0.04, y + 0.1],
      [1.95, y + 0.1],
      [1.4, y + 6.1],
      [0.04, y + 6.1],
    ],
    ivory,
  );
  for (let i = 0; i < sails; i++) {
    const local = (u: number, v: number) => {
      const a = ((i + u) * circle) / sails;
      const arc = Math.sin(Math.PI * u);
      const r = 1.58 + (roof - 1.58 - 0.52 * arc) * v;
      const h =
        y +
        2.45 +
        3.32 * (1 - v) ** 2 +
        arc ** 2 * (2.45 * v + 1.8 * Math.sin(Math.PI * v));
      return polar(a, r, h);
    };
    const point = (u: number, v: number) => frame.at(...local(u, v));
    sheet(mesh, (u, v) => point(1 - u, v), 12, 12, cloth, lining);
    cable(world, (u) => point(u, 1), 12, 0.09, pearl);
    cable(world, (v) => point(0, v), 10, 0.12, ivory);
    cable(world, (v) => point(0.5, v), 10, 0.085, pearl);
    const [x, h, z] = local(0.5, 1);
    const [ax, ay, az] = local(0, 1);
    frame.bar(x, (h + y) / 2, z, 0.18, h - y + 0.35, 0.18, ivory);
    frame.beam([x, h - 0.18, z], [ax, ay - 0.14, az], 0.035, steel);
    frame.beam(
      [x, h - 0.18, z],
      polar(((i + 0.5) * circle) / sails, 5.75, y + 1.16),
      0.085,
      ivory,
    );
    frame.bar(x, y + 0.18, z, 0.65, 0.29, 0.65, charcoal);
    frame.bar(x, y + 0.34, z, 0.45, 0.07, 0.45, creamLight);
  }
  flag(mesh, frame, [0, roofHeight, 0], 1);
}

function forecourt(mesh: Builder, frame: Frame, spots: LampSpot[]) {
  const stone = { colour: [0.56, 0.415, 0.29], glow: 0.15 };
  const hedge = { colour: [0.072, 0.17, 0.057], glow: 0.08 };
  ring(
    mesh,
    frame,
    [
      [28, -0.4],
      [28, 0.09],
      [10.5, 0.09],
    ],
    stone,
  );
  ring(
    mesh,
    frame,
    [
      [19, 0.105],
      [16.7, 0.105],
    ],
    ivory,
  );
  for (const r of [13, 21.5, 26.9]) {
    ring(
      mesh,
      frame,
      [
        [r, 0.11],
        [r - 0.43, 0.11],
      ],
      red,
    );
  }
  frame.beam([-44, -0.07, -14], [-19, -0.07, -6], 8.5, stone, 0.25);
  for (let i = 0; i < 24; i++) {
    const a = (circle * i) / 24;
    const [x, , z] = polar(a, 21.25, 0);
    frame.beam(polar(a, 10.54, 0.1), polar(a, 26.5, 0.1), 0.28, steel, 0.065);
    frame.bar(x, 0.55, z, 0.36, 1.1, 0.36, charcoal);
    frame.bar(x, 1.17, z, 0.31, 0.19, 0.31, creamLight);
    if (i % 3 === 0) {
      spots.push({
        head: frame.at(...polar(a, 5, 4.9)),
        aim: frame.at(...polar(a, 18, 0)),
        gain: lampGains.shade,
        reach: 24,
      });
      continue;
    }
    const start = polar(a - 0.118, 24.3, 0.29);
    const end = polar(a + 0.118, 24.3, 0.29);
    frame.beam(start, end, 2.6, ivory, 0.58);
    frame.beam(
      [start[0], 0.9, start[2]],
      [end[0], 0.9, end[2]],
      2.28,
      hedge,
      0.77,
    );
    if (i > 12) flag(mesh, frame, polar(a, 23, 0), 0.61);
  }
}

function towerBody(mesh: Builder, frame: Frame, spots: LampSpot[]) {
  forecourt(mesh, frame, spots);
  plinth(mesh, frame);
  for (let level = 0; level < 7; level++) {
    const radius = 7.37 + level * 0.72;
    balcony(mesh, frame, radius, lobbyHeight + level * floorHeight, level + 1);
  }
  crown(mesh, frame, 12.48);
}

export function oasisTowerParts(site: OasisSite): Part[] {
  const tower = new Builder(3);
  const screens = new Builder(1);
  const pad = site.venue.paddock;
  if (pad) {
    const frame = venueFrame(tower, site.at(pad.end + 43), -1, pad.front + 30);
    towerBody(tower, frame, site.spots);
    for (const x of [-2.5, 2.5])
      frame.bar(x, 5.03, -8.29, 0.21, 0.28, 1.35, steel);
    screen(frame, screens, 0, 5.73, -8.75, 7.4, 0);
  }
  return [
    tower.part("tower", "track dune trim"),
    screens.part("tower screen", "track dune screens"),
  ];
}
