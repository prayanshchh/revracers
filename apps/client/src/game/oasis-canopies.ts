import { Vector3 } from "three";
import {
  cable,
  cloth,
  creamLight,
  ivory,
  lining,
  red,
  sheet,
  steel,
} from "./oasis-structure.ts";
import { Frame, pearl, type Point } from "./desert-frame.ts";
import type { StandSpec } from "./grandstand.ts";
import { wallAt } from "./street-layout.ts";
import { type Builder, type Station, wrap } from "./training-layout.ts";

type Sample = (s: number) => Station;

function rearEdgeOf(
  front: [Vector3, Vector3],
  rear: [Vector3, Vector3],
): [Vector3, Vector3] {
  const chord = front[1].clone().sub(front[0]).setY(0);
  const farChord = rear[1].clone().sub(rear[0]);
  const folds = ([0, 1] as const).some((side) => {
    const offset = rear[side].clone().sub(front[side]);
    return (
      chord.clone().cross(offset).y * farChord.clone().cross(offset).y <= 0
    );
  });
  if (!folds) return rear;
  const setback = rear[0]
    .clone()
    .add(rear[1])
    .sub(front[0])
    .sub(front[1])
    .multiplyScalar(0.5)
    .setY(0);
  setback.sub(setback.clone().projectOnVector(chord));
  setback.clampLength(0, chord.length() * 1.26);
  return [front[0].clone().add(setback), front[1].clone().add(setback)];
}

function canopy(
  front: [Vector3, Vector3],
  rear: [Vector3, Vector3],
  depth: number,
  rise: number,
) {
  const back = rearEdgeOf(front, rear);
  const peakHeight = Math.min(
    rise,
    front[0].distanceTo(front[1]) * 0.43,
    back[0].distanceTo(front[0]) * 0.42,
  );
  return (u: number, v: number): Point => {
    const arch = Math.sin(Math.PI * u) ** 2;
    const across = Math.abs(2 * u - 1);
    const along = v < 0.625 ? (0.625 - v) / 0.625 : (v - 0.625) / 0.375;
    const peak = 1 - Math.max(across, along);
    const at = v + ((1.35 * arch) / depth) * (1 - v);
    const corner = front[0].clone().lerp(front[1], u);
    const opposite = back[0].clone().lerp(back[1], u);
    const surface = corner.lerp(opposite, at);
    surface.y +=
      0.7 * (1 - v) + 1.01 * arch * (1 - v) ** 4 + peakHeight * peak ** 1.65;
    return surface.toArray();
  };
}

export function standCanopies(
  mesh: Builder,
  at: Sample,
  length: number,
  spec: StandSpec,
) {
  const span = wrap(spec.to - spec.from, length);
  const count = Math.max(1, Math.round(span / (spec.rows >= 24 ? 26 : 21)));
  const width = span / count;
  const top = Math.max(
    2.3 + spec.rows * 0.2,
    spec.top ?? 2.3 + spec.rows * 0.45,
  );
  const baseHeight = top + (spec.clearance ?? 5.2) + (spec.lift ?? 0);
  const overhang = spec.overhang ?? 4.5;
  const back = spec.rows * 0.8 + 3.7;
  const world = new Frame(mesh, [0, 0, 0], 1, 0);
  const baseAt = (s: Station) =>
    spec.lateral ?? wallAt(s, spec.side) + (spec.gap ?? 3.4);
  const point = (s: Station, d: number, h: number): Point => [
    s.x + s.lx * d * spec.side,
    s.y + h,
    s.z + s.lz * d * spec.side,
  ];

  for (let i = 0; i < count; i++) {
    const station = (u: number) => at(spec.from + (i + u) * width);
    const anchor = (u: number, offset: number) => {
      const s = station(u);
      return new Vector3(...point(s, baseAt(s) + offset, baseHeight));
    };
    const clothPoint = canopy(
      [anchor(0, -overhang), anchor(1, -overhang)],
      [anchor(0, back), anchor(1, back)],
      back + overhang,
      Math.min(6.3, width * 0.27),
    );
    const ordered = (u: number, v: number) =>
      clothPoint(spec.side < 0 ? u : 1 - u, v);
    sheet(mesh, ordered, 12, 16, cloth, lining);
    cable(world, (u) => clothPoint(u, 0), 12, 0.15, ivory);
    cable(world, (u) => clothPoint(u, 1), 12, 0.12, pearl);
    cable(world, (v) => clothPoint(0.5, v), 16, 0.062, pearl);
    const middle = station(0.5);
    const peak = clothPoint(0.5, 0.625);
    const rear = clothPoint(0.5, 1);
    const mastBase: Point = [
      rear[0] + 1.1 * middle.lx * spec.side,
      middle.y - 0.2,
      rear[2] + 1.1 * middle.lz * spec.side,
    ];
    const mastHead: Point = [mastBase[0], peak[1] + 1.1, mastBase[2]];
    const mastHeight = mastHead[1] - mastBase[1];
    const support = new Frame(mesh, mastBase, -middle.lz, middle.lx);
    support.bar(0, mastHeight / 2, 0, 0.45, mastHeight, 0.45, ivory);
    support.bar(0, 0.48, 0, 0.98, 1.4, 0.98, steel);
    world.beam(mastHead, peak, 0.11, ivory);
    world.beam(mastHead, rear, 0.09, steel);
    for (const u of [0.16, 0.84]) {
      const s = station(u);
      const [sx, sy, sz] = clothPoint(u, 0.09);
      const strut: Point = [sx, sy - 1.15, sz];
      world.beam(strut, clothPoint(u, 0), 0.22, steel);
      const [x, y, z] = strut;
      const lamp = new Frame(mesh, [x, y, z], -s.lz, s.lx);
      lamp.bar(0, -0.09, 0, 2.45, 0.19, 0.33, steel);
      lamp.bar(0, -0.198, 0, 2.31, 0.048, 0.23, creamLight);
    }
    world.beam(clothPoint(0.16, 0.08), clothPoint(0.84, 0.08), 0.16, pearl);

    for (const u of i === count - 1 ? [0, 1] : [0]) {
      cable(world, (v) => clothPoint(u, v), 12, 0.17, pearl);
      const s = station(u);
      const legBase = point(s, baseAt(s) - 0.65, -0.2);
      const leg = new Frame(mesh, legBase, -s.lz, s.lx);
      const height = baseHeight + 0.12;
      leg.bar(0, height / 2, 0, 0.31, height, 0.31, ivory);
      leg.bar(0, 0.73, 0, 0.48, 1.84, 0.48, red);
      world.beam(leg.at(0, height, 0), clothPoint(u, 0), 0.29, pearl);
      world.beam(leg.at(0, height - 1.65, 0), clothPoint(u, 0.2), 0.14, steel);
    }
  }
}
