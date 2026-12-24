import { type Vector2, Vector3 } from "three";
import type { Builder } from "./training-layout.ts";

type Tone = [number, number, number];

export interface Frame {
  centre: Vector2;
  along: Vector2;
  across: Vector2;
  length: number;
  width: number;
}

export interface Works {
  walls: Builder;
  lot: number;
  block: (
    centre: [number, number, number],
    size: [number, number, number],
    along: Vector2,
    colour: Tone,
  ) => void;
}

const tileCode = 9;

const eave = 0.55;
const slope = 0.4;
const hip = 0.85;
const board = 0.16;
const ridge = 0.2;
const clay: Tone[] = [
  [0.3, 0.145, 0.085],
  [0.26, 0.14, 0.09],
  [0.33, 0.17, 0.1],
  [0.24, 0.15, 0.11],
];
const timber: Tone = [0.13, 0.085, 0.055];
const pot: Tone = [0.27, 0.15, 0.1];

interface Look {
  walls: Tone;
  roll: (salt: number) => number;
}

type Corner = [along: number, across: number, rise: number];

export function tiledRoof(
  site: Works,
  frame: Frame,
  top: number,
  look: Look,
): void {
  const { centre, along, across, length, width } = frame;
  const half = width / 2 + eave;
  const reach = length / 2 + eave;
  const gable = look.roll(21) < 0.4;
  const inset = gable ? 0 : Math.min(half * hip, reach * 0.9);
  const pitch = slope * (0.9 + 0.3 * look.roll(22));
  const high = half * pitch;
  const sag = 0.03 + 0.09 * look.roll(23);
  const tone = clay[Math.floor(look.roll(24) * clay.length)] ?? pot;
  const at = ([u, c, rise]: Corner): [number, number, number] => [
    centre.x + along.x * u + across.x * c,
    top + board + rise,
    centre.y + along.y * u + across.y * c,
  ];
  const face = (corners: Corner[], lie: (corner: Corner) => number[]) => {
    const [a, b, c] = corners.map((corner) => new Vector3(...at(corner)));
    if (!a || !b || !c) return;
    const normal = b.sub(a).cross(c.sub(a)).normalize();
    const seen = normal.y > 0;
    if (!seen) normal.negate();
    const first = site.walls.count;
    for (const corner of corners)
      site.walls.vertex(at(corner), normal.toArray(), [
        lie(corner),
        [tone[0], tone[1]],
        [tone[2], site.lot * 1000 + tileCode * 100],
      ]);
    for (let k = 1; k + 1 < corners.length; k++)
      if (seen) site.walls.index.push(first, first + k, first + k + 1);
      else site.walls.index.push(first, first + k + 1, first + k);
  };
  const steep = Math.hypot(1, pitch);
  for (const side of [-1, 1]) {
    const down = ([u, c]: Corner) => [u, (half - Math.abs(c)) * steep];
    const low = (u: number): Corner => [u, side * half, 0];
    face(
      [low(-reach), low(0), [0, 0, high - sag], [inset - reach, 0, high]],
      down,
    );
    face(
      [low(0), low(reach), [reach - inset, 0, high], [0, 0, high - sag]],
      down,
    );
    if (inset > 0)
      face(
        [
          [side * reach, -half, 0],
          [side * reach, half, 0],
          [side * (reach - inset), 0, high],
        ],
        ([u, c]) => [c, (reach - Math.abs(u)) * steep],
      );
    else gableEnd(site, at, side * (length / 2), half, high, look.walls);
  }
  site.block(
    [centre.x, top + board / 2, centre.y],
    [2 * reach - 0.05, board, 2 * half - 0.05],
    along,
    timber,
  );
  const run = 2 * (reach - inset);
  if (run > 0.5)
    site.block(
      [centre.x, top + board + high - sag / 2, centre.y],
      [run, ridge * 0.6, ridge],
      along,
      pot,
    );
  chimneys(site, frame, look, (u, c) => {
    const [x, , z] = at([u * run * 0.8, c * width * 0.45, 0]);
    const drop = (Math.abs(c) * width * 0.45) / half;
    return [x, top + board + high * (1 - drop) - 0.3, z];
  });
}

function chimneys(
  site: Works,
  { along }: Frame,
  look: Look,
  foot: (along: number, across: number) => [number, number, number],
): void {
  const { roll, walls } = look;
  const stacks = roll(25) < 0.75 ? 1 + Math.floor(roll(26) * 2) : 0;
  for (let k = 0; k < stacks; k++) {
    const [x, from, z] = foot(roll(27 + k) - 0.5, roll(31 + k) - 0.5);
    const tall = 1.1 + 0.6 * roll(35 + k);
    site.block([x, from + tall / 2, z], [0.62, tall, 0.5], along, walls);
    site.block([x, from + tall, z], [0.78, 0.09, 0.66], along, pot);
    site.block([x, from + tall + 0.16, z], [0.5, 0.24, 0.2], along, pot);
  }
}

function gableEnd(
  site: Works,
  at: (corner: Corner) => number[],
  u: number,
  half: number,
  high: number,
  colour: Tone,
): void {
  const facing = Math.sign(u);
  const [ax = 0, , az = 0] = at([0, 0, 0]);
  const [bx = 0, , bz = 0] = at([facing, 0, 0]);
  const normal = [bx - ax, 0, bz - az];
  const first = site.walls.count;
  for (const corner of [
    [u, -half, 0],
    [u, half, 0],
    [u, 0, high],
  ] as Corner[])
    site.walls.vertex(at(corner), normal, [
      [corner[1], corner[2]],
      [colour[0], colour[1]],
      [colour[2], site.lot * 1000],
    ]);
  if (facing > 0) site.walls.index.push(first, first + 2, first + 1);
  else site.walls.index.push(first, first + 1, first + 2);
}
