import * as THREE from "three/webgpu";
import { positionWorld, texture, renderGroup, uniform, vec2 } from "three/tsl";
import { austinMast, qatarMast } from "./mast-families.ts";
import {
  type MastFamily,
  mastFittings,
  mastMesh,
  stanceOf,
} from "./mast-kit.ts";
import { type Scatter, scatterOf } from "./scatter-culler.ts";
import { type LightAt, useLampMap } from "./sky-ambient.ts";

export interface TrackPoint {
  x: number;
  y: number;
  z: number;
  wallLeft: number;
  wallRight: number;
}

export interface PitSpan {
  entry: number;
  exit: number;
  side?: string;
}

export interface Pole {
  base: THREE.Vector3;
  head: THREE.Vector3;
  aim: THREE.Vector3;
  power: number;
  reach?: number;
  cone?: [number, number];
  fade?: [number, number];
  even?: boolean;
  gain?: number;
  hung?: boolean;
  plot?: THREE.Vector3[];
}

export interface FloodMap {
  data: Float32Array;
  width: number;
  height: number;
  originX: number;
  originY: number;
  texel: number;
}

export interface MastStyle {
  spacing: number;
  clearance: number;
  farthest: number;
  baseHeight: number;
  heightPerMetre: number;
  tallest: number;
  brightest: number;
  spill: number;
  floor: number;
  wash?: number;
  washNear?: number;
  washFar?: number;
  place?: (points: TrackPoint[]) => Pole[];
  family: MastFamily;
}

export const parkMasts: MastStyle = {
  spacing: 50,
  clearance: 3.5,
  farthest: Infinity,
  baseHeight: 21,
  heightPerMetre: 0.22,
  tallest: 34,
  brightest: 3,
  spill: 0,
  floor: 0,
  family: austinMast,
};

const aimBeyond = 2.5;
const beamInner = Math.cos((40 * Math.PI) / 180);
const beamOuter = Math.cos((78 * Math.PI) / 180);
const reach = 150;
const margin = 160;
const texelTarget = 0.8;
const largestMap = 2048;
const washTail = 3;
const shelterEdge = 7;
const shelterLeft = 0.12;
const balanceRounds = 8;
const weakest = 0.45;
const strongest = 2.6;
const mastCell = 80;
const aboveLamps = /^stand_(?:roof|steelwork)$/;

export function clearLampPath(road: THREE.Object3D, night: boolean): void {
  if (!night) return;
  road.traverse((object) => {
    if (aboveLamps.test(object.name)) object.castShadow = false;
  });
}

function lengths(points: TrackPoint[]): number[] {
  const along = [0];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    if (!a || !b) break;
    along.push((along[i - 1] ?? 0) + Math.hypot(b.x - a.x, b.z - a.z));
  }
  return along;
}

function inPit(distance: number, pit: PitSpan | null): boolean {
  if (!pit) return false;
  return pit.entry > pit.exit
    ? distance >= pit.entry || distance <= pit.exit
    : distance >= pit.entry && distance <= pit.exit;
}

function poleAt(
  points: TrackPoint[],
  index: number,
  side: 1 | -1,
  style: MastStyle,
): Pole | null {
  const point = points[index];
  const before = points[Math.max(0, index - 1)];
  const after = points[Math.min(points.length - 1, index + 1)];
  if (!point || !before || !after) return null;
  const tx = after.x - before.x;
  const tz = after.z - before.z;
  const length = Math.hypot(tx, tz);
  if (length === 0) return null;
  const nx = (tz / length) * side;
  const nz = (-tx / length) * side;
  const wall = side === 1 ? point.wallLeft : point.wallRight;
  if (!Number.isFinite(wall)) return null;
  const lateral = Math.min(wall + style.clearance, style.farthest);
  const height = Math.min(
    style.tallest,
    style.baseHeight + style.heightPerMetre * lateral,
  );
  const x = point.x + nx * lateral;
  const z = point.z + nz * lateral;
  const aim = new THREE.Vector3(
    point.x - nx * aimBeyond,
    point.y,
    point.z - nz * aimBeyond,
  );
  const head = new THREE.Vector3(x, point.y + height, z);
  return {
    base: new THREE.Vector3(x, point.y, z),
    head,
    aim,
    power: head.distanceToSquared(aim),
  };
}

function nearest(along: number[], distance: number): number {
  let low = 0;
  let high = along.length - 1;
  while (low < high) {
    const middle = (low + high) >> 1;
    if ((along[middle] ?? 0) < distance) low = middle + 1;
    else high = middle;
  }
  return low;
}

function sideClearOfPit(
  side: 1 | -1,
  distance: number,
  pit: PitSpan | null,
): 1 | -1 {
  const pitSide = pit?.side === "right" ? -1 : 1;
  if (side !== pitSide || !inPit(distance, pit)) return side;
  return side === 1 ? -1 : 1;
}

export const desertMasts: MastStyle = {
  spacing: 26,
  clearance: 4,
  farthest: Infinity,
  baseHeight: 25,
  heightPerMetre: 0.1,
  tallest: 30,
  brightest: 1.8,
  spill: 0.4,
  floor: 0.012,
  wash: 0.8,
  washNear: 38,
  washFar: 190,
  family: qatarMast,
};

export function layoutPoles(
  points: TrackPoint[],
  pit: PitSpan | null,
  style: MastStyle = parkMasts,
): Pole[] {
  if (style.place) return style.place(points);
  const along = lengths(points);
  const lap = along[along.length - 1] ?? 0;
  const count = Math.max(1, Math.round(lap / style.spacing));
  const step = lap / count;
  const poles: Pole[] = [];
  for (let k = 0; k < count; k++)
    for (const side of [1, -1] as const) {
      const distance = (k + (side === 1 ? 0 : 0.5)) * step;
      const placed = sideClearOfPit(side, distance, pit);
      const pole = poleAt(points, nearest(along, distance), placed, style);
      if (pole) poles.push(pole);
    }
  return poles;
}

function coneOf(cone?: [number, number]): [number, number] {
  return cone ?? [beamInner, beamOuter];
}

function beam(cosine: number, cone?: [number, number]): number {
  const [inner, outer] = coneOf(cone);
  const t = Math.min(1, Math.max(0, (cosine - outer) / (inner - outer)));
  return t * t * (3 - 2 * t);
}

export function inWorld(poles: Pole[], toWorld: THREE.Matrix4): Pole[] {
  return poles.map((pole) => ({
    base: pole.base.clone().applyMatrix4(toWorld),
    head: pole.head.clone().applyMatrix4(toWorld),
    aim: pole.aim.clone().applyMatrix4(toWorld),
    power: pole.power,
    ...(pole.reach === undefined ? {} : { reach: pole.reach }),
    ...(pole.cone === undefined ? {} : { cone: pole.cone }),
    ...(pole.fade === undefined ? {} : { fade: pole.fade }),
    ...(pole.even === undefined ? {} : { even: pole.even }),
    ...(pole.gain === undefined ? {} : { gain: pole.gain }),
    ...(pole.hung === undefined ? {} : { hung: pole.hung }),
    ...(pole.plot
      ? { plot: pole.plot.map((p) => p.clone().applyMatrix4(toWorld)) }
      : {}),
  }));
}

export function sampleFlood(map: FloodMap, x: number, y: number): number {
  const column = Math.floor((x - map.originX) / map.texel);
  const row = Math.floor((y - map.originY) / map.texel);
  if (column < 0 || row < 0 || column >= map.width || row >= map.height)
    return 0;
  return map.data[row * map.width + column] ?? 0;
}

interface Wash {
  level: number;
  near: number;
  far: number;
}

function seeded(track: THREE.Vector3[], grid: Grid): Float32Array {
  const { width, height, originX, originY, texel } = grid;
  const field = new Float32Array(width * height).fill(Infinity);
  for (const p of track) {
    const column = Math.floor((p.x - originX) / texel);
    const row = Math.floor((p.y - originY) / texel);
    if (column >= 0 && row >= 0 && column < width && row < height)
      field[row * width + column] = 0;
  }
  return field;
}

function besides(
  field: Float32Array,
  past: number,
  before: number,
  after: number,
): number {
  const straight = (field[past] ?? 0) + 1;
  const left = (field[past - before] ?? 0) + Math.SQRT2;
  const right = (field[past + after] ?? 0) + Math.SQRT2;
  return Math.min(straight, left, right);
}

function chamfer(field: Float32Array, grid: Grid, way: 1 | -1): void {
  const { width, height } = grid;
  const first = way === 1 ? 0 : width * height - 1;
  for (let row = 0; row < height; row++)
    for (let column = 0; column < width; column++) {
      const index = first + way * (row * width + column);
      const before = column > 0 ? way : 0;
      const after = column < width - 1 ? way : 0;
      let best = field[index] ?? Infinity;
      if (before) best = Math.min(best, (field[index - way] ?? 0) + 1);
      if (row > 0)
        best = Math.min(
          best,
          besides(field, index - way * width, before, after),
        );
      field[index] = best;
    }
}

function distances(track: THREE.Vector3[], grid: Grid): Float32Array {
  const field = seeded(track, grid);
  chamfer(field, grid, 1);
  chamfer(field, grid, -1);
  for (let i = 0; i < field.length; i++)
    field[i] = (field[i] ?? 0) * grid.texel;
  return field;
}

function edgeGap(plot: THREE.Vector3[], x: number, y: number): number {
  let within = false;
  let gap = Infinity;
  let last = plot[plot.length - 1];
  for (const corner of plot) {
    if (!last) break;
    const ex = corner.x - last.x;
    const ey = corner.y - last.y;
    const px = x - last.x;
    const py = y - last.y;
    const run = (px * ex + py * ey) / Math.max(1e-6, ex * ex + ey * ey);
    const t = Math.min(1, Math.max(0, run));
    gap = Math.min(gap, Math.hypot(px - ex * t, py - ey * t));
    if (corner.y > y !== last.y > y && x < last.x + (ex * py) / ey)
      within = !within;
    last = corner;
  }
  return within ? gap : 0;
}

function shelter(
  plot: THREE.Vector3[],
  field: Float32Array,
  share: Float32Array,
  grid: Grid,
  far: number,
): void {
  const { width, height, originX, originY, texel } = grid;
  const xs = plot.map((p) => (p.x - originX) / texel);
  const ys = plot.map((p) => (p.y - originY) / texel);
  const from = Math.max(0, Math.floor(Math.min(...xs)));
  const to = Math.min(width, Math.ceil(Math.max(...xs)));
  const top = Math.min(height, Math.ceil(Math.max(...ys)));
  let row = Math.max(0, Math.floor(Math.min(...ys)));
  for (; row < top; row++)
    for (let column = from; column < to; column++) {
      const index = row * width + column;
      if ((field[index] ?? Infinity) > far) continue;
      const x = originX + (column + 0.5) * texel;
      const y = originY + (row + 0.5) * texel;
      const deep = THREE.MathUtils.smoothstep(
        edgeGap(plot, x, y),
        0,
        shelterEdge,
      );
      share[index] = 1 - (1 - shelterLeft) * deep;
    }
}

function washed(
  data: Float32Array,
  track: THREE.Vector3[],
  grid: Grid,
  wash: Wash,
  lamps: Pole[],
): void {
  const field = distances(track, grid);
  const share = new Float32Array(data.length).fill(1);
  for (const { plot } of lamps)
    if (plot) shelter(plot, field, share, grid, wash.far);
  const decay = (wash.far - wash.near) / washTail;
  for (let i = 0; i < data.length; i++) {
    const beyond = Math.max(0, (field[i] ?? Infinity) - wash.near);
    const level = wash.level * Math.exp(-beyond / decay) * (share[i] ?? 1);
    if (level > (data[i] ?? 0)) data[i] = level;
  }
}

interface Share {
  lamp: Pole;
  light: number;
}

function sharesAt(lamps: Pole[], { x, y, z }: Pole["aim"], spill: number) {
  const shares: Share[] = [];
  for (const lamp of lamps) {
    const light = worldLamp(lamp, x, y, z, spill) / (lamp.gain ?? 1);
    if (light > 0) shares.push({ lamp, light });
  }
  return shares;
}

function balanced(lamps: Pole[], spill: number): Pole[] {
  const shared = lamps.map((lamp) => ({ ...lamp }));
  const steered = shared.filter((lamp) => lamp.even);
  const rated = steered.map((lamp) => lamp.gain ?? 1);
  const shares = steered.map(({ aim }) => sharesAt(shared, aim, spill));
  for (let round = 0; round < balanceRounds; round++) {
    const levels = shares.map((near) =>
      near.reduce((sum, { lamp, light }) => sum + light * (lamp.gain ?? 1), 0),
    );
    const mean = levels.reduce((sum, v) => sum + v, 0) / levels.length;
    steered.forEach((lamp, i) => {
      const own = rated[i] ?? 1;
      const gain = (lamp.gain ?? 1) * (mean / (levels[i] ?? mean)) ** 0.6;
      lamp.gain = Math.min(own * strongest, Math.max(own * weakest, gain));
    });
  }
  return shared;
}

export const darkMap: FloodMap = {
  data: new Float32Array(1),
  width: 1,
  height: 1,
  originX: 0,
  originY: 0,
  texel: 1,
};

export function floodMap(
  track: THREE.Vector3[],
  placed: Pole[],
  brightest = parkMasts.brightest,
  spill = parkMasts.spill,
  floor = parkMasts.floor,
  wash: Wash | null = null,
): FloodMap {
  const lamps = balanced(placed, spill);
  const local = lamps.filter((lamp) => lamp.reach !== undefined);
  const lows = (axis: "x" | "y") => [
    Math.min(...track.map((p) => p[axis])) - margin,
    ...local.map((lamp) => lamp.head[axis] - (lamp.reach ?? 0)),
  ];
  const highs = (axis: "x" | "y") => [
    Math.max(...track.map((p) => p[axis])) + margin,
    ...local.map((lamp) => lamp.head[axis] + (lamp.reach ?? 0)),
  ];
  const originX = Math.min(...lows("x"));
  const originY = Math.min(...lows("y"));
  const spanX = Math.max(...highs("x")) - originX;
  const spanY = Math.max(...highs("y")) - originY;
  const texel = Math.max(texelTarget, Math.max(spanX, spanY) / largestMap);
  const width = Math.ceil(spanX / texel);
  const height = Math.ceil(spanY / texel);
  const data = new Float32Array(width * height);
  const levels = track
    .filter((_, i) => i % 5 === 0)
    .map((p) => worldLight(lamps, p.x, p.y, p.z, spill))
    .sort((a, b) => a - b);
  const median = levels[Math.floor(levels.length / 2)] ?? 1;
  for (const lamp of lamps)
    addLamp(data, lamp, { width, height, originX, originY, texel }, spill);
  for (let i = 0; i < data.length; i++)
    data[i] = Math.min(brightest, Math.max(floor, (data[i] ?? 0) / median));
  const grid = { width, height, originX, originY, texel };
  if (wash) washed(data, track, grid, wash, local);
  return { data, ...grid };
}

interface Grid {
  width: number;
  height: number;
  originX: number;
  originY: number;
  texel: number;
}

function faded(lamp: Pole, distance: number): number {
  const gain = lamp.gain ?? 1;
  if (lamp.even) {
    const near = Math.min(1, (distance * distance) / lamp.power);
    return gain * near * Math.sqrt(near);
  }
  if (!lamp.fade) return gain;
  const [near, far] = lamp.fade;
  const t = Math.min(1, Math.max(0, (distance - near) / (far - near)));
  return gain * (1 - t * t * (3 - 2 * t));
}

function rangeOf(lamp: Pole): number {
  return lamp.reach ?? reach;
}

function addLamp(
  data: Float32Array,
  lamp: Pole,
  grid: Grid,
  spill: number,
): void {
  const { width, height, originX, originY, texel } = grid;
  const hx = lamp.head.x;
  const hy = lamp.head.y;
  const dz = lamp.aim.z - lamp.head.z;
  if (dz >= 0) return;
  const ax = lamp.aim.x - hx;
  const ay = lamp.aim.y - hy;
  const axis = Math.sqrt(ax * ax + ay * ay + dz * dz);
  const ux = ax / axis;
  const uy = ay / axis;
  const uz = dz / axis;
  const power = lamp.power;
  const [inner, outer] = coneOf(lamp.cone);
  const span = inner - outer;
  const range = rangeOf(lamp);
  const fromRow = Math.max(0, Math.floor((hy - range - originY) / texel));
  const toRow = Math.min(height - 1, Math.ceil((hy + range - originY) / texel));
  for (let row = fromRow; row <= toRow; row++) {
    const dy = originY + (row + 0.5) * texel - hy;
    const left = range * range - dy * dy - dz * dz;
    if (left <= 0) continue;
    const across = Math.sqrt(left);
    const fromColumn = Math.max(0, Math.floor((hx - across - originX) / texel));
    const toColumn = Math.min(
      width - 1,
      Math.ceil((hx + across - originX) / texel),
    );
    const rowBase = row * width;
    const partial = dy * dy + dz * dz;
    const facingY = dy * uy + dz * uz;
    for (let column = fromColumn; column <= toColumn; column++) {
      const dx = originX + (column + 0.5) * texel - hx;
      const squared = dx * dx + partial;
      const distance = Math.sqrt(squared);
      const t = ((dx * ux + facingY) / distance - outer) / span;
      if (t <= 0 && spill <= 0) continue;
      const b = Math.max(spill, t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
      data[rowBase + column] =
        (data[rowBase + column] ?? 0) +
        (power * (-dz / distance) * b * faded(lamp, distance)) / squared;
    }
  }
}

function worldLight(
  poles: Pole[],
  x: number,
  y: number,
  z: number,
  spill: number,
): number {
  return poles.reduce((sum, pole) => sum + worldLamp(pole, x, y, z, spill), 0);
}

function worldLamp(
  pole: Pole,
  x: number,
  y: number,
  z: number,
  spill: number,
): number {
  const dx = x - pole.head.x;
  const dy = y - pole.head.y;
  const dz = z - pole.head.z;
  const squared = dx * dx + dy * dy + dz * dz;
  const range = rangeOf(pole);
  if (squared > range * range || dz >= 0) return 0;
  const distance = Math.sqrt(squared);
  const ax = pole.aim.x - pole.head.x;
  const ay = pole.aim.y - pole.head.y;
  const az = pole.aim.z - pole.head.z;
  const axis = Math.sqrt(ax * ax + ay * ay + az * az);
  const facing = (dx * ax + dy * ay + dz * az) / (distance * axis);
  return (
    (pole.power *
      (-dz / distance) *
      Math.max(spill, beam(facing, pole.cone)) *
      faded(pole, distance)) /
    squared
  );
}

export class Floodlights {
  readonly root = new THREE.Group();
  placed: THREE.Object3D | null = null;
  readonly glow = uniform(0).setGroup(renderGroup);
  readonly cover: THREE.Node<"float">;
  private readonly map: THREE.DataTexture;
  private readonly masts: THREE.InstancedMesh[];

  constructor(
    poles: Pole[],
    flood: FloodMap,
    private readonly style: MastStyle = parkMasts,
    readonly heads: readonly THREE.Vector3[] = [],
  ) {
    const half = new Uint16Array(flood.data.length);
    for (let i = 0; i < half.length; i++)
      half[i] = THREE.DataUtils.toHalfFloat(flood.data[i] ?? 0);
    this.map = new THREE.DataTexture(
      half,
      flood.width,
      flood.height,
      THREE.RedFormat,
      THREE.HalfFloatType,
    );
    this.map.minFilter = THREE.LinearFilter;
    this.map.magFilter = THREE.LinearFilter;
    this.map.generateMipmaps = false;
    this.map.needsUpdate = true;
    const size = vec2(flood.width * flood.texel, flood.height * flood.texel);
    const origin = vec2(flood.originX, flood.originY);
    const lightAt: LightAt = (place) =>
      texture(this.map, place.sub(origin).div(size)).r;
    this.cover = lightAt(positionWorld.xy);
    useLampMap(lightAt);
    this.masts = this.meshes(poles);
    if (this.masts.length > 0) this.root.add(...this.masts);
  }

  unlit(): void {
    for (const mesh of [...this.masts])
      if (/^mast (beams|halos)$/.test(mesh.name)) {
        this.masts.splice(this.masts.indexOf(mesh), 1);
        mesh.removeFromParent();
      }
  }

  mount(meshes: THREE.InstancedMesh[]): void {
    this.masts.push(...meshes);
    this.root.add(...meshes);
  }

  scattered(): Scatter[] {
    return this.masts.map((mesh) =>
      scatterOf(mesh, mastCell, [
        mesh.geometry.getAttribute("mastMark") as THREE.BufferAttribute,
      ]),
    );
  }

  private meshes(poles: Pole[]): THREE.InstancedMesh[] {
    const { family } = this.style;
    const stances = poles.map((pole) => stanceOf(pole, family));
    return mastFittings(family, this.glow).flatMap((fitting) => {
      const mesh = mastMesh(fitting, poles, stances);
      return mesh ? [mesh] : [];
    });
  }
}
