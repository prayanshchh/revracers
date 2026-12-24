import source from "../../../../content/tracks/pearl-oasis/pit-people.json";
import { Vector3 } from "three";
import { type Kit, lane, teamFinish } from "./oasis-pit-kit.ts";
import { seatLine, stoolAt } from "./oasis-pit-cabin.ts";
import type { Builder } from "./training-layout.ts";

type FigureName = keyof typeof source.figures;

interface Figure {
  position: Int16Array;
  tag: Uint8Array;
  shade: Uint8Array;
  index: Uint16Array;
  normal: Float32Array;
}

interface Look {
  shirt: number[];
  trousers: number[];
  skin: number[];
  hair: number[];
  long: boolean;
  shorts: boolean;
}

const { stand, platform } = lane;
const shadeOne = 100;
const skins = [
  [0.55, 0.33, 0.23],
  [0.42, 0.24, 0.15],
  [0.6, 0.38, 0.27],
  [0.2, 0.1, 0.06],
];
const hairs = [
  [0.03, 0.02, 0.015],
  [0.09, 0.05, 0.025],
  [0.2, 0.13, 0.06],
  [0.16, 0.15, 0.14],
];
const black = [0.016, 0.017, 0.02];
const navy = [0.02, 0.027, 0.05];
const shoe = [0.03, 0.03, 0.032];
const headset = [0.022, 0.023, 0.026];

const figures = new Map<FigureName, Figure>();

function bytes(text: string): ArrayBuffer {
  return Uint8Array.from(atob(text), (c) => c.charCodeAt(0)).buffer;
}

function normalsOf(position: Int16Array, index: Uint16Array): Float32Array {
  const sums = Array.from({ length: position.length / 3 }, () => new Vector3());
  const at = (i: number) => new Vector3().fromArray(position, i * 3);
  for (let t = 0; t < index.length; t += 3) {
    const corner = index.subarray(t, t + 3);
    const [a, b, c] = Array.from(corner, at);
    if (!a || !b || !c) continue;
    const normal = b.sub(a).cross(c.sub(a));
    for (const i of corner) sums[i]?.add(normal);
  }
  return Float32Array.from(sums.flatMap((sum) => sum.normalize().toArray()));
}

function figure(name: FigureName): Figure {
  const ready = figures.get(name);
  if (ready) return ready;
  const raw = source.figures[name];
  const position = new Int16Array(bytes(raw.position));
  const index = new Uint16Array(bytes(raw.index));
  const made = {
    position,
    index,
    tag: new Uint8Array(bytes(raw.tag)),
    shade: new Uint8Array(bytes(raw.shade)),
    normal: normalsOf(position, index),
  };
  figures.set(name, made);
  return made;
}

function coloursOf(look: Look): number[][] {
  const { shirt, trousers, skin, hair } = look;
  const byTag: Record<string, number[]> = {
    shirt,
    sleeve: look.long ? shirt : skin,
    trousers,
    shin: look.shorts ? skin : trousers,
    shoe,
    skin,
    hair,
    headset,
  };
  return source.tags.map((tag) => byTag[tag] ?? skin);
}

function person(
  kit: Kit,
  out: Builder,
  name: FigureName,
  [s, l, h]: [number, number, number],
  turn: number,
  look: Look,
) {
  const { position, normal, tag, shade, index } = figure(name);
  const station = kit.at(s);
  const origin = new Vector3(...kit.point([s, l, h]));
  const facing = new Vector3(-station.lx, 0, -station.lz).applyAxisAngle(
    new Vector3(0, 1, 0),
    turn,
  );
  const left = new Vector3(0, 1, 0).cross(facing);
  const colours = coloursOf(look);
  const skin = source.tags.indexOf("skin");
  const first = out.count;
  const moved = (list: ArrayLike<number>, i: number, scale: number) =>
    left
      .clone()
      .multiplyScalar((list[i * 3] ?? 0) * scale)
      .addScaledVector(facing, (list[i * 3 + 2] ?? 0) * scale)
      .setY((list[i * 3 + 1] ?? 0) * scale);
  for (let i = 0; i < tag.length; i++) {
    const kind = tag[i] ?? 0;
    const tone = kind === skin ? (shade[i] ?? shadeOne) / shadeOne : 1;
    const [r = 0, g = 0, b = 0] = (colours[kind] ?? []).map((v) => v * tone);
    out.vertex(
      moved(position, i, 0.001).add(origin).toArray(),
      moved(normal, i, 1).toArray(),
      [
        [0, 0],
        [r, g],
        [b, 0.03],
      ],
    );
  }
  for (const i of index) out.index.push(first + i);
}

function pick<T>(list: T[], seed: number): T {
  const x = Math.abs(Math.sin(seed * 78.233 + 4.1) * 43758.5453);
  return list[Math.floor((x - Math.floor(x)) * list.length)] ?? (list[0] as T);
}

function lookOf(bay: number, seed: number, seated: boolean): Look {
  const [, [r = 0, g = 0] = [], [b = 0] = []] = teamFinish(bay);
  const team = [r, g, b].map((v) => v * 0.72);
  return {
    shirt: pick([team, team, black], seed),
    trousers: pick([black, navy], seed + 1),
    skin: pick(skins, seed + 2),
    hair: pick(hairs, seed + 3),
    long: pick([true, true, false], seed + 4),
    shorts: !seated && pick([true, false], seed + 5),
  };
}

const seated: FigureName[] = ["typing", "calling", "reading", "noting"];
const upright: FigureName[] = ["folded", "watching", "leaning"];

export function pitWallTeam(
  kit: Kit,
  out: { seated: Builder; upright: Builder },
  s: number,
  wall: number,
  bay: number,
) {
  const floor = platform.height;
  const line = wall + stand.back + seatLine;
  for (let k = 0; k < stand.stools; k++) {
    const seed = bay * 17 + k;
    if (k === (bay * 3) % 7) continue;
    person(
      kit,
      out.seated,
      seated[(bay + k * 3) % seated.length] ?? "typing",
      [stoolAt(s, k), line, floor + 0.02],
      Math.sin(seed * 2.1) * 0.14,
      lookOf(bay, seed, true),
    );
  }
  const beside = stand.length / 2;
  const spots: [number, number, number, FigureName][] = [
    [s - beside - 1.6, wall + 2.15, 0.3, upright[bay % 2] ?? "folded"],
    [s + beside + 1.75, wall + 2.05, -0.5, "watching"],
    [s + beside + 3.6, wall + stand.rail, Math.PI, "leaning"],
  ];
  spots.forEach(([at, l, turn, name], k) => {
    if ((bay + k) % 4 === 3) return;
    person(
      kit,
      out.upright,
      name,
      [at, l, floor],
      turn,
      lookOf(bay, bay * 29 + k, false),
    );
  });
}
