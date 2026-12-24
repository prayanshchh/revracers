import {
  type Axes,
  type Site,
  type Tag,
  apart,
  chance,
  crossed,
  finishKind,
  marked,
  member,
  offset,
  plate,
  rolled,
  round,
  seedAt,
  triple,
  tube,
} from "./stand-members.ts";
import { Builder, type Part, up } from "./training-layout.ts";

export interface Structure {
  site: Site;
  column: Builder;
  steel: Builder;
  pad: Builder;
  soil: Builder;
  grass: Builder;
  slab: Builder;
  plank: Builder;
}

export function emptyStructure(site: Site): Structure {
  return {
    site,
    column: new Builder(3),
    steel: new Builder(3),
    pad: new Builder(3),
    soil: new Builder(3),
    grass: new Builder(3),
    slab: new Builder(3),
    plank: new Builder(3),
  };
}

export interface Foot extends Axes {
  at: (along: number, out: number, height: number) => number[];
  grade: (along: number, out: number) => number;
}

interface Pad {
  half: [number, number];
  turn: number;
  top: number;
  high: number;
}

const minimumBury = 0.24;
const rim = 8;
const ringSteps = 12;
const liftTall = 2.35;
const headDrop = 0.42;
const headBury = 0.16;
const spliceAt = 3.6;

function facingOut({ position, normal, index }: Builder) {
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = triple(index, i);
    const corner = triple(position, a * 3);
    const face = crossed(
      apart(corner, triple(position, b * 3)),
      apart(corner, triple(position, c * 3)),
    );
    const agreement = [a, b, c].reduce((sum, v) => {
      const n = triple(normal, v * 3);
      return sum + face[0] * n[0] + face[1] * n[1] + face[2] * n[2];
    }, 0);
    if (agreement < 0) [index[i + 1], index[i + 2]] = [c, b];
  }
}

export function structureParts(parts: Structure): Part[] {
  for (const each of [
    parts.column,
    parts.steel,
    parts.pad,
    parts.soil,
    parts.slab,
    parts.plank,
  ])
    facingOut(each);
  return [
    parts.column.part("stand columns", "track stand column"),
    parts.steel.part("stand steelwork", "track stand steelwork"),
    parts.pad.part("stand pads", "track stand pads"),
    parts.soil.part("stand soil", "track stand soil"),
    parts.grass.part("stand grass", "track stand grass"),
    parts.slab.part("stand soffit", "track stand column"),
    parts.plank.part("stand planking", "track stand steelwork"),
  ].filter(({ index }) => index.length > 0);
}

function between(seed: number, salt: number, low: number, high: number) {
  return low + (high - low) * chance(seed * 97.3 + salt * 13.7);
}

function padShape(
  foot: Foot,
  width: number,
  cast: boolean,
  site: Site,
  seed: number,
): Pad {
  const timber = site === "street";
  const spread = timber ? 0.2 : between(seed, 1, 0.19, 0.4);
  const half: [number, number] = [
    width / 2 + spread * between(seed, 2, 0.86, 1.16),
    width / 2 + spread * between(seed, 3, 0.86, 1.22),
  ];
  const turn = between(seed, 4, -0.075, 0.075) * (timber ? 1.7 : 1);
  const corners = [-1, 1].flatMap((a) =>
    [-1, 1].map((b) => foot.grade(a * half[0], b * half[1])),
  );
  const high = Math.max(...corners);
  const sunk = cast && between(seed, 5, 0, 1) < 0.34;
  const proud = timber
    ? between(seed, 6, 0.055, 0.1)
    : between(seed, 6, 0.045, 0.1) + 0.2 * chance(seed * 51.7) ** 2;
  return { half, turn, top: sunk ? high - 0.06 : high + proud, high };
}

const quarters: [number, number][] = [
  [-1, -1],
  [1, -1],
  [1, 1],
  [-1, 1],
];

type Spin = (x: number, z: number) => [number, number];

function padBottom(
  builder: Builder,
  foot: Foot,
  pad: Pad,
  spin: Spin,
  data: [number, number],
) {
  const corners = quarters.map(([a, b]) =>
    spin(a * pad.half[0], b * pad.half[1]),
  );
  const ground = corners.map(([x, z]) => foot.grade(x, z));
  const bottom = Math.min(...ground, pad.top) - minimumBury;
  const base = builder.count;
  const [mark, kind] = data;
  for (const [x, z] of corners)
    builder.vertex(
      foot.at(x, z, bottom),
      [0, -1, 0],
      [
        [0, 0],
        [0, mark],
        [1, kind],
      ],
    );
  builder.quad(base, base + 1, base + 2, base + 3);
  return bottom;
}

function padOutline([hx, hz]: [number, number], soft: number, seed: number) {
  return quarters.flatMap(([sx, sz], corner) =>
    [0, 1].map((step) => {
      const angle = (corner * 0.5 + step * 0.5 - 1) * Math.PI;
      const nx = Math.cos(angle);
      const nz = Math.sin(angle);
      return {
        x: sx * (hx - soft) + nx * soft,
        z: sz * (hz - soft) + nz * soft,
        nx,
        nz,
        worn: chance(seed * 31 + (corner * 2 + step) * 1.93),
      };
    }),
  );
}

function padBlock(parts: Structure, foot: Foot, pad: Pad, tag: Tag) {
  const { half, turn, top } = pad;
  const cos = Math.cos(turn);
  const sin = Math.sin(turn);
  const spin: Spin = (x, z) => [x * cos - z * sin, x * sin + z * cos];
  const mark = marked(tag);
  const builder = parts.pad;
  const bottom = padBottom(builder, foot, pad, spin, [mark, tag.kind]);
  const timber = tag.kind === finishKind.timber;
  const wear = timber ? 0.2 : 1;
  const outline = padOutline(half, timber ? 0.012 : 0.045, tag.seed);
  const loop = [...outline, ...outline.slice(0, 1)];
  const rise = top - bottom;
  const rings = [
    { h: 0, inset: 0, tilt: 0, cut: 0, sag: 0 },
    { h: rise - 0.045 * wear, inset: 0, tilt: 0.05, cut: 0.5, sag: 0.7 },
    { h: rise, inset: 0.036 * wear, tilt: 0.92, cut: 1, sag: 0 },
  ];
  const first = builder.count;
  for (const { h, inset, tilt, cut, sag } of rings) {
    const flat = Math.sqrt(1 - tilt * tilt);
    loop.forEach((p, i) => {
      const chip = Math.max(0, p.worn - 0.8) * 0.22 * wear;
      const inward = inset + chip * cut;
      const [x, z] = spin(p.x - p.nx * inward, p.z - p.nz * inward);
      const [nx, nz] = spin(p.nx, p.nz);
      const y = bottom + h - chip * sag;
      builder.vertex(
        foot.at(x, z, y),
        offset(
          [0, 0, 0],
          [
            [foot.along, nx * flat],
            [foot.out, nz * flat],
            [up, tilt],
          ],
        ),
        [
          [(i / rim) * 4 * half[0], y - foot.grade(x, z)],
          [top - y, mark],
          [1, tag.kind],
        ],
      );
    });
  }
  builder.grid(rings.length, rim + 1, first, true);
  const centre = builder.count;
  const lid = first + (rings.length - 1) * (rim + 1);
  builder.vertex(foot.at(0, 0, top), up, [
    [0, top - pad.high],
    [0, mark],
    [1, tag.kind],
  ]);
  for (let i = 0; i < rim; i++)
    builder.index.push(centre, lid + i + 1, lid + i);
}

function ringRadius([hx, hz]: [number, number], angle: number) {
  return Math.min(
    hx / Math.max(1e-3, Math.abs(Math.cos(angle))),
    hz / Math.max(1e-3, Math.abs(Math.sin(angle))),
  );
}

function soilRing(parts: Structure, foot: Foot, pad: Pad, tag: Tag) {
  const { half, turn, top, high } = pad;
  const buried = top < high;
  const mark = marked(tag);
  const reach = { sand: 0.95, street: 0.3, dust: 0.62, damp: 0.5 }[tag.site];
  const wind = 0.7 + between(tag.seed, 9, -0.35, 0.35);
  const first = parts.soil.count;
  for (let ring = 0; ring < 3; ring++)
    for (let k = 0; k <= ringSteps; k++) {
      const angle = ((k % ringSteps) / ringSteps) * Math.PI * 2;
      const lee = 0.35 + 0.65 * Math.max(0, Math.cos(angle - wind * 2));
      const wide =
        reach *
        (0.62 + 0.55 * chance(tag.seed * 17 + (k % ringSteps) * 2.31)) *
        (tag.site === "sand" ? 0.55 + 0.65 * lee : 1);
      const t = [0, 0.4, 1][ring] ?? 1;
      const radius = buried
        ? ringRadius([half[0] * 0.45, half[1] * 0.45], angle) + wide * t * 1.3
        : ringRadius(half, angle) - 0.03 + wide * t;
      const x = Math.cos(angle + turn) * radius;
      const z = Math.sin(angle + turn) * radius;
      const y = Math.min(
        foot.grade(x, z) + 0.008,
        buried ? Infinity : top - 0.02,
      );
      parts.soil.vertex(foot.at(x, z, y), up, [
        [t, angle * radius],
        [0, mark],
        [buried ? 0.8 : 1, 0],
      ]);
    }
  parts.soil.grid(3, ringSteps + 1, first, true);
}

function tufts(parts: Structure, foot: Foot, pad: Pad, tag: Tag) {
  if (tag.site !== "damp" && tag.site !== "dust") return;
  const mark = marked(tag);
  const count = Math.round(between(tag.seed, 21, 5, 11));
  for (let k = 0; k < count; k++) {
    const roll = (salt: number) => chance(tag.seed * 41 + k * 3.7 + salt);
    const angle = Math.PI * 2 * (0.55 * roll(1) + 0.45 * (k / count));
    const radius = ringRadius(pad.half, angle) + 0.015 + 0.2 * roll(2) ** 3;
    const x = Math.cos(angle + pad.turn) * radius;
    const z = Math.sin(angle + pad.turn) * radius;
    const ground = foot.grade(x, z);
    const tall = 0.07 + 0.17 * roll(3) ** 1.6;
    const blades = 7 + Math.floor(roll(4) * 4);
    for (let b = 0; b < blades; b++) {
      const turn = 6.283 * chance(k * 7.1 + b * 1.7 + tag.seed * 9);
      const lean = tall * (0.2 + 0.6 * chance(b * 3.3 + k + tag.seed));
      const height = tall * (0.6 + 0.4 * chance(b * 5.9 + k * 2));
      const wide = 0.0042 + 0.0038 * chance(b + k * 1.3);
      const rootX = x + Math.cos(turn * 3) * 0.035;
      const rootZ = z + Math.sin(turn * 3) * 0.035;
      const dx = Math.cos(turn);
      const dz = Math.sin(turn);
      const first = parts.grass.count;
      const normal = offset(
        [0, 0.8, 0],
        [
          [foot.along, dx * 0.6],
          [foot.out, dz * 0.6],
        ],
      );
      const spots = [
        [-wide, 0, 0],
        [wide, 0, 0],
        [0, 1, 1],
      ] as const;
      for (const [across, rise, bend] of spots)
        parts.grass.vertex(
          foot.at(
            rootX + dx * lean * bend - dz * across,
            rootZ + dz * lean * bend + dx * across,
            ground - 0.01 + height * rise,
          ),
          normal,
          [
            [rise, height * rise],
            [0, mark],
            [chance(b * 2.1 + k), 0],
          ],
        );
      parts.grass.index.push(first, first + 1, first + 2);
    }
  }
}

interface Chip {
  corner: number;
  h: number;
  deep: number;
}

function chipsOn(tall: number, seed: number, slim: boolean): Chip[] {
  return (slim ? [0.32] : [0.32, 0.32, 0.75]).map((share, k) => ({
    corner: Math.floor(between(seed, 30 + k, 0, 3.99)),
    h: 0.12 + share * tall * between(seed, 40 + k, 0, 1),
    deep: between(seed, 50 + k, 0.018, 0.05),
  }));
}

const faceNormals: [number, number][] = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
];

function shaftRing(
  size: [number, number],
  cut: (corner: number, leading: boolean) => number,
) {
  return Array.from({ length: 9 }, (_, k) => {
    const face = Math.floor(k / 2);
    const leading = k % 2 === 1;
    const corner = Math.floor(((k + 1) % 8) / 2);
    const [sx, sz] = quarters[corner] ?? [0, 0];
    const [nx, nz] = faceNormals[face % 4] ?? [0, 0];
    const trim = cut(corner, leading);
    const wide = face % 2 === 0 ? size[0] : size[1];
    return {
      x: sx * (size[0] / 2 - trim * Math.abs(nz)),
      z: sz * (size[1] / 2 - trim * Math.abs(nx)),
      nx,
      nz,
      face: face + Number(leading),
      corner,
      wide,
    };
  });
}

interface Ring {
  h: number;
  lift: number;
  flare: number;
}

function poured(tall: number, seed: number) {
  const joints: number[] = [];
  for (let k = 1; k * liftTall < tall + liftTall; k++) {
    const h = k * liftTall - (seed % 1) * 1.9;
    if (h > 0.6 && h < tall - 0.8) joints.push(h);
  }
  return joints;
}

function shaftRings(
  tall: number,
  chips: Chip[],
  joints: number[],
  head: number,
): Ring[] {
  const heights = chips.flatMap(({ h, deep }) => [
    h - deep * 1.1,
    h,
    h + deep * 1.5,
  ]);
  const plain = [0, ...heights, ...(head ? [] : [tall])].map((h) => ({
    h,
    lift: joints.filter((joint) => joint < h).length,
    flare: 0,
  }));
  const steps = joints.flatMap((h, lift) => [
    { h: h - 0.004, lift, flare: 0 },
    { h: h + 0.004, lift: lift + 1, flare: 0 },
  ]);
  const top = joints.length;
  const haunch = [
    { h: tall - headDrop, lift: top, flare: 0 },
    { h: tall - 0.05, lift: top, flare: head },
    { h: tall + headBury, lift: top, flare: head },
  ];
  return [...plain, ...steps, ...(head ? haunch : [])].sort(
    (a, b) => a.h - b.h,
  );
}

function castShaft(
  parts: Structure,
  foot: Foot,
  { size, top: to, head = 0, main }: Post,
  from: number,
  tag: Tag,
) {
  const tall = to - from;
  const chips = chipsOn(tall, tag.seed, size[0] < 0.45).filter(
    ({ h }) => !head || h < tall - headDrop - 0.15,
  );
  const rings = shaftRings(
    tall,
    chips,
    main ? poured(tall, tag.seed) : [],
    tall > headDrop * 2 ? head : 0,
  );
  const first = parts.column.count;
  const mark = marked(tag);
  const lean = [60, 61].map((salt) => between(tag.seed, salt, -1, 1));
  for (const { h, lift, flare } of rings) {
    const drift = triple(
      lean.map(
        (v, k) =>
          v * Math.sin((Math.min(h, tall) / tall) * Math.PI) * 0.007 +
          (lift ? between(tag.seed + lift * 0.37, 62 + k, -0.008, 0.008) : 0),
      ),
    );
    const deep = (corner: number) =>
      Math.max(
        0,
        ...chips
          .filter((chip) => chip.corner === corner && chip.h === h)
          .map((chip) => chip.deep),
      );
    const rough = (corner: number) =>
      0.017 + 0.006 * chance(corner + tag.seed * 7 + Math.round(h * 9));
    for (const v of shaftRing(
      [size[0], size[1] + flare * 2],
      (corner, leading) => rough(corner) + deep(corner) * (leading ? 1 : 0.72),
    ))
      parts.column.vertex(
        foot.at(v.x + drift[0], v.z + drift[1], from + h),
        offset(
          [0, 0, 0],
          [
            [foot.along, v.nx],
            [foot.out, v.nz],
            [up, Math.abs(v.nz) * flare * -2.6],
          ],
        ),
        [
          [v.face, h],
          [tall - h, mark],
          [v.wide, deep(v.corner) ? 1 : 0],
        ],
      );
  }
  parts.column.grid(rings.length, 9, first, true);
}

function stud(
  { steel }: Structure,
  at: number[],
  tall: number,
  { along, out }: Axes,
  tag: Tag,
) {
  const first = steel.count;
  const mark = marked(tag);
  const top = offset(at, [[up, tall]]);
  for (let k = 0; k < 4; k++) {
    const [a, b] = quarters[k] ?? [0, 0];
    steel.vertex(
      offset(at, [
        [along, a * 0.017],
        [out, b * 0.017],
      ]),
      offset(
        [0, 0.25, 0],
        [
          [along, a * 0.7],
          [out, b * 0.7],
        ],
      ),
      [
        [k * 0.03, 0],
        [tall, mark],
        [tall, tag.kind],
      ],
    );
  }
  steel.vertex(top, up, [
    [0, tall],
    [0, mark],
    [tall, tag.kind],
  ]);
  for (let k = 0; k < 4; k++)
    steel.index.push(first + k, first + ((k + 1) % 4), first + 4);
}

function basePlate(
  parts: Structure,
  foot: Foot,
  width: number,
  depth: number,
  level: number,
  tag: Tag,
  fine: boolean,
) {
  const thick = 0.012 + width * 0.022;
  const street = tag.site === "street";
  const bed = street || !fine ? 0 : between(tag.seed, 12, 0.018, 0.04);
  const hx = width / 2 + 0.085;
  const hz = depth / 2 + 0.085;
  if (bed)
    plate(
      parts.pad,
      foot.at(0, 0, level + bed / 2),
      [hx + 0.018, bed / 2 + 0.004, hz + 0.014],
      foot,
      { ...tag, kind: finishKind.grout },
    );
  const steel = { ...tag, kind: finishKind.plate };
  const top = level + bed + thick * 2;
  plate(
    parts.steel,
    foot.at(0, 0, level + bed + thick),
    [hx, thick, hz],
    foot,
    steel,
  );
  if (!fine) return top;
  for (const [a, b] of [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ] as const) {
    const x = a * (hx - 0.042);
    const z = b * (hz - 0.042);
    const proud = 0.03 + 0.035 * chance(tag.seed * 19 + a * 3 + b);
    stud(parts, foot.at(x, z, top), 0.03 + proud, foot, steel);
  }
  return top;
}

function gussets(
  parts: Structure,
  foot: Foot,
  width: number,
  depth: number,
  level: number,
  tag: Tag,
) {
  const mark = marked(tag);
  for (const side of [-1, 1])
    for (const edge of [-0.26, 0.26]) {
      const x = edge * width;
      const z = side * (depth / 2);
      for (const face of [-1, 1]) {
        const first = parts.steel.count;
        for (const [h, reach] of [
          [0, 0],
          [0, 0.075],
          [0.05, 0.075],
          [0.2, 0.012],
          [0.2, 0],
        ] as const)
          parts.steel.vertex(
            foot.at(x + face * 0.006, z + side * reach, level + h),
            foot.along.map((v) => v * face),
            [
              [reach, h],
              [0.2 - h, mark],
              [0.2, finishKind.plate],
            ],
          );
        parts.steel.quad(first, first + 1, first + 2, first + 3);
        parts.steel.index.push(first, first + 3, first + 4);
      }
    }
}

function fittings(
  parts: Structure,
  foot: Foot,
  half: number,
  from: number,
  to: number,
  tag: Tag,
) {
  const steel = { ...tag, kind: finishKind.fitting };
  const roll = chance(tag.seed * 311);
  if (roll < 0.24 && to - from > 3.4) {
    const x = between(tag.seed, 70, -0.12, 0.12);
    const z = half + 0.085;
    const pipe = round(0.052, 8);
    const low = from + between(tag.seed, 71, 0.16, 0.34);
    member(
      parts.steel,
      foot.at(x, z, low),
      foot.at(x, z, to - 0.1),
      pipe,
      steel,
    );
    member(
      parts.steel,
      foot.at(x, z, low + 0.03),
      foot.at(x, z + 0.13, low - 0.07),
      pipe,
      steel,
    );
    for (let h = low + 0.7; h < to - 0.4; h += 1.9)
      plate(
        parts.steel,
        foot.at(x, z - 0.035, h),
        [0.075, 0.018, 0.055],
        foot,
        steel,
      );
  } else if (roll > 0.8 && to - from > 3) {
    const x = between(tag.seed, 72, -0.08, 0.08);
    const h = from + between(tag.seed, 73, 1.25, 1.7);
    plate(
      parts.steel,
      foot.at(x, half + 0.06, h),
      [0.11, 0.16, 0.06],
      foot,
      steel,
    );
    member(
      parts.steel,
      foot.at(x, half + 0.026, h + 0.15),
      foot.at(x, half + 0.026, to - 0.1),
      round(0.014, 6),
      steel,
    );
  }
}

export interface Post {
  size: [number, number];
  top: number;
  cast: boolean;
  main: boolean;
  fine?: boolean;
  painted?: boolean;
  head?: number;
  seat?: number;
}

function corbel(
  parts: Structure,
  foot: Foot,
  size: [number, number],
  level: number,
  tag: Tag,
) {
  const half = size[0] / 2 - 0.035;
  const face = -size[1] / 2 + 0.03;
  const reach = face - 0.03 - between(tag.seed, 80, 0.27, 0.31);
  const top = level - 0.024;
  const profile = [
    [face, top],
    [reach, top],
    [reach, top - 0.2],
    [face, top - 0.47],
  ] as const;
  const mark = marked(tag);
  const push = (x: number, k: number, normal: number[], across: number) => {
    const [z = 0, h = 0] = profile[k] ?? [];
    parts.column.vertex(foot.at(x, z, h), normal, [
      [across, h - level + 3],
      [level - h, mark],
      [half * 2, 0],
    ]);
  };
  profile.slice(1).forEach(([z, h], i) => {
    const [z0, h0] = profile[i] ?? [z, h];
    const long = Math.hypot(z - z0, h - h0);
    const normal = offset(
      [0, 0, 0],
      [
        [foot.out, (h - h0) / long],
        [up, (z0 - z) / long],
      ],
    );
    const first = parts.column.count;
    for (const k of [i, i + 1])
      for (const side of [-1, 1])
        push(side * half, k, normal, side > 0 ? 1 : 0);
    parts.column.quad(first, first + 1, first + 3, first + 2);
  });
  for (const side of [-1, 1]) {
    const first = parts.column.count;
    const normal = foot.along.map((v) => v * side);
    for (let k = 0; k < 4; k++)
      push(side * half, k, normal, k === 0 || k === 3 ? 0 : 0.6);
    parts.column.quad(first, first + 1, first + 2, first + 3);
  }
  plate(
    parts.steel,
    foot.at(0, (face + reach) / 2 - 0.05, level - 0.012),
    [half - 0.05, 0.014, 0.11],
    foot,
    { ...tag, kind: finishKind.rubber },
  );
}

function spliced(
  parts: Structure,
  foot: Foot,
  { size, seat }: Post,
  level: number,
  top: number,
  tag: Tag,
) {
  const [width, depth] = size;
  const steel = { ...tag, kind: finishKind.plate };
  const cover = (z: number, h: number, wide: number, tall: number) => {
    plate(parts.steel, foot.at(0, z, h), [wide, tall, 0.011], foot, steel);
    for (const x of [-0.6, 0.6])
      for (const y of [-0.72, -0.3, 0.3, 0.72])
        plate(
          parts.steel,
          foot.at(x * wide, z + Math.sign(z) * 0.018, h + y * tall),
          [0.017, 0.017, 0.009],
          foot,
          steel,
        );
  };
  if (top - level > spliceAt * 1.7)
    for (const side of [-1, 1])
      cover(
        side * (depth / 2 + 0.009),
        level + spliceAt + between(tag.seed, 81, -0.02, 0.02),
        width / 2 - 0.012,
        0.27,
      );
  if (seat) cover(-depth / 2 - 0.009, seat + 0.23, width / 2 + 0.035, 0.31);
}

function screwJack(parts: Structure, foot: Foot, level: number, tag: Tag) {
  const lift = between(tag.seed, 14, 0.07, 0.2);
  const steel = { ...tag, kind: finishKind.plate };
  const rod = (from: number, to: number, radius: number, sides: number) => {
    member(
      parts.steel,
      foot.at(0, 0, level + from),
      foot.at(0, 0, level + to),
      round(radius, sides),
      steel,
    );
  };
  rod(0, lift + 0.1, 0.026, 8);
  rod(lift - 0.025, lift, 0.07, 6);
  return level + lift;
}

function steelPost(
  parts: Structure,
  foot: Foot,
  post: Post,
  base: number,
  tag: Tag,
) {
  const { size, top, main, painted, fine = main } = post;
  const level = basePlate(parts, foot, size[0], size[1], base, tag, fine);
  const jacked = tag.site === "street" && !main;
  const low = jacked ? screwJack(parts, foot, level, tag) : level;
  member(
    parts.steel,
    foot.at(0, 0, low),
    foot.at(0, 0, top),
    main ? rolled(...size) : tube(...size),
    { ...tag, kind: painted ? finishKind.painted : finishKind.section },
    foot.along,
  );
  if (!main) return;
  gussets(parts, foot, size[0], size[1], level, tag);
  spliced(parts, foot, post, level, top, tag);
  fittings(parts, foot, size[1] / 2, level, top, tag);
}

export function planted(parts: Structure, foot: Foot, post: Post) {
  const { size, top, cast, main, fine = main } = post;
  const { site } = parts;
  const seed = seedAt(foot.at(0, 0, 0));
  const pad = padShape(foot, Math.max(...size), cast, site, seed);
  const tag = { site, seed, kind: 0 };
  const kind = site === "street" ? finishKind.timber : finishKind.concrete;
  padBlock(parts, foot, pad, { ...tag, kind });
  soilRing(parts, foot, pad, tag);
  if (fine) tufts(parts, foot, pad, tag);
  if (cast) {
    castShaft(parts, foot, post, pad.top - 0.02, tag);
    if (post.seat) corbel(parts, foot, size, post.seat, tag);
    if (main) fittings(parts, foot, size[1] / 2, pad.high, top, tag);
  } else steelPost(parts, foot, post, pad.top, tag);
}

export function dripLine(
  parts: Structure,
  spots: { at: (out: number) => number[]; run: number }[],
  seed: number,
) {
  const mark = marked({
    site: parts.site,
    seed: seedAt([seed]),
    kind: 0,
  });
  const first = parts.soil.count;
  for (const { at, run } of spots) {
    const wander =
      0.1 * Math.sin(run * 0.37 + seed) + 0.05 * Math.sin(run * 1.3);
    for (const [out, t] of [
      [-0.34, 1],
      [0, 0],
      [0.34, 1],
    ] as const)
      parts.soil.vertex(at(out * (1 + wander) + wander * 0.4), up, [
        [t, run],
        [0, mark],
        [0.62, 1],
      ]);
  }
  parts.soil.grid(spots.length, 3, first, true);
}
