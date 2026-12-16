import type { Entrant, RaceTicket } from "../../../api/src/lobby.ts";
import type { RaceSettings } from "../../../api/src/lobby-settings.ts";
import type { Driver } from "./api.ts";
import { tracks } from "./settings.ts";

export interface SharedRace {
  ticket: RaceTicket;
  settings: RaceSettings;
  drivers: Entrant[];
  me: Entrant;
  hosting: boolean;
}

export interface SharedStart {
  driver: Driver;
  race: SharedRace;
}

export interface RaceStart {
  status: (text: string) => void;
}

export function startMultiplayerRace(
  settings: RaceSettings,
  drivers: Entrant[],
  me: Entrant,
  { status }: RaceStart,
  grid: string[] = drivers.map((driver) => driver.id),
): void {
  document.body.dataset["multiplayerRace"] = "waiting";
  document.body.dataset["multiplayerGrid"] = grid.join(" ");
  const circuit =
    tracks.find((track) => track.id === settings.track)?.label ??
    settings.track;
  const slot = grid.indexOf(me.id) + 1;
  status(
    `Race server not built yet · ${circuit} · ${String(grid.length)} cars · you start P${String(slot)}`,
  );
}
