import { describe, expect, test } from "vitest";
import {
  emptyStructure,
  type Foot,
  planted,
} from "../../apps/client/src/game/stand-footing.ts";
import type { Site } from "../../apps/client/src/game/stand-members.ts";
import type { Builder } from "../../apps/client/src/game/training-layout.ts";

const sites: Site[] = ["sand", "street", "dust", "damp"];
const hill = (x: number, z: number) => 0.12 * x + 0.05 * Math.sin(z * 2);
const posts = Array.from({ length: 40 }, (_, k) => k * 6.5);

function foot(x0: number): Foot {
  return {
    along: [1, 0, 0],
    out: [0, 0, 1],
    at: (along, out, height) => [x0 + along, height, out],
    grade: (along, out) => hill(x0 + along, out),
  };
}

function heights({ position }: Builder) {
  return position.filter((_, i) => i % 3 === 1);
}

function points({ position }: Builder, count = position.length / 3) {
  return Array.from({ length: count }, (_, i) => ({
    x: Number(position[i * 3]),
    y: Number(position[i * 3 + 1]),
    z: Number(position[i * 3 + 2]),
  }));
}

function planting(site: Site, cast: boolean, x: number) {
  const built = emptyStructure(site);
  planted(built, foot(x), {
    size: [0.4, 0.46],
    top: hill(x, 0) + 6,
    cast,
    main: true,
  });
  return built;
}

describe.each(sites)("stand footings on a %s site", (site) => {
  test.each([true, false])(
    "every post reaches its pad and every pad reaches sloping ground (cast %s)",
    (cast) => {
      for (const x of posts) {
        const { pad, column, steel, soil } = planting(site, cast, x);
        for (const corner of points(pad, 4))
          expect(hill(corner.x, corner.z) - corner.y).toBeGreaterThan(0.1);
        const shaft = Math.min(...heights(cast ? column : steel));
        expect(shaft).toBeLessThan(Math.max(...heights(pad)) + 0.02);
        for (const spot of points(soil))
          expect(Math.abs(spot.y - hill(spot.x, spot.z))).toBeLessThan(0.16);
      }
    },
  );

  test("no two neighbouring pads share a size, and a reload gives the same pads", () => {
    const outline = (x: number) =>
      planting(site, false, x).pad.position.map((v, i) =>
        i % 3 === 0 ? v - x : i % 3 === 1 ? v - hill(x, 0) : v,
      );
    for (const [k, x] of posts.entries()) {
      const here = outline(x);
      expect(outline(x)).toEqual(here);
      const next = outline(posts[k + 1] ?? 999);
      const apart = here.map((v, i) => Math.abs(v - (next[i] ?? 0)));
      expect(Math.max(...apart)).toBeGreaterThan(0.012);
    }
  });
});
