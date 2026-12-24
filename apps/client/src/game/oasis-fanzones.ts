import stadium from "../../../../content/tracks/pearl-oasis/stands.json";
import { Block, kinds } from "./oasis-pit-plan.ts";
import { newGrove, wallsRoundGroves } from "./oasis-palm-shade.ts";
import { frond } from "./oasis-pit-paddock.ts";
import type { OasisSite } from "./oasis-site.ts";
import { pennant } from "./oasis-stands-fans.ts";
import { type Coat, Kit, hash, type Vec } from "./oasis-stands-kit.ts";
import type { LightSpec } from "./oasis-stands-light.ts";
import {
  concrete,
  dark,
  galvanised,
  lamp,
  signBlue,
  white,
  yellow,
} from "./oasis-stands-paint.ts";
import type { Raceway } from "./oasis-surrounds-raceways.ts";
import { wallAt } from "./street-layout.ts";
import { Builder, place, type Station } from "./training-layout.ts";

export const bleachers: LightSpec[] = [
  {
    front: [
      [484.7, -358.3],
      [426.7, -369.1],
    ],
    back: [482.3, -345.5],
    style: "portal",
    full: 0.81,
  },
  {
    front: [
      [896.8, -355.3],
      [895, -296.3],
    ],
    back: [909.8, -354.9],
    style: "aframe",
    full: 0.56,
    base: 14.244588523769394,
  },
  {
    front: [
      [348.5, 102.4],
      [312.6, 149.2],
    ],
    back: [358.8, 110.3],
    style: "aframe",
    full: 0.67,
  },
  {
    front: [
      [231.4, 321.9],
      [229.1, 380.9],
    ],
    back: [244.4, 322.4],
    style: "portal",
    full: 0.64,
  },
  {
    front: [
      [630.6, 277.7],
      [577.6, 251.9],
    ],
    back: [625, 289.4],
    style: "portal",
    full: 0.78,
  },
  {
    front: [
      [536.3, 463.8],
      [484.8, 492.5],
    ],
    back: [542.6, 475.1],
    style: "aframe",
    full: 0.54,
  },
];

function reserves(site: OasisSite) {
  const taken = new Set<number>();
  const cell = (x: number, z: number) =>
    Math.round(x / 3) * 10000 + Math.round(z / 3);
  const area = (xs: number[], zs: number[], pad: number) => {
    const right = Math.max(...xs) + pad,
      far = Math.max(...zs) + pad;
    for (let x = Math.min(...xs) - pad; x < right + 1.5; x += 3)
      for (let z = Math.min(...zs) - pad; z < far + 1.5; z += 3)
        taken.add(cell(x, z));
  };
  const protect = (r: number[]) => {
    area(
      r.filter((_, i) => i % 2 === 0),
      r.filter((_, i) => i % 2 === 1),
      2.5,
    );
  };
  const { raceways = [], ponds = [] } = site.venue as {
    raceways?: Raceway[];
    ponds?: number[][];
  };
  for (const r of ponds) protect(r);
  for (const p of site.venue.buildings) protect(p.ring);
  for (const p of [...stadium.light, ...bleachers])
    protect([...p.front.flat(), ...p.back]);
  function excludeRoad(p: Raceway) {
    for (let k = 0; k < p.line.length; k += 2)
      area([p.line[k] ?? 0], [p.line[k + 1] ?? 0], p.width / 2 + 1.2);
  }
  raceways.forEach(excludeRoad);
  site.venue.roads?.forEach(excludeRoad);
  area([-77, 154], [-272, 489], 3);
  const rows = site.list.filter((_, i) => i % 4 === 0);
  return (x: number, z: number, occupy = true) => {
    if (taken.has(cell(x, z))) return false;
    let best = Infinity,
      beyond = 0;
    for (const p of rows) {
      const dx = x - p.x,
        dz = z - p.z,
        d = dx * dx + dz * dz;
      if (d >= best) continue;
      best = d;
      const lateral = dx * p.lx + dz * p.lz;
      beyond = Math.abs(lateral) - wallAt(p, lateral);
    }
    if (beyond < 3.1) return false;
    if (occupy) area([x], [z], 4.1);
    return true;
  };
}

function fanPalmHeight(seed: number): number {
  return 6.53 + hash(seed) * 4.57;
}

function tree(body: Builder, leaves: Builder, origin: Vec, seed: number) {
  const b = new Block(body, origin, [1, 0], [0, 1]);
  const foliage = new Block(leaves, origin, b.along, b.inward);
  const h = fanPalmHeight(seed);
  b.drum([0, 0], [-0.63, h], [0.311, 0.214], "trunk", kinds.bark);
  b.drum([0, 0], [h - 0.9, h + 0.17], [0.24, 0.59], "frondDry", kinds.bark);
  b.drum([0, 0], [-0.16, 0.27], [1.07, 0.98], "sandstoneShade", kinds.stone);
  for (let j = 0; j < 17; j++) {
    const a = j * 2.399 + seed;
    frond(
      foliage,
      [0, 0, h + 0.33 - j * 0.043],
      a,
      0.21 + j * 0.037 + hash(a) * 0.14,
      3.16 + hash(a + 1) * 1.41,
      j > 14 ? "frondDry" : "frond",
    );
  }
}

function scrim(i: number, side: number): Coat | null {
  const own = hash(i * 7.1 + side * 2.3);
  if (own < 0.14) return null;
  const { colour, glow } = hash(i * 1.9) > 0.5 ? signBlue : yellow;
  const sun = own * 0.24;
  const bleached = (value: number) => value * (1 - sun) + 0.36 * sun;
  const [r, g, b] = colour;
  return { colour: [bleached(r), bleached(g), bleached(b)], glow };
}

function footing(kit: Kit, [x, y, z]: Vec, i: number, axes: Vec[]) {
  for (const s of [-1, 1])
    for (const t of [-1, 1])
      kit.block(
        [x + s * 1.47, y + 0.06, z + t * 1.47],
        [0.34, 0.2, 0.34],
        axes,
        concrete,
      );
  const side = hash(i * 3.3) > 0.5 ? 1 : -1;
  const h = 7.6 + hash(i) * 4.7;
  for (const s of [-0.21, 0.21])
    kit.beam(
      [x + s, y - 0.2, z + side * 1.56],
      [x + s, y + h, z + side * 1.56],
      0.05,
      galvanised,
    );
  for (let rung = 0.4; rung < h; rung += 0.6)
    kit.beam(
      [x - 0.21, y + rung, z + side * 1.56],
      [x + 0.21, y + rung, z + side * 1.56],
      0.035,
      galvanised,
    );
}

function scaffold(kit: Kit, [x, y, z]: Vec, i: number) {
  const h = 8 + hash(i) * 4.7;
  const axes: Vec[] = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ];
  for (const s of [-1, 1]) {
    for (const t of [-1, 1]) {
      const a = x + s * 1.47,
        b = z + t * 1.47;
      kit.beam([a, y - 0.53, b], [a, y + h + 2.7, b], 0.13, galvanised);
      for (let j = 0; j < 4; j++) {
        const base = y + (h * j) / 4;
        kit.beam(
          [a, base, b],
          [x - s * 1.47, base + h / 4, b],
          0.084,
          galvanised,
        );
        kit.beam(
          [a, base, b],
          [a, base + h / 4, z - t * 1.47],
          0.084,
          galvanised,
        );
      }
    }
    const across = scrim(i, s);
    const along = scrim(i, s + 5);
    if (across)
      kit.block(
        [x + s * 1.64, y + h + 0.54, z],
        [0.053, 0.55, 1.66],
        axes,
        across,
      );
    if (along)
      kit.block(
        [x, y + h + 0.54, z + s * 1.64],
        [1.66, 0.55, 0.053],
        axes,
        along,
      );
  }
  footing(kit, [x, y, z], i, axes);
  kit.block([x, y + h, z], [1.73, 0.14, 1.73], axes, dark);
  kit.block([x, y + h + 2.7, z], [1.83, 0.14, 1.83], axes, white);
  kit.block([x, y + h + 2.53, z], [1.74, 0.057, 1.77], axes, lamp);
  kit.beam([x, y + h, z], [x, y + h + 3.4, z], 0.18, dark);
  const tip: Vec = [x + Math.cos(i) * 5.3, y + h + 4.89, z + Math.sin(i) * 5.3];
  kit.beam([x, y + h + 3.35, z], tip, 0.25, dark);
  kit.beam([x, y + h + 3.65, z], tip, 0.07, galvanised);
  kit.block(tip, [0.37, 0.36, 0.61], axes, white);
  kit.block([tip[0], tip[1] - 0.48, tip[2]], [0.24, 0.24, 0.32], axes, dark);
}

function base(site: OasisSite, p: Station, sign: number, offset: number): Vec {
  const [x = 0, , z = 0] = place(p, sign * (wallAt(p, sign) + offset));
  return [x, site.ground(x, z), z];
}

function serviceStrips(site: OasisSite, open: ReturnType<typeof reserves>) {
  const kit = new Kit(new Builder(3));
  const gravel = { colour: [0.256, 0.18, 0.122] as Vec, glow: 0.032 };
  const dust = { colour: [0.37, 0.271, 0.16] as Vec, glow: 0.034 };
  const slab = { colour: [0.397, 0.34, 0.289] as Vec, glow: 0.041 };
  const bands: [number, number, typeof gravel][] = [
    [3.26, 3.54, slab],
    [3.54, 3.91, dark],
    [3.91, 4.14, slab],
    [4.14, 5.54, dust],
    [5.54, 6.06, gravel],
    [6.06, 7.47, dust],
    [7.47, 8, gravel],
    [8, 9.17, dust],
  ];
  const sample = (s: number, side: number) => {
    const p = site.at(s);
    const [x, , z] = base(site, p, side, 6.16);
    if (!open(x, z, false)) return null;
    return { x, z, p };
  };
  for (const side of [1, -1]) {
    let last = null;
    for (let s = 458; s < 5240; s += 3.1) {
      const next = sample(s, side);
      if (last && next && Math.hypot(last.x - next.x, last.z - next.z) < 4.86) {
        const corner = (p: Station, w: number): Vec => {
          const [x, y, z] = base(site, p, side, w);
          return [x, y + 0.019, z];
        };
        for (const [a, b, m] of bands)
          kit.facing(
            [
              corner(last.p, a),
              corner(last.p, b),
              corner(next.p, b),
              corner(next.p, a),
            ],
            m,
            true,
          );
      }
      last = next;
    }
  }
  return kit.mesh.part("oasis service paths", "track oasis stands");
}

export function fanZones(site: OasisSite) {
  const kit = new Kit(new Builder(3));
  const leaves = new Builder(2),
    body = new Builder(3);
  const open = reserves(site);
  const paths = serviceStrips(site, open);
  const grove = newGrove("fan zones");
  wallsRoundGroves(site.list);
  for (let i = 0; i < 33; i++) {
    const s = 385 + i * 146.7;
    const side = i % 2 ? 1 : -1;
    const point = base(site, site.at(s + 71), side, 11);
    if (i % 3 !== 0 && open(point[0], point[2])) scaffold(kit, point, i);
    for (let j = 0; j < 7; j++) {
      const foot = base(site, site.at(s + 8.76 * j), side, 5.24);
      if (open(foot[0], foot[2]))
        pennant(kit, foot, i * 3 + j, 8.33 + hash(i) * 2.84);
    }
    for (let k = 0; k < 12; k++) {
      const p = base(
        site,
        site.at(s - 33 + k * 12.75),
        -side,
        9.03 + hash(i) * 9,
      );
      if (!open(p[0], p[2])) continue;
      tree(body, leaves, p, i * 22 + k);
      grove.push({ foot: p, trunk: fanPalmHeight(i * 22 + k) });
    }
  }
  return [
    paths,
    kit.mesh.part("oasis broadcast towers and flags", "track oasis stands"),
    body.part("oasis promenade", "track oasis pit paint"),
    leaves.part("oasis fan palms", "track oasis pit leaves"),
  ];
}
