import { readFile } from "node:fs/promises";
import type { Plugin } from "vite";
import type { CircuitData } from "./src/game/circuit-map.ts";

const wanted = /[/\\]circuit-map\.json\?outline$/;
const everyPoint = 3;

function thinned({ track }: Pick<CircuitData, "track">): string {
  const points: number[] = [];
  for (let i = 0; i + 2 < track.points.length; i += 3 * everyPoint)
    points.push(
      Math.round(track.points[i] ?? 0),
      0,
      Math.round(track.points[i + 2] ?? 0),
    );
  return JSON.stringify({ track: { length: track.length, points } });
}

export function circuitOutlines(): Plugin {
  return {
    name: "revracers-circuit-outlines",
    enforce: "pre",
    load: {
      filter: { id: wanted },
      async handler(id) {
        const file = id.slice(0, -"?outline".length);
        this.addWatchFile(file);
        const map = JSON.parse(await readFile(file, "utf8")) as CircuitData;
        return { code: thinned(map), moduleType: "json" };
      },
    },
  };
}
