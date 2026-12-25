import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { SteadyLine } from "../../apps/client/src/game/steady-line.ts";

const sockets: FakeSocket[] = [];

class FakeSocket extends EventTarget {
  static readonly OPEN = 1;
  readyState = 0;
  binaryType = "";
  closing = false;
  readonly sent: string[] = [];

  constructor(readonly url: string) {
    super();
    sockets.push(this);
  }

  send(text: string): void {
    this.sent.push(text);
  }

  close(): void {
    this.closing = true;
  }

  opened(): void {
    this.readyState = FakeSocket.OPEN;
    this.dispatchEvent(new Event("open"));
    this.says("welcome");
  }

  says(data: string | ArrayBuffer): void {
    this.dispatchEvent(new MessageEvent("message", { data }));
  }

  ends(wasClean: boolean, code = 1006): void {
    this.dispatchEvent(
      Object.assign(new Event("close"), { wasClean, code, reason: "" }),
    );
  }
}

function lastSocket(): FakeSocket {
  const socket = sockets.at(-1);
  if (!socket) throw new Error("no socket was opened");
  return socket;
}

function openLine() {
  const heard: string[] = [];
  let lost = 0;
  const line = new SteadyLine(
    { beat: 1000, answer: 6000, streamAnswer: 2500 },
    {
      text: (text) => {
        heard.push(text);
        line.settled();
      },
      lost: () => {
        lost += 1;
      },
      reopen: () => {
        line.connect("ws://room");
      },
    },
  );
  line.connect("ws://room");
  lastSocket().opened();
  return { line, heard, lost: () => lost };
}

function stream(socket: FakeSocket, ms: number): void {
  for (let at = 0; at < ms; at += 32) {
    socket.says(new ArrayBuffer(8));
    vi.advanceTimersByTime(32);
  }
}

describe("a multiplayer line whose network goes silent", () => {
  beforeEach(() => {
    sockets.length = 0;
    vi.useFakeTimers();
    vi.stubGlobal("window", globalThis);
    vi.stubGlobal("document", { hidden: false });
    vi.stubGlobal("addEventListener", () => undefined);
    vi.stubGlobal("WebSocket", FakeSocket);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  test("a stream that stops is replaced within 6 seconds without waiting for the old socket to close, and nothing the old socket does later is heard", () => {
    const { line, heard, lost } = openLine();
    const old = lastSocket();
    stream(old, 5000);
    vi.advanceTimersByTime(6000);
    expect(sockets).toHaveLength(2);
    expect(old.closing).toBe(true);
    expect(lost()).toBe(1);
    const fresh = lastSocket();
    expect(line.send({ type: "ready" })).toBe(false);
    fresh.opened();
    old.says("late");
    old.ends(false);
    vi.advanceTimersByTime(500);
    expect(heard).toEqual(["welcome", "welcome"]);
    expect(sockets).toHaveLength(2);
    expect(line.send({ type: "ready" })).toBe(true);
    expect(fresh.sent).toEqual(['{"type":"ready"}']);
  });

  test("a stream that stalls for 3 seconds again and again, and a quiet line whose pings are answered 5 seconds late, are both kept", () => {
    const { line } = openLine();
    const stalling = lastSocket();
    for (let k = 0; k < 10; k++) {
      stream(stalling, 1000);
      vi.advanceTimersByTime(3000);
    }
    expect(sockets).toHaveLength(1);
    line.close();

    openLine();
    const quiet = lastSocket();
    let answered = 0;
    for (let k = 0; k < 120; k++) {
      vi.advanceTimersByTime(1000);
      const asked = quiet.sent.length;
      if (asked > answered) {
        answered = asked;
        vi.advanceTimersByTime(5000);
        quiet.says("pong");
      }
    }
    expect(answered).toBeGreaterThan(10);
    expect(lastSocket()).toBe(quiet);
  });

  test("a line that turns out to be slow, not dead, is given longer each time until it is kept", () => {
    openLine();
    for (let k = 0; k < 20; k++) {
      const socket = lastSocket();
      stream(socket, 1000);
      vi.advanceTimersByTime(9000);
      if (socket.closing) {
        socket.ends(true, 1005);
        lastSocket().opened();
      }
    }
    expect(sockets.length).toBeLessThanOrEqual(5);
  });
});
