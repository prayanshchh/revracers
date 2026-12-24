import { Builder } from "./training-layout.ts";
import type { OasisSite } from "./oasis-site.ts";
import { Kit, hash, type Vec, type Coat } from "./oasis-stands-kit.ts";
import {
  sandstone,
  concrete,
  dark,
  galvanised,
  white,
  lamp,
} from "./oasis-stands-paint.ts";

const axis: Vec[] = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
];
const incandescence: Coat = { colour: [1, 0.35, 0.07], glow: 3.4 };
const insulator: Coat = { colour: [0.085, 0.14, 0.13], glow: 0.01 };
const reed: Coat = { colour: [0.21, 0.25, 0.093], glow: 0.018 };

function lattice(kit: Kit, p: Vec) {
  const at = (a: number, b: number, h: number): Vec => [
    p[0] + a,
    p[1] + h,
    p[2] + b,
  ];
  for (let k = 0; k < 6; k++) {
    const r = 4.8 - 0.645 * k;
    const t = r - 0.645;
    const h = k * 5.9;
    for (const x of [-1, 1])
      for (const z of [-1, 1]) {
        const low = at(x * r, z * r, h - 0.65);
        const high = at(x * t, z * t, h + 5.25);
        kit.beam(low, high, 0.16, galvanised);
        kit.beam(low, at(-x * t, z * t, h + 5.25), 0.092, galvanised);
        kit.beam(low, at(x * t, -z * t, h + 5.25), 0.092, galvanised);
        if (x > 0) kit.beam(high, at(-x * t, z * t, h + 5.25), 0.115, dark);
        if (z > 0) kit.beam(high, at(x * t, -z * t, h + 5.25), 0.115, dark);
      }
  }
  for (const y of [23, 28, 33]) {
    kit.beam(at(-7, 0, y), at(7, 0, y), 0.28, galvanised);
    for (const x of [-7, 7]) {
      kit.beam(at(x, 0, y), at(0, 0, y + 1.72), 0.16, galvanised);
      kit.beam(at(x, 0, y), at(x, 0, y - 1.83), 0.18, insulator);
    }
  }
  kit.beam(at(0, 0, 34.69), at(0, 0, 37.4), 0.26, dark);
  kit.block(at(0, 0, 37.5), [0.28, 0.16, 0.28], axis, incandescence);
}

function lines(kit: Kit, site: OasisSite) {
  let prev: Vec | undefined;
  for (let i = 0; i < 13; i++) {
    const x = 1317 + 23 * i,
      z = -1460 + 228 * i;
    const p: Vec = [x, site.ground(x, z), z];
    lattice(kit, p);
    const last = prev;
    if (last)
      for (const a of [-7, 7])
        for (const h of [21.17, 26.17, 31.17]) {
          const points: Vec[] = [];
          for (let k = 0; k <= 10; k++) {
            const t = k / 10;
            points.push([
              last[0] + (x - last[0]) * t + a,
              last[1] + (p[1] - last[1]) * t + h - 23 * t * (1 - t),
              last[2] + (z - last[2]) * t,
            ]);
          }
          kit.path(points, 0.079, dark);
        }
    prev = p;
  }
}

function silo(kit: Kit, p: Vec, profile: [number, number][], coat: Coat) {
  const point = (a: number, [r, h]: [number, number]): Vec => [
    p[0] + r * Math.cos((a * Math.PI) / 10),
    p[1] + h,
    p[2] + r * Math.sin((a * Math.PI) / 10),
  ];
  for (let i = 0; i < 20; i++)
    for (let j = 1; j < profile.length; j++) {
      const a = profile[j - 1],
        b = profile[j];
      if (a && b)
        kit.face(
          [point(i, a), point(i, b), point(i + 1, b), point(i + 1, a)],
          coat,
        );
    }
}

function weathered(coat: Coat, i: number): Coat {
  const age = hash(i * 4.3 + 8);
  const [r, g, b] = coat.colour;
  return {
    ...coat,
    colour: [r * (1 - age * 0.14), g * (1 - age * 0.2), b * (1 - age * 0.3)],
  };
}

function landmarks(kit: Kit, site: OasisSite) {
  const at = (x: number, z: number): Vec => [x, site.ground(x, z), z];
  for (let i = 0; i < 12; i++) {
    const p = at(3468 + (i % 4) * 47, -819 + Math.floor(i / 4) * 52);
    const h = 12 + Math.floor(hash(i) * 4);
    silo(
      kit,
      p,
      [
        [17, -1],
        [17, h],
        [16.7, h + 0.5],
        [0.001, h + 1.41],
      ],
      weathered(white, i),
    );
    silo(
      kit,
      p,
      [
        [17.07, h - 1],
        [17.07, h - 0.32],
      ],
      sandstone,
    );
    kit.beam(
      [p[0] - 17, p[1], p[2]],
      [p[0] - 17, p[1] + h + 1, p[2]],
      0.46,
      galvanised,
    );
  }
  for (const [x, z] of [
    [-1760, -2240],
    [780, -2580],
    [1590, 2080],
  ] as const) {
    const p = at(x, z);
    silo(
      kit,
      p,
      [
        [3.4, -1],
        [3.4, 19],
        [9.6, 28],
        [9.6, 31],
        [0.001, 31.5],
      ],
      concrete,
    );
    silo(
      kit,
      p,
      [
        [9.7, 28.2],
        [9.7, 29.1],
      ],
      white,
    );
    const foot = at(x + 68, z - 135);
    kit.block(
      [foot[0], foot[1] + 3.9, foot[2]],
      [15, 4.6, 18],
      axis,
      sandstone,
    );
    silo(
      kit,
      foot,
      [
        [9, 8],
        [9, 10],
        [7.8, 13.8],
        [5, 16.7],
        [0.01, 19],
      ],
      white,
    );
    const spire = at(x + 55, z - 155);
    silo(
      kit,
      spire,
      [
        [1.9, -1],
        [1.9, 21],
        [2.6, 22],
        [2.6, 23],
        [1.35, 23],
        [1.35, 27],
        [0.017, 32],
      ],
      sandstone,
    );
    silo(
      kit,
      spire,
      [
        [2.63, 22],
        [2.63, 22.8],
      ],
      lamp,
    );
  }
}

function coord(ring: number[], i: number) {
  return ring[i % ring.length] ?? 0;
}
function grasses(kit: Kit, site: OasisSite, rings: number[][]) {
  for (const ring of rings)
    for (let j = 0; j < ring.length; j += 2) {
      if (hash(j * 2.51) < 0.45) continue;
      const px = ring[j] ?? 0,
        pz = ring[j + 1] ?? 0;
      const dx = coord(ring, j + 2) - px;
      const dz = coord(ring, j + 3) - pz;
      for (let i = 0; i < 17; i++) {
        const x = px + (i * dx) / 17 + hash(i + j) * 0.27;
        const z = pz + (i * dz) / 17 + hash(i + j + 2) * 0.41;
        const h = site.ground(x, z);
        const y = h + 0.51 + hash(i * 12 + j) * 0.88;
        const a: Vec = [x - 0.114, h, z];
        const b: Vec = [x + 0.114, h, z];
        const c: Vec = [x + 0.31, y, z - 0.14];
        const d: Vec = [x + 0.28, y, z - 0.14];
        const coat = i % 4 === 0 ? sandstone : reed;
        kit.face([a, b, c, d], coat);
        kit.face([d, c, b, a], coat);
      }
    }
}

export function services(site: OasisSite, rings: number[][]) {
  const kit = new Kit(new Builder(3));
  lines(kit, site);
  landmarks(kit, site);
  grasses(kit, site, rings);
  return kit.mesh.part("oasis services", "track oasis stands");
}
