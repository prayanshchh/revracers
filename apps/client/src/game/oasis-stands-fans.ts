import {
  type Coat,
  hash,
  type Kit,
  local,
  type Vec,
} from "./oasis-stands-kit.ts";
import { graphicFace } from "./oasis-pit-signs.ts";
import type { Builder } from "./training-layout.ts";
import type { LightShape } from "./oasis-stands-light.ts";
import { levels, type MainShape, type SeatRow } from "./oasis-stands-main.ts";
import { galvanised } from "./oasis-stands-paint.ts";

type Stripes = [number, number, number][];

const designs: Stripes[] = [
  [
    [0.78, 0.08, 0.12],
    [0.95, 0.95, 0.93],
  ],
  [
    [0.1, 0.45, 0.2],
    [0.95, 0.95, 0.93],
    [0.78, 0.08, 0.12],
  ],
  [
    [0.95, 0.45, 0.06],
    [0.95, 0.95, 0.93],
  ],
  [
    [0.08, 0.16, 0.5],
    [0.95, 0.95, 0.93],
    [0.78, 0.08, 0.12],
  ],
  [
    [0.05, 0.05, 0.06],
    [0.9, 0.75, 0.05],
    [0.78, 0.08, 0.12],
  ],
  [
    [0.0, 0.5, 0.55],
    [0.08, 0.09, 0.1],
  ],
  [
    [0.85, 0.85, 0.82],
    [0.78, 0.08, 0.12],
    [0.85, 0.85, 0.82],
  ],
];

type Place = (u: number, h: number) => Vec;

function striped(
  kit: Kit,
  place: Place,
  [w, h]: [number, number],
  design: Stripes,
  upright: boolean,
) {
  design.forEach((colour, i) => {
    const t0 = i / design.length;
    const t1 = (i + 1) / design.length;
    const coat: Coat = { colour, glow: 0.22, gloss: 0.3 };
    const count = upright ? 3 : 7;
    const left = upright ? t0 * w : 0;
    const right = upright ? t1 * w : w;
    const high = upright ? 0 : -t0 * h;
    const low = upright ? -h : -t1 * h;
    for (let k = 0; k < count; k++) {
      const x = left + ((right - left) * k) / count;
      const y = left + ((right - left) * (k + 1)) / count;
      const corners = [
        place(x, high),
        place(y, high),
        place(y, low),
        place(x, low),
      ];
      kit.face(corners, coat);
      kit.face([...corners].reverse(), coat);
    }
  });
}

export function pennant(kit: Kit, pole: Vec, index: number, tall: number) {
  const [x, y, z] = pole;
  const design = designs[index % designs.length];
  if (!design) return;
  const wave = index * 2.39;
  const width = 3.53 + hash(index) * 1.14;
  const point = (u: number, h: number): Vec => [
    x + u * 0.86,
    y + tall + h - 0.21 - u * 0.093 + Math.sin(u * 2.3 + wave) * u * 0.023,
    z + u * 0.36 + Math.sin(u * 2.7 + h * 0.36 + wave) * u * 0.083,
  ];
  kit.beam([x, y - 0.4, z], [x, y + tall, z], 0.114, galvanised);
  kit.beam([x, y - 0.28, z], [x, y + 1.1, z], 0.32, galvanised);
  striped(kit, point, [width, 1.93], design, index % 3 === 0);
}

function banners(
  kit: Kit,
  frame: MainShape["frame"],
  length: number,
  [d, top]: [number, number],
  seed: number,
) {
  for (let a = 4; a < length - 6; a += 9) {
    const r = hash(seed + a * 0.31);
    if (r > 0.42) continue;
    const width = 2.2 + 2.6 * hash(seed + a);
    const design = designs[Math.floor(hash(a * 1.7 + seed) * designs.length)];
    if (!design) continue;
    const drop = 0.9 + 0.5 * hash(a + seed * 3);
    striped(
      kit,
      (u, h) => local(frame, a + u, d, top + h),
      [width, drop],
      design,
      r < 0.2,
    );
  }
}

function waved(kit: Kit, rows: SeatRow[], seed: number) {
  rows.forEach((row, i) => {
    for (let a = row.from + 3; a < row.to - 3; a += 11) {
      const at = a + 6 * hash(seed + i * 13 + a);
      if (hash(seed * 1.3 + i * 7 + a * 0.17) > 0.06) continue;
      if (row.gaps.some(([lo, hi]) => at > lo - 0.6 && at < hi + 0.6)) continue;
      const foot = local(row.frame, at, row.d + 0.5, row.h + 0.45);
      const tip = local(row.frame, at + 0.25, row.d + 0.2, row.h + 2.6);
      kit.beam(foot, tip, 0.03, galvanised);
      const design = designs[Math.floor(hash(at + i) * designs.length)];
      if (!design) continue;
      striped(
        kit,
        (u, h) =>
          local(
            row.frame,
            at + 0.25 + u,
            row.d + 0.2 + u * 0.21 + u * 0.123 * Math.sin(7 * u + at + h),
            row.h + 2.6 + h - 0.094 * u * u,
          ),
        [1.2, 0.8],
        design,
        hash(at * 3 + i) < 0.5,
      );
    }
  });
}

function fascia(
  kit: Kit,
  print: Builder,
  frame: MainShape["frame"],
  length: number,
  d: number,
  h: number,
  seed: number,
) {
  const n = Math.max(2, Math.round(length / 7.86));
  const dir =
    frame.along[1] * frame.back[0] - frame.along[0] * frame.back[1] > 0
      ? 1
      : -1;
  const pitch = length / n;
  const half = pitch * 0.489;
  for (let i = 0; i < n; i++) {
    const m = (i + 0.5) * pitch;
    const from = m - half * dir,
      to = m + half * dir;
    const at = (a: number, y: number, r = 0) => local(frame, a, d - r, h + y);
    const k = (i + seed) % 9;
    const coat: Coat = { colour: [0.052, 0.065, 0.081], glow: 0.1 };
    kit.beam(at(from, 0), at(to, 0), 0.095, coat, 1.28);
    graphicFace(
      print,
      [
        at(from, -0.578, 0.053),
        at(to, -0.578, 0.053),
        at(to, 0.578, 0.053),
        at(from, 0.578, 0.053),
      ],
      k < 5 ? "standEvent" : "standPartner",
    );
    kit.beam(at(from, -0.622, 0.047), at(to, -0.622, 0.047), 0.073, galvanised);
    for (const a of [m - pitch * 0.37, m + pitch * 0.37])
      kit.beam(at(a, 0), at(a, 0, -0.29), 0.085, galvanised);
  }
}

export function fanDressing(
  kit: Kit,
  main: MainShape,
  light: LightShape[],
  print: Builder,
) {
  fascia(
    kit,
    print,
    main.frame,
    main.length,
    levels.walkFront - 0.214,
    levels.walkLift + 0.38,
    2,
  );
  fascia(
    kit,
    print,
    main.frame,
    main.length,
    -0.283,
    levels.lowerLift - 0.565,
    7,
  );
  banners(kit, main.frame, main.length, [-0.12, levels.lowerLift + 1.3], 3);
  banners(
    kit,
    main.frame,
    main.length,
    [levels.walkFront - 0.14, levels.walkLift + 0.9],
    11,
  );
  waved(kit, main.rows, 5);
  light.forEach((shape, i) => {
    fascia(
      kit,
      print,
      shape.frame,
      shape.length,
      -0.16,
      shape.lift + 0.028,
      i * 3,
    );
    banners(kit, shape.frame, shape.length, [-0.1, shape.lift + 1.05], 40 + i);
    waved(kit, shape.rows, 60 + i);
  });
}

export function stewards(main: MainShape, light: LightShape[]): number[] {
  const spots: number[] = [];
  const line = (
    frame: MainShape["frame"],
    length: number,
    [d, h]: [number, number],
    step: number,
  ) => {
    for (let a = step / 2; a < length; a += step)
      spots.push(...local(frame, a + 2 * hash(a + d), d, h + 0.24));
  };
  line(main.frame, main.length, [1.0, levels.lowerLift], 24);
  line(main.frame, main.length, [levels.walkFront + 0.8, levels.walkLift], 30);
  for (const shape of light)
    line(shape.frame, shape.length, [0.8, shape.lift - 0.5], 28);
  return spots;
}
