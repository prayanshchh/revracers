import * as THREE from "three/webgpu";
import {
  attribute,
  float,
  floor,
  fwidth,
  materialColor,
  mix,
  normalLocal,
  positionLocal,
  smoothstep,
  step,
  vec3,
} from "three/tsl";
import type { Colour, Value } from "./finish-coat.ts";
import {
  agedWall,
  alongWall,
  chanceOf,
  type Climate,
  dampWall,
  limestone,
  seam,
  wallStains,
} from "./wall-wear.ts";
import { screenBump } from "./track-surface.ts";

type Finish = "stucco" | "sheet" | "steel" | "timber";

const reach = 64;
const full = 65535;
const groundCell = 12;
const cellStride = 8192;
const roofRun = [0.786, 0.618] as const;
const groundReach = 0.7;
const smallest = 1.1;
const broad = 5;
const plantPaint = [0.761, 0.776, 0.767] as const;
const plantFade = [0.4, 0.44, 0.38] as const;
const near = 0.012;
const flags = { standing: 4, wide: 2, stone: 1 };
const flagTop = 7;
const stucco = [0.84, 0.79, 0.69] as const;
const roofing = [0.345, 0.315, 0.262] as const;
const earth = [0.4, 0.34, 0.255] as const;
const limestoneHue = { green: 0.82, blue: [0.5, 0.8] } as const;
const course = 0.305;
const blockLong = 0.66;
const bay = 3;
const bareStone = 0.93;

const looks: [RegExp, Finish][] = [
  [/^(landmark (paint|fabric)|track venue (white|roof))$/, "sheet"],
  [
    /^(landmark concrete|track (venue concrete|(paddock (canopy|facade|back)|venue plant)))$/,
    "stucco",
  ],
  [/^(landmark (metal|gloss)|track (venue steel|paddock steel))$/, "steel"],
  [/^landmark timber$/, "timber"],
];

const dusty: Climate = { ...limestone, dust: [...earth] };

const weathers: Record<Finish, Climate> = {
  stucco: { ...dusty, runs: 0.62, foot: 0.6, settled: 0.35 },
  sheet: { ...dusty, runs: 0.56, foot: 0.5, settled: 0.4 },
  steel: { ...dusty, runs: 0.4, foot: 0.4, settled: 0.3 },
  timber: { ...dusty, runs: 0.42, foot: 0.6, settled: 0.35 },
};

function facesOf(geometry: THREE.BufferGeometry): Uint32Array {
  const count = geometry.getAttribute("position").count;
  const root = Uint32Array.from({ length: count }, (_, i) => i);
  const find = (i: number) => {
    let at = i;
    while (root[at] !== at) {
      const up = root[at] ?? at;
      root[at] = root[up] ?? up;
      at = root[at] ?? at;
    }
    return at;
  };
  const index = geometry.getIndex()?.array;
  if (index)
    for (let i = 0; i + 2 < index.length; i += 3) {
      const a = find(index[i] ?? 0);
      const b = find(index[i + 1] ?? 0);
      const c = find(index[i + 2] ?? 0);
      const low = Math.min(a, b, c);
      root[a] = low;
      root[b] = low;
      root[c] = low;
    }
  return root.map((_, i) => find(i));
}

function chance(value: number): number {
  const x = Math.sin(value) * 43758.5453;
  return x - Math.floor(x);
}

type Terrain = (x: number, z: number) => number;

function lowestGround(meshes: THREE.Mesh[]): Terrain {
  const cells = new Map<number, number>();
  const key = (x: number, z: number) =>
    Math.floor(x / groundCell) * cellStride + Math.floor(z / groundCell);
  for (const { geometry, position: origin } of meshes) {
    const at = geometry.getAttribute("position");
    for (let i = 0; i < at.count; i++) {
      const cell = key(at.getX(i) + origin.x, at.getZ(i) + origin.z);
      const low = Math.min(cells.get(cell) ?? Infinity, at.getY(i) + origin.y);
      cells.set(cell, low);
    }
  }
  return (x, z) => cells.get(key(x, z)) ?? -Infinity;
}

interface Extent {
  low: Float32Array;
  high: Float32Array;
  wide: Float32Array;
  east: Float32Array;
  south: Float32Array;
}

function extents(at: THREE.BufferAttribute, faces: Uint32Array): Extent {
  const count = at.count;
  const low = new Float32Array(count).fill(Infinity);
  const high = new Float32Array(count).fill(-Infinity);
  const wide = new Float32Array(count);
  const east = new Float32Array(count);
  const south = new Float32Array(count);
  faces.forEach((face, i) => {
    const y = at.getY(i);
    if (face === i) {
      east[face] = at.getX(i);
      south[face] = at.getZ(i);
    }
    low[face] = Math.min(low[face] ?? y, y);
    high[face] = Math.max(high[face] ?? y, y);
    wide[face] = Math.max(
      wide[face] ?? 0,
      Math.hypot(
        at.getX(i) - (east[face] ?? 0),
        at.getZ(i) - (south[face] ?? 0),
      ),
    );
  });
  return { low, high, wide, east, south };
}

function isStone(colours: THREE.BufferAttribute | undefined, i: number) {
  if (!colours) return false;
  const red = colours.getX(i);
  const blue = colours.getZ(i) / red;
  const [low, high] = limestoneHue.blue;
  return (
    colours.getY(i) / red > limestoneHue.green && blue > low && blue < high
  );
}

interface Side {
  foot: number;
  top: number;
  tall: boolean;
  seed: number;
  flags: number;
}

function sidesOf(mesh: THREE.Mesh, ground: Terrain, faces: Uint32Array) {
  const { geometry, position: origin } = mesh;
  const at = geometry.getAttribute("position") as THREE.BufferAttribute;
  const colours = geometry.getAttribute("color") as
    THREE.BufferAttribute | undefined;
  const { low, high, wide, east, south } = extents(at, faces);
  const value = (list: Float32Array, face: number) => list[face] ?? 0;
  return (face: number): Side => {
    const foot = value(low, face);
    const top = value(high, face);
    const x = value(east, face) + origin.x;
    const z = value(south, face) + origin.z;
    const tall = top - foot > smallest;
    const standing = tall && foot + origin.y - ground(x, z) < groundReach;
    const broadly = value(wide, face) > broad;
    const stone = broadly && tall && isStone(colours, face);
    const seed = chance(
      Math.round(x * 4) * 0.37 + Math.round(z * 4) * 1.91 + foot + origin.y,
    );
    return {
      foot,
      top,
      tall,
      seed,
      flags:
        Number(standing) * flags.standing +
        Number(broadly) * flags.wide +
        Number(stone) * flags.stone,
    };
  };
}

function markFaces(mesh: THREE.Mesh, ground: Terrain): void {
  const { geometry } = mesh;
  const at = geometry.getAttribute("position");
  const faces = facesOf(geometry);
  const sideOf = sidesOf(mesh, ground, faces);
  const sides = new Map<number, Side>();
  const marks = new Uint16Array(at.count * 4);
  const unit = (value: number) =>
    Math.round(Math.min(1, Math.max(0, value)) * full);
  faces.forEach((face, i) => {
    const side = sides.get(face) ?? sideOf(face);
    sides.set(face, side);
    const y = at.getY(i);
    marks[i * 4] = unit((y - side.foot) / reach);
    marks[i * 4 + 1] = unit(side.tall ? (side.top - y) / reach : 1);
    marks[i * 4 + 2] = unit(side.seed);
    marks[i * 4 + 3] = unit(side.flags / flagTop);
  });
  geometry.setAttribute("face", new THREE.BufferAttribute(marks, 4, true));
}

function repaintPlant(clean: Colour, seed: Value): Colour {
  const off = clean.sub(vec3(...plantPaint)).abs();
  const plant = step(off.x.max(off.y).max(off.z), near);
  const faded = vec3(...plantFade).mul(seed.mul(0.34).add(0.83));
  return mix(clean, faded, plant);
}

function membrane(): Value {
  const [c, k] = roofRun;
  const down = positionLocal.x.mul(c).add(positionLocal.z.mul(k));
  const over = positionLocal.z.mul(c).sub(positionLocal.x.mul(k));
  const sheets = seam(over.div(2.05), float(0.012));
  const laps = seam(down.div(15.2), float(0.002));
  return sheets.max(laps);
}

function blockwork(along: Value, rise: Value, seed: Value) {
  const row = rise.div(course);
  const level = floor(row);
  const shift = chanceOf(level.add(seed.mul(17)), 2.3);
  const cell = along.div(blockLong).add(shift.mul(3));
  const key = floor(cell).add(level.mul(37.7));
  const near = smoothstep(0.55, 0.16, fwidth(rise).max(fwidth(along)));
  const cut = chanceOf(key, 5.1).sub(0.5).mul(near);
  const rust = chanceOf(key, 9.7).sub(0.5).mul(near);
  const joint = seam(row, float(0.018)).max(seam(cell, float(0.009)));
  return vec3(rust.mul(0.09), 0, rust.mul(-0.13))
    .add(cut.mul(0.26).add(1))
    .mul(joint.mul(0.3).oneMinus());
}

function sheets(along: Value, seed: Value): Value {
  const roll = chanceOf(floor(along.div(bay)).add(seed.mul(53)), 3.7);
  const swapped = step(0.92, roll).mul(0.07);
  return roll.sub(0.5).mul(0.07).add(1).add(swapped);
}

function read(mark: THREE.Node<"vec4">) {
  const packed = mark.w.mul(flagTop).add(0.5);
  const standing = step(flags.standing, packed);
  const left = packed.sub(standing.mul(flags.standing));
  const wide = step(flags.wide, left);
  const stone = step(flags.stone, left.sub(wide.mul(flags.wide)));
  return { standing, wide, stone };
}

interface Piece {
  along: Value;
  rise: Value;
  seed: Value;
  upright: Value;
  roof: Value;
  wide: Value;
  stone: Value;
}

const plainly = (painted: Colour) => painted;

const coats: Record<
  Finish,
  (painted: Colour, clean: Colour, piece: Piece) => Colour
> = {
  stucco: (painted, _, { roof }) =>
    mix(painted.mul(vec3(...stucco)), vec3(...roofing), roof),
  sheet: (painted, clean, { along, rise, seed, upright, wide, stone }) => {
    const panels = mix(1, sheets(along, seed), wide.mul(upright));
    const blocks = clean.mul(blockwork(along, rise, seed)).mul(bareStone);
    return mix(painted.mul(panels), blocks, stone);
  },
  steel: plainly,
  timber: plainly,
};

function wear(
  material: THREE.MeshStandardNodeMaterial,
  finish: Finish,
  coloured: boolean,
): void {
  const mark = attribute("face", "vec4") as unknown as THREE.Node<"vec4">;
  const flat = smoothstep(0.55, 0.85, normalLocal.y);
  const { standing, wide, stone } = read(mark);
  const wall = {
    seed: mark.z,
    rise: mark.x.mul(reach),
    below: mark.y.mul(reach),
    along: alongWall(),
    grounded: standing,
    upright: smoothstep(0.75, 0.4, normalLocal.y.abs()),
    flat: flat.mul(wide.mul(0.6).add(0.4)),
  };
  const known = (material.colorNode ?? materialColor) as Colour;
  const clean = coloured
    ? repaintPlant(attribute("color", "vec3"), wall.seed)
    : vec3(1);
  material.vertexColors = false;
  const stains = wallStains(wall);
  const marked = { ...stains, blotch: stains.blotch.mul(1.5) };
  const roof = flat.mul(wide);
  const piece = { ...wall, roof, wide, stone };
  const base = coats[finish](known.mul(clean), clean, piece);
  const laid = agedWall(base, wall, marked, weathers[finish]).mul(
    membrane().mul(roof).mul(0.24).oneMinus(),
  );
  material.colorNode = laid;
  if (finish !== "stucco") return;
  const damp = dampWall(
    laid,
    stains.fine
      .mul(0.2)
      .add(stains.run.mul(0.14))
      .add(material.roughness)
      .clamp(0.08, 1),
    wall.upright.mul(0.8),
  );
  material.colorNode = damp.colour;
  material.roughnessNode = damp.rough;
  material.normalNode = screenBump(stains.fine.mul(0.03), 1);
  material.userData["worn"] = true;
}

export function wearBuildings(scene: THREE.Object3D): void {
  const meshes: THREE.Mesh[] = [];
  const made = new Set<THREE.Material>();
  const finishOf = (mesh: THREE.Mesh) => {
    const { name } = mesh.material as THREE.Material;
    return looks.find(([pattern]) => pattern.test(name))?.[1];
  };
  scene.traverse((object) => {
    if (object instanceof THREE.Mesh && finishOf(object as THREE.Mesh))
      meshes.push(object as THREE.Mesh);
  });
  const ground = lowestGround(meshes);
  for (const mesh of meshes) {
    const material = mesh.material as THREE.MeshStandardNodeMaterial;
    const finish = finishOf(mesh);
    markFaces(mesh, ground);
    if (!finish || made.has(material)) continue;
    made.add(material);
    wear(material, finish, mesh.geometry.hasAttribute("color"));
  }
}
