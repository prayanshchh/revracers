import { ShapeUtils, Vector2 } from "three";
import { hallFronts } from "./hall-fronts.ts";
import { tiledRoof } from "./tiled-roof.ts";
import { box, Builder, type Part, up } from "./training-layout.ts";

export interface OasisBuilding {
  ring: number[];
  height: number;
  style?: string;
  kind?: string;
}

type Colour = [number, number, number];
type Ground = (x: number, z: number) => number;

export interface Suburb {
  walls: Colour[];
  cladding: Colour[];
  roof: Colour;
  merlons: number;
  archedFrom: number;
  hallFrom: number;
  pipes: number;
  coolers: number;
  lamps: boolean;
  tiled?: number;
  worked?: boolean;
}

const facadeCode = {
  plain: 0,
  stucco: 1,
  cladding: 2,
  glass: 3,
  lamp: 4,
  fabric: 5,
  solar: 7,
  arched: 8,
};

const sands: Colour[] = [
  [0.5, 0.37, 0.22],
  [0.58, 0.46, 0.3],
  [0.45, 0.33, 0.2],
  [0.62, 0.55, 0.43],
  [0.54, 0.41, 0.26],
];
const roofRed: Colour = [0.42, 0.05, 0.04];
const cladding: Colour[] = [
  [0.62, 0.6, 0.56],
  [0.55, 0.47, 0.36],
  [0.7, 0.69, 0.66],
];
const hangarTones: Colour[] = [
  [0.55, 0.45, 0.32],
  [0.5, 0.42, 0.31],
];
const roofTone: Colour = [0.6, 0.57, 0.52];
const plantTone: Colour = [0.5, 0.5, 0.49];
const tankTone: Colour = [0.72, 0.72, 0.7];
const doorTone: Colour = [0.06, 0.065, 0.07];
const shadeTone: Colour = [0.11, 0.115, 0.125];
const tentTone: Colour = [0.8, 0.79, 0.76];
const steelTone: Colour = [0.34, 0.35, 0.36];
const lampTone: Colour = [1, 0.78, 0.52];

const gulf: Suburb = {
  walls: sands,
  cladding,
  roof: roofTone,
  merlons: 0.4,
  archedFrom: 600,
  hallFrom: Infinity,
  pipes: 0.17,
  coolers: 0.2,
  lamps: true,
};

const sink = 0.4;
const parapetDrop = 0.9;
const copingRise = 0.22;
const copingWide = 0.5;
const merlonEvery = 1.7;
const merlonWide = 0.85;
const merlonRise = 0.75;
const plantArea = 160;
const plantMost = 9;
const stairArea = 320;
const windowBay = 3.4;
const doorWide = 2;
const doorHigh = 2.5;
const canopyDeep = 1.6;
const lampEvery = 16;
const lampHigh = 3.6;
const archSteps = 14;
const vaultShoulder = 0.42;
const ribEvery = 6;
const carportPost = 0.14;
const carportBay = 5.5;
const solarFrom = 60;
const solarTilt = 0.12;
const solarTone: Colour = [0.05, 0.08, 0.17];
const tentRidge = 2.4;
const wallPiece = 40;
const bowlSteps = 16;
const bowlReach = 0.78;
const bowlWall: Colour = [0.6, 0.5, 0.37];
const bowlSeat: Colour = [0.78, 0.74, 0.65];
const bowlAisle: Colour = [0.72, 0.68, 0.6];
const bowlFloor: Colour = [0.2, 0.2, 0.21];
const plantReach = 150;
const aisleEvery = 4;
const aisleWide = 2;
const crossAisle = 8;
const aisleTone: Colour = [0.22, 0.21, 0.2];
const stageHouse: [number, number, number] = [18, 13, 20];
const stageRoof: Colour = [0.82, 0.81, 0.78];

export function seeded(index: number): number {
  const x = Math.sin(index * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

export function pick<T>(list: T[], roll: number): T {
  const item = list[Math.floor(roll * list.length) % list.length];
  if (item === undefined) throw new Error("empty palette");
  return item;
}

function paint(colour: Colour, code: number, top = 0, lot = 0): number[][] {
  return [
    [0, 0],
    [colour[0], colour[1]],
    [colour[2], lot * 1000 + code * 100 + Math.min(top, 99)],
  ];
}

export function ringOf(flat: number[]): Vector2[] {
  const out: Vector2[] = [];
  for (let i = 0; i + 1 < flat.length; i += 2)
    out.push(new Vector2(flat[i] ?? 0, flat[i + 1] ?? 0));
  return ShapeUtils.isClockWise(out) ? out.reverse() : out;
}

function insideRing(ring: Vector2[], x: number, z: number): boolean {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i];
    const b = ring[j];
    if (!a || !b) continue;
    if (
      a.y > z !== b.y > z &&
      x < ((b.x - a.x) * (z - a.y)) / (b.y - a.y) + a.x
    )
      hit = !hit;
  }
  return hit;
}

interface Oriented {
  centre: Vector2;
  along: Vector2;
  across: Vector2;
  length: number;
  width: number;
}

function oriented(ring: Vector2[]): Oriented {
  let along = new Vector2(1, 0);
  let reach = 0;
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length] ?? a;
    const edge = b.clone().sub(a);
    if (edge.length() > reach) {
      reach = edge.length();
      along = edge.normalize();
    }
  });
  const across = new Vector2(-along.y, along.x);
  let [a0, a1, c0, c1] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const p of ring) {
    a0 = Math.min(a0, p.dot(along));
    a1 = Math.max(a1, p.dot(along));
    c0 = Math.min(c0, p.dot(across));
    c1 = Math.max(c1, p.dot(across));
  }
  const centre = along
    .clone()
    .multiplyScalar((a0 + a1) / 2)
    .add(across.clone().multiplyScalar((c0 + c1) / 2));
  return { centre, along, across, length: a1 - a0, width: c1 - c0 };
}

class Site {
  readonly walls = new Builder(3);
  readonly solid = new Builder(3);
  readonly glow = new Builder(3);
  lot = 0;

  constructor(
    readonly look: Suburb,
    readonly ground: Ground,
  ) {}

  wall(
    ring: Vector2[],
    low: number,
    high: number,
    colour: Colour,
    code: number,
  ) {
    let run = 0;
    const finish = (u: number, v: number) => {
      const out = paint(colour, code, high - low, this.lot);
      out[0] = [u, v];
      return out;
    };
    ring.forEach((a, i) => {
      const b = ring[(i + 1) % ring.length] ?? a;
      const span = a.distanceTo(b);
      if (span < 0.05) return;
      const normal = [(b.y - a.y) / span, 0, -(b.x - a.x) / span];
      const pieces = Math.ceil(span / wallPiece);
      for (let k = 0; k < pieces; k++) {
        const p = a.clone().lerp(b, k / pieces);
        const q = a.clone().lerp(b, (k + 1) / pieces);
        const u0 = run + (span * k) / pieces;
        const u1 = run + (span * (k + 1)) / pieces;
        const first = this.walls.count;
        this.walls.vertex([p.x, low, p.y], normal, finish(u0, -sink));
        this.walls.vertex([p.x, high, p.y], normal, finish(u0, high - low));
        this.walls.vertex([q.x, high, q.y], normal, finish(u1, high - low));
        this.walls.vertex([q.x, low, q.y], normal, finish(u1, -sink));
        this.walls.quad(first, first + 1, first + 2, first + 3);
      }
      run += span;
    });
  }

  terrace(outer: Vector2[], inner: Vector2[], height: number, colour: Colour) {
    const faces = ShapeUtils.triangulateShape(outer, [inner]);
    const points = [...outer, ...inner];
    for (const [a = 0, b = 0, c = 0] of faces) {
      const pa = points[a];
      const pb = points[b];
      const pc = points[c];
      if (pa && pb && pc) this.facet(pa, pb, pc, height, colour);
    }
  }

  roof(ring: Vector2[], height: number, colour: Colour) {
    for (const [a = 0, b = 0, c = 0] of ShapeUtils.triangulateShape(ring, [])) {
      const pa = ring[a];
      const pb = ring[b];
      const pc = ring[c];
      if (pa && pb && pc) this.facet(pa, pb, pc, height, colour);
    }
  }

  block(
    centre: [number, number, number],
    size: [number, number, number],
    along: Vector2,
    colour: Colour,
    code = facadeCode.plain,
  ) {
    const target = code === facadeCode.lamp ? this.glow : this.solid;
    box(
      target,
      centre,
      [size[0] / 2, size[1] / 2, size[2] / 2],
      [[along.x, 0, along.y], up, [-along.y, 0, along.x]],
      paint(colour, code),
    );
  }

  edgeBlock(
    a: Vector2,
    b: Vector2,
    height: number,
    rise: number,
    deep: number,
    colour: Colour,
    out = 0,
  ) {
    const span = a.distanceTo(b);
    if (span < 0.05) return;
    const along = b.clone().sub(a).normalize();
    const normal = new Vector2(along.y, -along.x).multiplyScalar(out);
    const pieces = Math.ceil(span / wallPiece);
    for (let k = 0; k < pieces; k++) {
      const mid = a
        .clone()
        .lerp(b, (k + 0.5) / pieces)
        .add(normal);
      const extra = k === 0 || k === pieces - 1 ? deep / 2 : 0;
      this.block(
        [mid.x, height + rise / 2, mid.y],
        [span / pieces + extra, rise, deep],
        along,
        colour,
      );
    }
  }

  facet(a: Vector2, b: Vector2, c: Vector2, height: number, colour: Colour) {
    const ab = a.distanceTo(b);
    const bc = b.distanceTo(c);
    const ca = c.distanceTo(a);
    const longest = Math.max(ab, bc, ca);
    if (longest > wallPiece) {
      if (longest === ab) {
        const m = a.clone().lerp(b, 0.5);
        this.facet(a, m, c, height, colour);
        this.facet(m, b, c, height, colour);
      } else if (longest === bc) {
        const m = b.clone().lerp(c, 0.5);
        this.facet(a, b, m, height, colour);
        this.facet(a, m, c, height, colour);
      } else {
        const m = c.clone().lerp(a, 0.5);
        this.facet(a, b, m, height, colour);
        this.facet(m, b, c, height, colour);
      }
      return;
    }
    const first = this.solid.count;
    const finish = paint(colour, facadeCode.plain);
    for (const p of [a, b, c])
      this.solid.vertex([p.x, height, p.y], up, finish);
    const turn = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
    if (turn > 0) this.solid.index.push(first, first + 2, first + 1);
    else this.solid.index.push(first, first + 1, first + 2);
  }
}

function crenellate(site: Site, ring: Vector2[], top: number, colour: Colour) {
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length] ?? a;
    const span = a.distanceTo(b);
    const count = Math.floor(span / merlonEvery);
    if (count < 2) return;
    const along = b.clone().sub(a).normalize();
    const step = span / count;
    for (let k = 0; k < count; k++) {
      const at = a.clone().add(along.clone().multiplyScalar(step * (k + 0.5)));
      site.block(
        [at.x, top + merlonRise / 2, at.y],
        [merlonWide, merlonRise, 0.4],
        along,
        colour,
      );
    }
  });
}

function addDish(
  site: Site,
  ring: Vector2[],
  frame: Oriented,
  y: number,
  seed: number,
) {
  const p = frame.centre
    .clone()
    .addScaledVector(frame.across, -frame.width * 0.28);
  if (seeded(seed + 21) > 0.27 && insideRing(ring, p.x, p.y))
    dish(site, p, y, frame.along);
}
function dish(site: Site, p: Vector2, roof: number, along: Vector2) {
  const at = (r: number, a: number, h: number) => [
    p.x + Math.cos(a) * r,
    roof + h + Math.sin(a) * r * 0.62,
    p.y + Math.sin(a) * r,
  ];
  const first = site.solid.count;
  const paintDish = paint(tankTone, facadeCode.plain);
  site.solid.vertex(at(0, 0, 1.34), [0, 1, 0], paintDish);
  for (let k = 0; k <= 16; k++) {
    const a = (k * Math.PI) / 8;
    site.solid.vertex(at(0.81, a, 1.61), [0, 0.85, -0.52], paintDish);
    if (k > 0) site.solid.index.push(first, first + k + 1, first + k);
  }
  site.block([p.x, roof + 0.74, p.y], [0.122, 1.48, 0.122], along, steelTone);
  site.block([p.x, roof + 1.79, p.y], [0.043, 0.85, 0.043], along, shadeTone);
  site.block([p.x, roof + 2.162, p.y], [0.11, 0.18, 0.16], along, steelTone);
}

function vents(
  site: Site,
  p: Vector2,
  along: Vector2,
  y: number,
  tank: boolean,
) {
  const at = (x: number, z: number, h: number): [number, number, number] => [
    p.x + x * along.x - z * along.y,
    y + h,
    p.y + x * along.y + z * along.x,
  ];
  if (tank) {
    for (const h of [0.58, 1.65])
      site.block(at(0, 0, h), [1.53, 0.071, 1.53], along, steelTone);
    site.block(at(0, 0, 1.86), [0.39, 0.14, 0.39], along, plantTone);
  } else {
    for (let i = 0; i < 5; i++)
      site.block(
        at(0, 0.568, 0.2 + i * 0.151),
        [1.41, 0.062, 0.044],
        along,
        shadeTone,
      );
    site.block(at(0, 0, 1.11), [1.19, 0.042, 0.76], along, steelTone);
  }
}
function rooftop(
  site: Site,
  ring: Vector2[],
  roof: number,
  size: number,
  seed: number,
) {
  const frame = oriented(ring);
  const count = Math.min(plantMost, Math.max(1, Math.round(size / plantArea)));
  let placed = 0;
  for (let k = 0; k < count * 6 && placed < count; k++) {
    const u = (seeded(seed + k * 3.1) - 0.5) * frame.length * 0.8;
    const v = (seeded(seed + k * 5.7) - 0.5) * frame.width * 0.8;
    const p = frame.centre
      .clone()
      .add(frame.along.clone().multiplyScalar(u))
      .add(frame.across.clone().multiplyScalar(v));
    if (!insideRing(ring, p.x, p.y)) continue;
    const tank = seeded(seed + k * 9.3) < 0.3;
    const size3: [number, number, number] = tank
      ? [1.5, 1.4, 1.5]
      : [1.6, 1.1, 1.1];
    site.block(
      [p.x, roof + size3[1] / 2 + (tank ? 0.4 : 0), p.y],
      size3,
      frame.along,
      tank ? tankTone : plantTone,
    );
    if (tank)
      site.block(
        [p.x, roof + 0.2, p.y],
        [1.3, 0.4, 1.3],
        frame.along,
        steelTone,
      );
    vents(site, p, frame.along, roof, tank);
    placed++;
  }
  addDish(site, ring, frame, roof, seed);
  if (size > stairArea) {
    const p = frame.centre
      .clone()
      .add(frame.along.clone().multiplyScalar(frame.length * 0.22));
    if (insideRing(ring, p.x, p.y))
      site.block(
        [p.x, roof + 1.4, p.y],
        [3.2, 2.8, 3.6],
        frame.along,
        roofTone,
      );
  }
}

function frontage(
  site: Site,
  ring: Vector2[],
  base: number,
  top: number,
  colour: Colour,
) {
  let best = 0;
  let longest = -1;
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length] ?? a;
    if (a.distanceTo(b) > longest) {
      longest = a.distanceTo(b);
      best = i;
    }
  });
  const a = ring[best];
  const b = ring[(best + 1) % ring.length];
  if (!a || !b || longest < 4) return;
  const along = b.clone().sub(a).normalize();
  const normal = new Vector2(along.y, -along.x);
  const mid = a.clone().add(b).multiplyScalar(0.5);
  const door = mid.clone().add(normal.clone().multiplyScalar(0.06));
  site.block(
    [door.x, base + doorHigh / 2, door.y],
    [doorWide, doorHigh, 0.12],
    along,
    doorTone,
  );
  const lip = mid.clone().add(normal.clone().multiplyScalar(canopyDeep / 2));
  site.block(
    [lip.x, base + doorHigh + 0.35, lip.y],
    [doorWide + 1.6, 0.18, canopyDeep],
    along,
    colour,
  );
  if (!site.look.lamps) return;
  let at = 0;
  ring.forEach((p, i) => {
    const q = ring[(i + 1) % ring.length] ?? p;
    const span = p.distanceTo(q);
    const dir = q.clone().sub(p).normalize();
    const out = new Vector2(dir.y, -dir.x).multiplyScalar(0.12);
    for (let d = (lampEvery - at) % lampEvery; d < span; d += lampEvery) {
      const spot = p.clone().add(dir.clone().multiplyScalar(d)).add(out);
      site.block(
        [spot.x, base + Math.min(lampHigh, top - 0.6), spot.y],
        [0.34, 0.16, 0.2],
        dir,
        lampTone,
        facadeCode.lamp,
      );
    }
    at = (at + span) % lampEvery;
  });
}

function faded(colour: Colour, seed: number): Colour {
  const tone = 0.93 + 0.14 * seeded(seed + 5);
  const warmth = (seeded(seed + 9) - 0.5) * 0.05;
  return [
    colour[0] * tone * (1 + warmth),
    colour[1] * tone,
    colour[2] * tone * (1 - warmth),
  ];
}

function coolerUnit(
  site: Site,
  at: (along: number, out: number) => Vector2,
  high: number,
  dir: Vector2,
) {
  const body = at(0, 0.27);
  site.block([body.x, high, body.y], [0.86, 0.58, 0.32], dir, plantTone);
  const fan = at(-0.13, 0.436);
  site.block([fan.x, high, fan.y], [0.44, 0.44, 0.02], dir, shadeTone);
  for (const u of [-0.3, 0.3]) {
    const arm = at(u, 0.21);
    site.block([arm.x, high - 0.32, arm.y], [0.04, 0.05, 0.42], dir, steelTone);
  }
  const hose = at(0.38, 0.05);
  site.block([hose.x, high - 0.62, hose.y], [0.04, 0.9, 0.05], dir, tankTone);
}

function wallServices(
  site: Site,
  ring: Vector2[],
  base: number,
  top: number,
  colour: Colour,
  seed: number,
) {
  const high = top - base;
  const pipe: Colour = [colour[0] * 0.86, colour[1] * 0.86, colour[2] * 0.87];
  let run = 0;
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length] ?? a;
    const span = a.distanceTo(b);
    const dir = b.clone().sub(a).normalize();
    const out = new Vector2(dir.y, -dir.x);
    const first = Math.ceil(run / windowBay);
    for (let k = first; k * windowBay < run + span - 0.5; k++) {
      const d = k * windowBay - run;
      if (d < 0.5) continue;
      const at = (u: number, w: number) =>
        a
          .clone()
          .addScaledVector(dir, d + u)
          .addScaledVector(out, w);
      const roll = seeded(seed + k * 2.71 + i * 0.37);
      if (roll < site.look.pipes) {
        const p = at(0, 0.09);
        const foot = 0.25 + roll;
        site.block(
          [p.x, base + (high - 0.3 + foot) / 2, p.y],
          [0.11, high - 0.3 - foot, 0.11],
          dir,
          pipe,
        );
        const head = at(0, 0.13);
        site.block([head.x, top - 0.36, head.y], [0.3, 0.26, 0.22], dir, pipe);
      } else if (roll > 1 - site.look.coolers && high > 4) {
        const floors = Math.max(1, Math.floor((high - 1.6) / 3.9));
        const floor = Math.floor(seeded(seed + k * 1.9) * (floors + 1));
        coolerUnit(site, at, base + floor * 3.9 + 0.62 + roll * 0.2, dir);
      }
    }
    run += span;
  });
}

function bowl(
  site: Site,
  building: OasisBuilding,
  ring: Vector2[],
  base: number,
) {
  let focus = ring[0] ?? new Vector2();
  for (const p of ring) if (p.x > focus.x) focus = p;
  const centre = ring
    .reduce((sum, p) => sum.add(p), new Vector2())
    .multiplyScalar(1 / ring.length);
  const stage = centre.clone().lerp(focus, 0.55);
  const shrink = (t: number) => ring.map((p) => p.clone().lerp(stage, t));
  const top = base + building.height;
  site.wall(ring, base - sink, top, bowlWall, facadeCode.stucco);
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length] ?? a;
    site.edgeBlock(a, b, top, copingRise, copingWide, bowlSeat);
  });
  for (let k = 0; k < bowlSteps; k++) {
    const outer = shrink((k / bowlSteps) * bowlReach);
    const inner = shrink(((k + 1) / bowlSteps) * bowlReach);
    const high = top - (building.height - 1) * (k / bowlSteps);
    const low = top - (building.height - 1) * ((k + 1) / bowlSteps);
    site.terrace(outer, inner, high, k === crossAisle ? aisleTone : bowlSeat);
    site.wall(inner, low, high, bowlAisle, facadeCode.plain);
    aisles(site, outer, inner, high);
  }
  site.roof(shrink(bowlReach), base + 1, bowlFloor);
  const toward = focus.clone().sub(stage).normalize();
  const house = stage
    .clone()
    .add(toward.clone().multiplyScalar(stageHouse[0] / 2));
  site.block(
    [house.x, base + stageHouse[1] / 2, house.y],
    [stageHouse[0], stageHouse[1] + 0.8, stageHouse[2]],
    toward,
    bowlWall,
    facadeCode.stucco,
  );
  site.block(
    [house.x, base + stageHouse[1] + 0.5, house.y],
    [stageHouse[0] + 2, 0.6, stageHouse[2] + 2],
    toward,
    stageRoof,
    facadeCode.fabric,
  );
}

function aisles(site: Site, outer: Vector2[], inner: Vector2[], high: number) {
  for (let i = 0; i < outer.length; i += aisleEvery) {
    const a = outer[i];
    const b = inner[i];
    if (!a || !b || a.distanceTo(b) < 0.2) continue;
    const mid = a.clone().add(b).multiplyScalar(0.5);
    site.block(
      [mid.x, high + 0.03, mid.y],
      [a.distanceTo(b), 0.08, aisleWide],
      b.clone().sub(a).normalize(),
      aisleTone,
    );
  }
}

function tileable(look: Suburb, ring: Vector2[], frame: Oriented): boolean {
  const { length, width } = frame;
  const filled = Math.abs(ShapeUtils.area(ring)) / (length * width);
  return width < (look.tiled ?? 0) && ring.length === 4 && filled > 0.86;
}

function battlemented(look: Suburb, size: number, seed: number): boolean {
  if (size > look.archedFrom) return true;
  return size > 150 && seeded(seed + 7) < look.merlons;
}

function stuccoBlock(
  site: Site,
  building: OasisBuilding,
  ring: Vector2[],
  base: number,
  seed: number,
) {
  const size = Math.abs(ShapeUtils.area(ring));
  const colour = faded(pick(site.look.walls, seeded(seed)), seed);
  const frame = oriented(ring);
  const tiled = tileable(site.look, ring, frame);
  const top = base + building.height - (tiled ? parapetDrop : 0);
  const arched = size > site.look.archedFrom;
  site.wall(
    ring,
    base - sink,
    top,
    colour,
    arched ? facadeCode.arched : facadeCode.stucco,
  );
  if (tiled) {
    tiledRoof(site, frame, top, {
      walls: colour,
      roll: (salt) => seeded(seed + salt),
    });
    frontage(site, ring, base, top, colour);
    wallServices(site, ring, base, top, colour, seed);
    return;
  }
  const service = building.style === "kiosk" && seeded(seed + 3) < 0.5;
  const trim: Colour = service
    ? roofRed
    : [colour[0] * 1.12, colour[1] * 1.12, colour[2] * 1.12];
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length] ?? a;
    site.edgeBlock(a, b, top, copingRise, copingWide, trim);
    site.edgeBlock(
      a,
      b,
      base - sink,
      0.6 + sink,
      0.25,
      [colour[0] * 0.8, colour[1] * 0.78, colour[2] * 0.76],
      0.05,
    );
  });
  if (battlemented(site.look, size, seed))
    crenellate(site, ring, top + copingRise, trim);
  const roof = top - parapetDrop;
  site.roof(ring, roof, site.look.roof);
  if (size > 40 && frame.length < plantReach)
    rooftop(site, ring, roof, size, seed);
  frontage(site, ring, base, top, trim);
  wallServices(site, ring, base, top, colour, seed);
}

function cladHall(
  site: Site,
  building: OasisBuilding,
  ring: Vector2[],
  base: number,
  seed: number,
) {
  const size = Math.abs(ShapeUtils.area(ring));
  const colour = faded(pick(site.look.cladding, seeded(seed)), seed);
  const top = base + building.height;
  site.wall(ring, base - sink, top, colour, facadeCode.cladding);
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length] ?? a;
    site.edgeBlock(a, b, top, 0.4, 0.45, site.look.roof);
  });
  site.roof(ring, top - 0.2, site.look.roof);
  if (oriented(ring).length < plantReach)
    rooftop(site, ring, top - 0.2, size, seed);
  frontage(site, ring, base, top, colour);
  if (site.look.worked)
    hallFronts(
      { site, base, high: building.height, colour, ground: site.ground },
      ring,
      (salt) => seeded(seed + salt),
    );
  else wallServices(site, ring, base, top, colour, seed);
}

function hangar(
  site: Site,
  building: OasisBuilding,
  ring: Vector2[],
  base: number,
  seed: number,
) {
  const { centre, along, across, length, width } = oriented(ring);
  const colour = pick(hangarTones, seeded(seed));
  const shoulder = building.height * vaultShoulder;
  const rise = building.height - shoulder;
  const section: [number, number][] = [];
  for (let k = 0; k <= archSteps; k++) {
    const t = Math.PI * (k / archSteps);
    section.push([(-Math.cos(t) * width) / 2, shoulder + Math.sin(t) * rise]);
  }
  const at = (u: number, c: number) =>
    centre
      .clone()
      .add(along.clone().multiplyScalar(u))
      .add(across.clone().multiplyScalar(c));
  const ends = [-length / 2, length / 2];
  const pieces = Math.ceil(length / wallPiece);
  const columns = pieces + 1;
  const first = site.walls.count;
  section.forEach(([c, h], k) => {
    const prev = section[Math.max(0, k - 1)] ?? [c, h];
    const next = section[Math.min(archSteps, k + 1)] ?? [c, h];
    const slope = new Vector2(next[0] - prev[0], next[1] - prev[1]).normalize();
    const normal = [across.x * -slope.y, slope.x, across.y * -slope.y];
    for (let j = 0; j < columns; j++) {
      const u = -length / 2 + (length * j) / pieces;
      const p = at(u, c);
      const out = paint(colour, facadeCode.cladding, 99);
      out[0] = [u, (k * width) / archSteps];
      site.walls.vertex([p.x, base + h, p.y], normal, out);
    }
  });
  site.walls.grid(archSteps + 1, columns, first);
  for (const [sign, u] of [
    [-1, ends[0] ?? 0],
    [1, ends[1] ?? 0],
  ] as const) {
    const start = site.walls.count;
    const normal = [along.x * sign, 0, along.y * sign];
    const ground = at(u, 0);
    const finish = (c: number, h: number) => {
      const out = paint(colour, facadeCode.cladding, 99);
      out[0] = [c, h];
      return out;
    };
    site.walls.vertex([ground.x, base - sink, ground.y], normal, finish(0, 0));
    for (const [c, h] of section) {
      const p = at(u, c);
      site.walls.vertex([p.x, base + h, p.y], normal, finish(c, h));
    }
    const lowLeft = at(u, -width / 2);
    const lowRight = at(u, width / 2);
    site.walls.vertex(
      [lowLeft.x, base - sink, lowLeft.y],
      normal,
      finish(-width / 2, 0),
    );
    site.walls.vertex(
      [lowRight.x, base - sink, lowRight.y],
      normal,
      finish(width / 2, 0),
    );
    const left = start + section.length + 1;
    const right = left + 1;
    const fan = (a: number, b: number, c: number) => {
      if (sign > 0) site.walls.index.push(a, b, c);
      else site.walls.index.push(a, c, b);
    };
    fan(left, start + 1, start);
    for (let k = 0; k < archSteps; k++)
      fan(start, start + 1 + k, start + 2 + k);
    fan(start, start + 1 + archSteps, right);
    const door = at(u + sign * 0.08, 0);
    site.block(
      [door.x, base + shoulder * 0.95, door.y],
      [width * 0.62, shoulder * 1.9, 0.1],
      across,
      doorTone,
    );
  }
  for (let u = -length / 2 + ribEvery; u < length / 2; u += ribEvery) {
    for (const side of [-1, 1]) {
      const p = at(u, (side * width) / 2);
      site.block(
        [p.x, base + shoulder / 2, p.y],
        [0.3, shoulder, 0.45],
        along,
        steelTone,
      );
    }
  }
}

function solarDeck(site: Site, frame: Oriented, roof: number) {
  const { centre, along, across, length, width } = frame;
  const rise = width * solarTilt;
  const normal = [across.x * -solarTilt, 1, across.y * -solarTilt];
  const pieces = Math.ceil(length / wallPiece);
  for (let k = 0; k < pieces; k++) {
    const u0 = -length / 2 + (length * k) / pieces;
    const u1 = -length / 2 + (length * (k + 1)) / pieces;
    const first = site.walls.count;
    for (const [u, c] of [
      [u0, -width / 2],
      [u0, width / 2],
      [u1, width / 2],
      [u1, -width / 2],
    ] as const) {
      const p = centre
        .clone()
        .add(along.clone().multiplyScalar(u))
        .add(across.clone().multiplyScalar(c));
      const out = paint(solarTone, facadeCode.solar, 99);
      out[0] = [u, c];
      site.walls.vertex(
        [p.x, roof + (rise * (c + width / 2)) / width, p.y],
        normal,
        out,
      );
    }
    site.walls.quad(first, first + 1, first + 2, first + 3);
  }
}

function carport(
  site: Site,
  building: OasisBuilding,
  ring: Vector2[],
  base: number,
) {
  const { centre, along, across, length, width } = oriented(ring);
  const roof = base + building.height;
  site.block(
    [centre.x, roof, centre.y],
    [length, 0.14, width],
    along,
    shadeTone,
    facadeCode.fabric,
  );
  if (length > solarFrom) solarDeck(site, oriented(ring), roof + 0.08);
  for (let u = -length / 2 + 0.4; u <= length / 2; u += carportBay)
    for (const c of [-width / 2 + 0.4, width / 2 - 0.4]) {
      const p = centre
        .clone()
        .add(along.clone().multiplyScalar(u))
        .add(across.clone().multiplyScalar(c));
      site.block(
        [p.x, (base - sink + roof) / 2, p.y],
        [carportPost, roof - base + sink, carportPost],
        along,
        steelTone,
      );
    }
}

function marquee(
  site: Site,
  building: OasisBuilding,
  ring: Vector2[],
  base: number,
) {
  const { centre, along, across, length, width } = oriented(ring);
  const eave = base + building.height;
  site.wall(ring, base - sink, eave, tentTone, facadeCode.fabric);
  const first = site.solid.count;
  const at = (u: number, c: number, h: number): number[] => {
    const p = centre
      .clone()
      .add(along.clone().multiplyScalar(u))
      .add(across.clone().multiplyScalar(c));
    return [p.x, h, p.y];
  };
  const slope = Math.atan2(tentRidge, width / 2);
  for (const side of [-1, 1]) {
    const normal = [
      across.x * side * Math.sin(slope),
      Math.cos(slope),
      across.y * side * Math.sin(slope),
    ];
    const start = site.solid.count;
    const finish = paint(tentTone, facadeCode.fabric);
    site.solid.vertex(
      at(-length / 2, (side * width) / 2, eave),
      normal,
      finish,
    );
    site.solid.vertex(at(-length / 2, 0, eave + tentRidge), normal, finish);
    site.solid.vertex(at(length / 2, 0, eave + tentRidge), normal, finish);
    site.solid.vertex(at(length / 2, (side * width) / 2, eave), normal, finish);
    if (side > 0) site.solid.quad(start, start + 1, start + 2, start + 3);
    else site.solid.quad(start + 3, start + 2, start + 1, start);
  }
  for (const sign of [-1, 1]) {
    const start = site.solid.count;
    const normal = [along.x * sign, 0, along.y * sign];
    const finish = paint(tentTone, facadeCode.fabric);
    site.solid.vertex(
      at((sign * length) / 2, -width / 2, eave),
      normal,
      finish,
    );
    site.solid.vertex(
      at((sign * length) / 2, 0, eave + tentRidge),
      normal,
      finish,
    );
    site.solid.vertex(at((sign * length) / 2, width / 2, eave), normal, finish);
    if (sign > 0) site.solid.index.push(start, start + 2, start + 1);
    else site.solid.index.push(start, start + 1, start + 2);
  }
  if (site.solid.count === first) throw new Error("marquee not built");
}

export function oasisBuildings(
  buildings: OasisBuilding[],
  ground: Ground,
  look = gulf,
): Part[] {
  const site = new Site(look, ground);
  buildings.forEach((building, index) => {
    const ring = ringOf(building.ring);
    if (ring.length < 3) return;
    const base = Math.min(...ring.map((p) => ground(p.x, p.y)));
    const seed = index * 7.13 + ring.length;
    site.lot = Math.floor(seeded(seed + 11) * 64);
    if (building.kind === "carport") carport(site, building, ring, base);
    else if (building.kind === "marquee") marquee(site, building, ring, base);
    else if (building.style === "hangar")
      hangar(site, building, ring, base, seed);
    else if (building.style === "bowl") bowl(site, building, ring, base);
    else if (
      building.style === "hall" ||
      Math.abs(ShapeUtils.area(ring)) > look.hallFrom
    )
      cladHall(site, building, ring, base, seed);
    else stuccoBlock(site, building, ring, base, seed);
  });
  return [
    site.walls.part("oasis building walls", "track oasis facade"),
    site.solid.part("oasis building trim", "track oasis facade"),
    site.glow.part("oasis building lamps", "track oasis facade"),
  ];
}
