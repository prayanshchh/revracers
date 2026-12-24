import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import {
  pitWallPlatform,
  pitWallStand,
} from "../../apps/client/src/game/hill-pit-stand.ts";
import {
  PitLayout,
  type PitTrack,
  teamBoxes,
} from "../../apps/client/src/game/pit-layout.ts";
import {
  type Station,
  stations,
  wrap,
} from "../../apps/client/src/game/training-layout.ts";
import { teams } from "../../apps/client/src/game/weekend.ts";
import { readModel, sceneNodes } from "../support/gltf.ts";
import { hillCountry } from "../support/hill-country.ts";

const track = JSON.parse(
  readFileSync(path.join(hillCountry, "track.json"), "utf8"),
) as PitTrack & { pitLane: { pitWallDeck: number } };
const pit = track.pitLane;
const layout = new PitLayout(stations(track, null), track);
const solid = pit.pitWall + pit.pitWallDeck;
const flat = 0.06;
const carTop = 1.2;
const workLine = 19;
const built = /^(paddock|pit|wall|fence)/;
const people = /people|headsets/;

const rows: { at: Station; camber: number }[] = [];
const reach = wrap(pit.wallEnd - pit.wallStart, track.length);
for (let run = 0; run <= reach; run += 1) {
  const at = layout.at(pit.wallStart + run);
  const [, level = 0] = layout.point(at, 10, 0);
  rows.push({ at, camber: (level - at.y) / 10 });
}

function placed([x = 0, y = 0, z = 0]: number[]) {
  let best = Infinity;
  let found = { s: 0, lateral: 0, height: 0 };
  for (const { at, camber } of rows) {
    const dx = x - at.x;
    const dz = z - at.z;
    const along = Math.abs(dz * at.lx - dx * at.lz);
    if (along > best) continue;
    const lateral = dx * at.lx + dz * at.lz;
    if (Math.abs(lateral) > 40) continue;
    best = along;
    found = { s: at.s, lateral, height: y - at.y - camber * lateral };
  }
  return best < 1 ? found : null;
}

function points(values: ArrayLike<number>): number[][] {
  return Array.from({ length: values.length / 3 }, (_, k) => [
    values[3 * k] ?? 0,
    values[3 * k + 1] ?? 0,
    values[3 * k + 2] ?? 0,
  ]);
}

describe("Austin pit wall", () => {
  test("every team stand, its roof and the handrails stay on the solid strip", () => {
    for (const unit of teamBoxes(track)) pitWallStand(layout, unit);
    pitWallPlatform(layout);
    const spots = [layout.steel, layout.signs]
      .flatMap((mesh) => points(mesh.position))
      .map(placed)
      .filter((spot) => spot !== null);
    const raised = spots.filter((spot) => spot.height > flat);
    expect(raised.length).toBeGreaterThan(teams.length * 1000);
    for (const spot of raised) {
      expect(spot.lateral).toBeGreaterThan(pit.pitWall);
      expect(spot.lateral).toBeLessThan(solid);
    }
  });

  const lfsPointer = readFileSync(path.join(hillCountry, "road.glb"))
    .subarray(0, 7)
    .equals(Buffer.from("version"));
  test.skipIf(lfsPointer)(
    "nothing a car could drive through stands in the pit lane",
    async () => {
      const document = await readModel(path.join(hillCountry, "road.glb"));
      const inLane = sceneNodes(document).flatMap((node) => {
        const name = node.getName();
        if (!built.test(name) || people.test(name)) return [];
        return (node.getMesh()?.listPrimitives() ?? []).flatMap((primitive) =>
          points(primitive.getAttribute("POSITION")?.getArray() ?? [])
            .map(placed)
            .filter((spot) => spot !== null)
            .filter(
              ({ s, lateral, height }) =>
                height > flat &&
                height < carTop &&
                lateral >
                  (s > pit.garageStart || s < pit.garageEnd
                    ? solid
                    : pit.pitWall + 0.45) +
                    0.03 &&
                lateral < Math.min(workLine, layout.at(s).wallLeft - 0.6),
            )
            .map((spot) => ({ name, ...spot })),
        );
      });
      expect(inLane).toEqual([]);
    },
    60_000,
  );
});
