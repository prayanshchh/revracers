import * as THREE from "three/webgpu";
import {
  abs,
  positionViewDirection,
  normalViewGeometry,
  atan,
  length,
  mx_noise_float,
  vec2,
  exp,
  float,
  floor,
  fract,
  fwidth,
  max,
  mix,
  sin,
  smoothstep,
  step,
  time,
  uv,
  vec3,
} from "three/tsl";
import { Vector2 } from "three";
import { ringOf } from "./desert-buildings.ts";
import { lookoutMesh } from "./desert-lookout.ts";
import type { LookoutSpot } from "./desert-lookout-plan.ts";
import {
  type PaddockCanopies,
  paddockCanopies,
} from "./desert-paddock-canopies.ts";
import { weatherAt } from "./facade-life.ts";
import { SkyLitMaterial } from "./sky-ambient.ts";
import { cityGlow } from "./street-city.ts";
import { Boxes } from "./street-landmarks.ts";

interface ArenaSpot {
  ring: number[];
  height: number;
}

export interface DesertLandmarks {
  arena?: ArenaSpot;
  tower?: LookoutSpot;
  canopies?: PaddockCanopies;
}

type Node = THREE.Node<"float">;
type Node3 = THREE.Node<"vec3">;

const arenaColumns = 448;
const arenaRows = 44;
const arenaPodium = 6.5;
const arenaInset = 0.955;
const arenaSquareness = 2.7;
const arenaSmoothing = 3;
const arenaDiamonds = 48;
const arenaCrease = 0.9;
const arenaRise = 5;
const arenaLine = 0.019;
const arenaValley = 0.22;
const arenaValleyAt = 0.12;
const arenaValleyWide = 0.24;
const arenaCrownFrom = 0.84;
const arenaCrownSink = 0.05;
const arenaDeck = 1.09;
const arenaFascia = 1.3;
const arenaFlood: [number, number, number] = [1, 0.75, 0.5];
const arenaPink: [number, number, number] = [1, 0.05, 0.42];
const arenaViolet: [number, number, number] = [0.42, 0.06, 1];
const arenaLed: [number, number, number] = [1, 0.62, 0.95];
const arenaLedWidth = 0.013;
const arenaLedGlow = 2.1;
const arenaWash = 0.62;
const arenaWallGlow = 0.6;
const arenaDark = 0.22;
const arenaGraze = 0.085;
const arenaRooms = 0.72;
const arenaRoomGlow = 0.34;
const arenaDeckGlow = 0.3;
const arenaLipGlow = 1.1;
const arenaColumnStep = 7;
const plazaStone: [number, number, number] = [0.42, 0.34, 0.3];
const plazaJoint: [number, number, number] = [0.3, 0.25, 0.22];
const plazaSpill = 0.22;
const gardenReach = 70;
const gardenPromenade = 20;
const gardenRings = [32, 58];
const gardenRadialEvery = 46;
const gardenMedallionEvery = 92;
const gardenMedallionAt = 45;
const gardenMedallionRadius = 10;
const gardenGreen: [number, number, number] = [0.09, 0.16, 0.07];
const gardenShrub: [number, number, number] = [0.045, 0.09, 0.04];
const gardenLampGlow = 1.1;
const gardenSpill = 8;
const plazaRows = 10;

function resampled(ring: Vector2[], count: number): Vector2[] {
  const lengths = ring.map((p, i) =>
    p.distanceTo(ring[(i + 1) % ring.length] ?? p),
  );
  const total = lengths.reduce((a, b) => a + b, 0);
  const out: Vector2[] = [];
  let edge = 0;
  let walked = 0;
  for (let k = 0; k < count; k++) {
    const goal = (k / count) * total;
    while (walked + (lengths[edge] ?? 0) < goal && edge < ring.length - 1) {
      walked += lengths[edge] ?? 0;
      edge++;
    }
    const a = ring[edge] ?? new Vector2();
    const b = ring[(edge + 1) % ring.length] ?? a;
    const share = (goal - walked) / Math.max(1e-6, lengths[edge] ?? 1);
    out.push(a.clone().lerp(b, share));
  }
  return out;
}

function smoothed(ring: Vector2[], passes: number): Vector2[] {
  let out = ring;
  for (let pass = 0; pass < passes; pass++)
    out = out.map((p, i) => {
      const before = out[(i - 1 + out.length) % out.length] ?? p;
      const after = out[(i + 1) % out.length] ?? p;
      return p
        .clone()
        .multiplyScalar(2)
        .add(before)
        .add(after)
        .multiplyScalar(0.25);
    });
  return out;
}

function centroid(ring: Vector2[]): Vector2 {
  let area = 0;
  const sum = new Vector2();
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length] ?? a;
    const cross = a.x * b.y - b.x * a.y;
    area += cross;
    sum.x += (a.x + b.x) * cross;
    sum.y += (a.y + b.y) * cross;
  });
  return sum.multiplyScalar(1 / (3 * area));
}

class Sheet {
  readonly positions: number[] = [];
  readonly uvs: number[] = [];
  readonly index: number[] = [];

  vertex(x: number, y: number, z: number, u: number, v: number): number {
    this.positions.push(x, y, z);
    this.uvs.push(u, v);
    return this.positions.length / 3 - 1;
  }

  grid(rows: number, columns: number, first: number): void {
    for (let j = 0; j + 1 < rows; j++)
      for (let i = 0; i + 1 < columns; i++) {
        const a = first + j * columns + i;
        const b = a + columns;
        this.index.push(a, b, a + 1, a + 1, b, b + 1);
      }
  }

  geometry(): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(this.positions, 3),
    );
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(this.uvs, 2));
    geometry.setIndex(this.index);
    geometry.computeVertexNormals();
    geometry.computeBoundingSphere();
    return geometry;
  }
}

function seamed(geometry: THREE.BufferGeometry, columns: number): void {
  const normal = geometry.getAttribute("normal");
  for (let start = 0; start + columns < normal.count; start += columns + 1) {
    const end = start + columns;
    const n = new THREE.Vector3(
      normal.getX(start) + normal.getX(end),
      normal.getY(start) + normal.getY(end),
      normal.getZ(start) + normal.getZ(end),
    ).normalize();
    normal.setXYZ(start, n.x, n.y, n.z);
    normal.setXYZ(end, n.x, n.y, n.z);
  }
}

function lines(a: Node, width: number): Node {
  const d = abs(fract(a.add(0.5)).sub(0.5));
  const blur = max(fwidth(a), float(1e-4));
  return float(1).sub(smoothstep(float(width).sub(blur), blur.add(width), d));
}

interface Arena {
  ring: Vector2[];
  centre: Vector2;
  base: number;
  height: number;
}

function arenaFrame(spot: ArenaSpot, base: number): Arena {
  const ring = smoothed(
    resampled(ringOf(spot.ring), arenaColumns),
    arenaSmoothing,
  );
  return { ring, centre: centroid(ring), base, height: spot.height };
}

function around(arena: Arena, share: number, i: number): [number, number] {
  const p = arena.ring[i % arena.ring.length] ?? arena.centre;
  return [
    arena.centre.x + (p.x - arena.centre.x) * share,
    arena.centre.y + (p.y - arena.centre.y) * share,
  ];
}

function reaches(arena: Arena): number[] {
  const far = arena.ring.map((p) => p.distanceTo(arena.centre));
  const widest = Math.max(...far);
  return far.map((r) => r / widest);
}

function longAxis(arena: Arena): { axis: Vector2; half: number } {
  let xx = 0;
  let xz = 0;
  let zz = 0;
  for (const p of arena.ring) {
    const dx = p.x - arena.centre.x;
    const dz = p.y - arena.centre.y;
    xx += dx * dx;
    xz += dx * dz;
    zz += dz * dz;
  }
  const turn = 0.5 * Math.atan2(2 * xz, xx - zz);
  const axis = new Vector2(Math.cos(turn), Math.sin(turn));
  const half = Math.max(
    ...arena.ring.map((p) => Math.abs(p.clone().sub(arena.centre).dot(axis))),
  );
  return { axis, half };
}

function lobed(along: number, angle: number): number {
  const valley = Math.exp(-(((along - arenaValleyAt) / arenaValleyWide) ** 2));
  const upper = Math.sin(angle) ** 1.4;
  return 1 - arenaValley * valley * upper;
}

function sunken(v: number): number {
  const t = Math.min(
    1,
    Math.max(0, (v - arenaCrownFrom) / (1 - arenaCrownFrom)),
  );
  return 1 - arenaCrownSink * t * t * (3 - 2 * t);
}

function shellGeometry(arena: Arena): THREE.BufferGeometry {
  const sheet = new Sheet();
  const power = 2 / arenaSquareness;
  const rise = arena.height - arenaPodium;
  const reach = reaches(arena);
  const { axis, half } = longAxis(arena);
  for (let j = 0; j <= arenaRows; j++) {
    const v = j / arenaRows;
    const angle = v * (Math.PI / 2);
    const share = Math.cos(angle) ** power;
    const lift = Math.sin(angle) ** power;
    const fold = Math.sin(2 * angle) * arenaCrease;
    for (let i = 0; i <= arenaColumns; i++) {
      const [x, z] = around(arena, share, i);
      const rim = arena.ring[i % arenaColumns] ?? arena.centre;
      const along = rim.clone().sub(arena.centre).dot(axis) / half;
      const dip = 1 - fold * (1 - (reach[i % arenaColumns] ?? 1));
      const height = lift * rise * dip * lobed(along, angle) * sunken(v);
      sheet.vertex(
        x,
        arena.base + arenaPodium + height,
        z,
        i / arenaColumns,
        v,
      );
    }
  }
  sheet.grid(arenaRows + 1, arenaColumns + 1, 0);
  const geometry = sheet.geometry();
  seamed(geometry, arenaColumns);
  return geometry;
}

function cellHash(cell: Node): Node {
  return fract(sin(cell.mul(12.9898)).mul(43758.5453));
}

function arenaPanels() {
  const u = uv().x;
  const v = uv().y;
  const across = u.mul(arenaDiamonds);
  const climb = v.mul(arenaRise);
  const a = across.add(climb);
  const b = across.sub(climb);
  const side = step(1, fract(a).add(fract(b)));
  const cell = floor(a).add(floor(b).mul(131));
  const tone = cellHash(cell.mul(2).add(side));
  const spine = lines(across.mul(2), arenaLine * 1.3);
  const seams = max(spine, max(lines(a, arenaLine), lines(b, arenaLine)));
  const blue = max(step(0.875, fract(a.div(8))), step(5 / 6, fract(b.div(6))));
  const pearl = mix(vec3(0.49, 0.56, 0.66), vec3(0.89, 0.91, 0.92), tone);
  const ceramic = mix(
    pearl,
    vec3(0.016, 0.076, 0.31).mul(tone.mul(0.66).add(0.67)),
    blue,
  );
  const bay = floor(across.mul(2)).add(0.5).mul(0.5);
  const arch = abs(fract(bay.div(6)).sub(0.5)).mul(6);
  const glass = step(arch.add(floor(a).sub(floor(b)).mul(0.5)), float(1.45));
  const glazingBars = max(
    lines(across.mul(8), 0.038),
    max(lines(a.mul(4), 0.032), lines(b.mul(4), 0.032)),
  ).mul(glass);
  const frames = seams.max(glazingBars.mul(0.59));
  const pane = mix(vec3(0.028, 0.067, 0.105), vec3(0.18, 0.32, 0.39), tone);
  const surface = mix(ceramic, pane, glass);
  const tint = mix(vec3(0.046, 0.062, 0.081), vec3(0.49, 0.54, 0.6), glass);
  return {
    a,
    b,
    cell,
    tone,
    glass,
    blue,
    frames,
    glazingBars,
    finish: mix(surface, tint, frames),
  };
}

function arenaHue(around: Node): Node3 {
  const drift = sin(around.mul(Math.PI * 4).add(time.mul(0.09)))
    .mul(0.35)
    .add(sin(around.mul(Math.PI * 10).sub(time.mul(0.06))).mul(0.15))
    .add(0.36);
  return mix(vec3(...arenaPink), vec3(...arenaViolet), drift.clamp(0, 1));
}

function arenaLattice(a: Node, b: Node): Node {
  const v = uv().y;
  const crest = sin(uv().x.mul(Math.PI * 6))
    .mul(0.07)
    .add(0.33);
  return lines(a, arenaLedWidth)
    .max(lines(b, arenaLedWidth))
    .mul(smoothstep(crest.add(0.015), crest.sub(0.015), v))
    .mul(smoothstep(0.005, 0.02, v));
}

function arenaFloods(): Node {
  const v = uv().y;
  const pools = sin(uv().x.mul(Math.PI * 28))
    .mul(0.22)
    .add(0.78);
  return smoothstep(0.02, 0.42, v)
    .mul(0.8)
    .add(0.2)
    .mul(smoothstep(0.82, 0.36, v))
    .mul(pools);
}

function shellLight({
  a,
  b,
  cell,
  tone,
  glass,
  blue,
  frames,
}: ReturnType<typeof arenaPanels>): Node3 {
  const u = uv().x;
  const v = uv().y;
  const patches = weatherAt(vec2(u.mul(4), v.mul(0.43))).a;
  const alive = step(arenaDark, cellHash(cell.mul(1.37).add(5.1)));
  const grazing = exp(v.clamp(0, 1).mul(-2.7))
    .mul(smoothstep(0.28, 0.78, patches))
    .mul(tone.mul(0.7).add(0.4))
    .mul(alive)
    .mul(blue.mul(0.7).oneMinus());
  const panes = cellHash(
    floor(u.mul(arenaDiamonds * 8)).add(floor(v.mul(32)).mul(29)),
  );
  const rooms = step(arenaRooms, panes)
    .mul(panes.sub(arenaRooms).mul(3.4).add(0.12))
    .mul(alive)
    .mul(smoothstep(0.62, 0.1, v));
  const washed = arenaHue(u)
    .mul(arenaFloods().mul(arenaWash))
    .mul(tone.mul(0.4).add(0.7))
    .mul(mix(blue.mul(0.45).oneMinus(), float(0.3), glass));
  return mix(
    vec3(...arenaFlood).mul(grazing.mul(arenaGraze)),
    vec3(1, 0.62, 0.31).mul(rooms.mul(arenaRoomGlow)),
    glass,
  )
    .add(washed)
    .mul(frames.mul(0.55).oneMinus())
    .add(vec3(...arenaLed).mul(arenaLattice(a, b).mul(arenaLedGlow)));
}

function shellMaterial(): THREE.MeshStandardNodeMaterial {
  const material = new SkyLitMaterial({ side: THREE.DoubleSide });
  const panels = arenaPanels();
  const facing = normalViewGeometry.dot(positionViewDirection).abs();
  const pearl = float(1)
    .sub(facing)
    .pow(3)
    .mul(panels.tone.mul(0.35).add(0.65));
  const recess = lines(panels.a, 0.042).max(lines(panels.b, 0.042));
  const edge = panels.glazingBars.max(recess);
  const shell = panels.finish
    .mul(edge.mul(0.37).oneMinus())
    .add(vec3(0.079, 0.125, 0.21).mul(pearl));
  material.roughnessNode = mix(float(0.52), float(0.2), panels.glass);
  material.metalnessNode = float(0.16);
  const dusted = weatherAt(vec2(uv().x.mul(9), uv().y.mul(0.8)));
  material.colorNode = mix(
    shell,
    vec3(0.4, 0.34, 0.25),
    dusted.g.mul(0.3).add(uv().y.mul(0.16)),
  ).mul(dusted.r.mul(0.35).add(0.8));
  material.emissiveNode = shellLight(panels).mul(cityGlow);
  return material;
}

function podiumGeometry(arena: Arena): THREE.BufferGeometry {
  const sheet = new Sheet();
  for (const h of [0, arenaPodium - arenaFascia])
    for (let i = 0; i <= arenaColumns; i++) {
      const [x, z] = around(arena, arenaInset, i);
      sheet.vertex(
        x,
        arena.base + h,
        z,
        i / arenaColumns,
        h / (arenaPodium - arenaFascia),
      );
    }
  sheet.grid(2, arenaColumns + 1, 0);
  return sheet.geometry();
}

function podiumMaterial(perimeter: number): THREE.MeshStandardNodeMaterial {
  const material = new SkyLitMaterial({ side: THREE.DoubleSide });
  material.name = "venue glass";
  const u = uv().x.mul(perimeter / 3.2);
  const v = uv().y;
  const mullion = lines(u, 0.06);
  const lobby = smoothstep(0.08, 0.16, v).mul(smoothstep(0.9, 0.8, v));
  const party = cellHash(floor(u.div(7)).add(3.3));
  const lobbyRooms = step(0.45, party)
    .mul(party.mul(0.4))
    .mul(cellHash(floor(u)).mul(0.6).add(0.5))
    .add(0.015);
  const frame = max(mullion, lines(v.mul(2), 0.035));
  const pane = mix(
    vec3(0.025, 0.056, 0.079),
    vec3(0.14, 0.23, 0.28),
    cellHash(floor(u)),
  );
  const wall = step(0.5, fract(uv().x.mul(9).add(0.2)));
  const stone = vec3(0.68, 0.65, 0.56);
  material.colorNode = mix(mix(pane, stone, frame), stone, wall);
  material.roughnessNode = mix(float(0.2), float(0.7), wall);
  material.metalnessNode = mix(float(0.5), float(0), wall);
  const lobbies = vec3(1, 0.74, 0.5).mul(
    lobby.mul(float(1).sub(frame)).mul(lobbyRooms).mul(1.6),
  );
  const floods = arenaHue(uv().x.add(0.21)).mul(
    v.mul(0.6).add(0.4).mul(arenaWallGlow),
  );
  material.emissiveNode = mix(lobbies, floods, wall).mul(cityGlow);
  return material;
}

function deckGeometry(arena: Arena): THREE.BufferGeometry {
  const sheet = new Sheet();
  const top = arena.base + arenaPodium;
  const rows: [number, number, number][] = [
    [0.985, top, 0],
    [arenaDeck, top, 0.8],
    [arenaDeck, top - arenaFascia, 1],
  ];
  for (const [share, h, v] of rows)
    for (let i = 0; i <= arenaColumns; i++) {
      const [x, z] = around(arena, share, i);
      sheet.vertex(x, h, z, i / arenaColumns, v);
    }
  sheet.grid(rows.length, arenaColumns + 1, 0);
  return sheet.geometry();
}

function deckMaterial(): THREE.MeshStandardNodeMaterial {
  const material = new SkyLitMaterial({ side: THREE.DoubleSide });
  material.name = "venue concrete";
  const v = uv().y.clamp(0, 1);
  const deck = float(1).sub(step(0.8, v));
  const wash = exp(v.mul(-3.2)).mul(0.75).add(0.22).mul(deck);
  const lip = smoothstep(0.76, 0.8, v).mul(smoothstep(0.86, 0.81, v));
  const strip = smoothstep(0.93, 0.97, v);
  material.colorNode = vec3(0.63, 0.59, 0.52);
  material.roughnessNode = float(0.35);
  const uneven = weatherAt(vec2(uv().x.mul(7), 0.31)).r;
  material.emissiveNode = arenaHue(uv().x.add(0.21))
    .mul(
      wash
        .mul(arenaDeckGlow)
        .add(lip.add(strip.mul(0.6)).mul(arenaLipGlow))
        .mul(uneven.mul(0.5).add(0.7)),
    )
    .mul(cityGlow);
  return material;
}

function columnsMesh(arena: Arena): THREE.Mesh {
  const boxes = new Boxes();
  for (let i = 0; i < arenaColumns; i += arenaColumnStep) {
    const [x, z] = around(arena, arenaDeck - 0.012, i);
    const foot = new THREE.Vector3(x, arena.base, z);
    for (const step of [-1, 1]) {
      const [tx, tz] = around(
        arena,
        arenaDeck - 0.012,
        (i + arenaColumns + step) % arenaColumns,
      );
      boxes.beam(
        foot,
        new THREE.Vector3(tx, arena.base + arenaPodium - arenaFascia, tz),
        0.48,
      );
    }
  }
  const material = new SkyLitMaterial();
  material.colorNode = vec3(0.6, 0.58, 0.56);
  material.roughnessNode = float(0.6);
  return new THREE.Mesh(boxes.geometry(), material);
}

function meanReach(arena: Arena): number {
  return (
    arena.ring.reduce((sum, p) => sum + p.distanceTo(arena.centre), 0) /
    arena.ring.length
  );
}

function plazaGeometry(arena: Arena): THREE.BufferGeometry {
  const sheet = new Sheet();
  const radius = meanReach(arena);
  const perimeter = perimeterOf(arena.ring) * arenaDeck;
  const from = arenaInset;
  const to = arenaDeck + gardenReach / radius;
  for (let j = 0; j <= plazaRows; j++) {
    const share = from + ((to - from) * j) / plazaRows;
    for (let i = 0; i <= arenaColumns; i++) {
      const [x, z] = around(arena, share, i);
      sheet.vertex(
        x,
        arena.base + 0.06,
        z,
        (i / arenaColumns) * perimeter,
        (share - arenaDeck) * radius,
      );
    }
  }
  sheet.grid(plazaRows + 1, arenaColumns + 1, 0);
  return sheet.geometry();
}

function belt(w: Node, centre: number, half: number): Node {
  const blur = fwidth(w).max(0.02);
  return smoothstep(blur.add(half), float(half).sub(blur), w.sub(centre).abs());
}

interface Garden {
  path: Node;
  bed: Node;
  lights: Node;
  water: Node;
}

function medallions(along: Node, w: Node): Garden {
  const slot = along.div(gardenMedallionEvery).sub(0.5);
  const local = vec2(
    fract(slot).sub(0.5).mul(gardenMedallionEvery),
    w.sub(gardenMedallionAt),
  );
  const r = length(local);
  const ring = belt(r, gardenMedallionRadius - 1.4, 1.1);
  const inner = smoothstep(
    gardenMedallionRadius - 2.6,
    gardenMedallionRadius - 3.2,
    r,
  );
  const water = smoothstep(1.8, 1.4, r);
  const spoke = belt(
    abs(
      atan(local.y, local.x)
        .mul(6 / Math.PI)
        .fract()
        .sub(0.5),
    ).mul(r),
    0,
    0.5,
  ).mul(inner);
  const lamps = belt(
    fract(
      atan(local.y, local.x)
        .div(Math.PI * 2)
        .mul(12),
    ),
    0.5,
    0.06,
  ).mul(belt(r, gardenMedallionRadius - 0.2, 0.25));
  return { path: ring.max(spoke).max(water), bed: inner, lights: lamps, water };
}

function garden(): Garden {
  const along = uv().x;
  const w = uv().y;
  const wavy = along.add(sin(w.div(9)).mul(5));
  const radial = belt(
    fract(wavy.div(gardenRadialEvery)),
    0.5,
    1.3 / gardenRadialEvery,
  );
  const rings = gardenRings.reduce<Node>(
    (sum, at) => sum.max(belt(w, at, 2.2)),
    float(0),
  );
  const outer = smoothstep(gardenReach - 2, gardenReach, w);
  const medallion = medallions(along, w);
  const promenade = smoothstep(gardenPromenade + 0.5, gardenPromenade - 0.5, w);
  const path = rings.max(radial).max(medallion.path).max(promenade).max(outer);
  const pathEdge = rings.max(radial);
  const along7 = belt(fract(along.div(7)), 0.5, 0.05);
  const across7 = belt(fract(w.div(7)), 0.5, 0.05);
  const ringLights = gardenRings.reduce<Node>(
    (sum, at) => sum.max(belt(w, at + 1.6, 0.18)),
    float(0),
  );
  const lights = ringLights
    .mul(along7)
    .max(
      belt(fract(wavy.div(gardenRadialEvery)), 0.5, 1.6 / gardenRadialEvery)
        .mul(across7)
        .sub(radial)
        .max(0),
    )
    .max(medallion.lights)
    .mul(step(gardenPromenade, w))
    .mul(float(1).sub(pathEdge.mul(0.5)));
  return { path, bed: float(1).sub(path), lights, water: medallion.water };
}

function plazaMaterial(): THREE.MeshStandardNodeMaterial {
  const material = new SkyLitMaterial({ side: THREE.DoubleSide });
  const along = uv().x;
  const w = uv().y;
  const { bed, lights, water } = garden();
  const slabs = lines(along.div(2.5), 0.03)
    .max(lines(w.div(2.5), 0.03))
    .mul(0.25);
  const paving = mix(vec3(...plazaStone), vec3(...plazaJoint), slabs);
  const tuft = mx_noise_float(vec3(along.mul(0.35), w.mul(0.35), 3.1));
  const pattern = sin(along.div(4.2).add(sin(w.div(3.1)).mul(2.2)))
    .mul(0.5)
    .add(0.5);
  const leaves = mix(
    vec3(...gardenGreen),
    vec3(...gardenShrub),
    smoothstep(0.55, 0.75, pattern).max(smoothstep(0.35, 0.7, tuft)),
  );
  const ground = mix(mix(paving, leaves, bed), vec3(0.02, 0.05, 0.08), water);
  material.colorNode = ground;
  material.roughnessNode = mix(float(0.8), float(0.95), bed);
  material.emissiveNode = ground
    .mul(mix(vec3(...arenaFlood), vec3(...arenaPink), 0.45))
    .mul(exp(w.max(-6).div(-gardenSpill)).mul(plazaSpill).mul(slabs.oneMinus()))
    .add(vec3(1, 0.88, 0.7).mul(lights.mul(gardenLampGlow)))
    .add(vec3(0.3, 0.55, 0.9).mul(water.mul(0.25)))
    .mul(cityGlow);
  return material;
}

function perimeterOf(ring: Vector2[]): number {
  return ring.reduce(
    (sum, p, i) => sum + p.distanceTo(ring[(i + 1) % ring.length] ?? p),
    0,
  );
}

function arenaMesh(spot: ArenaSpot, base: number): THREE.Object3D {
  const arena = arenaFrame(spot, base);
  const perimeter = perimeterOf(arena.ring);
  const group = new THREE.Group();
  group.name = "landmark_arena";
  group.add(
    new THREE.Mesh(shellGeometry(arena), shellMaterial()),
    new THREE.Mesh(podiumGeometry(arena), podiumMaterial(perimeter)),
    new THREE.Mesh(deckGeometry(arena), deckMaterial()),
    columnsMesh(arena),
    new THREE.Mesh(plazaGeometry(arena), plazaMaterial()),
  );
  return group;
}

export function desertLandmarks(
  landmarks: DesertLandmarks | undefined,
  base: number,
): THREE.Object3D {
  const group = new THREE.Group();
  group.name = "landmarks";
  if (landmarks?.arena) group.add(arenaMesh(landmarks.arena, base));
  if (landmarks?.tower) group.add(lookoutMesh(landmarks.tower));
  if (landmarks?.canopies) group.add(paddockCanopies(landmarks.canopies));
  return group;
}
