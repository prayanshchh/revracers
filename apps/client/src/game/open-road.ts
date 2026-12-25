import type { PitWall, Terrain } from "./podium-site.ts";

interface Space {
  left: number;
  right: number;
}

export type Room = (x: number, y: number) => Space;

interface Post {
  at: [number, number];
  inward: [number, number];
}

const postEvery = 6;
const laneDepth = 20;

type Ground = Pick<Terrain, "trackLength" | "trackPoint" | "barriers">;

function wallPosts(terrain: Ground, pit: PitWall): Post[] {
  const { wallStart, wallEnd, pitWall, shift, side = 1 } = pit;
  const length = terrain.trackLength();
  const span = (wallEnd - wallStart + length) % length;
  const count = Math.ceil(span / postEvery);
  return Array.from({ length: count + 1 }, (_, k) => {
    const distance = (wallStart + (span * k) / count) % length;
    const lateral = side * pitWall - shift;
    const [x, y] = terrain.trackPoint(distance, lateral);
    const [ix, iy] = terrain.trackPoint(distance, lateral - side);
    return { at: [x, y], inward: [ix - x, iy - y] };
  });
}

export function openRoad(terrain: Ground, pit: PitWall): Room {
  const posts = wallPosts(terrain, pit);
  const inFront = (x: number, y: number): number => {
    let nearest = Infinity;
    let inside = Infinity;
    for (const { at, inward } of posts) {
      const [dx, dy] = [x - at[0], y - at[1]];
      const range = dx * dx + dy * dy;
      if (range >= nearest) continue;
      nearest = range;
      inside = dx * inward[0] + dy * inward[1];
    }
    const past = nearest - inside * inside > postEvery * postEvery;
    return past || inside < -laneDepth ? Infinity : inside;
  };
  const survey: Room = (x, y) => {
    const walls = terrain.barriers(x, y);
    const [left, right] = [walls[0] ?? 0, walls[4] ?? 0];
    const wall = inFront(x, y);
    return (pit.side ?? 1) > 0
      ? { left: Math.min(left, wall), right }
      : { left, right: Math.min(right, wall) };
  };
  const known = new Map<string, Space>();
  return (x, y) => {
    const spot = `${String(x)} ${String(y)}`;
    const space = known.get(spot) ?? survey(x, y);
    known.set(spot, space);
    return space;
  };
}
