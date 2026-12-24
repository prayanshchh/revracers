import { type Role, roles } from "./crowd-acts.ts";
import {
  castOf,
  type Climate,
  isChild,
  isRobed,
  type Member,
  patterns,
} from "./crowd-cast.ts";
import { chance } from "./crowd-chance.ts";
import type { LapFinder, LapPlace } from "./crowd-mood.ts";
import { placedStride, rowLevel, tripleAt } from "./crowd-rows.ts";
import { type GiantSpot, type StandMap, within } from "./crowd-stands.ts";
import { outfit, type Taste } from "./crowd-wear.ts";
import { teams } from "./teams.ts";
import type { Aim, Blocked } from "./venue-crowd.ts";

const campAhead = 0.42;
const blockSize = 11;
const patchSize = 8.5;
const giantBlock = 0.45;
const afoot = { size: 5.5, from: 0.56, to: 0.66 };
const roleNames = Object.keys(roles) as Role[];

export interface Scheme {
  climate: Climate;
  taste: Taste;
  home: string;
  homeShare: number;
  merch: number;
  support?: Record<string, number>;
  flags: number;
  nations: string[];
  umbrellas: number;
  sheets: string[];
}

export interface FlagSpot {
  x: number;
  y: number;
  z: number;
  heading: number;
  seed: number;
  design: string;
  kind: "pole" | "hold" | "spread";
  size: number;
}

export interface PropSpot {
  x: number;
  y: number;
  z: number;
  heading: number;
  seed: number;
}

export interface Setting {
  aim?: Aim | null;
  seatAhead: number;
  giants: GiantSpot[];
  stands: StandMap;
  blocked?: Blocked;
}

export interface Assembly {
  people: Float32Array;
  flags: FlagSpot[];
  chairs: PropSpot[];
  umbrellas: PropSpot[];
}

function noise(x: number, z: number, salt: number): number {
  const [i, j] = [Math.floor(x), Math.floor(z)];
  const [u, v] = [x - i, z - j].map((t) => t * t * (3 - 2 * t));
  const at = (a: number, b: number) => chance(i + a, j + b, salt);
  const low = at(0, 0) + (at(1, 0) - at(0, 0)) * (u ?? 0);
  const high = at(0, 1) + (at(1, 1) - at(0, 1)) * (u ?? 0);
  return low + (high - low) * (v ?? 0);
}

interface Block {
  key: number;
  roll: number;
}

function blockOf(x: number, z: number): Block {
  const [i, j] = [Math.floor(x / blockSize), Math.floor(z / blockSize)];
  let least = Infinity;
  let block = { key: 0, roll: 0 };
  for (let a = i - 1; a <= i + 1; a++)
    for (let b = j - 1; b <= j + 1; b++) {
      const cx = (a + chance(a, b, 3)) * blockSize;
      const cz = (b + chance(a, b, 4)) * blockSize;
      const away = (cx - x) ** 2 + (cz - z) ** 2;
      if (away >= least) continue;
      least = away;
      block = { key: chance(a, b, 5), roll: chance(a, b, 6) };
    }
  return block;
}

const partySizes = [1, 1, 2, 2, 2, 2, 3, 3, 4, 4, 5, 6];

type Roll = (salt: number) => number;

interface Party {
  size: number;
  index: number;
  key: number;
}

function parties(rows: Float32Array): Party[] {
  const list: Party[] = [];
  let left = 0;
  let party = { size: 1, index: 0, key: 0 };
  let [px, pz, py] = [Infinity, 0, 0];
  for (let i = 0; i < rows.length; i += placedStride) {
    const [x, z, y] = tripleAt(rows, i);
    const broken =
      Math.hypot(x - px, z - pz) > 1.2 || Math.abs(y - py) > rowLevel;
    if (left === 0 || broken) {
      const key = chance(x, z, 11);
      left = partySizes[Math.floor(key * partySizes.length)] ?? 2;
      party = { size: left, index: 0, key };
    } else party = { ...party, index: party.index + 1 };
    left -= 1;
    [px, pz, py] = [x, z, y];
    list.push(party);
  }
  return list;
}

class Casting {
  private readonly adults: number[];
  private readonly children: number[];
  private readonly robed: number[];
  private readonly caped: number[];
  private readonly vest: number;

  constructor(readonly cast: Member[]) {
    const where = (test: (member: Member) => boolean) =>
      cast.flatMap((member, i) => (test(member) ? [i] : []));
    this.children = where(isChild);
    this.robed = where(isRobed);
    this.caped = where((member) => member.cape === true);
    this.vest = where(({ pattern }) => pattern === "vest")[0] ?? 0;
    const taken = new Set([
      ...this.children,
      ...this.robed,
      ...this.caped,
      this.vest,
    ]);
    this.adults = cast.map((_, i) => i).filter((i) => !taken.has(i));
  }

  choose(role: Role, roll: number, child: boolean, team: number): number {
    if (role === "steward") return this.vest;
    const from = child
      ? this.children
      : this.robed.length > 0 && roll > 0.86
        ? this.robed
        : role === "stand" && team >= 0 && roll > 0.95
          ? this.caped
          : this.adults;
    return from[Math.floor(((roll * 97.31) % 1) * from.length)] ?? 0;
  }
}

function chosenTeam(scheme: Scheme, roll: number): number {
  const weights = teams.map(({ id }) => scheme.support?.[id] ?? 1);
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  let left = roll * total;
  for (const [i, weight] of weights.entries()) {
    left -= weight;
    if (left <= 0) return i;
  }
  return 0;
}

const ownWay: Aim = () => [0, 0];

interface View {
  heading: number;
  fx: number;
  fz: number;
  side: number;
  lap: LapPlace;
}

const towards = (lap: LapPlace, x: number, z: number): [number, number] => {
  const away = Math.hypot(lap.x - x, lap.z - z) || 1;
  return [(lap.x - x) / away, (lap.z - z) / away];
};

function facingOf(
  [fx, fz]: [number, number],
  [dx, dz]: [number, number],
): [number, number] {
  if (fx === 0 && fz === 0) return [dx, dz];
  return fx * dx + fz * dz < 0 ? [-fx, -fz] : [fx, fz];
}

interface Placed {
  x: number;
  y: number;
  z: number;
  role: Role;
  slope: number;
  front: [number, number];
  span: number;
}

function placedAt(rows: Float32Array, i: number): Placed {
  const [x, z, y] = tripleAt(rows, i);
  const [role, slope, fx] = tripleAt(rows, i + 3);
  const [fz, span] = tripleAt(rows, i + 6);
  return {
    x,
    y,
    z: -z,
    role: roleNames[role] as Role,
    slope,
    front: [fx, -fz],
    span,
  };
}

function standing(x: number, y: number, z: number): number {
  const { size, from, to } = afoot;
  const level = noise(x / size, z / size + y / 2.5, 31);
  const share = Math.min(1, Math.max(0, (level - from) / (to - from)));
  return 0.06 + 0.84 * share;
}

interface Crew {
  homely: boolean;
  block: number;
  team: number;
  waving: boolean;
  onFeet: number;
}

function tallness(role: Role, roll: number): number {
  if (role === "bearer") return 1 - 0.05 * roll;
  return 1 + (roll - 0.5) * (role === "seat" ? 0.05 : 0.12);
}

const onGrass = (pose: number): Role =>
  pose < 0.12 ? "seat" : pose > 0.36 ? "stand" : "grass";

const poleSize = (roll: number): number =>
  roll < 0.35 ? 1.4 + 1.75 * roll : 0.62 + 0.62 * roll;

function carried(chosen: number, poles: number, grip: number): Role | null {
  if (chosen < poles) return grip < 0.4 ? "hold" : "pole";
  return chosen < poles + 0.015 ? "spread" : null;
}

const flagged = new Set<Role>(["pole", "hold", "spread"]);
const smallest = 0.55;
const modest = 0.72;
const wingtip = 2.4;

const compass = Array.from({ length: 8 }, (_, k): [number, number] => [
  Math.cos((k * Math.PI) / 4),
  Math.sin((k * Math.PI) / 4),
]);

const tallest = (room: number): number => (room - 1.3) / 2.98;

class Populace implements Omit<Assembly, "people"> {
  readonly values: number[] = [];
  readonly flags: FlagSpot[] = [];
  readonly chairs: PropSpot[] = [];
  readonly umbrellas: PropSpot[] = [];
  private readonly cast: Casting;
  private readonly home: number;

  constructor(
    private readonly laps: LapFinder,
    private readonly scheme: Scheme,
    private readonly setting: Setting,
  ) {
    this.cast = new Casting(castOf(scheme.climate));
    this.home = teams.findIndex(({ id }) => id === scheme.home);
  }

  add(placed: Placed, party: Party): void {
    const { x, z } = placed;
    const roll = (salt: number) => chance(x, z, salt);
    const settled = this.settled(placed, party, roll);
    const view = settled && this.view(placed);
    if (!view) return;
    const crew = this.crew(placed, party, roll);
    const wish = this.role(settled, crew, roll);
    const size = this.flagSize(wish, placed, roll);
    const role = flagged.has(wish) && size === 0 ? "stand" : wish;
    const child =
      party.size >= 3 &&
      party.index === 1 &&
      roll(29) < 0.55 &&
      !flagged.has(role) &&
      role !== "steward";
    const who = this.cast.choose(role, roll(30), child, crew.team);
    const spot = this.stand(placed, role, view, who, crew, roll);
    this.hang(role, spot, size, crew, roll);
    this.furnish(role, placed.role, spot, roll);
  }

  private settled(
    { x, y, z, role }: Placed,
    party: Party,
    roll: Roll,
  ): Role | null {
    if (role !== "seat") return role;
    if (this.setting.giants.some((giant) => within(giant, x, z) > -0.03))
      return "bearer";
    const empty = noise(x / patchSize, z / patchSize + y / 3, 21);
    if (empty < 0.17 && roll(22) < 0.85) return null;
    return party.index === party.size - 1 && roll(23) < 0.3 ? null : role;
  }

  private view({ x, z, role, front }: Placed): View | null {
    const lap = this.laps.find(x, z);
    if (!lap) return null;
    const aim = role === "walk" ? ownWay : this.setting.aim;
    const own = role === "seat" ? this.setting.stands.front(x, z) : undefined;
    const [dx = 0, dz = 0] = own ?? aim?.(x, z) ?? towards(lap, x, z);
    const [fx, fz] = facingOf(front, [dx, dz]);
    return {
      heading: Math.atan2(fx, fz),
      fx,
      fz,
      side: fz * lap.tx - fx * lap.tz >= 0 ? 1 : -1,
      lap,
    };
  }

  private crew({ x, y, z, role }: Placed, party: Party, roll: Roll): Crew {
    const { scheme, home } = this;
    const block = blockOf(x, z);
    const giant = this.setting.giants.find(
      (item) => within(item, x, z) > -giantBlock,
    );
    const flown = teams.findIndex(({ id }) => id === giant?.design);
    const homely = flown >= 0 || block.roll < scheme.homeShare;
    const usual = homely ? home : chosenTeam(scheme, block.key);
    const own = flown >= 0 ? flown : usual;
    const loyal = roll(24) < (homely ? 0.9 : 0.76);
    const keen = (party.key * 7.7) % 1 < scheme.merch + (homely ? 0.12 : 0);
    const team = loyal ? own : chosenTeam(scheme, roll(25));
    return {
      homely,
      block: own,
      team: keen && role !== "steward" ? team : -1,
      waving: (block.roll * 13.7) % 1 < scheme.flags * (homely ? 2.2 : 1),
      onFeet: standing(x, y, z),
    };
  }

  private role(role: Role, { waving, onFeet }: Crew, roll: Roll): Role {
    if (role !== "seat" && role !== "grass") return role;
    const grass = role === "grass";
    const flag = waving
      ? carried(roll(26), grass ? 0.05 : 0.08, roll(54))
      : null;
    if (flag && !(grass && flag === "spread")) return flag;
    if (grass) return onGrass(roll(28));
    return roll(27) < onFeet ? "stand" : role;
  }

  private stand(
    { x, y, z, slope, span, role: was }: Placed,
    role: Role,
    { heading, fx, fz, side, lap }: View,
    who: number,
    { team }: Crew,
    roll: Roll,
  ): PropSpot {
    const { cast, scheme, setting } = this;
    const member = cast.cast[who] as Member;
    const ahead = was === "seat" ? setting.seatAhead : 0;
    const shift = (roll(46) - 0.5) * 0.08;
    const spot = {
      x: x + fx * ahead + fz * shift,
      y,
      z: z + fz * ahead - fx * shift,
      heading: heading + (roll(47) - 0.5) * (was === "seat" ? 0.16 : 0.5),
      seed: roll(48),
    };
    const worn = outfit(
      {
        team,
        hat: member.hat,
        pattern: member.pattern,
        robed: isRobed(member),
      },
      scheme.taste,
      roll,
    );
    this.values.push(
      spot.x,
      y,
      spot.z,
      tallness(role, roll(49)),
      spot.heading,
      lap.s / this.laps.length,
      spot.seed,
      role === "walk" ? slope : side * Math.min(200, lap.away),
      worn.shirt,
      worn.second,
      worn.trousers,
      worn.cap,
      who + patterns[member.pattern] / 64,
      worn.print,
      roles[role],
      span,
    );
    return spot;
  }

  private flagSize(role: Role, { x, y, z, role: was }: Placed, roll: Roll) {
    if (role === "spread") return 0.79;
    if (!flagged.has(role)) return 0;
    const { stands, blocked } = this.setting;
    const size = Math.min(poleSize(roll(52)), tallest(stands.above(x, y, z)));
    if (size < smallest) return 0;
    if (was !== "grass" || !blocked) return size;
    const free = [size, Math.min(size, modest)].find((tried) =>
      compass.every(
        ([dx, dz]) =>
          !blocked(x + dx * tried * wingtip, z + dz * tried * wingtip),
      ),
    );
    return free ?? 0;
  }

  private hang(
    role: Role,
    spot: PropSpot,
    size: number,
    { block }: Crew,
    roll: Roll,
  ): void {
    if (role !== "pole" && role !== "hold" && role !== "spread") return;
    const { nations, home } = this.scheme;
    const nation =
      roll(50) < 0.2 ? nations[Math.floor(roll(51) * nations.length)] : null;
    this.flags.push({
      ...spot,
      design: nation ?? teams[block]?.id ?? home,
      kind: role,
      size,
    });
  }

  private furnish(role: Role, was: Role, spot: PropSpot, roll: Roll): void {
    const { climate, umbrellas } = this.scheme;
    const grass = was === "grass";
    if (role === "seat" && grass)
      this.chairs.push({
        ...spot,
        x: spot.x - Math.sin(spot.heading) * campAhead,
        z: spot.z - Math.cos(spot.heading) * campAhead,
      });
    const open = grass ? 1 : climate === "wet" ? 0.5 : 0;
    if ((role === "stand" || role === "seat") && roll(53) < umbrellas * open)
      this.umbrellas.push({
        ...spot,
        y: spot.y - (role === "seat" ? 0.42 : 0),
      });
  }
}

export function populated(
  rows: Float32Array,
  laps: LapFinder,
  scheme: Scheme,
  setting: Setting,
): Assembly {
  const everyone = new Populace(laps, scheme, setting);
  parties(rows).forEach((party, k) => {
    everyone.add(placedAt(rows, k * placedStride), party);
  });
  const { values, flags, chairs, umbrellas } = everyone;
  return { people: Float32Array.from(values), flags, chairs, umbrellas };
}
