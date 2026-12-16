import type { RaceOpen } from "../../api/src/race-room.ts";
import { RaceRoom } from "../src/race.ts";
import { raceDirectory, raceDoor } from "../src/race-door.ts";

export { RaceRoom };

interface RaceEnv {
  RACE_ROOMS: DurableObjectNamespace<RaceRoom>;
}

export default {
  async fetch(request, env) {
    const door = raceDoor(request, env.RACE_ROOMS);
    if (door) return door;
    if (
      new URL(request.url).pathname !== "/races/open" ||
      request.method !== "POST"
    )
      return new Response("Not found.", { status: 404 });
    const setup = await request.json<RaceOpen>();
    return Response.json(await raceDirectory(env.RACE_ROOMS).open(setup));
  },
} satisfies ExportedHandler<RaceEnv>;
