import { readFileSync } from "node:fs";
import path from "node:path";
import * as THREE from "three/webgpu";
import { emptyGeometry } from "../../apps/client/src/game/carved-ground.ts";
import {
  besides,
  EntrySite,
  type EntryTrack,
  type Point,
} from "../../apps/client/src/game/entry-road-site.ts";
import { wallLines } from "../../apps/client/src/game/entry-road-walls.ts";
import { drawEntryRoad } from "../../apps/client/src/game/hill-entry-road.ts";
import {
  type Station,
  stations,
  type TrainingTrack,
} from "../../apps/client/src/game/training-layout.ts";
import { hillCountry } from "./hill-country.ts";
import { drawnHeights } from "./part-ground.ts";

const track = JSON.parse(
  readFileSync(path.join(hillCountry, "track.json"), "utf8"),
) as TrainingTrack & EntryTrack;
const road = track.pitLane.entryRoad;
if (!road) throw new Error("Austin has no entry road");

export const site = new EntrySite(road, track, stations(track, null));
const walls = wallLines(site);
export type EntryWall = keyof typeof walls;

const floors = [
  "road",
  "pit lane",
  "pit red line",
  "pit apron",
  "pit lines",
  "pit box lines",
  "runoff words",
];
const others = ["wall boards", "wall concrete", "debris fence"];
const oldGround = 30;
const spacing = 0.7;
const pastKerb = 1.9;
const clear = 0.3;
const beyondReach = 5;

export function drawnGround(points: Point[]): number[] {
  const scene = new THREE.Group();
  const add = (name: string, geometry: THREE.BufferGeometry) => {
    const mesh = new THREE.Mesh(geometry);
    mesh.name = name;
    scene.add(mesh);
  };
  for (const name of [...floors, ...others]) add(name, emptyGeometry());
  const old = new THREE.PlaneGeometry(400, 400, 40, 40);
  old.rotateX(-Math.PI / 2).translate(0, oldGround, 0);
  add("terrain", old);
  drawEntryRoad(scene, site.list, track);
  const heights = scene.children
    .filter((mesh) => !others.includes(mesh.name))
    .map((mesh) => {
      const { geometry } = mesh as THREE.Mesh;
      return drawnHeights(
        {
          position: geometry.getAttribute("position").array,
          index: geometry.getIndex()?.array ?? [],
        },
        points,
      );
    });
  return points.map((_, i) => Math.max(...heights.map((h) => h[i] ?? 0)));
}

export function wallDepth(wall: EntryWall, [x, z]: Point): number {
  const line = walls[wall];
  const pieces = line.slice(1).map((b, i) => {
    const a = line[i] ?? b;
    const [dx, dz] = [b[0] - a[0], b[1] - a[1]];
    const size = Math.hypot(dx, dz);
    const along = ((x - a[0]) * dx + (z - a[1]) * dz) / size;
    const behind = ((x - a[0]) * dz - (z - a[1]) * dx) / size;
    const past = along - Math.min(size, Math.max(0, along));
    return { past, depth: Math.sign(behind) * Math.hypot(past, behind) };
  });
  const gaps = pieces.map(({ depth }) => Math.abs(depth));
  const nearest = gaps.indexOf(Math.min(...gaps));
  const { past = 0, depth = 0 } = pieces[nearest] ?? {};
  const offEnd =
    (nearest === 0 && past < 0) || (nearest === pieces.length - 1 && past > 0);
  return offEnd || Math.abs(depth) > beyondReach ? -Infinity : depth;
}

const wallNames = Object.keys(walls) as EntryWall[];

export function besideEntryWall(station: Station): Station {
  const [first = [0]] = site.road.lapWall;
  if (station.s < first[0] || station.s > site.corner.from) return station;
  return { ...station, wallLeft: site.wallAt(station.s) };
}

export function toWall(p: Point): number {
  return Math.min(...wallNames.map((wall) => Math.abs(wallDepth(wall, p))));
}

function across(from: number, to: number): number[] {
  const count = Math.max(0, Math.floor((to - from) / spacing) + 1);
  return Array.from({ length: count }, (_, k) => from + k * spacing);
}

export function openGround(): Point[] {
  const paved = site.rows.flatMap((row) =>
    across(row.right + clear, row.left - clear).map((l) => besides(row, l)),
  );
  const { from, to } = site.corner;
  const beside = site.list
    .filter(({ s }) => s > from && s < track.pitLane.wallStart)
    .flatMap((at) => {
      const end = at.s < to ? site.seamAt(at.s) : site.wallAt(at.s) - clear;
      return across(at.half + pastKerb, end).map((l) => besides(at, l));
    });
  return [...paved, ...beside].filter((p) => wallDepth("nose", p) < -clear);
}
