import type { Entrant } from "../../api/src/lobby.ts";
import type { RaceSettings } from "../../api/src/lobby-settings.ts";
import { lobbyDirectory, lobbyDoor, RaceLobby } from "../src/lobby.ts";

export { RaceLobby };

interface LobbyEnv {
  LOBBIES: DurableObjectNamespace<RaceLobby>;
}

interface Asked {
  entrant: Entrant;
  settings: RaceSettings;
}

const roomPath = /^\/rooms\/([A-Z0-9]{6})\/(create|ticket)$/;

export default {
  async fetch(request, env) {
    const door = lobbyDoor(request, env.LOBBIES);
    if (door) return door;
    const [, code = "", action] =
      roomPath.exec(new URL(request.url).pathname) ?? [];
    if (!action || request.method !== "POST")
      return new Response("Not found.", { status: 404 });
    const { entrant, settings } = await request.json<Asked>();
    const lobbies = lobbyDirectory(env.LOBBIES);
    return action === "create"
      ? Response.json({
          created: await lobbies.create(code, entrant, settings),
        })
      : Response.json(await lobbies.ticket(code, entrant));
  },
} satisfies ExportedHandler<LobbyEnv>;
