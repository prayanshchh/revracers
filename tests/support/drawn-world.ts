import { readFileSync } from "node:fs";
import path from "node:path";
import type { Point } from "./open-corner.ts";
import { repoRoot } from "./repo.ts";
import type { SpeedDreams } from "./speed-dreams.ts";

export function drawnWorld(m: SpeedDreams, id: string) {
  const frame = JSON.parse(
    readFileSync(
      path.join(repoRoot, `content/tracks/${id}/sd-frame.json`),
      "utf8",
    ),
  ) as { origin: [number, number, number]; heading: number };
  const memory = m._malloc(64 * 8);
  m._sdTrackLocal2Global(0, 0, memory);
  const start = new Float32Array(m.HEAPF32.buffer, memory, 2).slice();
  const [c, s] = [Math.cos(frame.heading), Math.sin(frame.heading)];
  const physical = ([px, pz]: Point): Point => {
    const [x, y] = [px - frame.origin[0], frame.origin[2] - pz];
    return [(start[0] ?? 0) + c * x + s * y, (start[1] ?? 0) - s * x + c * y];
  };
  const drawn = (px: number, py: number): Point => {
    const [x, y] = [px - (start[0] ?? 0), py - (start[1] ?? 0)];
    return [frame.origin[0] + c * x - s * y, frame.origin[2] - s * x - c * y];
  };
  const values = (pointer: number, count: number) =>
    new Float64Array(m.HEAPF64.buffer, pointer, count);
  return { memory, physical, drawn, values };
}
