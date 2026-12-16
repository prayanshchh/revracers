import { compactTrace } from "../../trace-codec.ts";
import { type Context, Hono } from "hono";
import { createMiddleware } from "hono/factory";
import { etag } from "hono/etag";
import { keyHash } from "./auth.ts";
import type { Db } from "./server-db.ts";
import { type Lobbies, MemoryLobbies } from "./lobby-room.ts";
import { lobbyRoutes, type PlayerEnv as Env } from "./lobby-routes.ts";
import { padRoutes } from "./pad.ts";
import { PadRooms, RoomsFull } from "./pad-rooms.ts";
import {
  addLap,
  createSession,
  type Driver,
  driverForKey,
  finishSession,
  joinPlayer,
  leaderboard,
  rankingScore,
  listSessions,
  loadReference,
  profileSummary,
  saveReference,
  sessionDetail,
  updateProfile,
} from "./store.ts";
import {
  checkDate,
  checkId,
  checkInteger,
  checkKey,
  checkLap,
  checkProfile,
  checkReference,
  checkSession,
  checkSlug,
  invalidAnswer,
  objectBody,
  readBody,
} from "./validate.ts";

const bearer = /^Bearer ([A-Za-z0-9_-]{43})$/;
const defaultPageSize = 20;
const boardPageSize = 50;
const maxPageSize = 50;
const maxOffset = 1_000_000;

export interface ApiOptions {
  padRooms?: PadRooms;
  padWait?: number;
  lobbies?: Lobbies;
}

function bestLap(value: unknown) {
  if (value === undefined) return null;
  const data = objectBody(value);
  return {
    track: checkSlug(data["track"], "track"),
    car: checkSlug(data["car"], "car"),
    timing: checkReference(objectBody(data["timing"])),
  };
}

function pageSize(
  value: string | undefined,
  fallback = defaultPageSize,
): number {
  return value === undefined
    ? fallback
    : checkInteger(Number(value), "limit", 1, maxPageSize);
}

function offsetOf(value: string | undefined): number {
  return value === undefined
    ? 0
    : checkInteger(Number(value), "offset", 0, maxOffset);
}

function param(c: Context, name: string): string {
  return c.req.param(name) ?? "";
}

export function createApi(fixedDb?: Db, options: ApiOptions = {}): Hono<Env> {
  const app = new Hono<Env>();
  const database = (c: Context<Env>): Db => fixedDb ?? c.env.db;

  app.onError((error, c) => {
    if (error instanceof RoomsFull)
      return c.json({ error: "Too many games are pairing." }, 503);
    return invalidAnswer(error, c);
  });

  padRoutes(app, options.padRooms ?? new PadRooms(), options.padWait ?? 20_000);

  const playerOf = async (c: Context<Env>): Promise<Driver | null> => {
    const key = bearer.exec(c.req.header("authorization") ?? "")?.[1];
    return key ? driverForKey(database(c), keyHash(key)) : null;
  };

  const knownPlayer = createMiddleware<Env>(async (c, next) => {
    const driver = await playerOf(c);
    if (!driver) return c.json({ error: "Unknown player." }, 401);
    c.set("driver", driver);
    await next();
    return undefined;
  });

  lobbyRoutes(app, options.lobbies ?? new MemoryLobbies(), {
    known: knownPlayer,
    viewer: playerOf,
    rating: (c, driverId) => rankingScore(database(c), driverId),
  });

  app.post("/api/players", async (c) => {
    const key = checkKey((await readBody(c))["key"]);
    return c.json({ driver: await joinPlayer(database(c), keyHash(key)) });
  });

  app.use("/api/me", knownPlayer);
  app.use("/api/sessions/*", knownPlayer);
  app.use("/api/references/*", knownPlayer);
  app.use("/api/profile", knownPlayer);
  app.use("/api/profile/*", knownPlayer);

  app.get("/api/me", (c) => c.json({ driver: c.get("driver") }));

  app.put("/api/me", async (c) => {
    const profile = checkProfile(await readBody(c));
    const driver = await updateProfile(
      database(c),
      c.get("driver").id,
      profile,
    );
    return c.json({ driver });
  });

  app.put("/api/sessions/:id", async (c) => {
    const id = checkId(param(c, "id"));
    const session = checkSession(await readBody(c));
    const owned = await createSession(
      database(c),
      id,
      c.get("driver").id,
      session,
    );
    return owned ? c.json({ id }) : c.json({ error: "Not found." }, 404);
  });

  app.put("/api/sessions/:id/laps/:lap", async (c) => {
    const lap = checkInteger(Number(param(c, "lap")), "lap", 1, 1000);
    const saved = await addLap(
      database(c),
      checkId(param(c, "id")),
      c.get("driver").id,
      lap,
      checkLap(await readBody(c)),
    );
    return saved ? c.json({ ok: true }) : c.json({ error: "Not found." }, 404);
  });

  app.put("/api/sessions/:id/laps/:lap/record", async (c) => {
    const id = checkId(param(c, "id"));
    const driver = c.get("driver").id;
    const number = checkInteger(Number(param(c, "lap")), "lap", 1, 1000);
    const body = await readBody(c);
    const lap = checkLap(objectBody(body["lap"]));
    const best = bestLap(body["reference"]);
    const session = body["session"];
    if (session !== undefined) {
      const info = checkSession(objectBody(session));
      if (!(await createSession(database(c), id, driver, info)))
        return c.notFound();
    }
    if (!(await addLap(database(c), id, driver, number, lap)))
      return c.notFound();
    if (best)
      await saveReference(
        database(c),
        driver,
        best.track,
        best.car,
        best.timing,
      );
    return c.json({ ok: true });
  });

  app.post("/api/sessions/:id/finish", async (c) => {
    const done = await finishSession(
      database(c),
      checkId(param(c, "id")),
      c.get("driver").id,
    );
    return done ? c.json({ ok: true }) : c.json({ error: "Not found." }, 404);
  });

  app.get("/api/references/:track/:car", etag({ weak: true }), async (c) => {
    const reference = await loadReference(
      database(c),
      c.get("driver").id,
      checkSlug(param(c, "track"), "track"),
      checkSlug(param(c, "car"), "car"),
    );
    c.header("Cache-Control", "private, no-cache");
    c.header("Vary", "Authorization");
    if (reference && c.req.query("trace") === "delta") {
      const { trace, ...rest } = reference;
      const traceDeltas = compactTrace(trace);
      if (traceDeltas) return c.json({ reference: { ...rest, traceDeltas } });
    }
    return c.json({ reference });
  });

  app.put("/api/references/:track/:car", async (c) => {
    const stored = await saveReference(
      database(c),
      c.get("driver").id,
      checkSlug(param(c, "track"), "track"),
      checkSlug(param(c, "car"), "car"),
      checkReference(await readBody(c)),
    );
    return c.json({ stored });
  });

  app.get("/api/leaderboards/:track/:car", async (c) => {
    const track = checkSlug(param(c, "track"), "track");
    const car = checkSlug(param(c, "car"), "car");
    const offset = offsetOf(c.req.query("offset"));
    const limit = pageSize(c.req.query("limit"), boardPageSize);
    const viewer = await playerOf(c);
    return c.json(
      await leaderboard(
        database(c),
        track,
        car,
        viewer?.id ?? null,
        offset,
        limit,
      ),
    );
  });

  app.get("/api/profile", async (c) =>
    c.json(await profileSummary(database(c), c.get("driver").id)),
  );

  app.get("/api/profile/sessions", async (c) => {
    const before = c.req.query("before");
    return c.json(
      await listSessions(
        database(c),
        c.get("driver").id,
        before === undefined ? null : checkDate(before, "before"),
        pageSize(c.req.query("limit")),
      ),
    );
  });

  app.get("/api/profile/sessions/:id", async (c) => {
    const session = await sessionDetail(
      database(c),
      c.get("driver").id,
      checkId(param(c, "id")),
    );
    return session ? c.json({ session }) : c.json({ error: "Not found." }, 404);
  });

  return app;
}
