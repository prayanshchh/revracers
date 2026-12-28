import { circuitOf } from "../../apps/client/src/game/circuits.ts";
import type { RacingLineData } from "../../apps/client/src/game/racing-line.ts";
import { readRepoFile } from "./repo.ts";

export function playerLine(track: string): RacingLineData {
  return JSON.parse(
    readRepoFile(circuitOf(track).racingLine.replace(/^\//, "")),
  ) as RacingLineData;
}
