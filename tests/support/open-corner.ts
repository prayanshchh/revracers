import { readFileSync } from "node:fs";
import path from "node:path";
import {
  cornerRise,
  type OpenCorner,
} from "../../apps/client/src/game/open-corner.ts";
import type { StreetTrack } from "../../apps/client/src/game/street-layout.ts";
import { stations } from "../../apps/client/src/game/training-layout.ts";
import { repoRoot } from "./repo.ts";

export type Point = [number, number];

function gapTo([x, z]: Point, line: Point[]): number {
  let best = Infinity;
  line.slice(1).forEach((b, i) => {
    const a = line[i] ?? b;
    const [dx, dz] = [b[0] - a[0], b[1] - a[1]];
    const along = ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz);
    const t = Math.min(Math.max(along, 0), 1);
    best = Math.min(best, Math.hypot(a[0] + dx * t - x, a[1] + dz * t - z));
  });
  return best;
}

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

export function openCorner(track: StreetTrack) {
  const [corner] = track.openCorners ?? [];
  if (!corner) throw new Error(`${track.name} has no open corner`);
  const { wall, from, to }: OpenCorner = corner;
  const sign = corner.side === "left" ? 1 : -1;
  const rise = cornerRise(track.openCorners);
  const beside = stations(track, null).filter(({ s }) => s >= from && s <= to);
  const road = beside.map(({ x, z }): Point => [x, z]);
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
    return {
      height: best.y + rise(best.s, sign * gap),
      past: gap - best.half,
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
    wall,
    ground,
    grid,
    toWall: (p: Point) => gapTo(p, wall),
    inside: (p: Point) => within(p, ring),
  };
}
