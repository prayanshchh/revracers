import { Triangle, Vector3 } from "three";
import {
  layoutPoles,
  type MastStyle,
  type PitSpan,
  type Pole,
  type TrackPoint,
} from "./floodlights.ts";
import type { Part } from "./training-layout.ts";

export type Solid = Pick<Part, "name" | "position" | "index">;

interface SitePlan {
  style: MastStyle;
  footprints: RegExp;
  ground: RegExp;
  clearance: number;
  apart: number;
  reach?: number;
}

const behindWall = 1.6;
const outward = [0, 3, 6, 10, 15, 21, 28, 34];
const sideways = [0, 5, -5, 10, -10];

interface Site {
  owner: number;
  x: number;
  z: number;
}

interface SiteGrid {
  left: number;
  near: number;
  columns: number;
  rows: number;
  cells: Site[][];
}

const cellSize = 16;
const none: Site[] = [];

function gridOf(sites: Site[]): SiteGrid {
  let [left, near, right, far] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const { x, z } of sites) {
    left = Math.min(left, x);
    right = Math.max(right, x);
    near = Math.min(near, z);
    far = Math.max(far, z);
  }
  const columns = Math.floor((right - left) / cellSize) + 1;
  const rows = Math.floor((far - near) / cellSize) + 1;
  const cells: Site[][] = [];
  for (const site of sites) {
    const row = Math.floor((site.z - near) / cellSize);
    const at = row * columns + Math.floor((site.x - left) / cellSize);
    (cells[at] ??= []).push(site);
  }
  return { left, near, columns, rows, cells };
}

type Corners = [number, number, number];

function cornersAt({ index }: Solid, i: number): Corners {
  const at = (k: number) => 3 * (index[i + k] ?? 0);
  return [at(0), at(1), at(2)];
}

interface Span {
  low: number;
  high: number;
}

function spread(
  list: Solid["position"],
  [a, b, c]: Corners,
  axis: number,
  margin: number,
): Span {
  const p = list[a + axis] ?? 0;
  const q = list[b + axis] ?? 0;
  const r = list[c + axis] ?? 0;
  return {
    low: Math.min(p, q, r) - margin,
    high: Math.max(p, q, r) + margin,
  };
}

function cellsOf({ low, high }: Span, start: number, count: number): Span {
  return {
    low: Math.max(0, Math.floor((low - start) / cellSize)),
    high: Math.min(count - 1, Math.floor((high - start) / cellSize)),
  };
}

function within({ x, z }: Site, across: Span, along: Span): boolean {
  if (x < across.low || x > across.high) return false;
  return z >= along.low && z <= along.high;
}

function sitesNear(grid: SiteGrid, across: Span, along: Span): Site[] | null {
  const columns = cellsOf(across, grid.left, grid.columns);
  const rows = cellsOf(along, grid.near, grid.rows);
  let found: Site[] | null = null;
  for (let row = rows.low; row <= rows.high; row++)
    for (let column = columns.low; column <= columns.high; column++)
      for (const site of grid.cells[row * grid.columns + column] ?? none)
        if (within(site, across, along)) (found ??= []).push(site);
  return found;
}

function visit(
  grid: SiteGrid,
  part: Solid,
  margin: number,
  touch: (site: Site, triangle: Triangle) => void,
): void {
  const { position, index } = part;
  const triangle = new Triangle();
  for (let i = 0; i < index.length; i += 3) {
    const corners = cornersAt(part, i);
    const across = spread(position, corners, 0, margin);
    const along = spread(position, corners, 2, margin);
    const near = sitesNear(grid, across, along);
    if (!near) continue;
    triangle.a.fromArray(position, corners[0]);
    triangle.b.fromArray(position, corners[1]);
    triangle.c.fromArray(position, corners[2]);
    for (const site of near) touch(site, triangle);
  }
}

function blockedBy(sites: Site[], solids: Solid[], clearance: number) {
  const grid = gridOf(sites);
  const blocked = new Set<Site>();
  const point = new Vector3();
  const closest = new Vector3();
  const plan = new Triangle();
  for (const solid of solids)
    visit(grid, solid, clearance, (site, { a, b, c }) => {
      if (blocked.has(site)) return;
      plan.a.copy(a).setY(0);
      plan.b.copy(b).setY(0);
      plan.c.copy(c).setY(0);
      point.set(site.x, 0, site.z);
      plan.closestPointToPoint(point, closest);
      if (closest.distanceToSquared(point) < clearance ** 2) blocked.add(site);
    });
  return blocked;
}

function levels(sites: Site[], grounds: Solid[]): Map<Site, number> {
  const found = new Map<Site, number>();
  const grid = gridOf(sites);
  for (const ground of grounds)
    visit(grid, ground, 0, (site, { a, b, c }) => {
      const area = (b.x - a.x) * (c.z - a.z) - (c.x - a.x) * (b.z - a.z);
      if (Math.abs(area) < 1e-9) return;
      const v =
        ((site.x - a.x) * (c.z - a.z) - (c.x - a.x) * (site.z - a.z)) / area;
      const w =
        ((b.x - a.x) * (site.z - a.z) - (site.x - a.x) * (b.z - a.z)) / area;
      if (v < 0 || w < 0 || v + w > 1) return;
      const y = a.y + (b.y - a.y) * v + (c.y - a.y) * w;
      found.set(site, Math.max(found.get(site) ?? -Infinity, y));
    });
  return found;
}

function insideWalls(points: TrackPoint[], { x, z }: Site): boolean {
  let best = 0;
  let gap = Infinity;
  for (let i = 0; i < points.length; i++) {
    const p = points[i] as TrackPoint;
    const far = (p.x - x) ** 2 + (p.z - z) ** 2;
    if (far < gap) [best, gap] = [i, far];
  }
  const at = points[best];
  const next = points[(best + 1) % points.length];
  if (!at || !next) return false;
  const lateral =
    ((x - at.x) * (next.z - at.z) - (z - at.z) * (next.x - at.x)) /
    Math.hypot(next.x - at.x, next.z - at.z);
  const walls = [-2, -1, 0, 1, 2].map((step) => {
    const p = points[(best + step + points.length) % points.length] ?? at;
    return lateral > 0 ? p.wallLeft : p.wallRight;
  });
  return Math.abs(lateral) < Math.max(...walls) + behindWall;
}

function choices(pole: Pole, owner: number): Site[] {
  const { base, aim } = pole;
  const x = base.x - aim.x;
  const z = base.z - aim.z;
  const out = Math.hypot(x, z) || 1;
  return outward.flatMap((far) =>
    sideways.map((side) => ({
      owner,
      x: base.x + (x * far - z * side) / out,
      z: base.z + (z * far + x * side) / out,
    })),
  );
}

function open(
  sites: Site[],
  points: TrackPoint[],
  solids: Solid[],
  clearance: number,
): Site[] {
  const outside = sites.filter((site) => !insideWalls(points, site));
  const blocked = blockedBy(outside, solids, clearance);
  return outside.filter((site) => !blocked.has(site));
}

function movedTo(pole: Pole, { x, z }: Site, y: number): Pole {
  const { base, head, aim } = pole;
  const moved = head.clone().setX(x).setZ(z);
  return {
    ...pole,
    base: base.clone().set(x, y, z),
    head: moved,
    power: moved.distanceToSquared(aim),
    even: true,
  };
}

export function standingPoles(
  track: { centerline: TrackPoint[]; pitLane: PitSpan | null },
  parts: Solid[],
  { style, footprints, ground, clearance, apart, reach = Infinity }: SitePlan,
): Pole[] {
  const points = track.centerline;
  const wanted = layoutPoles(points, track.pitLane, style).filter(
    ({ base, aim }) => Math.hypot(base.x - aim.x, base.z - aim.z) < reach,
  );
  const solids = parts.filter((part) => footprints.test(part.name));
  const first = wanted.map(({ base }, owner) => ({
    owner,
    x: base.x,
    z: base.z,
  }));
  const settled = new Map(
    open(first, points, solids, clearance).map((site) => [site.owner, site]),
  );
  const rest = wanted.flatMap((pole, owner) =>
    settled.has(owner) ? [] : choices(pole, owner),
  );
  for (const site of open(rest, points, solids, clearance))
    if (!settled.has(site.owner)) settled.set(site.owner, site);
  const level = levels(
    [...settled.values()],
    parts.filter((part) => ground.test(part.name)),
  );
  const kept: Pole[] = [];
  wanted.forEach((pole, owner) => {
    const site = settled.get(owner);
    if (!site) return;
    const placed = movedTo(pole, site, level.get(site) ?? pole.base.y);
    if (kept.every(({ head }) => head.distanceTo(placed.head) >= apart))
      kept.push(placed);
  });
  return kept;
}
