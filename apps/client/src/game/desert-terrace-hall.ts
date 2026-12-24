import * as THREE from "three/webgpu";
import {
  dark,
  type Finish,
  kinds,
  type Kit,
  pairsOf,
  plain,
  type Rgb,
  type Spot,
} from "./desert-lookout-kit.ts";
import { levels, pointsOf } from "./desert-lookout-plan.ts";

type Height = (t: number) => number;

interface Frame {
  long: number;
  wide: number;
  place: (t: number, v: number, y: number) => THREE.Vector3;
}

const rim = 5.7;
const roof = 4.65;
const soffit = 4.05;
const kink = 22.1;
const toe = 0.3;
const slope = 0.365;
const rampThick = 1;
const fold = kink + (rim - rampThick - soffit) / slope;
const landing = kink + (rim - rampThick) / slope;
const rampEnd = 36.4;
const outside = -0.4;
const inside = 0.9;
const groove = [0, 0.4] as const;
const grooveDeep = 0.35;
const paneInset = 0.75;
const cheekInset = 0.3;
const tall = 2.45;
const stairWide = 1.65;
const kerb = 0.28;
const risers = 27;
const rests = [11, 18];
const restLong = 1.8;

const pale: Finish = { kind: kinds.slab, tint: [1.08, 1.13, 1.2] };
const deck: Finish = { kind: kinds.paving, tint: [0.52, 0.52, 0.48] };
const turf: Finish = { kind: kinds.road, tint: [0.02, 0.06, 0.026] };
const step = plain([0.5, 0.48, 0.43]);
const cheek = plain([0.2, 0.19, 0.18]);
const pane = plain([0.035, 0.042, 0.038]);
const bronze: Rgb = [0.13, 0.095, 0.06];

const top: Height = (t) => Math.max(toe, rim - Math.max(0, t - kink) * slope);
const under: Height = (t) => Math.max(0, Math.min(soffit, top(t) - rampThick));
const ground: Height = () => 0;
const floor: Height = (t) =>
  roof * (1 - Math.max(0, t - kink) / (rampEnd - kink));

function frameOf(ring: number[]): Frame {
  const [, far, corner, side] = pointsOf(ring);
  if (!far || !corner || !side) throw new Error("terrace hall needs 4 corners");
  const along = far.clone().sub(corner);
  const across = side.clone().sub(corner);
  const [long, wide] = [along.length(), across.length()];
  along.normalize();
  across.normalize();
  return {
    long,
    wide,
    place: (t, v, y) =>
      new THREE.Vector3(
        corner.x + along.x * t + across.x * v,
        y,
        corner.y + along.y * t + across.y * v,
      ),
  };
}

function around({ long, wide }: Frame, inset: number, until = long): Spot[] {
  const folds = [landing, fold, kink, inset].filter((t) => t < until);
  const stops = [until, ...folds];
  return [
    ...stops.map((t): Spot => [t, inset]),
    ...stops.toReversed().map((t): Spot => [t, wide - inset]),
  ];
}

function face(
  kit: Kit,
  frame: Frame,
  line: Spot[],
  [low, high]: [Height, Height],
  finish: Finish,
) {
  const course = levels.parapet - rim;
  for (const [a, b] of pairsOf(line, false)) {
    const corners = (
      [
        [a, low],
        [b, low],
        [b, high],
        [a, high],
      ] as const
    ).map(([[t, v], height]): [number, number, number] => [t, v, height(t)]);
    kit.quad(
      corners.map((p) => frame.place(...p)),
      corners.map(([t, v, y]): Spot => [t + v, y + course]),
      finish,
    );
  }
}

function capping(
  kit: Kit,
  frame: Frame,
  [near, far]: readonly [number, number],
  height: Height,
  finish: Finish,
) {
  const inner = around(frame, far);
  pairsOf(around(frame, near), false).forEach(([a, b], k) => {
    const [d, c] = [inner[k] ?? a, inner[k + 1] ?? b];
    kit.quad(
      [a, b, c, d].map(([t, v]) => frame.place(t, v, height(t))),
      [a, b, c, d],
      finish,
    );
  });
}

function rims(kit: Kit, frame: Frame) {
  const sunk: Height = (t) => top(t) - grooveDeep;
  const [from, to] = groove;
  face(kit, frame, around(frame, outside), [under, top], pale);
  face(kit, frame, around(frame, from).toReversed(), [sunk, top], pale);
  face(kit, frame, around(frame, to), [sunk, top], pale);
  face(kit, frame, around(frame, inside).toReversed(), [floor, top], pale);
  capping(kit, frame, [outside, from], top, pale);
  capping(kit, frame, groove, sunk, plain(dark));
  capping(kit, frame, [to, inside], top, pale);
  capping(kit, frame, [inside, outside], under, step);
  const { long, wide } = frame;
  for (const [a, b] of [
    [inside, outside],
    [wide - outside, wide - inside],
  ] as const)
    face(
      kit,
      frame,
      [
        [long, a],
        [long, b],
      ],
      [ground, top],
      pale,
    );
}

function slopes(kit: Kit, frame: Frame) {
  const stair = frame.wide - inside - stairWide;
  const patch = ([a, b]: Spot, [v, w]: Spot, height: Height, skin: Finish) => {
    const spots: Spot[] = [
      [a, v],
      [a, w],
      [b, w],
      [b, v],
    ];
    kit.quad(
      spots.map(([t, u]) => frame.place(t, u, height(t))),
      spots,
      skin,
    );
  };
  patch([inside, kink], [inside, frame.wide - inside], () => roof, deck);
  patch([kink, rampEnd], [inside, stair - kerb], floor, turf);
  kit.beam(
    frame.place(kink, stair - kerb / 2, roof),
    frame.place(rampEnd, stair - kerb / 2, 0.05),
    [kerb, 0.34],
    step,
  );
  const going = (rampEnd - kink - restLong * rests.length) / risers;
  let t = kink;
  for (let k = 0; k < risers; k++) {
    const [high, low] = [k, k + 1].map((n) => roof * (1 - n / risers));
    const across: Spot = [stair, frame.wide - inside];
    face(
      kit,
      frame,
      [
        [t, across[1]],
        [t, across[0]],
      ],
      [() => low ?? 0, () => high ?? 0],
      step,
    );
    const next = t + going + (rests.includes(k + 1) ? restLong : 0);
    patch([t, next], across, () => (low ?? 0) + 0.02, step);
    t = next;
  }
}

function below(kit: Kit, frame: Frame) {
  const glass = around(frame, paneInset, fold);
  const { wide } = frame;
  face(kit, frame, glass, [ground, under], pane);
  for (const v of [cheekInset, wide - cheekInset]) {
    const run: Spot[] = [
      [landing, v],
      [fold, v],
    ];
    face(
      kit,
      frame,
      v < wide / 2 ? run : run.toReversed(),
      [ground, under],
      cheek,
    );
  }
  for (let t = 2.1; t < fold; t += 2.18)
    for (const v of [paneInset, wide - paneInset])
      kit.beam(
        frame.place(t, v, 0),
        frame.place(t, v, soffit),
        [0.1, 0.16],
        plain(bronze),
      );
}

function screens(kit: Kit, frame: Frame) {
  const pier = ([from, to]: Spot, [near, far]: Spot, height: number) => {
    const line: Spot[] = [
      [to, near],
      [from, near],
      [from, far],
      [to, far],
      [to, near],
    ];
    face(kit, frame, line, [ground, () => height], pale);
    const lid = line.slice(0, 4);
    kit.quad(
      lid.map(([t, v]) => frame.place(t, v, height)),
      lid.map(([t, v]): Spot => [t, v]),
      pale,
    );
  };
  const { wide } = frame;
  const wing = 27.6;
  for (const near of [outside + 0.1, wide - outside - 1.2])
    pier([wing - 0.35, wing + 0.35], [near, near + 1.1], under(wing) + 0.3);
  for (const t of [23.1, 13.9]) pier([t - 0.22, t + 0.22], [-0.25, 0.35], tall);
  for (const run of [
    [7.1, 11.8],
    [5.1, 6.2],
    [0.9, 4.3],
  ] as Spot[])
    pier(run, [-0.2, 0.1], tall);
}

export function terraceHall(kit: Kit, ring: number[]) {
  const frame = frameOf(ring);
  rims(kit, frame);
  slopes(kit, frame);
  below(kit, frame);
  screens(kit, frame);
}
