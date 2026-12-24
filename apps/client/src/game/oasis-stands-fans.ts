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
import { levels, type MainShape } from "./oasis-stands-main.ts";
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
  });
}
