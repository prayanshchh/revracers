import path from "node:path";
import { fileURLToPath } from "node:url";
import { getRequestListener } from "@hono/node-server";
import type { EventEmitter } from "node:events";
import type { Connect, Plugin } from "vite";
import { crossSite } from "../api/src/cross-site.ts";
import { createApi, type Db, openDatabase } from "../api/src/index.ts";
import { listenForDrivers, listenForRacers } from "../api/src/lobby-listen.ts";
import { lobbyLimits } from "../api/src/lobby.ts";
import { MemoryLobbies, type RaceRooms } from "../api/src/lobby-room.ts";
import { listenForPhones } from "../api/src/pad-listen.ts";
import { PadRooms } from "../api/src/pad-rooms.ts";
import { raceTimes } from "../api/src/race-room.ts";
import {
  MemoryRaceRooms,
  nodeRaceEngine,
  remoteRaceRooms,
} from "../api/src/race-rooms.ts";

const repoRoot = fileURLToPath(new URL("../..", import.meta.url));
const raceBuild = path.join(repoRoot, "apps/api/wasm");
const raceLink = /^\/race\/[^/?]*\/?(?:\?.*)?$/;
const shared = globalThis as typeof globalThis & {
  revracersDatabases?: Map<string, Promise<Db>>;
};

function database(): Promise<Db> {
  const connectionString = process.env["DATABASE_URL"];
  const directory =
    process.env["REVRACERS_DATA_DIR"] ?? path.join(repoRoot, ".data/postgres");
  const key = connectionString ?? directory;
  const open = (shared.revracersDatabases ??= new Map());
  let db = open.get(key);
  if (!db) {
    db = openDatabase(connectionString, directory);
    db.catch(() => open.delete(key));
    open.set(key, db);
  }
  return db;
}

interface Served {
  middlewares: Connect.Server;
  httpServer: EventEmitter | null;
}

const racePage: Connect.NextHandleFunction = (request, _response, next) => {
  if (request.url && raceLink.test(request.url)) request.url = "/";
  next();
};

async function apiMiddleware(
  padRooms: PadRooms,
  lobbies: MemoryLobbies,
): Promise<Connect.NextHandleFunction> {
  const db = await database();
  const app = createApi(db, { padRooms, lobbies });
  const listener = getRequestListener((request, env) =>
    crossSite(request, async () => app.fetch(request, env)),
  );
  return (request, response, next) => {
    if (request.url?.startsWith("/api/")) void listener(request, response);
    else next();
  };
}

function raceRooms(): { rooms: RaceRooms; local: MemoryRaceRooms | null } {
  const remote = process.env["REVRACERS_RACE_ROOMS"];
  if (remote) return { rooms: remoteRaceRooms(remote), local: null };
  const local = new MemoryRaceRooms(
    () => nodeRaceEngine(raceBuild),
    Date.now,
    raceTimes,
    (line) => {
      process.stderr.write(`${line}\n`);
    },
  );
  return { rooms: local, local };
}

async function serveApi(server: Served): Promise<void> {
  const rooms = new PadRooms();
  const races = raceRooms();
  const lobbies = new MemoryLobbies(Date.now, lobbyLimits, races.rooms);
  if (races.local)
    races.local.ended = (code) => {
      void lobbies.finish(code);
    };
  if (server.httpServer) {
    listenForPhones(server.httpServer, rooms);
    listenForDrivers(server.httpServer, lobbies);
    if (races.local) listenForRacers(server.httpServer, races.local);
  }
  server.middlewares.use(racePage);
  server.middlewares.use(await apiMiddleware(rooms, lobbies));
}

export function apiServer(): Plugin {
  return {
    name: "revracers-api",
    configureServer: serveApi,
    configurePreviewServer: serveApi,
  };
}
