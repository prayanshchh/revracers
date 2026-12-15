import { afterEach, describe, expect, test, vi } from "vitest";
import {
  compactTrace,
  expandTrace,
  validTrace,
} from "../../apps/trace-codec.ts";
import { loadReference } from "../../apps/client/src/game/reference.ts";
import { api, driverOutbox } from "../../apps/client/src/game/api.ts";
import {
  encodeTrace,
  type PendingCall,
} from "../../apps/client/src/game/race-log.ts";

function lap(): string {
  let now = 0;
  const samples = Array.from({ length: 5479 }, (_, i) => {
    now += 0.0165 + 0.01 * Math.cos(i / 110);
    return now;
  });
  return encodeTrace(samples);
}

const trace = lap();
const full = { timeMs: 90_000, sectorsMs: [30_000, 30_000, 30_000], trace };
const path = "/api/references/hill-country/revracer-26";
const call: PendingCall = { method: "PUT", path, body: full };

describe("lap trace transfers", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  test("raw traces contain complete samples with any valid Base64 padding", () => {
    for (const n of [1, 2, 3, 75_000])
      expect(validTrace(encodeTrace(new Float32Array(n)))).toBe(true);
    for (const s of ["", "A", "AA==", "A===", "A".repeat(400_004)])
      expect(validTrace(s)).toBe(false);
  });

  test("a damaged old reference cannot prevent a race from loading", async () => {
    vi.stubGlobal("localStorage", {
      getItem: () => JSON.stringify({ ...full, trace: "AA==" }),
    });
    expect(await loadReference(null, "hill-country", "revracer-26")).toBeNull();
  });

  test("a 5479-sample lap takes less than a third of the original space", () => {
    const packed = compactTrace(trace);
    if (!packed) throw new Error("no compact trace");
    expect(packed.length).toBeLessThan(trace.length / 3);
    expect(expandTrace(packed)).toBe(trace);
  });

  test("preserves every bit across sign changes, missing times and wraparound", () => {
    const words = new Uint32Array(300);
    words.set([
      0, 0x80000000, 0x7fffffff, 0, 0xffffffff, 0x7fc00001, 0x7fc00002,
      0xff800000,
    ]);
    const base64 = Buffer.from(words.buffer).toString("base64");
    expect(expandTrace(compactTrace(base64) ?? "")).toBe(base64);
    expect(compactTrace(encodeTrace([1, 2, 3]))).toBeNull();
    expect(compactTrace("!".repeat(300))).toBeNull();
  });

  test.each(["", "!", "g", "///////", "ggggggE", "A".repeat(75_001)])(
    "rejects a malformed or oversized stream %#",
    (text) => {
      expect(expandTrace(text)).toBeNull();
    },
  );

  test("a saved upload survives a disconnect and retries in the original format on an older server", async () => {
    const data = new Map<string, string>();
    const key = "revracers.outbox.player";
    data.set(key, JSON.stringify([call]));
    vi.stubGlobal("localStorage", {
      getItem: (name: string) => data.get(name) ?? "k".repeat(43),
      setItem: (name: string, value: string) => {
        data.set(name, value);
      },
    });
    vi.stubGlobal("window", {
      addEventListener: vi.fn(),
      setInterval: vi.fn(),
    });
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(new Response("", { status: 400 }))
      .mockResolvedValueOnce(new Response("{}"));
    vi.stubGlobal("fetch", fetch);
    const outbox = driverOutbox("player");
    await outbox.flush();
    expect(outbox.pending).toBe(1);
    expect(data.get(key)).toBe(JSON.stringify([call]));
    await outbox.flush();
    expect(outbox.pending).toBe(0);
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(fetch.mock.calls[1]?.[1]?.body).toBe(
      JSON.stringify({
        timeMs: full.timeMs,
        sectorsMs: full.sectorsMs,
        traceDeltas: compactTrace(trace),
      }),
    );
    expect(fetch.mock.calls[2]?.[1]?.body).toBe(JSON.stringify(full));
  });

  test("the browser reads both versions of a server response", async () => {
    vi.stubGlobal("localStorage", { getItem: () => "k".repeat(43) });
    const bestSectorsMs = [29_000, 30_000, 30_000];
    const current = { ...full, bestSectorsMs };
    const { trace, ...rest } = current;
    vi.stubGlobal(
      "fetch",
      vi
        .fn<typeof globalThis.fetch>()
        .mockResolvedValueOnce(
          Response.json({
            reference: { ...rest, traceDeltas: compactTrace(trace) },
          }),
        )
        .mockResolvedValueOnce(Response.json({ reference: current })),
    );
    expect(await api.reference("hill-country", "revracer-26")).toEqual(current);
    expect(await api.reference("hill-country", "revracer-26")).toEqual(current);
  });

  test("a server without combined lap support still receives every record in order", async () => {
    const session = "/api/sessions/" + crypto.randomUUID();
    const lap = session + "/laps/1";
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(new Response("", { status: 404 }))

      .mockResolvedValue(new Response("{}"));
    vi.stubGlobal("fetch", fetch);
    vi.stubGlobal("localStorage", {
      getItem: (name: string) =>
        name === "revracers.player" ? "k".repeat(43) : null,
      setItem: vi.fn(),
    });
    vi.stubGlobal("window", {
      addEventListener: vi.fn(),
      setInterval: vi.fn(),
    });
    const outbox = driverOutbox("player");
    outbox.add({ ...call, path: session, body: {} });
    outbox.add({ ...call, path: lap, body: {} });
    outbox.add(call);
    await outbox.flush();
    expect(outbox.pending).toBe(0);
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([
      lap + "/record",
      session,
      lap,
      path,
    ]);
  });
});
