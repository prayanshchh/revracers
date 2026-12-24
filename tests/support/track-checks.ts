import { centrelineFrame } from "./centreline.ts";

interface Row {
  x: number;
  z: number;
  width: number;
  left?: number;
  right?: number;
  wallLeft: number;
  wallRight: number;
}

interface Span {
  kind: string;
  side: string;
  from: number;
  to: number;
  width?: number;
}

interface Lap {
  length: number;
  centerline: Row[];
  surfaces: Span[];
}

export interface DrivenLine {
  length: number;
  x: number[];
  z: number[];
}

export function kerbWidthAt(
  track: Lap,
  side: "left" | "right",
  s: number,
): number {
  let width = 0;
  for (const surface of track.surfaces) {
    if (surface.kind !== "kerb" || surface.side !== side) continue;
    const inside =
      surface.from <= surface.to
        ? s >= surface.from && s <= surface.to
        : s >= surface.from || s <= surface.to;
    if (inside) width = Math.max(width, surface.width ?? 0);
  }
  return width;
}

export function wallCrossings(track: Lap): string[] {
  const { step, frameAt } = centrelineFrame(track);
  const points = track.centerline;
  const apart = 120;
  const kerb = 1.5;
  const crossed: string[] = [];
  points.forEach((c, i) => {
    const { lx, lz } = frameAt(i * step);
    for (const reach of [c.wallLeft, -c.wallRight]) {
      const x = c.x + lx * reach;
      const z = c.z + lz * reach;
      const hit = points.findIndex((other, j) => {
        const along = Math.abs(j - i) * step;
        return (
          Math.min(along, track.length - along) >= apart &&
          Math.hypot(x - other.x, z - other.z) <= other.width / 2 + kerb
        );
      });
      if (hit >= 0)
        crossed.push(
          `wall at s ${(i * step).toFixed(0)} reaches the lap at s ${(hit * step).toFixed(0)}`,
        );
    }
  });
  return crossed;
}

export function offAsphalt(track: Lap, line: DrivenLine): string[] {
  const { step, frameAt } = centrelineFrame(track);
  const rows = track.centerline.length;
  if (
    line.length !== track.length ||
    line.x.length !== rows ||
    line.z.length !== rows
  )
    return [
      `line of ${String(line.x.length)} rows over ${String(line.length)} m does not match the track`,
    ];
  const off: string[] = [];
  track.centerline.forEach((c, i) => {
    const { lx, lz } = frameAt(i * step);
    const lateral =
      ((line.x[i] ?? 0) - c.x) * lx + ((line.z[i] ?? 0) - c.z) * lz;
    const side = lateral > 0 ? "left" : "right";
    const wall = lateral > 0 ? c.wallLeft : c.wallRight;
    const reach = Math.min(
      (c[side] ?? c.width / 2) + kerbWidthAt(track, side, i * step),
      wall,
    );
    if (!(Math.abs(lateral) < reach))
      off.push(
        `s ${(i * step).toFixed(0)}: ${Math.abs(lateral).toFixed(2)} m of ${reach.toFixed(2)} m`,
      );
  });
  return off;
}
