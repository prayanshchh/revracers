import { type Role, roles } from "./crowd-acts.ts";
import { chance } from "./crowd-chance.ts";
import type { Rail, StandPlan } from "./grandstand.ts";
import { insidePolygon } from "./venue-crowd.ts";

const rowDepth = 0.8;
const railStep = 0.62;
const railBack = 0.42;
const railShare = 0.34;
const stewardStep = 19;
const strollShare = 0.55;
const treadDrop = 0.12;
const mapCell = 2;
const bannerStep = 5.4;
const bannerDrop = 0.06;
const giantWide = [8, 14] as const;
const giantLift = 2.2;
const giantEvery = 55;
const giantsPerStand = 3;
const giantsMost = 16;
const giantRows = 9;
const giantAspect = 1.52;

export interface BannerSpot {
  a: number[];
  b: number[];
  seed: number;
}

export interface GiantSpot {
  corners: number[][];
  design: string;
  seed: number;
}

export interface StandLife {
  rows: number[];
  banners: BannerSpot[];
  giants: GiantSpot[];
}

interface Step {
  at: number[];
  toward: Spot;
}

type Spot = [number, number];

const ground = ([x, , z]: number[]): Spot => [x as number, z as number];

const placeOf = (
  plan: StandPlan,
  ...at: Parameters<StandPlan["at"]>
): [number, number] => ground(plan.at(...at));

function facing(
  plan: StandPlan,
  offset: number,
  lateral: number,
  height: number,
): Step {
  const at = plan.at(offset, lateral, height);
  const [x, z] = ground(at);
  const [ax, az] = placeOf(plan, offset, lateral - 1, height);
  return { at, toward: [ax - x, az - z] };
}

const row = (
  { at, toward: [fx, fz] }: Step,
  role: Role,
  slope = 0,
  span = 0,
): number[] => {
  const [x, z] = ground(at);
  return [x, -z, at[1] as number, roles[role], slope, fx, -fz, span];
};

function ordered(
  a: number[],
  b: number[],
  [tx, tz]: [number, number],
): { a: number[]; b: number[] } {
  const [ax, az] = ground(a);
  const [bx, bz] = ground(b);
  return (bx - ax) * tz - (bz - az) * tx > 0 ? { a, b } : { a: b, b: a };
}

const floorOf = (rail: Rail, a: number, lateral: number): number | null =>
  rail.floor ? rail.floor(a, lateral) : rail.height;

function leaning(plan: StandPlan, rail: Rail, out: StandLife): void {
  const lateral = rail.lateral + (rail.back ?? railBack);
  for (let a = 0.6; a < plan.span - 0.6; a += railStep) {
    const [x, z] = placeOf(plan, a, lateral, rail.height);
    const crowdy = chance(Math.floor(x / 7), Math.floor(z / 7), 61);
    if (chance(x, z, 62) > railShare * 2 * crowdy ** 1.4) continue;
    const floor = floorOf(rail, a, lateral);
    if (floor !== null)
      out.rows.push(...row(facing(plan, a, lateral, floor), "rail"));
  }
}

function stewards(plan: StandPlan, rail: Rail, out: StandLife): void {
  const lateral = rail.lateral + (rail.back ?? railBack) + 0.45;
  for (let a = stewardStep * 0.4; a < plan.span; a += stewardStep) {
    const floor = floorOf(rail, a, lateral);
    if (floor === null) continue;
    const step = facing(plan, a, lateral, floor);
    if (chance(...ground(step.at), 63) < 0.62)
      out.rows.push(...row(step, "steward"));
  }
}

function draped(plan: StandPlan, rail: Rail, out: StandLife): void {
  const lateral = rail.lateral - bannerDrop;
  for (let a = 0.4; a + 4.6 < plan.span; a += bannerStep) {
    const [x, z] = placeOf(plan, a, rail.lateral, 0);
    if (chance(x, z, 64) > 0.62) continue;
    const wide = 2.6 + 2.1 * chance(x, z, 65);
    const ends = ordered(
      plan.at(a, lateral, rail.height + rail.top),
      plan.at(a + wide, lateral, rail.height + rail.top),
      facing(plan, a, rail.lateral + railBack, 0).toward,
    );
    out.banners.push({ ...ends, seed: chance(x, z, 66) });
  }
}

function onStairs(plan: StandPlan, out: StandLife): void {
  const deep = (plan.rows - 1) * rowDepth;
  for (const offset of plan.aisles) {
    const [x, z] = placeOf(plan, offset, plan.front, 0);
    if (chance(x, z, 67) > strollShare) continue;
    const span = Math.min(deep, 3.5 + 6 * chance(x, z, 68));
    const from = plan.front + (deep - span) * chance(x, z, 69);
    const step = facing(
      plan,
      offset,
      from,
      plan.deck + (from - plan.front) * plan.rise - treadDrop,
    );
    const uphill: [number, number] = [-step.toward[0], -step.toward[1]];
    out.rows.push(
      ...row({ at: step.at, toward: uphill }, "walk", plan.rise, span),
    );
  }
}

const cellOf = (i: number, k: number) => i * 131072 + k;
const cellAt = (x: number, z: number) =>
  cellOf(Math.floor(x / mapCell), Math.floor(z / mapCell));

export interface Awning {
  outline: number[][];
  foot: number;
}

const around = [0, 1, -1].flatMap((a) => [0, 1, -1].map((b) => [a, b]));

function lengthwise(plan: StandPlan): number[] {
  const offsets: number[] = [];
  for (let a = 0; a < plan.span; a += mapCell) {
    const [x, z] = placeOf(plan, a, plan.front, 0);
    const next = Math.min(plan.span, a + mapCell);
    const [nx, nz] = placeOf(plan, next, plan.front, 0);
    const parts = Math.ceil(Math.hypot(nx - x, nz - z) / mapCell);
    for (let k = 0; k < parts; k++) offsets.push(a + ((next - a) * k) / parts);
  }
  return [...offsets, plan.span];
}

function outward(plan: StandPlan, offset: number, lateral: number): Spot {
  const { toward } = facing(plan, offset, lateral, 0);
  const from = Math.max(0, offset - 0.1);
  const [ax, az] = placeOf(plan, from, lateral, 0);
  const [bx, bz] = placeOf(plan, Math.min(plan.span, from + 0.2), lateral, 0);
  const [nx, nz] = [az - bz, bx - ax];
  const long = Math.hypot(nx, nz);
  const side = nx * toward[0] + nz * toward[1] < 0 ? -1 : 1;
  return [(side * nx) / long, (side * nz) / long];
}

export class StandMap {
  private readonly steel = new Map<number, number[]>();
  private readonly fronts = new Map<number, Spot>();

  constructor(plans: StandPlan[], awnings: Awning[] = []) {
    for (const plan of plans) this.seat(plan);
    for (const plan of plans) this.shelter(plan);
    for (const awning of awnings) this.spread(awning);
  }

  above(x: number, y: number, z: number): number {
    const feet = this.near(this.steel, x, z).flat();
    return feet.reduce(
      (room, foot) => (foot > y + 1 ? Math.min(room, foot - y) : room),
      Infinity,
    );
  }

  front(x: number, z: number): Spot | undefined {
    return this.near(this.fronts, x, z)[0];
  }

  private near<T>(cells: Map<number, T>, x: number, z: number): T[] {
    const [i, k] = [Math.floor(x / mapCell), Math.floor(z / mapCell)];
    return around.flatMap(([a = 0, b = 0]) => {
      const cell = cells.get(cellOf(i + a, k + b));
      return cell === undefined ? [] : [cell];
    });
  }

  private seat(plan: StandPlan): void {
    const back = plan.front + plan.rows * rowDepth;
    for (const a of lengthwise(plan))
      for (let d = plan.front; d <= back; d += mapCell) {
        this.fronts.set(cellAt(...placeOf(plan, a, d, 0)), outward(plan, a, d));
      }
  }

  private shelter(plan: StandPlan): void {
    const { roof } = plan;
    if (!roof) return;
    for (const a of lengthwise(plan))
      for (let d = roof.from; d <= roof.to; d += mapCell) {
        const [x = 0, y = 0, z = 0] = plan.at(a, d, roof.foot(a, d));
        this.hang(x, y, z);
      }
  }

  private spread({ outline, foot }: Awning): void {
    const [xs, zs] = [0, 1].map((k) => outline.map((point) => point[k] ?? 0));
    if (!xs || !zs) return;
    for (let x = Math.min(...xs); x <= Math.max(...xs); x += mapCell)
      for (let z = Math.min(...zs); z <= Math.max(...zs); z += mapCell)
        if (insidePolygon(outline, x, z)) this.hang(x, foot, z);
  }

  private hang(x: number, y: number, z: number): void {
    const key = cellAt(x, z);
    const known = this.steel.get(key);
    if (known) known.push(y);
    else this.steel.set(key, [y]);
  }
}

function covered(plan: StandPlan, design: string, middle: number): GiantSpot {
  const [x, z] = placeOf(plan, middle, plan.front, 0);
  const slope = Math.hypot(1, plan.rise);
  const deepest = ((plan.rows - 2) * rowDepth * slope) / 1.05;
  const [least, most] = giantWide;
  const wide = Math.min(
    least + (most - least) * chance(x, z, 71),
    deepest * giantAspect,
    plan.span - 2,
  );
  const deep = wide / giantAspect / slope;
  const spare = Math.max(0, (plan.rows - 2) * rowDepth - deep);
  const low = plan.front + rowDepth * 0.7 + spare * 0.55 * chance(x, z, 72);
  const from = Math.max(1, Math.min(plan.span - wide - 1, middle - wide / 2));
  const { toward } = facing(plan, from, low, 0);
  const corners = [0, deep].flatMap((up) => {
    const lateral = low + up;
    const height = plan.deck + (lateral - plan.front) * plan.rise + giantLift;
    const { a, b } = ordered(
      plan.at(from, lateral, height),
      plan.at(from + wide, lateral, height),
      toward,
    );
    return [a, b];
  });
  return { corners, design, seed: chance(x, z, 73) };
}

function giantsOver(
  plans: StandPlan[],
  designs: string[],
  [mx, mz]: Spot,
): GiantSpot[] {
  const main = plans
    .filter(({ rows, span }) => rows >= giantRows && span > giantWide[1] * 1.6)
    .map((plan) => {
      const [x, z] = placeOf(plan, plan.span / 2, 0, 0);
      return { plan, away: Math.hypot(x - mx, z - mz) };
    })
    .sort((a, b) => a.away - b.away)
    .flatMap(({ plan }) => {
      const count = Math.round(plan.span / giantEvery);
      const many = Math.min(giantsPerStand, Math.max(1, count));
      return Array.from({ length: many }, (_, k) => {
        const [x, z] = placeOf(plan, (plan.span * k) / many, 0, 0);
        const shift = 0.3 + 0.4 * chance(x, z, 74);
        return { plan, middle: (plan.span * (k + shift)) / many };
      });
    });
  return main
    .slice(0, giantsMost)
    .map(({ plan, middle }, i) =>
      covered(plan, designs[i % designs.length] as string, middle),
    );
}

export function standLife(
  plans: StandPlan[],
  sheets: string[],
  middle: Spot,
): StandLife {
  const out: StandLife = { rows: [], banners: [], giants: [] };
  for (const plan of plans) {
    for (const rail of plan.rails) {
      leaning(plan, rail, out);
      stewards(plan, rail, out);
      draped(plan, rail, out);
    }
    onStairs(plan, out);
  }
  out.giants.push(...giantsOver(plans, sheets, middle));
  return out;
}

export function within({ corners }: GiantSpot, x: number, z: number): number {
  const [a, b, c] = corners.map(ground) as [Spot, Spot, Spot];
  const share = ([ex, ez]: Spot): number => {
    const [ux, uz] = [ex - a[0], ez - a[1]];
    return ((x - a[0]) * ux + (z - a[1]) * uz) / (ux * ux + uz * uz);
  };
  const [across, up] = [share(b), share(c)];
  return Math.min(across, 1 - across, up, 1 - up);
}
