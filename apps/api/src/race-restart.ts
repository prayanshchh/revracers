import type { RacePhase } from "./race-room.ts";

export type RestartKind = "qualifying" | "race";

const restartPhases: Record<RestartKind, readonly RacePhase[]> = {
  qualifying: ["countdown", "session", "results"],
  race: ["racing"],
};

export function canRestart(phase: RacePhase, what: RestartKind): boolean {
  return restartPhases[what].includes(phase);
}
