import { readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import { hidesUnderfloor } from "../../apps/client/src/game/underfloor-shape.ts";
import { readModel } from "../support/gltf.ts";
import { lfsMissing } from "../support/lfs.ts";
import { repoRoot } from "../support/repo.ts";

const cars = path.join(repoRoot, "content/cars");
const teams = readdirSync(cars, { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && entry.name !== "shared")
  .map((entry) => entry.name);
const plankBottom = 0.03;

function body(document: Awaited<ReturnType<typeof readModel>>) {
  const part = document
    .getRoot()
    .listNodes()
    .find((node) => node.getName() === "chassis")
    ?.getMesh()
    ?.listPrimitives()
    .find((primitive) => primitive.getMaterial()?.getName() === "body");
  const at = part?.getAttribute("POSITION")?.getArray();
  const index = part?.getIndices()?.getArray();
  if (!at || !index) throw new Error("the car has no body");
  return { at, index };
}

describe("the detailed underside of the menu car", () => {
  const floor = path.join(cars, "shared", "underfloor.glb");

  test
    .skipIf(lfsMissing(...teams.map((team) => `content/cars/${team}/car.glb`)))
    .each(teams)("replaces the plain floor of the %s car", async (team) => {
    const file = path.join(cars, team, "car.glb");
    const { at, index } = body(await readModel(file));
    let removed = 0;
    const left: number[][] = [];
    for (let i = 0; i < index.length; i += 3) {
      const corners = [0, 1, 2].map((k) => {
        const v = (index[i + k] ?? 0) * 3;
        return [at[v + 2] ?? 0, at[v] ?? 0, at[v + 1] ?? 0] as const;
      });
      if (corners.every(([x, y, z]) => hidesUnderfloor(x, y, z))) {
        removed += 1;
        continue;
      }
      const low = corners.every(
        ([x, y, z]) => z < 0.05 && x < 0.6 && x > -2.1 && Math.abs(y) < 0.74,
      );
      if (low) left.push(corners.flat());
    }
    expect(removed).toBeGreaterThan(1000);
    expect(left).toEqual([]);
  });

  test.skipIf(lfsMissing("content/cars/shared/underfloor.glb"))(
    "never hangs below the plank",
    async () => {
      const document = await readModel(floor);
      for (const part of document.getRoot().listMeshes()[0]?.listPrimitives() ??
        [])
        expect(
          part.getAttribute("POSITION")?.getMin([])[1],
        ).toBeGreaterThanOrEqual(plankBottom - 1e-4);
    },
  );
});
