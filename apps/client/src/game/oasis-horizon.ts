import { Frame, type Point } from "./desert-frame.ts";
import { painted } from "./street-pit.ts";
import { Builder, type Part, type Station } from "./training-layout.ts";

const glass = { colour: [0.054, 0.143, 0.198], glow: 0.07 };
const concrete = { colour: [0.52, 0.394, 0.295], glow: 0.025 };
const silver = { colour: [0.39, 0.47, 0.53], glow: 0.033 };
const pearl = { colour: [0.7, 0.88, 1], glow: 1.48 };
const brass = { colour: [1, 0.52, 0.17], glow: 1.68 };
const red = { colour: [1, 0.018, 0.008], glow: 2.7 };
const sea = { colour: [0.014, 0.58, 0.55], glow: 1.2 };

function roll(seed: number) {
  const x = Math.sin(seed * 72.61) * 7925.743;
  return x - Math.floor(x);
}

function turbineTowers(face: Frame) {
  face.bar(0, 7, 0, 172, 16, 74, concrete);
  for (const side of [-1, 1]) {
    const edge = (t: number): Point => [
      side * (21 + 56 * (1 - t ** 1.85)),
      14 + t * 185,
      -20,
    ];
    for (let i = 0; i < 30; i++) {
      const a = edge(i / 30);
      const b = edge((i + 1) / 30);
      const w = Math.abs(a[0]) - 16;
      const y = (a[1] + b[1]) / 2;
      face.bar(side * (16 + w / 2), y, 0, w, b[1] - a[1] + 0.02, 39, glass);
      face.bar(side * (16 + w / 2), a[1], 0, w, 0.86, 40, silver);
      face.beam(a, b, 1.86, pearl);
    }
    face.bar(side * 18, 107, 0, 5, 186, 42, silver);
    face.bar(side * 18, 107, -21, 1.6, 186, 1.6, sea);
    face.bar(side * 18, 201, 0, 2.1, 2.1, 2.1, red);
  }
  for (const y of [56, 96, 136]) {
    face.bar(0, y, 0, 33, 3, 6, silver);
    face.bar(0, y, -3, 4, 4, 4, pearl);
    for (let k = 0; k < 3; k++) {
      const angle = (k * Math.PI * 2) / 3 + y;
      face.beam(
        [0, y, -5],
        [13 * Math.cos(angle), y + 13 * Math.sin(angle), -5],
        1.55,
        pearl,
      );
    }
  }
}

function harbour(face: Frame) {
  face.bar(0, 9, 0, 167, 19, 89, concrete);
  for (const side of [-1, 1]) {
    const edge = (t: number): Point => [
      side * (42 + 15 * Math.sin(t * 3.35)),
      17 + 154 * t,
      -23,
    ];
    for (let i = 0; i < 18; i++) {
      const a = edge(i / 18);
      const b = edge((i + 1) / 18);
      const x = (a[0] + b[0]) / 2;
      face.bar(x, (a[1] + b[1]) / 2, 0, 42, b[1] - a[1] + 0.05, 46, glass);
      for (const offset of [-20, 20])
        face.beam(
          [a[0] + offset, a[1], -23],
          [b[0] + offset, b[1], -23],
          2.2,
          brass,
        );
      face.bar(x, a[1], 0, 43, 0.86, 47, silver);
    }
    const crown = edge(1)[0];
    face.bar(crown, 173, 0, 42, 5, 46, sea);
    face.bar(crown, 179, 0, 21, 8, 29, glass);
    face.bar(crown, 190, 0, 1.8, 16, 1.8, red);
  }
}

function district(mesh: Builder, road: Frame, angle: number, seed: number) {
  for (let i = 0; i < 21; i++) {
    const lot = seed + i;
    const x = (i - 10) * 54;
    const building = new Frame(
      mesh,
      road.at(x, 0, 25 + roll(lot) * 127),
      Math.cos(angle),
      Math.sin(angle),
    );
    const width = 21 + 21 * roll(lot + 43);
    const h = 22 + roll(lot + 91) ** 2 * 91;
    const light = [pearl, brass, sea, brass][lot % 4] ?? pearl;
    building.bar(0, h / 2 - 0.5, 0, width, h + 1, 29, lot % 3 ? glass : silver);
    building.bar(0, h + 2, 0, width * 0.65, 5, 20, silver);
    building.bar(0, h - 0.8, 0, width + 0.6, 1.5, 30, light);
    if (lot % 3 === 0) {
      building.bar(-width * 0.39, h * 0.5, 0, 4, h, 31, light);
      building.bar(0, h + 10, 0, 1.4, 12, 1.4, silver);
      building.bar(0, h + 16, 0, 1.6, 1.6, 1.6, red);
    }
    const roof = 9 + 15 * roll(lot + 11);
    road.bar(x, roof / 2 - 0.5, -66, 49, roof + 1, 62, concrete);
    road.bar(x, roof + 1, -71, 22, 3, 18, silver);
    road.bar(x, 3, -100, 46, 1.5, 7, brass);
  }
}

function escarpment(mesh: Builder, x: number, z: number) {
  const rings = 8;
  const count = 192;
  const first = mesh.count;
  for (let i = 0; i <= count; i++) {
    const a = 0.15 + (i / count) * 3.56;
    const taper = Math.sin((Math.min(i, count - i, 23) * Math.PI) / 46);
    const crest =
      (24 + Math.sin(4 * a) * 12 + Math.sin(13 * a) * 8 + roll(i) * 7) * taper;
    for (let k = 0; k < rings; k++) {
      const t = k / (rings - 1);
      const r = 1090 + 885 * t + 93 * Math.sin(5 * a) + 36 * roll(i);
      const h = [-1, 0.06, 0.32, 0.38, 0.8, 0.86, 1, -1][k] ?? 0;
      const tone = 0.93 + roll(i * 62 + k) * 0.14 - (k % 2) * 0.17;
      mesh.vertex(
        [x + r * Math.cos(a), h * crest - 1.2, z + r * Math.sin(a)],
        [-Math.cos(a) * 0.3, 0.954, -Math.sin(a) * 0.3],
        painted({
          colour: [0.54 * tone, 0.364 * tone, 0.212 * tone],
          glow: 0.046,
        }),
      );
    }
  }
  mesh.grid(count + 1, rings, first);
}

export function skylineHorizon(list: Station[]): Part[] {
  const xs = list.map((p) => p.x);
  const zs = list.map((p) => p.z);
  const x = (Math.min(...xs) + Math.max(...xs)) / 2;
  const z = (Math.min(...zs) + Math.max(...zs)) / 2;
  const mesh = new Builder(3);
  const at = (a: number, r: number) =>
    new Frame(
      mesh,
      [x + r * Math.sin(a), 0, z - r * Math.cos(a)],
      -Math.cos(a),
      -Math.sin(a),
    );
  for (const [angle, seed] of [
    [-0.48, 40],
    [0.12, 78],
    [0.71, 110],
    [1.32, 160],
  ] as const)
    district(mesh, at(angle, 1860), angle + Math.PI, seed);
  turbineTowers(at(0.49, 1520));
  harbour(at(0.87, 1610));
  const ridges = new Builder(3);
  escarpment(ridges, x, z);
  return [
    mesh.part("skyline", "track dune skyline"),
    ridges.part("escarpment", "track dune trim"),
  ];
}
