import { readFileSync } from "node:fs";
import path from "node:path";
import {
  clearOf,
  cornerRise,
  type OpenCorner,
} from "../../apps/client/src/game/open-corner.ts";
import type { StreetTrack } from "../../apps/client/src/game/street-layout.ts";
import {
  roadEdge,
  stations,
} from "../../apps/client/src/game/training-layout.ts";
import { repoRoot } from "./repo.ts";

export type Point = [number, number];

const around = 10;

function within([x, z]: Point, ring: Point[]): boolean {
  let odd = false;
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length] ?? a;
    if (a[1] > z === b[1] > z) return;
    if (x < a[0] + ((z - a[1]) / (b[1] - a[1])) * (b[0] - a[0])) odd = !odd;
  });
  return odd;
}

export function readTrack(id: string): StreetTrack {
  return JSON.parse(
    readFileSync(
      path.join(repoRoot, "content/tracks", id, "track.json"),
      "utf8",
    ),
  ) as StreetTrack;
}

export function openCorner(track: StreetTrack, index = 0) {
  const corner = track.openCorners?.[index];
  if (!corner)
    throw new Error(`${track.name} has no open corner ${String(index)}`);
  const { wall, from, to }: OpenCorner = corner;
  const sign = corner.side === "left" ? 1 : -1;
  const rise = cornerRise(track.openCorners);
  const beside = stations(track, null).filter(
    ({ s }) => s >= from - around && s <= to + around,
  );
  const road = beside
    .filter(({ s }) => s >= from && s <= to)
    .map(({ x, z }): Point => [x, z]);
  const ring = [...road, ...wall.toReversed()];
  const xs = ring.map(([x]) => x);
  const zs = ring.map(([, z]) => z);

  function ground([x, z]: Point): { height: number; past: number } {
    let [best] = beside;
    let gap = Infinity;
    for (const station of beside) {
      const away = Math.hypot(station.x - x, station.z - z);
      if (away < gap) [gap, best] = [away, station];
    }
    if (!best) throw new Error("the corner has no road");
    const { lx, lz } = best;
    const along = (z - best.z) * lx - (x - best.x) * lz;
    const lateral = (x - best.x) * lx + (z - best.z) * lz;
    const next = beside[beside.indexOf(best) + Math.sign(along)] ?? best;
    const spacing = Math.abs(next.s - best.s) || 1;
    const [here = 0, there = here] = [best, next].map(
      ({ s, y, camber = 0 }) => y + camber * lateral + rise(s, lateral),
    );
    return {
      height: here + (there - here) * Math.min(1, Math.abs(along) / spacing),
      past: gap - roadEdge(best, sign),
    };
  }

  function grid(step: number): Point[] {
    const out: Point[] = [];
    for (let x = Math.min(...xs); x < Math.max(...xs); x += step)
      for (let z = Math.min(...zs); z < Math.max(...zs); z += step)
        if (within([x, z], ring)) out.push([x, z]);
    return out;
  }

  return {
    sign,
    wall,
    ground,
    grid,
    toWall: (p: Point) => clearOf(p, wall),
    inside: (p: Point) => within(p, ring),
  };
}
