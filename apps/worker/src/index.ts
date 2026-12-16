import { DurableObject } from "cloudflare:workers";
import { createApi } from "../../api/src/app.ts";
import { crossSite } from "../../api/src/cross-site.ts";
import {
  listeningRoom,
  offersMessage,
  padApp,
  ping,
  pong,
} from "../../api/src/pad.ts";
import { PadRooms } from "../../api/src/pad-rooms.ts";
import { migrate, serverDb } from "../../api/src/server-db.ts";
import { type FileEnv, serveFile } from "./files.ts";
import { lobbyDirectory, lobbyDoor, RaceLobby } from "./lobby.ts";
import { RaceRoom } from "./race.ts";
import { raceDoor } from "./race-door.ts";

export { RaceLobby, RaceRoom };

interface Env extends FileEnv {
  PAD_ROOMS: DurableObjectNamespace<PadRoom>;
  LOBBIES: DurableObjectNamespace<RaceLobby>;
  RACE_ROOMS: DurableObjectNamespace<RaceRoom>;
  HYPERDRIVE: Hyperdrive;
}

const padPath = /^\/api\/pad\/([A-Za-z0-9_-]{22})\//;
const oldGamePoll = /^\/api\/pad\/[A-Za-z0-9_-]{22}\/offers$/;
const padWait = 20_000;
const oldGameHold = 270_000;
const oldPhoneHold = 270_000;
const noGame = 404;
const raceLink = /^\/race\/[^/]*\/?$/;
const isolated = {
  "cross-origin-opener-policy": "same-origin",
  "cross-origin-embedder-policy": "require-corp",
};
let routes: ReturnType<typeof createApi> | null = null;
let migrated = false;

export class PadRoom extends DurableObject<Env> {
  private readonly rooms = new PadRooms({ firstSeq: Date.now() });
  private readonly app = padApp(this.rooms, padWait);

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(ping, pong));
    this.rooms.connect({
      anyOpen: () => this.games().length > 0,
      tell: (_room, offer) => {
        for (const game of this.games()) game.send(offersMessage([offer]));
      },
    });
  }

  override async fetch(request: Request): Promise<Response> {
    const room = listeningRoom(request.url);
    if (room && request.headers.get("upgrade") === "websocket")
      return this.listen(room);
    return this.app.fetch(request);
  }

  private listen(room: string): Response {
    const { 0: game, 1: socket } = new WebSocketPair();
    this.ctx.acceptWebSocket(socket);
    const waiting = this.rooms.offers(room);
    if (waiting.length > 0) socket.send(offersMessage(waiting));
    return new Response(null, { status: 101, webSocket: game });
  }

  private games(): WebSocket[] {
    return this.ctx
      .getWebSockets()
      .filter((socket) => socket.readyState === WebSocket.READY_STATE_OPEN);
  }
}

async function noOffersForOldGame(): Promise<Response> {
  await scheduler.wait(oldGameHold);
  return Response.json(
    { offers: [] },
    { headers: { "cache-control": "no-store" } },
  );
}

function oldPhone(request: Request): boolean {
  return (
    request.method === "POST" && !new URL(request.url).searchParams.has("v")
  );
}

async function slowForOldPhone(
  request: Request,
  answer: Response,
): Promise<Response> {
  if (answer.status !== noGame || !oldPhone(request)) return answer;
  const body = await answer.text();
  await scheduler.wait(oldPhoneHold);
  return new Response(body, answer);
}

function padRoom(request: Request, env: Env, room: string): Promise<Response> {
  if (
    request.method === "GET" &&
    oldGamePoll.test(new URL(request.url).pathname)
  )
    return crossSite(request, noOffersForOldGame);
  const stub = env.PAD_ROOMS.get(env.PAD_ROOMS.idFromName(room));
  if (request.headers.get("upgrade") === "websocket")
    return stub.fetch(request);
  return crossSite(request, async () =>
    slowForOldPhone(request, await stub.fetch(request)),
  );
}

async function api(
  request: Request,
  env: Env,
  ctx: ExecutionContext,
): Promise<Response> {
  const db = serverDb(env.HYPERDRIVE.connectionString);
  try {
    if (!migrated) {
      await migrate(db);
      migrated = true;
    }
    routes ??= createApi(undefined, { lobbies: lobbyDirectory(env.LOBBIES) });
    return await routes.fetch(request, { db });
  } finally {
    ctx.waitUntil(db.close());
  }
}

async function racePage(request: Request, env: Env): Promise<Response> {
  const page = await env.ASSETS.fetch(
    new Request(new URL("/", request.url), { method: request.method }),
  );
  const served = new Response(page.body, page);
  for (const [name, value] of Object.entries(isolated))
    served.headers.set(name, value);
  served.headers.set("cache-control", "no-cache");
  return served;
}

export default {
  async fetch(request, env, ctx) {
    const { pathname } = new URL(request.url);
    if (raceLink.test(pathname)) return racePage(request, env);
    const room = padPath.exec(pathname)?.[1];
    if (room) return padRoom(request, env, room);
    const lobby = lobbyDoor(request, env.LOBBIES);
    if (lobby) return lobby;
    const race = raceDoor(request, env.RACE_ROOMS);
    if (race) return race;
    if (pathname.startsWith("/api/"))
      return crossSite(request, () => api(request, env, ctx));
    return serveFile(request, env, ctx);
  },
} satisfies ExportedHandler<Env>;
