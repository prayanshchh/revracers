import path from "node:path";
import { afterAll, beforeAll, describe, test } from "vitest";
import { type Entrant, newRoomCode } from "../../apps/api/src/lobby.ts";
import { repoRoot } from "../support/repo.ts";
import {
  type DevWorker,
  startWorker,
  stopWorker,
} from "../support/wrangler-dev.ts";

const roomSleeps = 13_000;
const beat = 2_000;
const dropNoticed = 75_000;

const settings = {
  track: "hill-country",
  session: "race",
  qualifying: "skip",
  rivalLaps: "simulate",
  compound: "medium",
  tyreWear: "real",
  startType: "standing",
  timeOfDay: "from track",
  clouds: "no cloud",
  rain: "none",
  season: "now",
  laps: 5,
  difficulty: 60,
  weatherSeed: 3,
  buildUp: false,
};

interface View {
  type: string;
  seq: number;
  you: string;
  room: {
    hostId: string | null;
    members: { id: string; connected: boolean }[];
  };
}

interface Line {
  views: View[];
  pongs: () => number;
  socket: WebSocket;
  until: (check: (view: View) => boolean, within?: number) => Promise<View>;
}

let serial = 0;

function entrant(): Entrant {
  serial += 1;
  return {
    id: `worker-driver-${String(serial)}-${String(Date.now())}`,
    firstName: "Kai",
    lastName: `Driver${String(serial)}`,
    nationality: "NZ",
    number: serial,
    team: `team-${String(serial)}`,
  };
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("race lobby durable object under wrangler dev", () => {
  let worker: DevWorker | undefined;
  let base = "";

  beforeAll(async () => {
    worker = startWorker("lobby-worker-test", {
      main: path.join(repoRoot, "apps/worker/test/lobby-entry.ts"),
      durable_objects: {
        bindings: [{ name: "LOBBIES", class_name: "RaceLobby" }],
      },
      migrations: [{ tag: "v1", new_sqlite_classes: ["RaceLobby"] }],
    });
    base = await worker.address;
  });

  afterAll(() => {
    stopWorker(worker);
  });

  const post = async (code: string, action: string, body: object) => {
    const response = await fetch(`${base}/rooms/${code}/${action}`, {
      method: "POST",
      body: JSON.stringify(body),
    });
    return (await response.json()) as Record<string, unknown>;
  };

  const open = async (host: Entrant) => {
    const code = newRoomCode();
    const { created } = await post(code, "create", { entrant: host, settings });
    if (created !== true) throw new Error("the room was not created");
    return code;
  };

  const connect = async (code: string, driver: Entrant): Promise<Line> => {
    const { ticket } = await post(code, "ticket", { entrant: driver });
    if (typeof ticket !== "string") throw new Error("no ticket");
    const socket = new WebSocket(
      `${base.replace(/^http/, "ws")}/api/rooms/${code}/socket?ticket=${ticket}`,
    );
    const views: View[] = [];
    let pongs = 0;
    socket.addEventListener("message", (event) => {
      const text = String(event.data);
      if (text === "pong") pongs += 1;
      else views.push(JSON.parse(text) as View);
    });
    await new Promise((resolve, reject) => {
      socket.addEventListener("open", resolve);
      socket.addEventListener("error", reject);
    });
    const until = async (check: (view: View) => boolean, within = 3000) => {
      for (let waited = 0; waited <= within; waited += 50) {
        const found = views.findLast(
          (view) => view.type === "lobby" && check(view),
        );
        if (found) return found;
        await pause(50);
      }
      throw new Error(`never heard it; heard ${JSON.stringify(views)}`);
    };
    return { views, pongs: () => pongs, socket, until };
  };

  const ids = (view: View) => view.room.members.map((member) => member.id);

  test.concurrent(
    "the lobby sleeps while its drivers stay connected and send heartbeats, and a driver joining wakes it with every seat, the host and each socket's driver intact",
    async ({ expect }) => {
      const host = entrant();
      const guest = entrant();
      const code = await open(host);
      const hostLine = await connect(code, host);
      const guestLine = await connect(code, guest);
      const before = await hostLine.until(
        (view) => view.room.members.length === 2,
      );
      expect(ids(before)).toEqual([host.id, guest.id]);

      const beats = setInterval(() => {
        hostLine.socket.send("ping");
        guestLine.socket.send("ping");
      }, beat);
      await pause(roomSleeps);
      clearInterval(beats);
      expect(hostLine.pongs()).toBe(Math.floor(roomSleeps / beat));
      expect(guestLine.pongs()).toBe(Math.floor(roomSleeps / beat));

      const late = entrant();
      const lateLine = await connect(code, late);
      const woken = await hostLine.until(
        (view) => view.room.members.length === 3,
      );
      expect(woken.seq - before.seq).toBeGreaterThan(1_000);
      expect(ids(woken)).toEqual([host.id, guest.id, late.id]);
      expect(woken.room.hostId).toBe(host.id);
      expect(woken.you).toBe(host.id);
      const guestView = await guestLine.until(
        (view) => view.room.members.length === 3,
      );
      expect(guestView.you).toBe(guest.id);
      expect(guestView.room.members.every((member) => member.connected)).toBe(
        true,
      );
      expect((await lateLine.until(() => true)).you).toBe(late.id);
      for (const line of [hostLine, guestLine, lateLine]) line.socket.close();
    },
  );

  test.concurrent(
    "a driver whose connection drops is removed by the room's own alarm a minute later, and the host passes to the driver who stayed",
    async ({ expect }) => {
      const host = entrant();
      const guest = entrant();
      const code = await open(host);
      const hostLine = await connect(code, host);
      const guestLine = await connect(code, guest);
      await guestLine.until((view) => view.room.members.length === 2);
      const dropped = Date.now();
      hostLine.socket.close();
      const away = await guestLine.until(
        (view) => view.room.members[0]?.connected === false,
      );
      expect(away.room.hostId).toBe(host.id);
      const after = await guestLine.until(
        (view) => view.room.members.length === 1,
        dropNoticed,
      );
      expect(Date.now() - dropped).toBeGreaterThanOrEqual(59_000);
      expect(ids(after)).toEqual([guest.id]);
      expect(after.room.hostId).toBe(guest.id);
      guestLine.socket.close();
    },
  );
});
