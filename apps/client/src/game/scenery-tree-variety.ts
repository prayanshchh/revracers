const treeTileSize = 1500;
const standSize = 170;
const standValue = 0.11;
const standWarmth = 0.08;
const ownValue = 0.07;
const leanLeafy = 0.045;
const leanPalm = 0.11;
const leanReach = 1.2;
const widenSpread = 0.1;
const thinSpread = 0.1;
const crowdCell = 14;
const crowdFull = 3;
const crowdTaller = 0.7;

export interface TreeVariety {
  mirror: 1 | -1;
  widen: number;
  thin: number;
  lean: [number, number];
  tone: [number, number, number];
}

function hash(a: number, b: number, c: number): number {
  const value = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453;
  return value - Math.floor(value);
}

function ease(t: number): number {
  return t * t * (3 - 2 * t);
}

function lattice(x: number, z: number, channel: number): number {
  const u = x / standSize;
  const v = z / standSize;
  const i = Math.floor(u);
  const j = Math.floor(v);
  const fu = ease(u - i);
  const fv = ease(v - j);
  const corner = (di: number, dj: number) => hash(i + di, j + dj, channel);
  const near = corner(0, 0) + (corner(1, 0) - corner(0, 0)) * fu;
  const far = corner(0, 1) + (corner(1, 1) - corner(0, 1)) * fu;
  return (near + (far - near) * fv) * 2 - 1;
}

export function standTone(x: number, north: number): [number, number, number] {
  const value = 1 + lattice(x, north, 1) * standValue;
  const warmth = lattice(x + 61, north - 37, 2) * standWarmth;
  return [value * (1 + warmth), value, value * (1 - warmth * 1.2)];
}

export function treeVariety(
  x: number,
  north: number,
  height: number,
  seed: number,
  palm: boolean,
): TreeVariety {
  const pick = (channel: number) => hash(seed * 913.7, x * 0.37, channel);
  const reach = Math.min(
    palm ? leanPalm : leanLeafy,
    leanReach / Math.max(height, 1),
  );
  const tilt = reach * Math.sqrt(pick(3));
  const bearing = pick(4) * Math.PI * 2;
  const own = 1 + (pick(5) * 2 - 1) * ownValue;
  const [r, g, b] = standTone(x, north);
  return {
    mirror: pick(6) < 0.5 ? -1 : 1,
    widen: 1 + (pick(7) * 2 - 1) * widenSpread,
    thin: 1 + (pick(8) * 2 - 1) * thinSpread,
    lean: [Math.cos(bearing) * tilt, Math.sin(bearing) * tilt],
    tone: [r * own, g * own, b * own],
  };
}

export function treeTiles(
  values: Float32Array,
  stride: number,
): Map<string, number[]> {
  const tiles = new Map<string, number[]>();
  for (let i = 0; i < values.length; i += stride) {
    const x = Math.floor((values[i] ?? 0) / treeTileSize);
    const z = Math.floor(-(values[i + 1] ?? 0) / treeTileSize);
    const key = `${String(x)}|${String(z)}`;
    const list = tiles.get(key) ?? [];
    list.push(i);
    tiles.set(key, list);
  }
  return tiles;
}

function crowdKey(x: number, north: number, cell = crowdCell): number {
  return Math.floor(x / cell) * 65536 + Math.floor(north / cell);
}

function shadeFrom(
  values: Float32Array,
  stride: number,
  tree: number,
  other: number,
): number {
  if (other === tree) return 0;
  const at = (index: number, field: number) =>
    values[index * stride + field] ?? 0;
  const gap = Math.hypot(
    at(other, 0) - at(tree, 0),
    at(other, 1) - at(tree, 1),
  );
  if (gap >= crowdCell || at(other, 3) < at(tree, 3) * crowdTaller) return 0;
  return 1 - gap / crowdCell;
}

const shadeCell = 48;
const shadeFlag = 6;
const unheld = 1e4;
const bothWays = 128;
const apart = 0.618034;

export interface ShadeOrder {
  order: number[];
  held: Float32Array;
}

function heldBy(value: number): [number, number, number] {
  if (value >= 0) return [0, 0, unheld];
  const whole = Math.floor(-value);
  const angle = (-value - whole) * Math.PI * 2;
  const room = whole < bothWays ? whole + 0.5 : bothWays - whole - 0.5;
  return [Math.cos(angle), Math.sin(angle), room];
}

export function shadeOrder(values: Float32Array, stride: number): ShadeOrder {
  const cells = new Map<number, number[]>();
  for (let i = 0; i < values.length; i += stride) {
    if ((values[i + shadeFlag] ?? 0) > 0.5) continue;
    const key = crowdKey(values[i] ?? 0, values[i + 1] ?? 0, shadeCell);
    const list = cells.get(key) ?? [];
    list.push(i);
    cells.set(key, list);
  }
  const most = [...cells.values()].reduce((n, l) => Math.max(n, l.length), 1);
  const layered = [...cells].flatMap(([key, list]) => {
    const parity = (Math.floor(key / 65536) & 1) * 2 + (key & 1);
    const mixed = list
      .map((tree, i) => ({ tree, turn: (i * apart) % 1 }))
      .sort((a, b) => a.turn - b.turn);
    return mixed.map(({ tree }, i) => ({
      tree,
      layer:
        (Math.floor((i * most) / list.length) * 4 + parity + 1) / (most * 4),
    }));
  });
  layered.sort((a, b) => b.layer - a.layer);
  return {
    order: layered.map(({ tree }) => tree),
    held: Float32Array.from(
      layered.flatMap(({ tree, layer }) => [
        ...heldBy(values[tree + shadeFlag] ?? 0),
        layer,
      ]),
    ),
  };
}

const around = [-1, 0, 1].flatMap((dx) => [-1, 0, 1].map((dn) => [dx, dn]));

export function treeCrowding(
  values: Float32Array,
  stride: number,
): Float32Array {
  const count = values.length / stride;
  const cells = new Map<number, number[]>();
  const place = (tree: number): [number, number] => [
    values[tree * stride] ?? 0,
    values[tree * stride + 1] ?? 0,
  ];
  for (let tree = 0; tree < count; tree++) {
    const key = crowdKey(...place(tree));
    const list = cells.get(key) ?? [];
    list.push(tree);
    cells.set(key, list);
  }
  return Float32Array.from({ length: count }, (_, tree) => {
    const [x, north] = place(tree);
    const shaders = around
      .flatMap(
        ([dx = 0, dn = 0]) =>
          cells.get(crowdKey(x + dx * crowdCell, north + dn * crowdCell)) ?? [],
      )
      .reduce((sum, other) => sum + shadeFrom(values, stride, tree, other), 0);
    return Math.min(1, shaders / crowdFull);
  });
}
