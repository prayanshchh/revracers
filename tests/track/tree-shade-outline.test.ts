import path from "node:path";
import sharp from "sharp";
import { describe, expect, test, vi } from "vitest";
import {
  shadeParts,
  shadeStrip,
} from "../../apps/client/src/game/scenery-tree-shade.ts";
import {
  crownShare,
  emptyAbove,
} from "../../apps/client/src/game/scenery-trees.ts";
import table from "../../content/scenery/trees/trees.json" with { type: "json" };
import { lfsMissing } from "../support/lfs.ts";
import { repoRoot } from "../support/repo.ts";

vi.mock("../../apps/client/src/game/asset-store.ts", () => ({}));

const solid = 0.45;
const kinds = ["palm", "shrub", "mesquite"] as const;
const rings = [0, 1] as const;

const pictureOf = (kind: string) => `content/scenery/trees/${kind}.webp`;

async function alphaOf(kind: string) {
  const { data, info } = await sharp(path.join(repoRoot, pictureOf(kind)))
    .extractChannel("alpha")
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { data, wide: info.width, high: info.height };
}

function outline(part: (typeof shadeParts)[number], ring: 0 | 1) {
  const { position, uv } = shadeStrip(part.rows).attributes;
  if (!position || !uv) throw new Error("strip without rows");
  const rows = part.rows.map((_, i) => ({
    row: ring ? position.getZ(i * 2) : position.getY(i * 2),
    width: ring ? uv.getY(i * 2) : uv.getX(i * 2),
  }));
  return (at: number) => {
    const next = rows.findIndex(({ row }) => row >= at);
    const [from, to] = [rows[next - 1] ?? rows[0], rows[next]];
    if (!from || !to) return 0;
    const share = (at - from.row) / (to.row - from.row || 1);
    return from.width + (to.width - from.width) * share;
  };
}

describe.skipIf(lfsMissing(...kinds.map(pictureOf))).each(kinds)(
  "the ground shadow of a far %s",
  (kind) => {
    test.each(rings)(
      "holds the whole picture of the tree (sun ring %i)",
      async (ring) => {
        const { data, wide, high } = await alphaOf(kind);
        const [cellWide, cellHigh] = [wide / table.columns, high / table.rows];
        const top = emptyAbove[kind]?.[ring] ?? 1;
        const share = crownShare(table.species[kind]);
        const outside = shadeParts.map((part) => {
          const widthAt = outline(part, ring);
          let [seen, cut] = [0, 0];
          for (let frame = 0; frame < table.azimuths; frame++) {
            const x0 = (frame % table.columns) * cellWide;
            const y0 =
              (ring * 2 + Math.floor(frame / table.columns)) * cellHigh;
            for (let y = 0; y < cellHigh; y++)
              for (let x = 0; x < cellWide; x++) {
                if ((data[(y0 + y) * wide + x0 + x] ?? 0) < solid * 255)
                  continue;
                const at = 1 - (y + 0.5) / cellHigh;
                const aside = Math.abs((x + 0.5) / cellWide - 0.5);
                const half = (share / 2) * (kind === "palm" ? widthAt(at) : 1);
                seen++;
                if (at > top || aside > half) cut++;
              }
          }
          return cut / seen;
        });
        expect(Math.max(...outside)).toBeLessThan(0.002);
      },
    );
  },
);
