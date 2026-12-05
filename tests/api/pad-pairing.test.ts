import { once } from "node:events";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { createApi, type Db, embeddedDb } from "../../apps/api/src/index.ts";
import { listenForPhones } from "../../apps/api/src/pad-listen.ts";
import { PadRooms } from "../../apps/api/src/pad-rooms.ts";

const wait = 400;
const offerLife = 30_000;
const maxPending = 3;
const offerSdp = "v=0\r\no=- 1 2 IN IP4 127.0.0.1\r\na=offer\r\n";
const answerSdp = "v=0\r\no=- 3 4 IN IP4 127.0.0.1\r\na=answer\r\n";

let serial = 0;
const newRoom = () => {
  serial += 1;
  return `room${String(serial).padStart(18, "0")}`;
};

interface ListeningGame {
  heard: (within: number) => Promise<unknown>;
  say: (text: string) => void;
  close: () => void;
}

describe("phone pad pairing", () => {
  let db: Db;
  let now = 0;
  let app: ReturnType<typeof createApi>;
  let server: Server;
  let socketBase = "";

  beforeAll(async () => {
    db = embeddedDb();
    await db.exec("select 1");
    const padRooms = new PadRooms({ offerLife, maxPending }, () => now);
    app = createApi(db, { padRooms, padWait: wait });
    server = createServer();
    listenForPhones(server, padRooms);
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;
    socketBase = `ws://127.0.0.1:${String(port)}`;
  });

  afterAll(async () => {
    server.closeAllConnections();
    server.close();
    await db.close();
  });

  const call = (method: string, url: string, sdp?: string) =>
    app.request(url, {
      method,
      ...(sdp === undefined
        ? {}
        : {
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ sdp }),
          }),
    });

  const offer = async (room: string, sdp = offerSdp) => {
    const response = await call("POST", `/api/pad/${room}/offers`, sdp);
    expect(response.status).toBe(201);
    return (await response.json()) as { id: string; seq: number };
  };

  const listen = async (room: string): Promise<ListeningGame> => {
    const socket = new WebSocket(`${socketBase}/api/pad/${room}/listen`);
    const messages: string[] = [];
    let wake = (): void => undefined;
    socket.addEventListener("message", (event) => {
      messages.push(String(event.data));
      wake();
    });
    await new Promise((resolve, reject) => {
      socket.addEventListener("open", resolve);
      socket.addEventListener("error", reject);
    });
    return {
      heard: async (within) => {
        if (messages.length === 0)
          await new Promise<void>((resolve) => {
            const timer = setTimeout(resolve, within);
            wake = () => {
              clearTimeout(timer);
              resolve();
            };
          });
        const text = messages.shift();
        if (text === undefined) return null;
        return text.startsWith("{") ? (JSON.parse(text) as unknown) : text;
      },
      say: (text) => {
        socket.send(text);
      },
      close: () => {
        socket.close();
      },
    };
  };

  const timed = async <T>(work: T | Promise<T>) => {
    const start = performance.now();
    const result = await work;
    return { result, ms: performance.now() - start };
  };

  test("a phone's offer reaches the listening game at once and the game's answer wakes the waiting phone", async () => {
    const room = newRoom();
    const game = await listen(room);
    const { id, seq } = await offer(room);
    const seen = await timed(game.heard(wait));
    expect(seen.ms).toBeLessThan(wait / 2);
    expect(seen.result).toEqual({ offers: [{ id, seq, sdp: offerSdp }] });

    const phoneWaiting = timed(call("GET", `/api/pad/${room}/answers/${id}`));
    await new Promise((resolve) => setTimeout(resolve, 50));
    const answered = await call(
      "PUT",
      `/api/pad/${room}/answers/${id}`,
      answerSdp,
    );
    expect(answered.status).toBe(204);
    const reply = await phoneWaiting;
    expect(reply.ms).toBeLessThan(wait / 2);
    expect(reply.result.status).toBe(200);
    expect(reply.result.headers.get("cache-control")).toBe("no-store");
    expect(await reply.result.json()).toEqual({ sdp: answerSdp });

    const again = await call("GET", `/api/pad/${room}/answers/${id}`);
    expect(again.status).toBe(404);
    expect(await game.heard(wait)).toBeNull();
    game.close();
  });

  test("a game that reconnects hears the phones still waiting, not the answered ones", async () => {
    const room = newRoom();
    const before = await listen(room);
    const first = await offer(room);
    const second = await offer(room);
    await call("PUT", `/api/pad/${room}/answers/${second.id}`, answerSdp);
    const game = await listen(room);
    expect(await game.heard(wait)).toEqual({
      offers: [{ id: first.id, seq: first.seq, sdp: offerSdp }],
    });
    expect(await game.heard(wait)).toBeNull();
    game.close();
    before.close();
  });

  test("a phone is told at once that no game is open when nobody listens in its room, and again once the game has left", async () => {
    const room = newRoom();
    const early = await timed(
      call("POST", `/api/pad/${room}/offers`, offerSdp),
    );
    expect(early.result.status).toBe(404);
    expect(early.ms).toBeLessThan(wait / 2);

    const game = await listen(room);
    await offer(room);
    game.close();
    let refused = 0;
    for (let tries = 0; tries < 20 && refused !== 404; tries++) {
      await new Promise((resolve) => setTimeout(resolve, 25));
      refused = (await call("POST", `/api/pad/${room}/offers`, offerSdp))
        .status;
    }
    expect(refused).toBe(404);
  });

  test("a game hears only phones that scanned its own room, and its heartbeat is answered", async () => {
    const room = newRoom();
    const game = await listen(room);
    const elsewhere = newRoom();
    const other = await listen(elsewhere);
    await offer(elsewhere);
    expect(await game.heard(wait)).toBeNull();
    game.say("ping");
    expect(await game.heard(wait)).toBe("pong");
    game.close();
    other.close();
  });

  test("a game that stops listening is no longer sent offers, and other games in the room still are", async () => {
    const room = newRoom();
    const gone = await listen(room);
    const staying = await listen(room);
    gone.close();
    await new Promise((resolve) => setTimeout(resolve, 50));
    const { id } = await offer(room);
    expect(await staying.heard(wait)).toMatchObject({ offers: [{ id }] });
    staying.close();
  });

  test("a phone with no answer yet is told to keep waiting, and an offer nobody answers expires", async () => {
    const room = newRoom();
    const game = await listen(room);
    const { id } = await offer(room);
    game.close();
    const pending = await call("GET", `/api/pad/${room}/answers/${id}`);
    expect(pending.status).toBe(204);

    now += offerLife + 1;
    const late = await listen(room);
    expect(await late.heard(wait)).toBeNull();
    late.close();
    const expired = await call("GET", `/api/pad/${room}/answers/${id}`);
    expect(expired.status).toBe(404);
    const tooLate = await call(
      "PUT",
      `/api/pad/${room}/answers/${id}`,
      answerSdp,
    );
    expect(tooLate.status).toBe(404);
  });

  test("a room holds a bounded number of waiting phones", async () => {
    const room = newRoom();
    const game = await listen(room);
    for (let i = 0; i < maxPending; i++) await offer(room);
    const refused = await call("POST", `/api/pad/${room}/offers`, offerSdp);
    expect(refused.status).toBe(429);
    game.close();
  });

  test.each([
    ["a malformed room", "POST", "/api/pad/short/offers", offerSdp, 400],
    [
      "a body that is not SDP",
      "POST",
      `/api/pad/${"a".repeat(22)}/offers`,
      "hello",
      400,
    ],
    [
      "an oversized SDP",
      "POST",
      `/api/pad/${"a".repeat(22)}/offers`,
      `v=0\r\n${"a".repeat(20_000)}`,
      400,
    ],
    [
      "an answer for an unknown offer",
      "PUT",
      `/api/pad/${"a".repeat(22)}/answers/${crypto.randomUUID()}`,
      answerSdp,
      404,
    ],
    [
      "an answer for an offer id that is not a uuid",
      "PUT",
      `/api/pad/${"a".repeat(22)}/answers/nope`,
      answerSdp,
      400,
    ],
  ])("refuses %s", async (_name, method, url, sdp, status) => {
    const response = await call(method, url, sdp);
    expect(response.status).toBe(status);
  });
});
