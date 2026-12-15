import path from "node:path";
import { afterAll, beforeAll, describe, test } from "vitest";
import { repoRoot } from "../support/repo.ts";
import {
  deployedConfig,
  type DevWorker,
  startWorker,
  stopWorker,
} from "../support/wrangler-dev.ts";

const offerSdp = "v=0\r\no=- 1 2 IN IP4 127.0.0.1\r\na=offer\r\n";
const answerSdp = "v=0\r\no=- 3 4 IN IP4 127.0.0.1\r\na=answer\r\n";
const roomSleeps = 13_000;
const oldPollStillHeld = 60_000;

interface Game {
  heard: string[];
  socket: WebSocket;
}

let serial = 0;
const newRoom = () => {
  serial += 1;
  return `wroom${String(serial).padStart(17, "0")}`;
};

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("phone pairing on the deployed worker", () => {
  let worker: DevWorker | undefined;
  let base = "";

  beforeAll(async () => {
    const deployed = deployedConfig();
    worker = startWorker("pad-worker-test", {
      main: path.join(repoRoot, "apps/worker/src/index.ts"),
      durable_objects: deployed["durable_objects"],
      migrations: deployed["migrations"],
    });
    base = await worker.address;
  });

  afterAll(() => {
    stopWorker(worker);
  });

  const listen = async (room: string, origin?: string): Promise<Game> => {
    const address = `${base.replace(/^http/, "ws")}/api/pad/${room}/listen`;
    const socket = new WebSocket(
      address,
      origin ? ({ headers: { origin } } as unknown as string[]) : undefined,
    );
    const heard: string[] = [];
    socket.addEventListener("message", (event) => {
      heard.push(String(event.data));
    });
    await new Promise((resolve, reject) => {
      socket.addEventListener("open", resolve);
      socket.addEventListener("error", reject);
    });
    return { heard, socket };
  };

  const offer = async (room: string) => {
    const response = await fetch(`${base}/api/pad/${room}/offers?v=2`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ sdp: offerSdp }),
    });
    return {
      status: response.status,
      ...((await response.json()) as { id: string; seq: number }),
    };
  };

  const heardOffer = async (game: Game, id: string) => {
    for (let waited = 0; waited < 2_000; waited += 20) {
      if (game.heard.some((text) => text.includes(id))) return true;
      await pause(20);
    }
    return false;
  };

  test.concurrent(
    "while a game waits for a phone its pairing room sleeps through the game's heartbeats, and a phone's offer still reaches the game",
    async ({ expect }) => {
      const room = newRoom();
      const game = await listen(room);
      const first = await offer(room);
      expect(first.status).toBe(201);
      expect(await heardOffer(game, first.id)).toBe(true);

      const beats = setInterval(() => {
        game.socket.send("ping");
      }, 2_000);
      await pause(roomSleeps);
      clearInterval(beats);
      expect(game.heard.filter((text) => text === "pong").length).toBe(
        Math.floor(roomSleeps / 2_000),
      );

      const second = await offer(room);
      expect(second.seq - first.seq).toBeGreaterThan(1_000);
      expect(await heardOffer(game, second.id)).toBe(true);

      const phone = fetch(`${base}/api/pad/${room}/answers/${second.id}`);
      await pause(100);
      const answered = await fetch(
        `${base}/api/pad/${room}/answers/${second.id}`,
        {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ sdp: answerSdp }),
        },
      );
      expect(answered.status).toBe(204);
      expect(await (await phone).json()).toEqual({ sdp: answerSdp });
      game.socket.close();
    },
  );

  test.concurrent(
    "a game on another site hears a phone's offer",
    async ({ expect }) => {
      const room = newRoom();
      const game = await listen(room, "https://games.example.net");
      const { id } = await offer(room);
      expect(await heardOffer(game, id)).toBe(true);
      game.socket.close();
    },
  );

  test.concurrent(
    "a phone is told at once that no game is open when nobody listens in its room, and again once the game has closed its line",
    async ({ expect }) => {
      const room = newRoom();
      expect((await offer(room)).status).toBe(404);
      const game = await listen(room);
      expect((await offer(room)).status).toBe(201);
      game.socket.close();
      let status = 0;
      for (let tries = 0; tries < 100 && status !== 404; tries++) {
        await pause(50);
        status = (await offer(room)).status;
      }
      expect(status).toBe(404);
    },
  );

  test.concurrent(
    "a phone page from before the change that finds no game is held for minutes before it is told, so it cannot retry every second and a half",
    async ({ expect }) => {
      const room = newRoom();
      const stop = new AbortController();
      let settled = false;
      const post = fetch(`${base}/api/pad/${room}/offers`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ sdp: offerSdp }),
        signal: stop.signal,
      })
        .catch(() => null)
        .finally(() => {
          settled = true;
        });
      await pause(oldPollStillHeld);
      expect(settled).toBe(false);
      stop.abort();
      await post;
    },
  );

  test.concurrent(
    "a game tab from before the change is held for minutes on each poll by the worker, without reaching the pairing room",
    async ({ expect }) => {
      const room = newRoom();
      const stop = new AbortController();
      let settled = false;
      const poll = fetch(`${base}/api/pad/${room}/offers?after=0`, {
        headers: { origin: "https://games.example.net" },
        signal: stop.signal,
      })
        .catch(() => null)
        .finally(() => {
          settled = true;
        });
      await pause(oldPollStillHeld);
      expect(settled).toBe(false);
      stop.abort();
      await poll;
    },
  );
});
