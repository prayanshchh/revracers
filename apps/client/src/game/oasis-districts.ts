import type { OasisSite } from "./oasis-site.ts";
import { Kit, type Coat, type Vec, hash } from "./oasis-stands-kit.ts";
import { pick } from "./oasis-surrounds-buildings.ts";
import { Builder } from "./training-layout.ts";

const suburbs = [
  [1225, 135, 0.07, 10, 10],
  [1130, -542, -0.21, 8, 7],
  [1250, 806, 0.61, 7, 7],
  [1630, -250, 0.03, 6, 11],
  [1740, 588, -0.04, 7, 9],
  [1710, 1390, 0.12, 10, 10],
  [865, 1332, -0.15, 9, 6],
  [148, 1238, 0.39, 8, 6],
  [-467, 1380, -0.26, 8, 7],
  [-720, 621, 0.02, 6, 8],
  [-794, -240, 0.04, 6, 10],
  [-368, -1014, -0.12, 8, 6],
  [212, -912, 0.02, 8, 5],
  [805, -1186, 0.34, 7, 9],
  [1340, -1066, -0.04, 7, 6],
  [450, -1700, -0.15, 13, 6],
  [-342, -1768, -0.25, 9, 8],
  [-1140, -1330, 0.39, 9, 8],
  [-1365, -458, -0.25, 8, 12],
  [-1514, 572, 0.56, 7, 10],
  [-884, 1619, 0.3, 5, 7],
  [168, 1979, -0.11, 15, 10],
  [2450, 419, 0.1, 8, 13],
  [2540, -897, -0.32, 9, 13],
] as const;

const sand: Vec[] = [
  [0.49, 0.315, 0.172],
  [0.54, 0.431, 0.32],
  [0.337, 0.253, 0.176],
  [0.69, 0.586, 0.414],
  [0.71, 0.65, 0.55],
  [0.56, 0.405, 0.23],
  [0.44, 0.371, 0.307],
  [0.396, 0.286, 0.188],
];
const limestone: Coat = { colour: [0.686, 0.553, 0.384], glow: 0.099 };
const ivory: Coat = { colour: [0.825, 0.751, 0.599], glow: 0.18 };
const copper: Coat = { colour: [0.461, 0.277, 0.113], glow: 0.126 };
const terra: Coat = { colour: [0.254, 0.172, 0.112], glow: 0.094 };
const wick: Coat = { colour: [1, 0.562, 0.18], glow: 3.6 };
const tank: Coat = { colour: [0.6, 0.57, 0.5], glow: 0.07 };
const cooler: Coat = { colour: [0.4, 0.4, 0.38], glow: 0.05 };
const detailReach = 900;
const beacon: Coat = { colour: [1, 0.023, 0.004], glow: 4.5 };

function clearance(site: OasisSite) {
  const taken = new Set<number>();
  const key = (x: number, z: number) =>
    Math.round(x / 10) * 10000 + Math.round(z / 10);
  const fill = (x: number, z: number, r: number) => {
    for (let i = -r; i <= r; i++)
      for (let j = -r; j <= r; j++) taken.add(key(x + 10 * i, z + 10 * j));
  };
  for (const { line } of site.venue.roads ?? [])
    for (let j = 0; j < line.length; j += 2)
      fill(line[j] ?? 0, line[j + 1] ?? 0, 2);
  for (const { ring } of [
    ...site.venue.buildings,
    ...(site.venue.lots ?? []),
  ]) {
    const xs = ring.filter((_, i) => i % 2 === 0),
      zs = ring.filter((_, i) => i % 2 === 1);
    for (let x = Math.min(...xs) - 20; x <= Math.max(...xs) + 20; x += 10)
      for (let z = Math.min(...zs) - 20; z <= Math.max(...zs) + 20; z += 10)
        taken.add(key(x, z));
  }
  return (x: number, z: number) => {
    if (taken.has(key(x, z)) || (x > -575 && x < 932 && z > -704 && z < 1030))
      return false;
    fill(x, z, 2);
    return true;
  };
}

type Parcel = (u: number, v: number, y: number) => Vec;
function pavilion(kit: Kit, at: Parcel, axes: Vec[], h: number) {
  const crown = (u: number, r: number, y: number, coat: Coat) => {
    kit.surface(
      (a, t) => {
        const angle = a * 2 * Math.PI;
        const radius = r * Math.cos(t * 1.55);
        return at(
          u + radius * Math.cos(angle),
          radius * Math.sin(angle),
          y + r * Math.sin(t * 1.55),
        );
      },
      12,
      5,
      coat,
      coat,
    );
    kit.beam(at(u, 0, y + r - 0.4), at(u, 0, y + r + 3.74), 0.28, ivory);
  };
  kit.block(at(0, 0, h + 0.42), [7, 0.5, 7], axes, limestone);
  crown(0, 6.5, h + 0.78, copper);
  const y = h + 22;
  kit.block(at(-9, 0, h + 9), [1.67, 10, 1.67], axes, ivory);
  for (const level of [y - 11, y - 4]) {
    kit.block(at(-9, 0, level), [2.22, 0.68, 2.22], axes, limestone);
    kit.block(at(-9, 0, level + 0.64), [2.12, 0.21, 2.12], axes, wick);
  }
  kit.block(at(-9, 0, y - 2.25), [1.11, 2.4, 1.11], axes, ivory);
  crown(-9, 1.44, y, copper);
}

interface Plot {
  kit: Kit;
  at: Parcel;
  axes: Vec[];
  seed: number;
  h: number;
  walls: Coat;
}

function shaded([r, g, b]: Vec, by: number): Vec {
  return [r * by, g * by, b * by];
}

function lampMast({ kit, at, axes, seed }: Plot, u: number, foot: number) {
  if (hash(seed + 41) < 0.35) return;
  const tall = 3.2 + hash(seed + 42) * 4.5;
  const v = hash(seed + 43) * 5 - 2.5;
  kit.beam(at(u, v, foot - 0.3), at(u, v, foot + tall), 0.3, terra);
  kit.block(at(u, v, foot + tall), [0.36, 0.42, 0.36], axes, beacon);
}

function winged(plot: Plot) {
  const { kit, at, axes, seed, h } = plot;
  const lit = hash(seed + 44);
  for (const s of [-1, 1]) {
    kit.block(at(7.41 * s, 0, h * 0.53), [1.53, h * 0.56, 8], axes, ivory);
    const glows = s < 0 ? lit > 0.45 : lit > 0.72;
    kit.block(
      at(7.41 * s, 0, h * 1.09),
      [1.59, 0.38, 8.18],
      axes,
      glows ? wick : limestone,
    );
  }
  kit.block(at(0, 0, h + 1.91), [4.8, 2.05, 5.6], axes, terra);
  kit.block(at(0, 0, h + 4), [6.2, 0.42, 6.3], axes, limestone);
  lampMast(plot, 0, h + 4.4);
}

function plantTopped(plot: Plot) {
  const { kit, at, axes, h, walls } = plot;
  kit.block(at(0, 0, h + 0.2), [9.6, 0.7, 8.6], axes, limestone);
  kit.block(at(-1.4, 0.6, h + 2.4), [5.1, 1.9, 4.7], axes, walls);
  kit.block(at(5.4, -2.2, h + 1.9), [1.7, 1.2, 2.6], axes, terra);
  for (const v of [2.1, 4.9])
    kit.block(at(5.6, v, h + 1.7), [1.05, 1, 1.05], axes, tank);
  lampMast(plot, -3, h + 4.2);
}

function shafted(plot: Plot) {
  const { kit, at, axes, h } = plot;
  kit.block(at(0, 0, h), [9.2, 0.5, 8.3], axes, limestone);
  kit.block(at(-6.6, 0, h * 0.55), [2.5, h * 0.55, 9.4], axes, ivory);
  kit.block(at(3.6, 1.6, h + 1.3), [2.6, 1, 3.2], axes, terra);
  lampMast(plot, -6.6, h * 1.1);
}

function stepped(plot: Plot) {
  const { kit, at, axes, h, walls } = plot;
  kit.block(at(-3.2, 0, h + 3.9), [4.6, 3.9, 7.1], axes, walls);
  kit.block(at(-3.2, 0, h + 8), [4.9, 0.4, 7.4], axes, limestone);
  kit.block(at(4.6, 0, h), [4.7, 0.5, 8.2], axes, limestone);
  kit.block(at(4.9, 3.4, h + 1.5), [1.1, 1.1, 1.1], axes, tank);
  kit.block(at(5.3, -3.2, h + 1.2), [1.5, 0.8, 2.1], axes, terra);
  lampMast(plot, -3.2, h + 8.4);
}

function residence(site: OasisSite, plot: Omit<Plot, "h" | "walls">) {
  const { kit, at, axes, seed } = plot;
  const tower = hash(seed + 0.92) > 0.956;
  const dome = hash(seed + 0.77) > 0.979 && !tower;
  const h = tower
    ? 37 + Math.floor(hash(seed + 12) * 7) * 3.8
    : 7.91 + Math.floor(hash(seed + 8) ** 2 * 5) * 3.9;
  const w = dome ? 11 : 7 + hash(seed + 4) * 5;
  const d = 7.62 + hash(seed + 6) * 4.4;
  const own = hash(seed + 3);
  const [x, y, z] = at(0, 0, 0);
  const walls: Coat = {
    colour: shaded(pick(sand, hash(seed + 1)), 0.86 + hash(seed + 2) * 0.24),
    glow: 0.076,
    gloss: tower ? 2 + own * 0.45 : 1 + own * 0.82,
    light: y,
  };
  const whole = { ...plot, h, walls };
  kit.block(at(0, 0, h / 2 - 2), [w, h / 2 + 2, d], axes, walls);
  if (dome) pavilion(kit, at, axes, h);
  else if (tower) pick(towers, hash(seed + 31))(whole);
  else {
    flatRoof(whole, w, d);
    if (closeTo(site, x, z)) livedIn(whole, w, d);
  }
}

const towers = [winged, plantTopped, shafted, stepped];

function closeTo({ list }: OasisSite, x: number, z: number) {
  for (let i = 0; i < list.length; i += 40) {
    const spot = list[i];
    if (spot && Math.hypot(spot.x - x, spot.z - z) < detailReach) return true;
  }
  return false;
}

function flatRoof({ kit, at, axes, seed, h }: Plot, w: number, d: number) {
  const trim = hash(seed + 25) > 0.66 ? terra : limestone;
  kit.block(at(0, 0, h), [w + 0.37, 0.44, d + 0.33], axes, trim);
  if (hash(seed + 0.23) < 0.67) {
    const side = hash(seed + 26) > 0.5 ? 1 : -1;
    const size = 0.36 + hash(seed + 27) * 0.24;
    kit.block(
      at(w * 0.28 * side, -d * 0.18, h + 1.73),
      [w * size, 1.42, d * size],
      axes,
      hash(seed + 5) > 0.35 ? limestone : ivory,
    );
  }
  if (hash(seed + 0.65) < 0.16)
    kit.block(
      at(-w * 0.69, d * 0.65, h + 0.77),
      [1.49, 0.83, 1.24],
      axes,
      wick,
    );
}

function livedIn(plot: Plot, w: number, d: number) {
  const { kit, at, axes, seed, h, walls } = plot;
  if (hash(seed + 51) < 0.34) {
    const low = h * (0.42 + hash(seed + 52) * 0.3);
    const side = hash(seed + 53) > 0.5 ? 1 : -1;
    const u = side * w * 0.92;
    const deep = d * (0.45 + hash(seed + 54) * 0.35);
    kit.block(at(u, 0, low / 2 - 2), [w * 0.4, low / 2 + 2, deep], axes, walls);
    kit.block(at(u, 0, low), [w * 0.43, 0.36, deep + 0.25], axes, limestone);
  }
  const v = d * (0.35 + hash(seed + 55) * 0.35);
  if (hash(seed + 56) < 0.62)
    kit.block(at(w * 0.55, v, h + 1.3), [0.95, 0.95, 0.95], axes, tank);
  if (hash(seed + 57) < 0.5)
    kit.block(at(-w * 0.2, v, h + 0.95), [1.3, 0.6, 0.55], axes, cooler);
  if (hash(seed + 58) < 0.22)
    kit.beam(
      at(-w * 0.75, -v, h),
      at(-w * 0.75, -v, h + 3 + hash(seed + 59) * 3),
      0.12,
      terra,
    );
}

function street(site: OasisSite, kit: Kit, at: Parcel, i: number, j: number) {
  const first = kit.mesh.count;
  const west = i % 4 === 0 ? -20.5 : -16.5;
  const east = (i + 1) % 4 === 0 ? 20.5 : 16.5;
  const north = j % 3 === 0 ? -20 : -16;
  const south = (j + 1) % 3 === 0 ? 20 : 16;
  for (const [u, v] of [
    [west, north],
    [west, south],
    [east, south],
    [east, north],
  ] as const) {
    const [x, , z] = at(u, v, 0);
    kit.mesh.vertex(
      [x, site.ground(x, z) + 0.29, z],
      [0, 1, 0],
      [
        [u, v],
        [0.298, 0.226],
        [0.152, -1],
      ],
    );
  }
  kit.mesh.quad(first, first + 1, first + 2, first + 3);
}

export function neighbourhoods(site: OasisSite) {
  const kit = new Kit(new Builder(3));
  const open = clearance(site);
  suburbs.forEach(([cx, cz, turn, across, deep], index) => {
    const c = Math.cos(turn),
      s = Math.sin(turn);
    const axes: Vec[] = [
      [c, 0, s],
      [0, 1, 0],
      [-s, 0, c],
    ];
    for (let i = -across; i <= across; i++)
      for (let j = -deep; j <= deep; j++) {
        const seed = index * 39013 + i * 116 + j;
        const edge = (i / across) ** 2 + (j / deep) ** 2;
        if (edge > 1.48 - hash(seed) * 0.65 || hash(seed + 0.132) < 0.105)
          continue;
        const a = 33 * i + Math.floor(i / 4) * 8,
          b = 32 * j + Math.floor(j / 3) * 8;
        const x = cx + c * a - s * b,
          z = cz + c * b + s * a;
        if (!open(x, z)) continue;
        const base = site.ground(x, z);
        const at: Parcel = (u, v, h) => [
          x + c * u - s * v,
          base + h,
          z + c * v + s * u,
        ];
        street(site, kit, at, i, j);
        const du = hash(seed + 0.4) * 4 - 2,
          dv = hash(seed + 0.39) * 4 - 2;
        residence(site, {
          kit,
          at: (u, v, h) => at(u + du, v + dv, h),
          axes,
          seed,
        });
      }
  });
  return kit.mesh.part("oasis neighbourhoods", "track oasis district");
}
