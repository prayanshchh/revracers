import type { Context, Hono, MiddlewareHandler } from "hono";
import {
  type Applicant,
  type Entrant,
  newRoomCode,
  type Refusal,
  roomCode,
} from "./lobby.ts";
import type { Lobbies } from "./lobby-room.ts";
import type { Db } from "./server-db.ts";
import { checkRaceSettings } from "./lobby-settings.ts";
import type { Driver } from "./store.ts";
import { Invalid, readBody } from "./validate.ts";

export type PlayerEnv = {
  Bindings: { db: Db };
  Variables: { driver: Driver; keyHash: string };
};

export interface LobbyPlayers {
  known: MiddlewareHandler<PlayerEnv>;
  viewer: (c: Context<PlayerEnv>) => Promise<Driver | null>;
  rating: (c: Context<PlayerEnv>, driverId: string) => Promise<number>;
}

const codeTries = 8;
const refusals: Record<Refusal, string> = {
  full: "This race is full.",
  team: "That team is full. Please choose a different one.",
  number: "Your number is already taken in this race.",
};

function entrantOf(driver: Driver): Entrant | null {
  const { id, firstName, lastName, nationality, number, team } = driver;
  if (!driver.onboarded || !firstName || !lastName || !nationality || !team)
    return null;
  return number === null
    ? null
    : { id, firstName, lastName, nationality, number, team };
}

async function applicantOf(
  c: Context<PlayerEnv>,
  driver: Driver | null,
  players: LobbyPlayers,
): Promise<Applicant | null> {
  const entrant = driver ? entrantOf(driver) : null;
  return entrant
    ? { ...entrant, rating: await players.rating(c, entrant.id) }
    : null;
}

function codeOf(c: Context): string {
  const code = roomCode(c.req.param("code") ?? "");
  if (!code) throw new Invalid("That race link isn't valid.", "code");
  return code;
}

const expired = { error: "This race link has expired." };
const unfinished = { error: "Finish your driver profile first." };

export function lobbyRoutes(
  app: Hono<PlayerEnv>,
  lobbies: Lobbies,
  players: LobbyPlayers,
): void {
  const knownPlayer = players.known;
  for (const path of ["/api/rooms", "/api/rooms/*"])
    app.use(path, async (c, next) => {
      await next();
      c.header("Cache-Control", "no-store");
    });

  app.post("/api/rooms", knownPlayer, async (c) => {
    const host = await applicantOf(c, c.get("driver"), players);
    if (!host) return c.json(unfinished, 403);
    const settings = checkRaceSettings(await readBody(c));
    for (let tries = 0; tries < codeTries; tries++) {
      const code = newRoomCode();
      if (await lobbies.create(code, host, settings))
        return c.json({ code }, 201);
    }
    return c.json({ error: "Could not open a lobby. Try again." }, 503);
  });

  app.get("/api/rooms/:code", async (c) => {
    const code = codeOf(c);
    const viewer = await applicantOf(c, await players.viewer(c), players);
    const room = await lobbies.summary(code, viewer);
    return room ? c.json({ room }) : c.json(expired, 404);
  });

  app.post("/api/rooms/:code/tickets", knownPlayer, async (c) => {
    const code = codeOf(c);
    const entrant = await applicantOf(c, c.get("driver"), players);
    if (!entrant) return c.json(unfinished, 403);
    const answer = await lobbies.ticket(code, entrant);
    if (!answer) return c.json(expired, 404);
    if ("ticket" in answer) return c.json(answer, 201);
    return c.json({ error: refusals[answer.refused], ...answer }, 409);
  });
}
