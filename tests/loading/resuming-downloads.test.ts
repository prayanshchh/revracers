import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const mebibyte = 1024 * 1024;
const road = "https://example.org/assets/road-abc.webp";
const pieceAddress = /^(.*\.webp)\.(\d+)\.part$/;
const pieceBytes = 2 * mebibyte;
const contents = new Uint8Array(7 * mebibyte + 123);
for (let at = 0; at < contents.length; at += 1)
  contents[at] = (at * 31 + (at >> 11)) & 255;

type Answer = (href: string) => Response;

function sends(bytes: Uint8Array, breakAt = Infinity): Response {
  let at = 0;
  return new Response(
    new ReadableStream<Uint8Array>({
      pull(controller) {
        if (at >= breakAt) controller.error(new TypeError("network error"));
        else if (at >= bytes.length) controller.close();
        else controller.enqueue(bytes.slice(at, (at += 300_000)));
      },
    }),
    { headers: { "content-type": "image/webp" } },
  );
}

const works: Answer = (href) => {
  const start = pieceAddress.exec(href)?.[2];
  if (start === undefined) return sends(contents);
  return sends(contents.subarray(Number(start), Number(start) + pieceBytes));
};
const down: Answer = () => {
  throw new TypeError("Failed to fetch");
};

function breaksOnce(at: number, after: Answer = works): Answer {
  let broken = false;
  return (href) => {
    if (broken) return after(href);
    broken = true;
    return sends(contents, at);
  };
}

function diskOf(room = Infinity) {
  const files = new Map<string, Uint8Array>();
  const cache = {
    keys: () => Promise.resolve([...files.keys()].map((url) => ({ url }))),
    match: (href: string) => {
      const bytes = files.get(href);
      return Promise.resolve(bytes && new Response(bytes.slice()));
    },
    put: async (href: string, response: Response) => {
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (files.size >= room)
        throw new DOMException("full", "QuotaExceededError");
      files.set(href, bytes);
    },
    delete: (href: string) => Promise.resolve(files.delete(href)),
  };
  return { files, cache };
}

async function visit(answer: Answer, disk: ReturnType<typeof diskOf> | null) {
  vi.resetModules();
  const asked: string[] = [];
  const sizes = { [new URL(road).pathname]: contents.length };
  vi.stubGlobal("location", new URL("https://example.org/"));
  vi.stubGlobal("addEventListener", () => undefined);
  vi.stubGlobal("document", {
    querySelector: (selector: string) =>
      selector === "[data-asset-sizes]"
        ? { textContent: JSON.stringify(sizes) }
        : null,
  });
  vi.stubGlobal("caches", {
    open: () =>
      disk
        ? Promise.resolve(disk.cache)
        : Promise.reject(new DOMException("no storage", "SecurityError")),
  });
  vi.stubGlobal("fetch", (input: RequestInfo | URL) => {
    const href = input instanceof Request ? input.url : String(input);
    asked.push(href);
    return new Promise<Response>((resolve) => {
      resolve(answer(href));
    });
  });
  await import("../../apps/client/src/game/asset-store.ts");
  return { asked };
}

async function load(): Promise<Uint8Array> {
  const response = await fetch(road);
  return new Uint8Array(await response.arrayBuffer());
}

async function passing<T>(work: Promise<T>, seconds: number): Promise<T> {
  work.catch(() => undefined);
  await vi.advanceTimersByTimeAsync(seconds * 1000);
  return work;
}

function expectWhole(bytes: Uint8Array): void {
  expect(Buffer.compare(bytes, contents)).toBe(0);
}

describe("a big file on a connection that breaks", () => {
  beforeEach(() => {
    vi.useFakeTimers({
      toFake: ["setTimeout", "clearTimeout", "performance"],
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  test("goes on from the break instead of starting again", async () => {
    const { asked } = await visit(breaksOnce(5 * mebibyte), diskOf());
    expectWhole(await passing(load(), 5));
    expect(asked).toEqual([
      road,
      `${road}.${String(2 * pieceBytes)}.part`,
      `${road}.${String(3 * pieceBytes)}.part`,
    ]);
  });

  test("goes on after the page is loaded again, and is then complete without the network", async () => {
    const disk = diskOf();
    await visit(breaksOnce(5 * mebibyte, down), disk);
    void load().catch(() => undefined);
    await vi.advanceTimersByTimeAsync(5000);
    const second = await visit(works, disk);
    expectWhole(await passing(load(), 5));
    expect(second.asked).toEqual([
      `${road}.${String(2 * pieceBytes)}.part`,
      `${road}.${String(3 * pieceBytes)}.part`,
    ]);
    const third = await visit(down, disk);
    expectWhole(await passing(load(), 0));
    expect(third.asked).toEqual([]);
  });

  test("survives a minute without any connection", async () => {
    const start = performance.now();
    const back: Answer = (href) =>
      performance.now() - start < 60_000 ? down(href) : works(href);
    await visit(breaksOnce(mebibyte, back), diskOf());
    expectWhole(await passing(load(), 70));
  });

  test("fails when the server never comes back", async () => {
    const { asked } = await visit(breaksOnce(mebibyte, down), diskOf());
    await expect(passing(load(), 100)).rejects.toThrow("Failed to fetch");
    const tries = asked.length;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(asked).toHaveLength(tries);
  });

  test.each([
    ["nothing", () => new Response(null, { status: 404 })],
    ["the game's page", () => new Response("<!doctype html>")],
  ])(
    "is still complete when the server answers a piece with %s",
    async (_, wrong) => {
      const host: Answer = (href) =>
        pieceAddress.test(href) ? wrong() : works(href);
      await visit(breaksOnce(5 * mebibyte, host), diskOf());
      expectWhole(await passing(load(), 5));
    },
  );

  test("works in a browser that cannot save files", async () => {
    await visit(breaksOnce(5 * mebibyte), null);
    expectWhole(await passing(load(), 5));
  });

  test("a full disk does not stop the game or keep half a file", async () => {
    const disk = diskOf(2);
    await visit(works, disk);
    expectWhole(await passing(load(), 5));
    await vi.advanceTimersByTimeAsync(1000);
    expect(disk.files.size).toBe(0);
  });

  test("a file saved whole by an earlier version of the game is used as it is", async () => {
    const disk = diskOf();
    disk.files.set(road, contents);
    const { asked } = await visit(down, disk);
    expectWhole(await passing(load(), 0));
    expect(asked).toEqual([]);
  });
});
