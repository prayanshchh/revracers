import path from "node:path";
import { fileURLToPath } from "node:url";
import { getRequestListener } from "@hono/node-server";
import type { EventEmitter } from "node:events";
import type { Connect, Plugin } from "vite";
import { crossSite } from "../api/src/cross-site.ts";
import { createApi, type Db, openDatabase } from "../api/src/index.ts";
import { listenForPhones } from "../api/src/pad-listen.ts";
import { PadRooms } from "../api/src/pad-rooms.ts";

const repoRoot = fileURLToPath(new URL("../..", import.meta.url));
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

async function apiMiddleware(
  padRooms: PadRooms,
): Promise<Connect.NextHandleFunction> {
  const db = await database();
  const app = createApi(db, { padRooms });
  const listener = getRequestListener((request, env) =>
    crossSite(request, async () => app.fetch(request, env)),
  );
  return (request, response, next) => {
    if (request.url?.startsWith("/api/")) void listener(request, response);
    else next();
  };
}

async function serveApi(server: Served): Promise<void> {
  const rooms = new PadRooms();
  if (server.httpServer) listenForPhones(server.httpServer, rooms);
  server.middlewares.use(await apiMiddleware(rooms));
}

export function apiServer(): Plugin {
  return {
    name: "revracers-api",
    configureServer: serveApi,
    configurePreviewServer: serveApi,
  };
}
