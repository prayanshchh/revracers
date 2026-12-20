import { ShapeUtils, Vector2 } from "three";
import { pick, ringOf, seeded } from "./oasis-surrounds-buildings.ts";
import { box, Builder, type Part, up } from "./training-layout.ts";

interface Yard {
  kind: string;
  ring: number[];
}

export interface Support {
  yards: Yard[];
  boxes: [number, number, number, number, number, string][];
  walls: number[][];
  helipads: [number, number, number][];
}

type Colour = [number, number, number];
type Ground = (x: number, z: number) => number;

const yardCode: Record<string, number> = {
  concrete: 0,
  asphalt: 1,
  heli: 2,
  paint: 3,
};

const yardTone: Record<string, Colour> = {
  concrete: [0.5, 0.48, 0.43],
  asphalt: [0.2, 0.2, 0.21],
  heli: [0.62, 0.45, 0.37],
};
const padWhite: Colour = [0.78, 0.77, 0.74];
const padRed: Colour = [0.58, 0.08, 0.07];
const cabinTones: Colour[] = [
  [0.62, 0.61, 0.57],
  [0.55, 0.54, 0.5],
  [0.66, 0.63, 0.56],
];
const roofGrey: Colour = [0.24, 0.25, 0.26];
const glassDark: Colour = [0.05, 0.055, 0.06];
const white: Colour = [0.74, 0.74, 0.72];
const tyre: Colour = [0.05, 0.05, 0.05];
const steel: Colour = [0.34, 0.35, 0.36];
const boxTones: Colour[] = [
  [0.42, 0.2, 0.1],
  [0.6, 0.36, 0.12],
  [0.18, 0.3, 0.5],
  [0.55, 0.09, 0.07],
  [0.7, 0.69, 0.66],
  [0.2, 0.35, 0.22],
];
const wallTone: Colour = [0.5, 0.31, 0.23];
const copingTone: Colour = [0.66, 0.6, 0.5];

const yardLift = 0.012;
const pondLift = 0.022;
const pondRim = 1.8;
const rimTone: Colour = [0.56, 0.52, 0.44];
const pondTone: Colour = [0.04, 0.075, 0.06];
const paintLift = 0.072;
const crossLift = 0.092;
const piece = 5;
const sink = 0.3;
const wallHigh = 2.4;
const wallThick = 0.3;
const discSteps = 40;
const paintCode = 3;
const boxHigh = 2.59;
const trailerShape = {
  deck: 1.1,
  body: 2.9,
  cab: 2.4,
  glass: 0.08,
  glassHigh: 1.1,
  glassDeep: 0.1,
  glassTall: 0.9,
  glassWide: -0.4,
};
const vanShape = {
  deck: 0.45,
  body: 1.75,
  cab: 0,
  glass: 0.9,
  glassHigh: 0.85,
  glassDeep: 0.7,
  glassTall: 0.75,
  glassWide: 0.02,
};

function paint(colour: Colour, code = 0): number[][] {
  return [
    [0, 0],
    [colour[0], colour[1]],
    [colour[2], code * 100],
  ];
}

class Flat {
  readonly mesh = new Builder(3);

  constructor(private readonly ground: Ground) {}

  triangle(a: Vector2, b: Vector2, c: Vector2, lift: number, tone: number[][]) {
    const ab = a.distanceTo(b);
    const bc = b.distanceTo(c);
    const ca = c.distanceTo(a);
    const longest = Math.max(ab, bc, ca);
    if (longest > piece) {
      if (longest === ab) {
        const m = a.clone().lerp(b, 0.5);
        this.triangle(a, m, c, lift, tone);
        this.triangle(m, b, c, lift, tone);
      } else if (longest === bc) {
        const m = b.clone().lerp(c, 0.5);
        this.triangle(a, b, m, lift, tone);
        this.triangle(a, m, c, lift, tone);
      } else {
        const m = c.clone().lerp(a, 0.5);
        this.triangle(a, b, m, lift, tone);
        this.triangle(m, b, c, lift, tone);
      }
      return;
    }
    const first = this.mesh.count;
    for (const p of [a, b, c]) {
      const out = tone.map((pair) => [...pair]);
      out[0] = [p.x, p.y];
      this.mesh.vertex([p.x, this.ground(p.x, p.y) + lift, p.y], up, out);
    }
    const turn = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
    if (turn > 0) this.mesh.index.push(first, first + 2, first + 1);
    else this.mesh.index.push(first, first + 1, first + 2);
  }

  polygon(ring: Vector2[], lift: number, tone: number[][]) {
    for (const [a = 0, b = 0, c = 0] of ShapeUtils.triangulateShape(ring, [])) {
      const pa = ring[a];
      const pb = ring[b];
      const pc = ring[c];
      if (pa && pb && pc) this.triangle(pa, pb, pc, lift, tone);
    }
  }
}

function helipad(flat: Flat, x: number, z: number, radius: number) {
  const ring: Vector2[] = [];
  for (let k = 0; k < discSteps; k++) {
    const t = (k / discSteps) * Math.PI * 2;
    ring.push(new Vector2(x + Math.cos(t) * radius, z + Math.sin(t) * radius));
  }
  flat.polygon(ring, paintLift, paint(padWhite, paintCode));
  const arm = radius * 0.55;
  const thick = radius * 0.17;
  for (const [hx, hz] of [
    [arm, thick],
    [thick, arm],
  ] as const)
    flat.polygon(
      [
        new Vector2(x - hx, z - hz),
        new Vector2(x + hx, z - hz),
        new Vector2(x + hx, z + hz),
        new Vector2(x - hx, z + hz),
      ],
      crossLift + (hx > hz ? 0 : 0.002),
      paint(padRed, paintCode),
    );
}

type Point = [number, number];

class Boxes {
  readonly solid = new Builder(3);

  constructor(private readonly ground: Ground) {}

  put(
    p: Point,
    along: Point,
    low: number,
    size: [number, number, number],
    colour: Colour,
  ) {
    const [ax, az] = along;
    box(
      this.solid,
      [p[0], low + size[1] / 2, p[1]],
      [size[0] / 2, size[1] / 2, size[2] / 2],
      [[ax, 0, az], up, [-az, 0, ax]],
      paint(colour),
    );
  }

  cabin(p: Point, along: Point, l: number, w: number, seed: number) {
    const base = this.ground(...p);
    const tone = pick(cabinTones, seeded(seed));
    const high = seed % 7 === 0 ? 4.4 : 2.9;
    this.put(p, along, base - sink, [l, high + sink, w], tone);
    this.put(p, along, base + high, [l + 0.3, 0.18, w + 0.3], roofGrey);
    const plant = offset(p, along, l * 0.22, 0);
    this.put(plant, along, base + high + 0.18, [1.9, 0.37, 1.4], steel);
    this.put(plant, along, base + high + 0.55, [1.53, 0.07, 1.11], glassDark);
    for (const side of [-1, 1])
      for (let u = -l / 2 + 2; u < l / 2 - 1; u += 3.2)
        this.put(
          offset(p, along, u, side * (w / 2 + 0.03)),
          along,
          base + 1.1,
          [1.2, 0.9, 0.08],
          glassDark,
        );
    this.put(
      offset(p, along, l / 2 + 0.03, 0),
      along,
      base,
      [0.08, 2.1, 0.95],
      steel,
    );
  }

  vehicle(p: Point, along: Point, l: number, w: number, trailer: boolean) {
    const base = this.ground(...p);
    const shape = trailer ? trailerShape : vanShape;
    const { deck, body, cab } = shape;
    for (const u of [-l / 2 + 1, l / 2 - 1.2])
      this.put(
        offset(p, along, u, 0),
        along,
        base - 0.05,
        [0.9, deck + 0.05, w - 0.1],
        tyre,
      );
    this.put(
      offset(p, along, -cab / 2, 0),
      along,
      base + deck,
      [l - cab, body, w],
      white,
    );
    if (cab > 0)
      this.put(
        offset(p, along, l / 2 - cab / 2, 0),
        along,
        base + deck,
        [cab - 0.2, 2.2, w - 0.1],
        white,
      );
    this.put(
      offset(p, along, l / 2 - shape.glass, 0),
      along,
      base + deck + shape.glassHigh,
      [shape.glassDeep, shape.glassTall, w + shape.glassWide],
      glassDark,
    );
  }

  container(p: Point, along: Point, l: number, w: number, seed: number) {
    const base = this.ground(...p);
    this.put(
      p,
      along,
      base - sink,
      [l, boxHigh + sink, w],
      pick(boxTones, seeded(seed)),
    );
    if (seed % 3 === 0)
      this.put(
        p,
        along,
        base + boxHigh,
        [l, boxHigh, w],
        pick(boxTones, seeded(seed + 5)),
      );
  }

  wall(a: Vector2, b: Vector2) {
    const span = a.distanceTo(b);
    if (span < 0.1) return;
    const dir = b.clone().sub(a).normalize();
    const along: Point = [dir.x, dir.y];
    const pieces = Math.ceil(span / piece);
    for (let k = 0; k < pieces; k++) {
      const mid = a.clone().lerp(b, (k + 0.5) / pieces);
      const at: Point = [mid.x, mid.y];
      const base = this.ground(...at);
      const l = span / pieces + wallThick;
      this.put(
        at,
        along,
        base - sink,
        [l, wallHigh + sink, wallThick],
        wallTone,
      );
      this.put(
        at,
        along,
        base + wallHigh,
        [l + 0.1, 0.12, wallThick + 0.12],
        copingTone,
      );
    }
  }
}

function offset(p: Point, along: Point, u: number, c: number): Point {
  return [
    p[0] + along[0] * u - along[1] * c,
    p[1] + along[1] * u + along[0] * c,
  ];
}

function paveYards(flat: Flat, yards: Yard[]) {
  for (const yard of yards) {
    const ring = ringOf(yard.ring);
    const tone = yardTone[yard.kind] ?? padWhite;
    const code = yardCode[yard.kind] ?? 0;
    if (ring.length >= 3) flat.polygon(ring, yardLift, paint(tone, code));
  }
}

function placeBoxes(boxes: Boxes, list: Support["boxes"]) {
  list.forEach(([x, z, l, w, angle, kind], index) => {
    const turn = (angle * Math.PI) / 180;
    const along: Point = [Math.sin(turn), Math.cos(turn)];
    const p: Point = [x, z];
    if (kind === "cabin") boxes.cabin(p, along, l, w, index);
    else if (kind === "shed") boxes.cabin(p, along, l, w, 7);
    else if (kind === "container") boxes.container(p, along, l, w, index);
    else boxes.vehicle(p, along, l, w, kind === "trailer");
  });
}

function buildWalls(boxes: Boxes, walls: number[][]) {
  for (const line of walls)
    for (let i = 0; i + 1 < line.length / 2; i++)
      boxes.wall(
        new Vector2(line[i * 2] ?? 0, line[i * 2 + 1] ?? 0),
        new Vector2(line[i * 2 + 2] ?? 0, line[i * 2 + 3] ?? 0),
      );
}

function grown(ring: Vector2[], by: number): Vector2[] {
  return ring.map((p, i) => {
    const before = ring[(i + ring.length - 1) % ring.length] ?? p;
    const after = ring[(i + 1) % ring.length] ?? p;
    const tangent = after.clone().sub(before).normalize();
    return p.clone().add(new Vector2(tangent.y, -tangent.x).multiplyScalar(by));
  });
}

export function oasisPonds(ponds: number[][], ground: Ground): Part[] {
  const rim = new Flat(ground);
  const water = new Flat(ground);
  for (const flat of ponds) {
    const ring = ringOf(flat);
    if (ring.length < 3) continue;
    rim.polygon(grown(ring, pondRim), yardLift, paint(rimTone, 0));
    water.polygon(ring, pondLift, paint(pondTone, 0));
  }
  return [
    rim.mesh.part("pond rims", "track oasis yard"),
    water.mesh.part("ponds", "track oasis pond"),
  ];
}

export function oasisSupport(
  support: Support | undefined,
  ground: Ground,
): Part[] {
  const flat = new Flat(ground);
  const boxes = new Boxes(ground);
  paveYards(flat, support?.yards ?? []);
  for (const [x, z, radius] of support?.helipads ?? [])
    helipad(flat, x, z, radius);
  placeBoxes(boxes, support?.boxes ?? []);
  buildWalls(boxes, support?.walls ?? []);
  return [
    flat.mesh.part("support yards", "track oasis yard"),
    boxes.solid.part("support yard props", "track oasis facade"),
  ];
}
