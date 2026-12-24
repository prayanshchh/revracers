import type { Vec } from "./oasis-stands-kit.ts";
import type { Station } from "./training-layout.ts";

interface ModelledPalm {
  foot: Vec;
  trunk: number;
}

type Offset = [number, number];

const palmKind = 4;
const rootDepth = 0.1;
const crownRise = 0.8;
const crownWiden = 1.5;
const suns: [number, number][] = [
  [85.4, 7.2],
  [129.1, 49.8],
  [179.6, 49.8],
  [250.3, 47.9],
  [274.6, 13.1],
];
const swing = [-9, 0, 9];
const crownHalf = 2.5;
const stride = 3;
const cell = 2;
const edge = 200;
const directions = 16;
const tau = Math.PI * 2;
const bothWays = 128;
const groves = new Map<string, ModelledPalm[]>();
let isInside: (x: number, z: number) => boolean = () => false;

export function newGrove(name: string): ModelledPalm[] {
  const grove: ModelledPalm[] = [];
  groves.set(name, grove);
  return grove;
}

export function wallsRoundGroves(list: Station[]): void {
  const x0 = Math.min(...list.map(({ x }) => x)) - edge;
  const z0 = Math.min(...list.map(({ z }) => z)) - edge;
  const wide = Math.max(...list.map(({ x }) => x)) + edge - x0;
  const deep = Math.max(...list.map(({ z }) => z)) + edge - z0;
  const columns = Math.ceil(wide / cell);
  const inside = new Uint8Array(columns * Math.ceil(deep / cell));
  const at = (x: number, z: number) =>
    Math.floor((z - z0) / cell) * columns + Math.floor((x - x0) / cell);
  for (const { x, z, lx, lz, wallLeft, wallRight } of list)
    for (let lateral = -wallRight; lateral < wallLeft; lateral += cell / 2)
      inside[at(x + lx * lateral, z + lz * lateral)] = 1;
  isInside = (x, z) => inside[at(x, z)] === 1;
}

function strip(height: number, [bearing, elevation]: [number, number]) {
  const reach = height / Math.tan((elevation * Math.PI) / 180);
  return swing.flatMap((turn) => {
    const angle = ((bearing + turn) * Math.PI) / 180;
    const [dx, dz] = [-Math.sin(angle), Math.cos(angle)];
    const steps = Math.ceil(reach / stride);
    return Array.from({ length: steps }, (_, i) =>
      [-crownHalf, crownHalf].map((side): Offset => {
        const far = (i + 1) * stride;
        return [dx * far - dz * side, dz * far + dx * side];
      }),
    ).flat();
  });
}

function overWalls({ foot, trunk }: ModelledPalm): Offset[] {
  const [x, , z] = foot;
  return suns
    .flatMap((sun) => strip(trunk + crownRise, sun))
    .filter(([dx, dz]) => isInside(x + dx, z + dz));
}

function heldBack(crossing: Offset[]): number {
  if (crossing.length === 0) return 0;
  const ways = Array.from({ length: directions }, (_, i) => {
    const turn = (i + 0.5) / directions;
    const [east, south] = [Math.cos(turn * tau), Math.sin(turn * tau)];
    let ahead = Infinity;
    let around = Infinity;
    for (const [dx, dz] of crossing) {
      const along = dx * east + dz * south;
      ahead = Math.min(ahead, along);
      around = Math.min(around, Math.abs(along));
    }
    return { turn, ahead, around };
  });
  const ahead = ways.reduce((a, b) => (b.ahead > a.ahead ? b : a));
  const around = ways.reduce((a, b) => (b.around > a.around ? b : a));
  const oneWay = ahead.ahead >= around.around * 0.5;
  const { turn } = oneWay ? ahead : around;
  const room = Math.max(oneWay ? ahead.ahead : around.around, 1) - 1;
  return -(Math.floor(room) + (oneWay ? 0 : bothWays) + turn);
}

export function modelledPalms(): number[] {
  return [...groves.values()].flat().flatMap((palm, i) => {
    const [x, y, z] = palm.foot;
    return [
      x,
      -z,
      y - rootDepth,
      palm.trunk + crownRise,
      palmKind,
      (i * 0.618) % 1,
      heldBack(overWalls(palm)),
      crownWiden,
    ];
  });
}
