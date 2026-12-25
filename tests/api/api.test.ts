import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import {
  createApi,
  type Db,
  embeddedDb,
  migrate,
  serverDb,
} from "../../apps/api/src/index.ts";
import { MemoryLobbies, type Peer } from "../../apps/api/src/lobby-room.ts";
import { migrations } from "../../apps/api/src/schema.ts";
import { rankingScore } from "../../apps/api/src/store.ts";
import { roadVersion } from "../../apps/road-version.ts";

const realPostgres = process.env["TEST_DATABASE_URL"];

interface Client {
  call: (
    method: string,
    url: string,
    body?: unknown,
    headers?: Record<string, string>,
  ) => Promise<Response>;
  json: <T>(method: string, url: string, body?: unknown) => Promise<T>;
}

const backends: [string, () => Db][] = [
  ["embedded Postgres", () => embeddedDb()],
  ...(realPostgres
    ? ([["server Postgres", () => serverDb(realPostgres)]] as [
        string,
        () => Db,
      ][])
    : []),
];

function countTrips(db: Db) {
  let open = 0;
  const seen = { trips: 0 };
  const watch = async <T>(work: () => Promise<T>): Promise<T> => {
    if (open === 0) seen.trips++;
    open++;
    try {
      return await work();
    } finally {
      open--;
    }
  };
  const counted: Db = {
    query: <Row>(text: string, params?: unknown[]) =>
      watch(() => db.query<Row>(text, params)),
    exec: (text) => watch(() => db.exec(text)),
    close: () => db.close(),
  };
  return { db: counted, seen };
}

const newKey = () => randomBytes(32).toString("base64url");
const uuid = () => crypto.randomUUID();

test("one Worker router keeps concurrent requests on their own database connections", async () => {
  const routes = createApi();
  const first = embeddedDb();
  const second = embeddedDb();
  const key = newKey();
  const join = async (db: Db) => {
    const response = await routes.request(
      "/api/players",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ key }),
      },
      { db },
    );
    const { driver } = (await response.json()) as { driver: { id: string } };
    return driver.id;
  };
  try {
    await Promise.all([migrate(first), migrate(second)]);
    const [a, b] = await Promise.all([join(first), join(second)]);
    expect(a).not.toBe(b);
    expect(await Promise.all([join(second), join(first)])).toEqual([b, a]);
  } finally {
    await Promise.all([first.close(), second.close()]);
  }
});

describe.each(backends)("api on %s", (_name, open) => {
  let db: Db;
  let app: ReturnType<typeof createApi>;

  beforeAll(async () => {
    db = open();
    await migrate(db);
    app = createApi(db);
  });

  afterAll(() => db.close());

  const client = (key: string | null = null): Client => {
    const call: Client["call"] = async (method, url, body, headers = {}) =>
      app.request(url, {
        method,
        headers: {
          ...(body === undefined ? {} : { "content-type": "application/json" }),
          ...(key ? { authorization: `Bearer ${key}` } : {}),
          ...headers,
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    return {
      call,
      json: async <T>(method: string, url: string, body?: unknown) => {
        const response = await call(method, url, body);
        expect(response.ok, `${method} ${url} ${String(response.status)}`).toBe(
          true,
        );
        return (await response.json()) as T;
      },
    };
  };

  const join = async (key: string) => {
    const response = await client().call("POST", "/api/players", { key });
    expect(response.status).toBe(200);
    return ((await response.json()) as { driver: { id: string } }).driver;
  };

  const signedUp = async (key = newKey()) => {
    await join(key);
    return client(key);
  };

  const session = (overrides: { track?: string; team?: string } = {}) => ({
    track: "hill-country",
    road: roadVersion(overrides.track ?? "hill-country"),
    car: "revracer-26",
    team: "velza",
    kind: "race",
    plannedLaps: 5,
    conditions: { rain: "none" },
    startedAt: "2026-11-01T10:00:00.000Z",
    ...overrides,
  });

  const lap = (timeMs: number, sectorsMs: (number | null)[]) => ({
    timeMs,
    sectorsMs,
    compound: "medium",
  });

  const startSession = async (driver: Client, overrides: object = {}) => {
    const id = uuid();
    await driver.json("PUT", `/api/sessions/${id}`, session(overrides));
    return id;
  };

  const profile = {
    firstName: "Asha",
    lastName: "Rao",
    nationality: "IN",
    number: 44,
    team: "meridian",
  };

  describe("players", () => {
    test("a new key makes a driver who is not onboarded yet", async () => {
      const driver = await signedUp();
      const { driver: me } = await driver.json<{
        driver: { onboarded: boolean };
      }>("GET", "/api/me");
      expect(me.onboarded).toBe(false);
    });

    test("the same key always comes back as the same driver", async () => {
      const key = newKey();
      const first = await join(key);
      const again = await join(key);
      expect(again.id).toBe(first.id);
      const { driver: me } = await client(key).json<{
        driver: { id: string };
      }>("GET", "/api/me");
      expect(me.id).toBe(first.id);
    });

    test("every key is its own driver", async () => {
      const one = await join(newKey());
      const two = await join(newKey());
      expect(two.id).not.toBe(one.id);
    });

    test("saving the profile onboards the driver and persists it", async () => {
      const driver = await signedUp();
      await driver.json("PUT", "/api/me", profile);
      const { driver: me } = await driver.json<{
        driver: Record<string, unknown>;
      }>("GET", "/api/me");
      expect(me).toMatchObject({ ...profile, onboarded: true });
    });

    test("renaming keeps the same driver and their laps", async () => {
      const key = newKey();
      const { id } = await join(key);
      const driver = client(key);
      await driver.json("PUT", "/api/me", profile);
      const race = await startSession(driver);
      await driver.json(
        "PUT",
        `/api/sessions/${race}/laps/1`,
        lap(95_000, [30_000, 35_000, 30_000]),
      );
      const { driver: renamed } = await driver.json<{
        driver: { id: string; firstName: string };
      }>("PUT", "/api/me", { ...profile, firstName: "Mira" });
      expect(renamed).toMatchObject({ id, firstName: "Mira" });
      const summary = await driver.json<{ totals: { laps: number } }>(
        "GET",
        "/api/profile",
      );
      expect(summary.totals.laps).toBe(1);
    });

    test("two players can have the same name", async () => {
      for (const driver of [await signedUp(), await signedUp()]) {
        const response = await driver.call("PUT", "/api/me", profile);
        expect(response.status).toBe(200);
      }
    });

    test("the database never holds the key itself", async () => {
      const key = newKey();
      await join(key);
      const rows = await db.query<Record<string, unknown>>(
        "SELECT * FROM drivers",
      );
      expect(JSON.stringify(rows)).not.toContain(key);
    });

    test.each([
      ["a missing key", {}],
      ["a short key", { key: "abc" }],
      ["a key with bad characters", { key: `${newKey().slice(1)}!` }],
      ["a key that is not text", { key: 12 }],
    ])("rejects %s", async (_label, body) => {
      const response = await client().call("POST", "/api/players", body);
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ field: "key" });
    });

    test("a form post cannot make a player, which blocks cross-site forms", async () => {
      const response = await app.request("/api/players", {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ key: newKey() }).toString(),
      });
      expect(response.status).toBe(400);
    });

    test("requests without a known key are refused everywhere", async () => {
      const unknown = client(newKey());
      const anonymous = client();
      const malformed = (url: string) =>
        anonymous.call("GET", url, undefined, { authorization: "Bearer x" });
      for (const url of [
        "/api/me",
        "/api/profile",
        "/api/profile/sessions",
        "/api/references/hill-country/x",
      ]) {
        expect((await anonymous.call("GET", url)).status, url).toBe(401);
        expect((await unknown.call("GET", url)).status, url).toBe(401);
        expect((await malformed(url)).status, url).toBe(401);
      }
    });
  });

  describe("profile validation", () => {
    test.each([
      ["firstName", { firstName: "" }],
      ["firstName", { firstName: "<script>" }],
      ["lastName", { lastName: "x".repeat(25) }],
      ["nationality", { nationality: "india" }],
      ["number", { number: 0 }],
      ["number", { number: 100 }],
      ["number", { number: 4.5 }],
      ["team", { team: "../etc" }],
    ])("rejects a bad %s %j", async (field, override) => {
      const driver = await signedUp();
      const response = await driver.call("PUT", "/api/me", {
        ...profile,
        ...override,
      });
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ field });
    });

    test("accepts names from any alphabet", async () => {
      const driver = await signedUp();
      const { driver: me } = await driver.json<{
        driver: { firstName: string; lastName: string };
      }>("PUT", "/api/me", {
        ...profile,
        firstName: "प्रयांश",
        lastName: "O'Brien-Núñez",
      });
      expect(me.firstName).toBe("प्रयांश");
      expect(me.lastName).toBe("O'Brien-Núñez");
    });
  });

  describe("laps", () => {
    test("a combined lap validates the whole input and enforces session ownership", async () => {
      const driver = await signedUp();
      const other = await signedUp();
      const id = uuid();
      const url = `/api/sessions/${id}/laps/1/record`;
      const body = {
        session: session(),
        lap: lap(90_000, [30_000, 30_000, 30_000]),
      };
      expect((await client().call("PUT", url, body)).status).toBe(401);
      expect(
        (await driver.call("PUT", url, { ...body, reference: {} })).status,
      ).toBe(400);
      for (const trace of ["A", "AA=="]) {
        const { track, car } = body.session;
        const timing = { ...body.lap, trace };
        const reference = { track, car, timing };
        const reply = await driver.call("PUT", url, { ...body, reference });
        expect(reply.status).toBe(400);
        expect(await reply.json()).toMatchObject({ field: "trace" });
      }
      expect(
        (await driver.call("GET", `/api/profile/sessions/${id}`)).status,
      ).toBe(404);
      expect((await driver.call("PUT", url, body)).status).toBe(200);
      expect((await other.call("PUT", url, body)).status).toBe(404);
      expect((await other.call("PUT", url, { lap: body.lap })).status).toBe(
        404,
      );
    });

    test("resending a lap after a lost reply does not duplicate it", async () => {
      const driver = await signedUp();
      const id = await startSession(driver);
      const url = `/api/sessions/${id}/laps/1`;
      await driver.json("PUT", url, lap(90_000, [30_000, 30_000, 30_000]));
      await driver.json("PUT", url, lap(90_000, [30_000, 30_000, 30_000]));
      const { session: stored } = await driver.json<{
        session: { lapTimes: unknown[]; laps: number };
      }>("GET", `/api/profile/sessions/${id}`);
      expect(stored.laps).toBe(1);
      expect(stored.lapTimes).toHaveLength(1);
    });

    test("recreating a session after a lost reply keeps its laps", async () => {
      const driver = await signedUp();
      const id = uuid();
      await driver.json("PUT", `/api/sessions/${id}`, session());
      await driver.json(
        "PUT",
        `/api/sessions/${id}/laps/1`,
        lap(90_000, [30_000, 30_000, 30_000]),
      );
      await driver.json("PUT", `/api/sessions/${id}`, session());
      const { session: stored } = await driver.json<{
        session: { laps: number };
      }>("GET", `/api/profile/sessions/${id}`);
      expect(stored.laps).toBe(1);
    });

    test("sectors must add up to the lap", async () => {
      const driver = await signedUp();
      const id = await startSession(driver);
      const response = await driver.call(
        "PUT",
        `/api/sessions/${id}/laps/1`,
        lap(90_000, [30_000, 30_000, 20_000]),
      );
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ field: "sectorsMs" });
    });

    test("a lap with a missed sector is kept and the sector stays empty", async () => {
      const driver = await signedUp();
      const id = await startSession(driver);
      await driver.json(
        "PUT",
        `/api/sessions/${id}/laps/1`,
        lap(90_000, [30_000, null, 30_000]),
      );
      const { session: stored } = await driver.json<{
        session: { lapTimes: { sectorsMs: (number | null)[] }[] };
      }>("GET", `/api/profile/sessions/${id}`);
      expect(stored.lapTimes[0]?.sectorsMs).toEqual([30_000, null, 30_000]);
    });

    test.each([
      ["zero time", lap(0, [1, 1, 1])],
      ["fractional time", lap(90_000.5, [30_000, 30_000, 30_000.5])],
      ["no sectors", lap(90_000, [])],
      ["negative sector", lap(90_000, [-1, 45_000, 45_001])],
      [
        "flashback that is not true or false",
        { ...lap(90_000, [30_000, 30_000, 30_000]), flashback: "yes" },
      ],
    ])("rejects a lap with %s", async (_label, body) => {
      const driver = await signedUp();
      const id = await startSession(driver);
      const response = await driver.call(
        "PUT",
        `/api/sessions/${id}/laps/1`,
        body,
      );
      expect(response.status).toBe(400);
    });

    test("a driver cannot read or write another driver's session", async () => {
      const owner = await signedUp();
      const other = await signedUp();
      const id = await startSession(owner);
      await owner.json(
        "PUT",
        `/api/sessions/${id}/laps/1`,
        lap(90_000, [30_000, 30_000, 30_000]),
      );
      const read = await other.call("GET", `/api/profile/sessions/${id}`);
      expect(read.status).toBe(404);
      const write = await other.call(
        "PUT",
        `/api/sessions/${id}/laps/2`,
        lap(80_000, [20_000, 30_000, 30_000]),
      );
      expect(write.status).toBe(404);
      const overwrite = await other.call(
        "PUT",
        `/api/sessions/${id}`,
        session({ team: "corvus" }),
      );
      expect(overwrite.status).toBe(404);
      const finish = await other.call("POST", `/api/sessions/${id}/finish`);
      expect(finish.status).toBe(404);
    });

    test("finishing marks the race finished and is safe to repeat", async () => {
      const driver = await signedUp();
      const id = await startSession(driver);
      await driver.json(
        "PUT",
        `/api/sessions/${id}/laps/1`,
        lap(90_000, [30_000, 30_000, 30_000]),
      );
      await driver.json("POST", `/api/sessions/${id}/finish`);
      await driver.json("POST", `/api/sessions/${id}/finish`);
      const { session: stored } = await driver.json<{
        session: { finished: boolean };
      }>("GET", `/api/profile/sessions/${id}`);
      expect(stored.finished).toBe(true);
    });
  });

  describe("combined laps", () => {
    const trace = Buffer.from(new Float32Array([0, 1]).buffer).toString(
      "base64",
    );
    const record = (
      track: string,
      timeMs: number,
      road = roadVersion(track),
    ) => {
      const timing = lap(timeMs, [30_000, 30_000, timeMs - 60_000]);
      return {
        session: session({ track }),
        lap: timing,
        reference: {
          track,
          car: "revracer-26",
          timing: { ...timing, trace, road },
        },
      };
    };
    const urlOf = (id: string) => `/api/sessions/${id}/laps/1/record`;
    const best = (driver: Client, track: string) =>
      driver.json("GET", `/api/references/${track}/revracer-26`);

    test("an unknown key is refused before its lap is checked, and saves nothing", async () => {
      const id = uuid();
      const unknown = client(newKey());
      const good = record("monza", 90_000);
      for (const [method, url, body] of [
        ["PUT", urlOf(id), good],
        ["PUT", urlOf(id), {}],
        ["PUT", `/api/sessions/${id}`, good.session],
        ["PUT", `/api/sessions/${id}`, {}],
        ["PUT", `/api/sessions/${id}/laps/1`, good.lap],
        ["PUT", `/api/sessions/${id}/laps/0`, {}],
        ["POST", `/api/sessions/${id}/finish`, {}],
      ] as const) {
        const answer = await unknown.call(method, url, body);
        expect(answer.status, `${method} ${url}`).toBe(401);
        expect(await answer.json()).toEqual({ error: "Unknown player." });
      }
      const saved = await db.query("SELECT 1 FROM sessions WHERE id = $1", [
        id,
      ]);
      expect(saved).toEqual([]);
    });

    test("a lap for another driver's session leaves no lap and no best lap behind", async () => {
      const owner = await signedUp();
      const other = await signedUp();
      const id = await startSession(owner);
      const theirs = record("hill-country", 90_000);
      for (const body of [theirs, { ...theirs, session: undefined }])
        expect((await other.call("PUT", urlOf(id), body)).status).toBe(404);
      expect(await best(other, "hill-country")).toEqual({ reference: null });
      const laps = await db.query("SELECT 1 FROM laps WHERE session_id = $1", [
        id,
      ]);
      expect(laps).toEqual([]);
    });

    test("only a faster lap on today's road becomes the best lap", async () => {
      const driver = await signedUp();
      const track = "neon-boulevard";
      const send = (timeMs: number, road?: number) =>
        driver.json("PUT", urlOf(uuid()), record(track, timeMs, road));
      await send(80_000, roadVersion(track) - 1);
      expect(await best(driver, track)).toEqual({ reference: null });
      for (const [timeMs, kept] of [
        [90_000, 90_000],
        [91_000, 90_000],
        [89_000, 89_000],
      ] as const) {
        await send(timeMs);
        expect(await best(driver, track)).toMatchObject({
          reference: { timeMs: kept },
        });
      }
    });
  });

  test("saving a lap and opening the profile wait for the database once, on a new server twice", async () => {
    const key = newKey();
    await join(key);
    const id = uuid();
    const timing = lap(90_000, [30_000, 30_000, 30_000]);
    const trace = Buffer.from(new Float32Array([0, 1]).buffer).toString(
      "base64",
    );
    const reference = {
      track: "hill-country",
      car: "revracer-26",
      timing: { ...timing, trace },
    };
    for (const [method, url, body] of [
      ["POST", "/api/players", { key }],
      [
        "PUT",
        `/api/sessions/${id}/laps/1/record`,
        { session: session(), lap: timing, reference },
      ],
      ["PUT", `/api/sessions/${id}/laps/2`, timing],
      ["GET", "/api/profile", undefined],
    ] as const) {
      const counted = countTrips(db);
      await migrate(counted.db);
      const answer = await createApi(counted.db).request(url, {
        method,
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${key}`,
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      expect(answer.status, url).toBe(200);
      expect(counted.seen.trips, url).toBe(2);
    }
  });

  describe("delta reference", () => {
    const trace = Buffer.from(
      new Float32Array([0, 0.5, 1, Number.NaN]).buffer,
    ).toString("base64");
    const url = "/api/references/hill-country/revracer-26";
    const reference = (timeMs: number, sectorsMs: number[], data = trace) => ({
      timeMs,
      sectorsMs,
      trace: data,
    });

    interface Stored {
      reference: {
        timeMs: number;
        sectorsMs: number[];
        bestSectorsMs: number[];
        trace: string;
      } | null;
    }

    test("is empty for a new driver", async () => {
      const driver = await signedUp();
      expect(await driver.json<Stored>("GET", url)).toEqual({
        reference: null,
      });
    });

    test("the trace comes back byte for byte, including NaN", async () => {
      const driver = await signedUp();
      await driver.json(
        "PUT",
        url,
        reference(90_000, [30_000, 30_000, 30_000]),
      );
      const stored = await driver.json<Stored>("GET", url);
      expect(stored.reference?.trace).toBe(trace);
    });

    test("reuses an unchanged private trace and revalidates sector improvements", async () => {
      const driver = await signedUp();
      const id = await startSession(driver);
      await driver.json(
        "PUT",
        url,
        reference(90_000, [30_000, 30_000, 30_000]),
      );
      const first = await driver.call("GET", url);
      const tag = first.headers.get("etag");
      expect(tag).toBeTruthy();
      expect(first.headers.get("cache-control")).toBe("private, no-cache");
      expect(first.headers.get("vary")).toBe("Authorization");
      const check = { "if-none-match": tag ?? "" };
      const same = await driver.call("GET", url, undefined, check);
      expect(same.status).toBe(304);
      expect(await same.text()).toBe("");
      await driver.json(
        "PUT",
        `/api/sessions/${id}/laps/1`,
        lap(91_000, [29_000, 30_000, 32_000]),
      );
      const updated = await driver.call("GET", url, undefined, check);
      expect(updated.status).toBe(200);
      expect(updated.headers.get("etag")).not.toBe(tag);
      expect(await updated.json()).toMatchObject({
        reference: { trace, bestSectorsMs: [29_000, 30_000, 30_000] },
      });
      const other = await signedUp();
      expect(
        await (await other.call("GET", url, undefined, check)).json(),
      ).toEqual({ reference: null });
    });

    test("only a faster lap replaces the reference", async () => {
      const driver = await signedUp();
      const fast = reference(90_000, [30_000, 30_000, 30_000]);
      await driver.json("PUT", url, fast);
      const slower = await driver.json<{ stored: boolean }>(
        "PUT",
        url,
        reference(95_000, [31_000, 32_000, 32_000]),
      );
      expect(slower.stored).toBe(false);
      expect((await driver.json<Stored>("GET", url)).reference?.timeMs).toBe(
        90_000,
      );
      const faster = await driver.json<{ stored: boolean }>(
        "PUT",
        url,
        reference(89_000, [29_000, 30_000, 30_000]),
      );
      expect(faster.stored).toBe(true);
      expect((await driver.json<Stored>("GET", url)).reference?.timeMs).toBe(
        89_000,
      );
    });

    test("best sectors come from any lap, not just the fastest one", async () => {
      const driver = await signedUp();
      const id = await startSession(driver);
      await driver.json(
        "PUT",
        `/api/sessions/${id}/laps/1`,
        lap(90_000, [29_000, 31_000, 30_000]),
      );
      await driver.json(
        "PUT",
        `/api/sessions/${id}/laps/2`,
        lap(92_000, [33_000, 30_000, 29_000]),
      );
      await driver.json(
        "PUT",
        url,
        reference(90_000, [29_000, 31_000, 30_000]),
      );
      const stored = await driver.json<Stored>("GET", url);
      expect(stored.reference?.sectorsMs).toEqual([29_000, 31_000, 30_000]);
      expect(stored.reference?.bestSectorsMs).toEqual([29_000, 30_000, 29_000]);
    });

    test("Hill Country laps split at the old sector lines never become best sectors", async () => {
      const driver = await signedUp();
      const id = await startSession(driver);
      await driver.json(
        "PUT",
        `/api/sessions/${id}/laps/1`,
        lap(90_000, [25_000, 30_000, 35_000]),
      );
      await db.exec(migrations[3] ?? "");
      await driver.json(
        "PUT",
        `/api/sessions/${id}/laps/2`,
        lap(92_000, [28_000, 34_000, 30_000]),
      );
      await driver.json(
        "PUT",
        url,
        reference(92_000, [28_000, 34_000, 30_000]),
      );
      const stored = await driver.json<Stored>("GET", url);
      expect(stored.reference?.bestSectorsMs).toEqual([28_000, 34_000, 30_000]);
    });

    test("references are private to each driver", async () => {
      const owner = await signedUp();
      await owner.json("PUT", url, reference(90_000, [30_000, 30_000, 30_000]));
      const other = await signedUp();
      expect((await other.json<Stored>("GET", url)).reference).toBeNull();
    });

    test("a missing sector cannot become a reference", async () => {
      const driver = await signedUp();
      const response = await driver.call("PUT", url, {
        timeMs: 90_000,
        sectorsMs: [30_000, null, 30_000],
        trace,
      });
      expect(response.status).toBe(400);
    });

    test.each(["not base64!", "x".repeat(400_001)])(
      "rejects a bad trace",
      async (bad) => {
        const driver = await signedUp();
        const response = await driver.call(
          "PUT",
          url,
          reference(90_000, [30_000, 30_000, 30_000], bad),
        );
        expect(response.status).toBe(400);
      },
    );
  });

  describe("leaderboards", () => {
    interface Entry {
      position: number;
      firstName: string | null;
      lastName: string | null;
      nationality: string | null;
      number: number | null;
      timeMs: number;
      compound: string | null;
      you: boolean;
    }

    interface Board {
      drivers: number;
      entries: Entry[];
      you: Entry | null;
      next: number | null;
    }

    const freshCar = () => `board-${randomBytes(6).toString("hex")}`;

    const racer = async (lastName: string) => {
      const driver = await signedUp();
      await driver.json("PUT", "/api/me", { ...profile, lastName });
      return driver;
    };

    const drive = async (
      driver: Client,
      car: string,
      laps: object[],
      overrides: object = {},
    ) => {
      const id = await startSession(driver, { car, ...overrides });
      for (const [index, body] of laps.entries())
        await driver.json(
          "PUT",
          `/api/sessions/${id}/laps/${String(index + 1)}`,
          body,
        );
    };

    const board = (viewer: Client, car: string, query = "") =>
      viewer.json<Board>(
        "GET",
        `/api/leaderboards/hill-country/${car}${query}`,
      );

    const order = (entries: Entry[]) =>
      entries.map((entry) => [entry.position, entry.lastName, entry.timeMs]);

    test("ranks each driver once, by their fastest lap from any session", async () => {
      const car = freshCar();
      const quick = await racer("Okafor");
      await drive(quick, car, [
        lap(92_000, [30_000, 31_000, 31_000]),
        lap(90_500, [30_000, 30_000, 30_500]),
      ]);
      await drive(quick, car, [lap(91_000, [30_000, 31_000, 30_000])], {
        kind: "practice",
        plannedLaps: null,
      });
      const steady = await racer("Lindqvist");
      await drive(steady, car, [
        { ...lap(91_700, [30_000, 31_000, 30_700]), compound: "soft" },
      ]);
      const board1 = await board(client(), car);
      expect(order(board1.entries)).toEqual([
        [1, "Okafor", 90_500],
        [2, "Lindqvist", 91_700],
      ]);
      expect(board1.drivers).toBe(2);
      expect(board1.entries[1]).toMatchObject({
        firstName: "Asha",
        nationality: "IN",
        number: 44,
        compound: "soft",
      });
    });

    test("a deleted lap, a flashback lap or an unfinished lap never makes the board", async () => {
      const car = freshCar();
      const honest = await racer("Mendes");
      await drive(honest, car, [lap(93_000, [31_000, 31_000, 31_000])]);
      const cutter = await racer("Varga");
      await drive(cutter, car, [
        { ...lap(85_000, [28_000, 28_000, 29_000]), valid: false },
        lap(94_000, [31_000, 32_000, 31_000]),
      ]);
      const rewinder = await racer("Sato");
      await drive(rewinder, car, [
        { ...lap(86_000, [28_000, 29_000, 29_000]), flashback: true },
        lap(95_000, [31_000, 32_000, 32_000]),
      ]);
      const partial = await racer("Kerr");
      await drive(partial, car, [lap(70_000, [null, 35_000, 35_000])]);
      const result = await board(client(), car);
      expect(order(result.entries)).toEqual([
        [1, "Mendes", 93_000],
        [2, "Varga", 94_000],
        [3, "Sato", 95_000],
      ]);
      expect(result.drivers).toBe(3);
    });

    test("laps from before Neon Boulevard was rebuilt never count again, however late they arrive, and stay in the history", async () => {
      const track = "neon-boulevard";
      const car = freshCar();
      const url = `/api/references/${track}/${car}`;
      const driver = await racer("Ferrante");
      const { driver: me } = await driver.json<{ driver: { id: string } }>(
        "GET",
        "/api/me",
      );
      const best = (timeMs: number, sectorsMs: number[], road?: number) => ({
        timeMs,
        sectorsMs,
        trace: Buffer.from(new Float32Array([0, 1]).buffer).toString("base64"),
        road,
      });
      const old = await startSession(driver, { track, car });
      const send = (id: string, number: number, body: object) =>
        driver.json("PUT", `/api/sessions/${id}/laps/${String(number)}`, body);
      await send(old, 1, lap(80_000, [26_000, 27_000, 27_000]));
      await driver.json(
        "PUT",
        url,
        best(80_000, [26_000, 27_000, 27_000], roadVersion(track)),
      );
      await db.exec(migrations[5] ?? "");

      await send(old, 2, lap(79_000, [26_000, 26_000, 27_000]));
      const openTab = await startSession(driver, {
        track,
        car,
        road: undefined,
      });
      await send(openTab, 1, lap(78_000, [26_000, 26_000, 26_000]));
      await driver.json("PUT", url, best(78_000, [26_000, 26_000, 26_000]));

      const night = () =>
        client().json<Board>("GET", `/api/leaderboards/${track}/${car}`);
      const summary = () =>
        driver.json<{
          totals: { laps: number };
          bests: { timeMs: number; bestSectorsMs: number[] }[];
        }>("GET", "/api/profile");
      expect((await night()).entries).toEqual([]);
      expect(await driver.json("GET", url)).toEqual({ reference: null });
      expect(await summary()).toMatchObject({ totals: { laps: 3 }, bests: [] });
      expect(await rankingScore(db, me.id)).toBe(0);

      const now = await startSession(driver, { track, car });
      await send(now, 1, lap(84_000, [28_000, 28_000, 28_000]));
      await driver.json(
        "PUT",
        url,
        best(84_000, [28_000, 28_000, 28_000], roadVersion(track)),
      );
      expect(order((await night()).entries)).toEqual([[1, "Ferrante", 84_000]]);
      expect(await driver.json("GET", url)).toMatchObject({
        reference: {
          timeMs: 84_000,
          bestSectorsMs: [28_000, 28_000, 28_000],
        },
      });
      expect(await summary()).toMatchObject({
        totals: { laps: 4 },
        bests: [{ timeMs: 84_000, bestSectorsMs: [28_000, 28_000, 28_000] }],
      });
      expect(await rankingScore(db, me.id)).toBe(1);
    });

    test("equal times rank whoever set theirs first", async () => {
      const car = freshCar();
      const later = await racer("Brandt");
      const first = await racer("Nakamura");
      await drive(first, car, [lap(90_000, [30_000, 30_000, 30_000])]);
      await new Promise((resolve) => setTimeout(resolve, 5));
      await drive(later, car, [lap(90_000, [29_000, 31_000, 30_000])]);
      expect(order((await board(client(), car)).entries)).toEqual([
        [1, "Nakamura", 90_000],
        [2, "Brandt", 90_000],
      ]);
    });

    test("every circuit and car has its own board", async () => {
      const car = freshCar();
      const other = freshCar();
      const driver = await racer("Haddad");
      await drive(driver, car, [lap(110_000, [36_000, 37_000, 37_000])], {
        track: "neon-boulevard",
      });
      await drive(driver, other, [lap(90_000, [30_000, 30_000, 30_000])]);
      expect(await board(client(), car)).toEqual({
        drivers: 0,
        entries: [],
        you: null,
        next: null,
      });
      const night = await client().json<Board>(
        "GET",
        `/api/leaderboards/neon-boulevard/${car}`,
      );
      expect(order(night.entries)).toEqual([[1, "Haddad", 110_000]]);
    });

    test("pages through everyone and always returns the viewer's own place", async () => {
      const car = freshCar();
      const names = ["Adeyemi", "Bauer", "Castillo"];
      const drivers: Client[] = [];
      for (const [index, name] of names.entries()) {
        const driver = await racer(name);
        drivers.push(driver);
        const ms = 90_000 + index * 1_000;
        await drive(driver, car, [lap(ms, [30_000, 30_000, ms - 60_000])]);
      }
      const viewer = drivers[2] ?? client();
      const top = await board(viewer, car, "?limit=1");
      expect(order(top.entries)).toEqual([[1, "Adeyemi", 90_000]]);
      expect(top.entries[0]?.you).toBe(false);
      expect(top.you).toMatchObject({
        position: 3,
        lastName: "Castillo",
        you: true,
      });
      expect(top.drivers).toBe(3);
      expect(top.next).toBe(1);
      const middle = await board(viewer, car, "?offset=1&limit=1");
      expect(order(middle.entries)).toEqual([[2, "Bauer", 91_000]]);
      expect(middle.next).toBe(2);
      const last = await board(viewer, car, "?offset=2&limit=1");
      expect(last.entries).toEqual([last.you]);
      expect(last.next).toBeNull();
      const past = await board(viewer, car, "?offset=10");
      expect(past.entries).toEqual([]);
      expect(past.drivers).toBe(3);
      expect(past.you?.position).toBe(3);
    });

    test("anyone can read a board, and a viewer without a lap is not on it", async () => {
      const car = freshCar();
      await drive(await racer("Eze"), car, [
        lap(90_000, [30_000, 30_000, 30_000]),
      ]);
      for (const viewer of [client(), client(newKey()), await signedUp()]) {
        const result = await board(viewer, car);
        expect(result.entries).toHaveLength(1);
        expect(result.entries[0]?.you).toBe(false);
        expect(result.you).toBeNull();
      }
    });

    test.each([
      "/api/leaderboards/Hill_Country/revracer-26",
      "/api/leaderboards/hill-country/revracer-26?offset=-1",
      "/api/leaderboards/hill-country/revracer-26?offset=first",
      "/api/leaderboards/hill-country/revracer-26?limit=0",
      "/api/leaderboards/hill-country/revracer-26?limit=51",
    ])("rejects %s", async (url) => {
      const response = await client().call("GET", url);
      expect(response.status).toBe(400);
    });

    test("a driver's ranking score adds up every leaderboard, counting clean laps only, and decides who may take a seat in a full multiplayer team", async () => {
      const first = freshCar();
      const second = freshCar();
      const rooms = new MemoryLobbies();
      const roomApp = createApi(db, { lobbies: rooms });
      const ask = (key: string, method: string, url: string, body?: object) =>
        roomApp.request(url, {
          method,
          headers: {
            authorization: `Bearer ${key}`,
            ...(body ? { "content-type": "application/json" } : {}),
          },
          ...(body ? { body: JSON.stringify(body) } : {}),
        });
      const entrant = async (lastName: string, number: number) => {
        const key = newKey();
        await join(key);
        const driver = client(key);
        await driver.json("PUT", "/api/me", {
          ...profile,
          lastName,
          number,
          team: "corvus",
        });
        const { driver: me } = await driver.json<{ driver: { id: string } }>(
          "GET",
          "/api/me",
        );
        return { key, driver, id: me.id };
      };
      const ace = await entrant("Ace", 1);
      const mid = await entrant("Mid", 2);
      const quick = await entrant("Quick", 3);
      const cutter = await entrant("Cutter", 4);
      await drive(ace.driver, first, [lap(90_000, [30_000, 30_000, 30_000])]);
      await drive(quick.driver, first, [lap(91_000, [30_000, 30_000, 31_000])]);
      await drive(cutter.driver, first, [
        { ...lap(80_000, [26_000, 27_000, 27_000]), valid: false },
        { ...lap(81_000, [27_000, 27_000, 27_000]), flashback: true },
      ]);
      expect(await rankingScore(db, ace.id)).toBe(1);
      expect(await rankingScore(db, quick.id)).toBe(0.5);
      expect(await rankingScore(db, cutter.id)).toBe(0);
      expect(await rankingScore(db, mid.id)).toBe(0);

      const opened = await ask(ace.key, "POST", "/api/rooms", {
        track: "hill-country",
        compound: "medium",
        tyreWear: "real",
        startType: "standing",
        timeOfDay: "afternoon",
        clouds: "scarce clouds",
        rain: "none",
        season: "now",
        laps: 2,
        weatherSeed: 7,
        buildUp: false,
      });
      const { code } = (await opened.json()) as { code: string };
      const seated = async (key: string) => {
        const answer = (await (
          await ask(key, "POST", `/api/rooms/${code}/tickets`)
        ).json()) as { ticket?: string; refused?: string };
        const peer: Peer & { driverId: string | null } = {
          key: {},
          open: true,
          line: null,
          driverId: null,
          identify(id) {
            this.driverId = id;
          },
          send: () => undefined,
          close: () => undefined,
        };
        if (answer.ticket) await rooms.join(code, answer.ticket, peer);
        return answer;
      };
      await seated(ace.key);
      await seated(mid.key);
      const seen = async (key: string) =>
        (
          (await (await ask(key, "GET", `/api/rooms/${code}`)).json()) as {
            room: { teams: string[]; claimable: string[] };
          }
        ).room;
      expect(await seen(quick.key)).toMatchObject({
        teams: [],
        claimable: ["corvus"],
      });
      expect(await seen(cutter.key)).toMatchObject({
        teams: ["corvus"],
        claimable: [],
      });
      const refused = await ask(
        cutter.key,
        "POST",
        `/api/rooms/${code}/tickets`,
      );
      expect(refused.status).toBe(409);
      expect(await refused.json()).toMatchObject({
        refused: "team",
        error: "That team is full. Please choose a different one.",
      });

      await drive(quick.driver, second, [
        lap(95_000, [31_000, 32_000, 32_000]),
      ]);
      expect(await rankingScore(db, quick.id)).toBe(1.5);
      expect(await seated(quick.key)).toHaveProperty("ticket");
      for (const left of [mid, cutter])
        expect(await seen(left.key)).toMatchObject({
          teams: ["corvus"],
          claimable: [],
        });
    });
  });

  describe("history", () => {
    test("the summary adds up laps, races and the ideal lap", async () => {
      const driver = await signedUp();
      const race = await startSession(driver);
      const practice = await startSession(driver, {
        kind: "practice",
        plannedLaps: null,
        startedAt: "2026-11-01T11:00:00.000Z",
      });
      await driver.json(
        "PUT",
        `/api/sessions/${race}/laps/1`,
        lap(90_000, [29_000, 31_000, 30_000]),
      );
      await driver.json(
        "PUT",
        `/api/sessions/${practice}/laps/1`,
        lap(92_000, [33_000, 30_000, 29_000]),
      );
      const summary = await driver.json<{
        totals: object;
        bests: { timeMs: number; bestSectorsMs: number[] }[];
      }>("GET", "/api/profile");
      expect(summary.totals).toEqual({
        sessions: 2,
        races: 1,
        laps: 2,
        timeMs: 182_000,
      });
      expect(summary.bests).toHaveLength(1);
      expect(summary.bests[0]?.timeMs).toBe(90_000);
      expect(summary.bests[0]?.bestSectorsMs).toEqual([29_000, 30_000, 29_000]);
    });

    test("a lap deleted for track limits stays in the history but is never a best", async () => {
      const driver = await signedUp();
      const race = await startSession(driver);
      await driver.json(
        "PUT",
        `/api/sessions/${race}/laps/1`,
        lap(92_000, [31_000, 31_000, 30_000]),
      );
      await driver.json("PUT", `/api/sessions/${race}/laps/2`, {
        ...lap(85_000, [27_000, 29_000, 29_000]),
        valid: false,
      });
      const summary = await driver.json<{
        bests: { timeMs: number; bestSectorsMs: number[] }[];
      }>("GET", "/api/profile");
      expect(summary.bests[0]?.timeMs).toBe(92_000);
      expect(summary.bests[0]?.bestSectorsMs).toEqual([31_000, 31_000, 30_000]);
      const { session } = await driver.json<{
        session: { lapTimes: { lap: number; valid: boolean }[] };
      }>("GET", `/api/profile/sessions/${race}`);
      expect(session.lapTimes).toEqual([
        expect.objectContaining({ lap: 1, valid: true }),
        expect.objectContaining({ lap: 2, valid: false }),
      ]);
    });

    test("an empty driver has an empty summary", async () => {
      const driver = await signedUp();
      expect(await driver.json("GET", "/api/profile")).toEqual({
        totals: { sessions: 0, races: 0, laps: 0, timeMs: 0 },
        bests: [],
      });
    });

    test("bests are kept per car so physics changes do not mix", async () => {
      const driver = await signedUp();
      const a = await startSession(driver);
      const b = await startSession(driver, { car: "other-car" });
      await driver.json(
        "PUT",
        `/api/sessions/${a}/laps/1`,
        lap(90_000, [30_000, 30_000, 30_000]),
      );
      await driver.json(
        "PUT",
        `/api/sessions/${b}/laps/1`,
        lap(80_000, [20_000, 30_000, 30_000]),
      );
      const summary = await driver.json<{ bests: { car: string }[] }>(
        "GET",
        "/api/profile",
      );
      expect(summary.bests.map((best) => best.car).sort()).toEqual([
        "other-car",
        "revracer-26",
      ]);
    });

    test("sessions list newest first, page, and skip sessions with no laps", async () => {
      const driver = await signedUp();
      const ids: string[] = [];
      for (let day = 1; day <= 3; day++) {
        const id = await startSession(driver, {
          startedAt: `2026-10-0${String(day)}T10:00:00.000Z`,
        });
        ids.push(id);
        await driver.json(
          "PUT",
          `/api/sessions/${id}/laps/1`,
          lap(90_000, [30_000, 30_000, 30_000]),
        );
      }
      await startSession(driver, { startedAt: "2026-10-09T10:00:00.000Z" });
      interface Page {
        sessions: { id: string; laps: number; bestMs: number }[];
        next: string | null;
      }
      const first = await driver.json<Page>(
        "GET",
        "/api/profile/sessions?limit=2",
      );
      expect(first.sessions.map((s) => s.id)).toEqual([ids[2], ids[1]]);
      expect(first.sessions[0]).toMatchObject({ laps: 1, bestMs: 90_000 });
      expect(first.next).not.toBeNull();
      const second = await driver.json<Page>(
        "GET",
        `/api/profile/sessions?limit=2&before=${encodeURIComponent(first.next ?? "")}`,
      );
      expect(second.sessions.map((s) => s.id)).toEqual([ids[0]]);
      expect(second.next).toBeNull();
    });

    test("rejects a bad page size and a bad cursor", async () => {
      const driver = await signedUp();
      const big = await driver.call("GET", "/api/profile/sessions?limit=999");
      expect(big.status).toBe(400);
      const cursor = await driver.call(
        "GET",
        "/api/profile/sessions?before=yesterday",
      );
      expect(cursor.status).toBe(400);
    });

    test("a malformed session id is a clean error, not a database error", async () => {
      const driver = await signedUp();
      const response = await driver.call(
        "GET",
        "/api/profile/sessions/not-a-uuid",
      );
      expect(response.status).toBe(400);
    });
  });
});

describe("embedded database on disk", () => {
  const directory = mkdtempSync(path.join(tmpdir(), "revracers-api-"));

  afterAll(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  test("keeps data across restarts and migrating twice changes nothing", async () => {
    const dataDir = path.join(directory, "not", "created", "yet");
    const first = embeddedDb(dataDir);
    await migrate(first);
    const key = newKey();
    const join = (db: Db) =>
      createApi(db).request("/api/players", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ key }),
      });
    const created = await join(first);
    expect(created.status).toBe(200);
    const { driver } = (await created.json()) as { driver: { id: string } };
    await first.close();

    const second = embeddedDb(dataDir);
    await migrate(second);
    const again = (await (await join(second)).json()) as {
      driver: { id: string };
    };
    expect(again.driver.id).toBe(driver.id);
    const rows = await second.query("SELECT id FROM drivers");
    expect(rows).toHaveLength(1);
    await second.close();
  });
});
