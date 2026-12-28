import { panelled, weatherAt } from "./facade-life.ts";
import { cityLights } from "./street-horizon.ts";
import { Ornaments } from "./street-ornaments.ts";
import { decorateHotels } from "./street-resorts.ts";
import { frontages } from "./street-frontages.ts";
import { exosphere, type NightShow } from "./street-show.ts";
import * as THREE from "three/webgpu";
import { castPier } from "./cast-pier.ts";
import type { Entrance } from "./street-entrances.ts";
import { type Building, buildingMesh } from "./street-facades.ts";
import type { Landmarks } from "./street-landmarks.ts";
import { type Marquee, marqueeMesh } from "./street-marquee.ts";
import {
  type Ground,
  pavementHeight,
  type Street,
  streetMesh,
  waterMesh,
} from "./street-roads.ts";
import { type Sign, signMesh } from "./street-screens.ts";
import { lakeMaterial, lakeRail } from "./street-lake.ts";
import { servicesMesh } from "./street-services.ts";
import { speciesIndex } from "./scenery-trees.ts";
import { hash } from "./street-shell.ts";
import type { Venue } from "./street-venue.ts";
import {
  float,
  normalLocal,
  uniform,
  vec3,
  vec2,
  positionLocal,
  smoothstep,
  sin,
  fract,
  renderGroup,
} from "three/tsl";

export interface CityData {
  ground: Ground;
  buildings: Building[];
  monorail: number[][];
  monorailColumns: number[];
  trees: number[];
  roads: Street[];
  bridges: { distance: number }[];
  water: number[][];
  streetTrees: number[];
  signs: Sign[];
  marquees: Marquee[];
  entrances: Entrance[];
  spectators: number[];
  venue: Venue;
  landmarks?: Landmarks;
}

export const cityGlow = uniform(0).setGroup(renderGroup);

const beamCast = 9.2;
const monorailWidth = 0.9;
const monorailDepth = 1.7;
const columnHalf = 0.7;
const capDepth = 1.3;
const capHalf = 0.85;
const columnStride = 6;
const palmHeights = [11, 17] as const;
const crownClear = 4;
const leafyHeights = [7.5, 11.5] as const;
const treeStride = 8;

function groundMesh(
  ground: Ground,
  globe: Landmarks["globe"],
  show: NightShow,
): THREE.Mesh {
  const geometry = new THREE.BufferGeometry();
  const positions: number[] = [];
  const uvs: number[] = [];
  for (let r = 0; r < ground.rows; r++)
    for (let c = 0; c < ground.columns; c++) {
      const x = ground.x + c * ground.step;
      const z = ground.z - r * ground.step;
      positions.push(x, ground.heights[r * ground.columns + c] ?? 0, z);
      uvs.push(x / 6, z / 6);
    }
  const index: number[] = [];
  for (let r = 0; r < ground.rows - 1; r++)
    for (let c = 0; c < ground.columns - 1; c++) {
      const a = r * ground.columns + c;
      const b = a + ground.columns;
      index.push(a, b, b + 1, a, b + 1, a + 1);
    }
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(positions, 3),
  );
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  const material = new THREE.MeshStandardNodeMaterial({
    side: THREE.DoubleSide,
  });
  material.name = "city ground";
  material.colorNode = vec3(0.07, 0.068, 0.065);
  material.roughnessNode = float(0.95);
  if (globe) {
    const offset = positionLocal.xz.sub(vec2(globe.x, globe.z));
    const radius = offset.length();
    const edge = smoothstep(169, 76, radius);
    const tiles = fract(offset.mul(0.32)).sub(0.5).abs();
    const paving = smoothstep(0.46, 0.5, tiles.x.max(tiles.y))
      .mul(-0.19)
      .add(1);
    const arc = sin(radius.mul(0.86)).mul(0.08).add(0.91);
    const reflected = exosphere(show, float(0.13), float(-0.09))
      .mul(0.16)
      .mul(show.live);
    material.emissiveNode = reflected
      .add(vec3(0.014, 0.023, 0.049))
      .mul(paving)
      .mul(edge)
      .mul(cityGlow)
      .mul(arc);
  }
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = "city_ground";
  mesh.receiveShadow = true;
  return mesh;
}

export class Quads {
  readonly positions: number[] = [];
  readonly normals: number[] = [];
  readonly index: number[] = [];

  add(corners: THREE.Vector3[], n: THREE.Vector3): void {
    const at = this.positions.length / 3;
    for (const c of corners) {
      this.positions.push(c.x, c.y, c.z);
      this.normals.push(n.x, n.y, n.z);
    }
    this.index.push(at, at + 1, at + 2, at, at + 2, at + 3);
  }

  geometry(): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(this.positions, 3),
    );
    geometry.setAttribute(
      "normal",
      new THREE.Float32BufferAttribute(this.normals, 3),
    );
    geometry.setIndex(this.index);
    geometry.computeBoundingSphere();
    return geometry;
  }
}

function pointsOf(line: number[]): THREE.Vector3[] {
  const points: THREE.Vector3[] = [];
  for (let i = 0; i + 2 < line.length; i += 3)
    points.push(
      new THREE.Vector3(
        Number(line[i]),
        Number(line[i + 1]),
        Number(line[i + 2]),
      ),
    );
  return points;
}

function pairs<T>(list: T[]): [T, T][] {
  const out: [T, T][] = [];
  list.forEach((b, i) => {
    const a = list[i - 1];
    if (a !== undefined) out.push([a, b]);
  });
  return out;
}

function monorailBeam(quads: Quads, a: THREE.Vector3, b: THREE.Vector3): void {
  const side = new THREE.Vector3(a.z - b.z, 0, b.x - a.x).normalize();
  const half = side.clone().multiplyScalar(monorailWidth / 2);
  const top = (p: THREE.Vector3, s: number) =>
    p.clone().addScaledVector(half, s);
  const bottom = (p: THREE.Vector3, s: number) =>
    top(p, s).setY(p.y - monorailDepth);
  quads.add(
    [top(a, 1), top(b, 1), top(b, -1), top(a, -1)],
    new THREE.Vector3(0, 1, 0),
  );
  quads.add(
    [bottom(a, -1), bottom(b, -1), bottom(b, 1), bottom(a, 1)],
    new THREE.Vector3(0, -1, 0),
  );
  for (const s of [1, -1])
    quads.add(
      [bottom(a, s), bottom(b, s), top(b, s), top(a, s)],
      side.clone().multiplyScalar(s),
    );
}

function monorailColumns(quads: Quads, columns: number[]): void {
  for (let i = 0; i + columnStride <= columns.length; i += columnStride) {
    const [x = 0, ground = 0, z = 0, top = 0, heading = 0, arm = 0] =
      columns.slice(i, i + columnStride);
    const along = new THREE.Vector3(Math.cos(heading), 0, Math.sin(heading));
    const side = new THREE.Vector3(-along.z, 0, along.x);
    const faces = castPier({
      foot: [x, ground - 1, z],
      axes: [along.toArray(), side.toArray()],
      half: [columnHalf, columnHalf],
      tall: top - ground + 1,
      head: {
        half: [capHalf, Math.max(arm / 2, columnHalf + 0.2)],
        deep: capDepth / 2,
        slope: capDepth / 2,
      },
    });
    for (const { corners, normal } of faces)
      quads.add(
        corners.map((p) => new THREE.Vector3().fromArray(p)),
        new THREE.Vector3().fromArray(normal),
      );
  }
}

function monorailLine(quads: Quads, points: THREE.Vector3[]): void {
  for (const [a, b] of pairs(points))
    if (Math.hypot(b.x - a.x, b.z - a.z) >= 0.1) monorailBeam(quads, a, b);
}

function monorailMesh(lines: number[][], columns: number[]): THREE.Mesh {
  const quads = new Quads();
  for (const line of lines) monorailLine(quads, pointsOf(line));
  monorailColumns(quads, columns);
  const geometry = quads.geometry();
  const material = new THREE.MeshStandardNodeMaterial({
    side: THREE.DoubleSide,
  });
  const along = positionLocal.x
    .mul(normalLocal.z)
    .sub(positionLocal.z.mul(normalLocal.x));
  const cast = panelled(vec2(along, positionLocal.y), beamCast, 4.5);
  const fumes = weatherAt(positionLocal.xz.mul(0.043));
  const soffit = smoothstep(0.5, 0.9, normalLocal.y.negate());
  material.colorNode = vec3(0.45, 0.44, 0.415)
    .mul(cast.tone)
    .mul(fumes.a.mul(0.4).add(0.76))
    .mul(cast.drip.mul(0.35).oneMinus())
    .mul(soffit.mul(0.3).oneMinus());
  material.roughnessNode = float(0.88);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = "city_monorail";
  return mesh;
}

export type Clear = (values: number[], stride: number) => number[];

function planted(list: number[], stride: number, palm: number): number[][] {
  const leafy = speciesIndex("elm");
  const rows: number[][] = [];
  for (let i = 0; i + stride <= list.length; i += stride)
    rows.push([
      Number(list[i]),
      Number(list[i + 1]),
      Number(list[i + 2]),
      stride < 4 || Number(list[i + 3]) < 0.5 ? palm : leafy,
    ]);
  return rows;
}

function underMonorail(city: CityData, x: number, z: number): boolean {
  const { monorailColumns: columns } = city;
  for (let i = 0; i + columnStride <= columns.length; i += columnStride)
    if (
      Math.hypot((columns[i] ?? 0) - x, (columns[i + 2] ?? 0) - z) < crownClear
    )
      return true;
  return false;
}

export function sidewalkCrowd(city: CityData, cleared: Clear): number[] {
  const people = cleared(city.spectators, 3).slice();
  for (let i = 0; i < people.length; i += 3)
    people[i + 1] = pavementHeight(
      city.ground,
      people[i] ?? 0,
      people[i + 2] ?? 0,
      people[i + 1] ?? 0,
    );
  return people;
}

export function cityTrees(city: CityData, cleared: Clear): Float32Array {
  const palm = speciesIndex("palm");
  const rows = [
    ...planted(city.trees, 3, palm),
    ...planted(cleared(city.streetTrees, 4), 4, palm),
  ];
  const kept = rows
    .map((row, i) => [...row, i])
    .filter(([x = 0, , z = 0]) => !underMonorail(city, x, z));
  const values = new Float32Array(kept.length * treeStride);
  kept.forEach(([x = 0, y = 0, z = 0, kind = 0, i = 0], k) => {
    const [low, high] = kind === palm ? palmHeights : leafyHeights;
    const height = low + (high - low) * hash(i * 1.7);
    const floor = pavementHeight(city.ground, x, z, y);
    values.set(
      [x, -z, floor - 0.04, height, kind, hash(i * 3.1 + 0.4)],
      k * treeStride,
    );
  });
  return values;
}

export function buildCity(
  city: CityData,
  screens: THREE.Texture,
  show: NightShow,
): THREE.Object3D {
  const root = new THREE.Group();
  root.name = "city";
  const detail = new Ornaments();
  decorateHotels(detail, city.buildings);
  const { signs, letters } = frontages(detail, city.signs, city.marquees);
  root.add(
    groundMesh(city.ground, city.landmarks?.globe, show),
    cityLights(cityGlow),
    streetMesh(city.roads, city.ground, cityGlow),
    waterMesh(city.water, city.ground, lakeMaterial(cityGlow)),
    lakeRail(city.water, city.ground, cityGlow),
    buildingMesh(city.buildings, cityGlow, city.ground),
    servicesMesh(city.buildings, city.ground, [
      ...city.signs,
      ...city.marquees,
      ...city.entrances,
    ]),
    monorailMesh(city.monorail, city.monorailColumns),
    detail.mesh("hotel architecture", cityGlow),
    signMesh(signs, screens, cityGlow, show),
    marqueeMesh(letters, cityGlow),
  );
  return root;
}
