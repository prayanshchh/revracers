import type { RaceRooms } from "../../api/src/lobby-room.ts";
import { raceSocket, raceSocketPath } from "../../api/src/race-room.ts";
import type { RaceRoom } from "./race.ts";
import { socketOnly } from "./room-port.ts";

function raceOf(races: DurableObjectNamespace<RaceRoom>, id: string) {
  return races.get(races.idFromName(id));
}

export function raceDirectory(
  races: DurableObjectNamespace<RaceRoom>,
): RaceRooms {
  return {
    open: async (setup) => {
      await raceOf(races, setup.id).open(setup);
      return { socket: null };
    },
  };
}

export function raceDoor(
  request: Request,
  races: DurableObjectNamespace<RaceRoom>,
): Promise<Response> | null {
  if (!raceSocketPath(request.url)) return null;
  const asked = raceSocket(request.url);
  if (!asked || request.headers.get("upgrade") !== "websocket")
    return Promise.resolve(socketOnly());
  return raceOf(races, asked.id).fetch(request);
}
