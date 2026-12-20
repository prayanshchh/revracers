import surface from "../../../../content/tracks/pearl-oasis/surface.json";
import type { OasisSite } from "./oasis-site.ts";
import { Builder, type Part, up } from "./training-layout.ts";

interface Pad {
  text: string;
  x: number;
  z: number;
  facing: number[];
  length: number;
  depth: number;
}

export const pads: Pad[] = surface.pads;
const lift = 0.012;
const cell = 1;

export function apronLettering(site: OasisSite): Part[] {
  const mesh = new Builder(1);
  pads.forEach((pad, row) => {
    const [vx = 0, vz = 0] = pad.facing;
    const ux = -vz;
    const uz = vx;
    const across = Math.ceil(pad.length / cell);
    const deep = Math.ceil(pad.depth / cell);
    const first = mesh.count;
    for (let j = 0; j <= deep; j++)
      for (let i = 0; i <= across; i++) {
        const u = i / across;
        const v = j / deep;
        const along = (u - 0.5) * pad.length;
        const out = (v - 0.5) * pad.depth;
        const x = pad.x + ux * along + vx * out;
        const z = pad.z + uz * along + vz * out;
        mesh.vertex([x, site.ground(x, z) + lift, z], up, [
          [u, (pads.length - row - 1 + v) / pads.length],
        ]);
      }
    mesh.grid(deep + 1, across + 1, first, true);
  });
  return [mesh.part("runoff pads", "track oasis pad paint")];
}
