import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import {
  createApi,
  type Db,
  embeddedDb,
  migrate,
} from "../../apps/api/src/index.ts";
import { listenForDrivers } from "../../apps/api/src/lobby-listen.ts";
import { MemoryLobbies } from "../../apps/api/src/lobby-room.ts";
import { type SocketServer, socketServer } from "../support/socket-server.ts";

const settings = {
  track: "dune-bay",
  compound: "soft",
  tyreWear: "real",
  startType: "standing",
  timeOfDay: "night",
  clouds: "no cloud",
  rain: "none",
  season: "now",
  laps: 5,
  weatherSeed: 42,
  buildUp: false,
};

interface Message {
  type: string;
  reason?: string;
  you?: string;
  from?: string;
  signal?: { kind: string; sdp: string | null };
  room?: { members: { id: string; ready: boolean }[]; hostId: string };
  drivers?: { id: string }[];
}

interface Line {
  heard: Message[];
  until(check: (message: Message) => boolean): Promise<Message>;
  send(value: unknown): void;
  closed: Promise<number>;
}

let numbers = 0;

describe("lobby links over the API", () => {
  let db: Db;
  let app: ReturnType<typeof createApi>;
  let server: SocketServer;
  let socketBase = "";

  beforeAll(async () => {
    db = embeddedDb();
    await migrate(db);
    const lobbies = new MemoryLobbies();
    app = createApi(db, { lobbies });
    server = await socketServer((http) => {
      listenForDrivers(http, lobbies);
    });
    socketBase = server.base;
  });

  afterAll(async () => {
    server.close();
    await db.close();
  });

  const call = (
    method: string,
    url: string,
    key?: string,
    body?: unknown,
  ): Promise<Response> =>
    Promise.resolve(
      app.request(url, {
        method,
        headers: {
          ...(key ? { authorization: `Bearer ${key}` } : {}),
          ...(body === undefined ? {} : { "content-type": "application/json" }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    );

  const player = async (profile: Record<string, unknown> | null = {}) => {
    const key = randomBytes(32).toString("base64url");
    await call("POST", "/api/players", undefined, { key });
    numbers += 1;
    if (profile === null) return key;
    const saved = await call("PUT", "/api/me", key, {
      firstName: "Lena",
      lastName: "Sato",
      nationality: "JP",
      number: numbers,
      team: `team-${String(numbers)}`,
      ...profile,
    });
    expect(saved.status).toBe(200);
    return key;
  };

  const open = async (key: string): Promise<string> => {
    const response = await call("POST", "/api/rooms", key, settings);
    expect(response.status).toBe(201);
    return ((await response.json()) as { code: string }).code;
  };

  const ticket = async (code: string, key: string) => {
    const response = await call("POST", `/api/rooms/${code}/tickets`, key);
    return {
      status: response.status,
      body: (await response.json()) as Record<string, unknown>,
    };
  };

  const connect = async (code: string, token: unknown): Promise<Line> => {
    const socket = new WebSocket(
      `${socketBase}/api/rooms/${code}/socket?ticket=${String(token)}`,
    );
    const heard: Message[] = [];
    let wake = (): void => undefined;
    socket.addEventListener("message", (event) => {
      heard.push(JSON.parse(String(event.data)) as Message);
      wake();
    });
    const closed = new Promise<number>((resolve) => {
      socket.addEventListener("close", (event) => {
        resolve(event.code);
      });
    });
    await new Promise((resolve, reject) => {
      socket.addEventListener("open", resolve);
      socket.addEventListener("error", reject);
    });
    const until = async (check: (message: Message) => boolean) => {
      for (;;) {
        const found = heard.find(check);
        if (found) return found;
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, 2000);
          wake = () => {
            clearTimeout(timer);
            resolve();
          };
        });
        if (!heard.some(check) && socket.readyState !== WebSocket.OPEN)
          throw new Error(`socket closed; heard ${JSON.stringify(heard)}`);
      }
    };
    return {
      heard,
      until,
      send: (value) => {
        socket.send(JSON.stringify(value));
      },
      closed,
    };
  };

  const join = async (code: string, key: string) =>
    connect(code, (await ticket(code, key)).body["ticket"]);

  test("only a known driver with a finished profile can open a room, and the code is a valid link code", async () => {
    expect((await call("POST", "/api/rooms", undefined, settings)).status).toBe(
      401,
    );
    const unfinished = await player(null);
    expect(
      (await call("POST", "/api/rooms", unfinished, settings)).status,
    ).toBe(403);
    const host = await player();
    const bad = await call("POST", "/api/rooms", host, {
      ...settings,
      track: "somewhere-else",
    });
    expect(bad.status).toBe(400);
    expect(await bad.json()).toMatchObject({ field: "track" });
    expect(
      (
        await call("POST", "/api/rooms", await player(), {
          ...settings,
          track: "pearl-oasis",
        })
      ).status,
    ).toBe(201);
    expect(
      (
        await call("POST", "/api/rooms", await player(), {
          ...settings,
          track: "monza",
        })
      ).status,
    ).toBe(201);
    expect(await open(host)).toMatch(/^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6}$/);
  });

  test("a link's summary is public, case-insensitive, 400 for a malformed code and 404 for an unknown one", async () => {
    const code = await open(await player({ firstName: "Mira" }));
    const lower = await call("GET", `/api/rooms/${code.toLowerCase()}`);
    expect(lower.status).toBe(200);
    expect(lower.headers.get("cache-control")).toBe("no-store");
    expect(await lower.json()).toMatchObject({
      room: {
        code,
        phase: "lobby",
        host: { firstName: "Mira", lastName: "Sato" },
        drivers: 1,
        capacity: 22,
        settings,
      },
    });
    const malformed = await call("GET", "/api/rooms/ABC10O");
    expect(malformed.status).toBe(400);
    expect(await malformed.json()).toMatchObject({ field: "code" });
    const unknown = code === "ZZZZZZ" ? "YYYYYY" : "ZZZZZZ";
    expect((await call("GET", `/api/rooms/${unknown}`)).status).toBe(404);
    expect((await ticket(unknown, await player())).status).toBe(404);
  });

  test("a ticket opens the lobby socket once, and the host sees a new driver arrive", async () => {
    const hostKey = await player();
    const code = await open(hostKey);
    const host = await join(code, hostKey);
    const hostView = await host.until((message) => message.type === "lobby");
    const hostId = hostView.you ?? "";
    expect(hostView.room?.hostId).toBe(hostId);

    const guestKey = await player();
    const issued = await ticket(code, guestKey);
    expect(issued.status).toBe(201);
    expect(issued.body["ticket"]).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const guest = await connect(code, issued.body["ticket"]);
    const welcome = await guest.until((message) => message.type === "lobby");
    expect(welcome.room?.members.map((member) => member.id)).toEqual([
      hostId,
      welcome.you,
    ]);
    await host.until((message) => message.room?.members.length === 2);

    const copy = await connect(code, issued.body["ticket"]);
    expect(await copy.until((message) => message.type === "refused")).toEqual({
      type: "refused",
      reason: "ticket",
      teams: [],
      claimable: [],
      numbers: [],
    });
    expect(await copy.closed).toBe(4003);
  });

  test("a full team or a used number is refused with what is taken, so the driver can pick again", async () => {
    const hostKey = await player({ team: "corvus", number: 77 });
    const code = await open(hostKey);
    await join(code, await player({ team: "corvus" }));
    const third = await player({ team: "corvus" });
    const refused = await ticket(code, third);
    expect(refused.status).toBe(409);
    expect(refused.body).toMatchObject({ refused: "team", teams: ["corvus"] });
    const twin = await ticket(code, await player({ number: 77 }));
    expect(twin.status).toBe(409);
    expect(twin.body).toMatchObject({ refused: "number" });
    expect(twin.body["numbers"]).toContain(77);
    const summary = (await (
      await call("GET", `/api/rooms/${code}`)
    ).json()) as {
      room: { teams: string[]; numbers: number[] };
    };
    expect(summary.room.teams).toEqual(["corvus"]);
    expect(summary.room.numbers).toContain(77);
  });

  test("ready and start reach every driver with the race settings and the grid in join order", async () => {
    const hostKey = await player();
    const code = await open(hostKey);
    const host = await join(code, hostKey);
    const guest = await join(code, await player());
    const hostId =
      (await host.until((message) => message.type === "lobby")).you ?? "";
    const guestId =
      (await guest.until((message) => message.type === "lobby")).you ?? "";
    guest.send({ type: "ready", ready: true });
    host.send({ type: "ready", ready: true });
    await host.until(
      (message) =>
        message.room?.members.every((member) => member.ready) === true,
    );
    guest.send({ type: "start" });
    host.send({ type: "start" });
    for (const line of [host, guest]) {
      const start = await line.until((message) => message.type === "start");
      expect(start).toMatchObject({ settings });
      expect(start.drivers?.map((entrant) => entrant.id)).toEqual([
        hostId,
        guestId,
      ]);
    }
    expect(
      (
        (await (await call("GET", `/api/rooms/${code}`)).json()) as {
          room: { phase: string };
        }
      ).room.phase,
    ).toBe("starting");
  });

  test("voice signals reach only the drivers they are for, name the real sender, and malformed or oversized ones go nowhere", async () => {
    const hostKey = await player();
    const code = await open(hostKey);
    const host = await join(code, hostKey);
    const mira = await join(code, await player());
    const kai = await join(code, await player());
    const idOf = async (line: Line) =>
      (await line.until((message) => message.type === "lobby")).you ?? "";
    const hostId = await idOf(host);
    const miraId = await idOf(mira);
    const kaiId = await idOf(kai);
    await host.until((message) => message.room?.members.length === 3);
    const voice = (message: Message) => message.type === "voice";
    const hello = { kind: "hello", epoch: "host-page-1" };
    host.send({ type: "voice", to: null, signal: hello });
    for (const line of [mira, kai])
      expect(await line.until(voice)).toMatchObject({
        from: hostId,
        signal: { kind: "hello", epoch: "host-page-1" },
      });
    const offer = {
      kind: "offer",
      epoch: "mira-page-1",
      target: "kai-page-1",
      sdp: "v=0 offer",
    };
    mira.send({ type: "voice", to: kaiId, from: hostId, signal: offer });
    mira.send({ type: "voice", to: kaiId, signal: { ...offer, sdp: "" } });
    mira.send({
      type: "voice",
      to: kaiId,
      signal: { ...offer, sdp: "x".repeat(12_001) },
    });
    mira.send({ type: "voice", to: kaiId, signal: hello });
    mira.send({ type: "voice", to: null, signal: offer });
    mira.send({
      type: "voice",
      to: kaiId,
      signal: { ...offer, sdp: "v=0 last" },
    });
    await kai.until((message) => message.signal?.sdp === "v=0 last");
    expect(kai.heard.filter(voice).map((message) => message.signal)).toEqual([
      { ...hello, target: null, sdp: null },
      offer,
      { ...offer, sdp: "v=0 last" },
    ]);
    expect(
      kai.heard
        .filter(voice)
        .slice(1)
        .every((message) => message.from === miraId),
    ).toBe(true);
    expect(host.heard.filter(voice)).toEqual([]);
    expect(mira.heard.filter(voice)).toHaveLength(1);
  });
});
