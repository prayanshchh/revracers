import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const base = "https://example.org/assets/";
const files = Array.from({ length: 12 }, (_, i) => `${base}file-${String(i)}`);

type Answer = (href: string) => Response;

const works: Answer = () => new Response("contents");
const down: Answer = () => {
  throw new TypeError("Failed to fetch");
};
const breaksOff: Answer = () =>
  new Response(
    new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(Buffer.from("cont"));
      },
      pull(controller) {
        controller.error(new TypeError("network error"));
      },
    }),
  );

function browser() {
  const saved = new Set<string>();
  const asked: string[] = [];
  const events = new EventTarget();
  const network = { answer: works };
  const sizes = Object.fromEntries(
    files.map((href) => [new URL(href).pathname, 8]),
  );
  vi.stubGlobal("location", new URL("https://example.org/"));
  vi.stubGlobal("document", {
    querySelector: (selector: string) =>
      selector === "[data-asset-sizes]"
        ? { textContent: JSON.stringify(sizes) }
        : null,
  });
  vi.stubGlobal("addEventListener", events.addEventListener.bind(events));
  vi.stubGlobal("caches", {
    open: () =>
      Promise.resolve({
        keys: () => Promise.resolve([...saved].map((url) => ({ url }))),
        match: (href: string) =>
          Promise.resolve(saved.has(href) ? new Response("contents") : null),
        put: async (href: string, response: Response) => {
          await response.arrayBuffer();
          saved.add(href);
        },
      }),
  });
  vi.stubGlobal("fetch", (input: RequestInfo | URL) => {
    const href = input instanceof Request ? input.url : String(input);
    asked.push(href);
    return new Promise<Response>((resolve) => {
      resolve(network.answer(href));
    });
  });
  return { saved, asked, events, network };
}

function pass(seconds: number): Promise<unknown> {
  return vi.advanceTimersByTimeAsync(seconds * 1000);
}

describe("saving a race's files while the player is in the menus", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  async function store() {
    const page = browser();
    const { demand, warm } =
      await import("../../apps/client/src/game/asset-store.ts");
    return { ...page, demand, warm };
  }

  test("a dropped connection only delays the saving, however long it lasts", async () => {
    const { saved, asked, network, warm } = await store();
    network.answer = (href) =>
      asked.length <= 3 ? breaksOff(href) : down(href);
    warm(files);
    await pass(600);
    expect(saved.size).toBe(0);
    expect(asked.length).toBeLessThan(90);
    network.answer = works;
    await pass(31);
    expect([...saved].sort()).toEqual([...files].sort());
  });

  test("the browser coming back online resumes the saving at once", async () => {
    const { saved, events, network, warm } = await store();
    network.answer = down;
    warm(files);
    await pass(600);
    network.answer = works;
    events.dispatchEvent(new Event("online"));
    await pass(0);
    expect(saved.size).toBe(files.length);
  });

  test.each([404, 503])(
    "a server answering %i is asked three times per file, and once more when the player picks the race again",
    async (status) => {
      const { saved, asked, network, warm } = await store();
      const refused = files.slice(0, 2);
      network.answer = (href) =>
        refused.includes(href) ? new Response(null, { status }) : works(href);
      const asks = () => refused.map((href) => count(asked, href));
      warm(files);
      await pass(0);
      expect(asks()).toEqual([1, 1]);
      await pass(3600);
      expect(saved.size).toBe(files.length - refused.length);
      expect(asks()).toEqual([3, 3]);
      network.answer = works;
      warm(files);
      await pass(31);
      expect(saved.size).toBe(files.length);
      expect(asks()).toEqual([4, 4]);
    },
  );

  test("a race that starts during an outage gets its files without waiting, and nothing else is fetched", async () => {
    const { saved, asked, network, warm, demand } = await store();
    const [needed = ""] = files;
    network.answer = down;
    warm(files);
    await pass(60);
    network.answer = works;
    demand([needed]);
    const before = asked.length;
    expect(await (await fetch(needed)).text()).toBe("contents");
    await pass(600);
    expect(asked.slice(before)).toEqual([needed]);
    expect([...saved]).toEqual([needed]);
  });
});

function count(asked: string[], href: string): number {
  return asked.filter((each) => each === href).length;
}
