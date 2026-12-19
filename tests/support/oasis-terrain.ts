import { readFileSync } from "node:fs";
import path from "node:path";
import {
  type TerrainData,
  useTerrain,
} from "../../apps/client/src/game/oasis-terrain.ts";
import { repoRoot } from "./repo.ts";

useTerrain(
  JSON.parse(
    readFileSync(
      path.join(repoRoot, "content/tracks/pearl-oasis/terrain.json"),
      "utf8",
    ),
  ) as TerrainData,
);
