import type { Part } from "../../apps/client/src/game/training-layout.ts";

export function footings(
  parts: Part[],
  height: (x: number, z: number) => number,
) {
  let pads = 0;
  let shallowest = Infinity;
  let deepest = -Infinity;
  for (const { index, position, normal, name } of parts) {
    if (name !== "stand pads") continue;
    for (let i = 0; i < index.length; i += 6) {
      const quad = [0, 1, 2, 5].map((k) => 3 * Number(index[i + k]));
      if (!quad.every((v) => normal[v + 1] === -1)) continue;
      for (const v of quad) {
        const depth =
          height(Number(position[v]), Number(position[v + 2])) -
          Number(position[v + 1]);
        shallowest = Math.min(shallowest, depth);
        deepest = Math.max(deepest, depth);
      }
      pads++;
    }
  }
  return { pads, shallowest, deepest };
}
