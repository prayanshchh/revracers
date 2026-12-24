import { expect, type Page, test } from "@playwright/test";
import { pastSchool, seedPlayer } from "../support/player.ts";
import { slowNetwork } from "../support/slow-network.ts";
import { startEvent } from "../support/race-event.ts";

interface LoadScreen {
  showing: boolean;
  received: number;
  total: number;
  bar: number;
  still: string;
  clip: string;
  circuit: string;
  music: string;
}

declare global {
  interface Window {
    loadBytesLog: string[];
  }
}

function logLoadBytes(): void {
  const log: string[] = [];
  window.loadBytesLog = log;
  new MutationObserver(() => {
    const text =
      document.querySelector("[data-testid=load-bytes]")?.textContent ?? "";
    if (text && text !== log.at(-1)) log.push(text);
  }).observe(document, { subtree: true, childList: true, characterData: true });
}

function music(page: Page): Promise<string> {
  return page.evaluate(() => document.body.dataset["music"] ?? "");
}

async function loadScreen(page: Page): Promise<LoadScreen> {
  const status = page.getByTestId("drive-status");
  const read = (selector: string, name: string) =>
    page
      .locator(selector)
      .first()
      .getAttribute(name, { timeout: 1_000 })
      .catch(() => null);
  const text = (selector: string) =>
    page.evaluate(
      (query) => document.querySelector(query)?.textContent ?? "",
      selector,
    );
  const drawn = await page.evaluate(() => {
    const still = document.querySelector<HTMLImageElement>(".show img");
    return (still?.naturalWidth ?? 0) > 0;
  });
  const clip = await page.evaluate(
    () =>
      Array.from(document.querySelectorAll<HTMLVideoElement>(".show video"))
        .find((film) => !film.paused && film.currentTime > 0)
        ?.getAttribute("src") ?? "",
  );
  const bytes = /([\d.]+) MB \/ ([\d.]+) MB/.exec(
    await text("[data-testid=load-bytes]"),
  );
  return {
    showing:
      (await status.isVisible()) &&
      (await page.locator(".status.showing").count()) === 1,
    received: Number(bytes?.[1] ?? 0),
    total: Number(bytes?.[2] ?? 0),
    bar: Number(await read("[data-testid=load-line]", "aria-valuenow")),
    still: drawn ? ((await read(".show img", "src")) ?? "") : "",
    clip,
    circuit: await text(".circuit .show-card h2"),
    music: await music(page),
  };
}

function rising(values: number[]): boolean {
  return values.every(
    (value, index) => index === 0 || value >= (values[index - 1] ?? 0),
  );
}

function watchTrailer(page: Page): string[] {
  const trailers: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname.startsWith("/intro/"))
      trailers.push(request.url());
  });
  return trailers;
}

test.describe("opening", () => {
  test.setTimeout(240_000);

  test("a returning driver opens on the hub with no trailer, to the intro music", async ({
    page,
    context,
  }) => {
    await seedPlayer(context);
    await pastSchool(context);
    const trailers = watchTrailer(page);
    await page.goto("/");
    await expect(page.locator(".front-hub")).toBeVisible({ timeout: 60_000 });
    await expect(page.locator("[data-school-still]")).toHaveCount(0);
    await expect.poll(() => music(page)).toBe("intro");
    expect(trailers).toEqual([]);
  });

  test("a returning driver sees racing footage before the game's main script has downloaded", async ({
    page,
    context,
  }) => {
    await pastSchool(context);
    let asked = false;
    let released = false;
    await page.route("**/assets/drive-*.js", async (route) => {
      asked = true;
      await new Promise((resolve) => setTimeout(resolve, 12_000));
      released = true;
      await route.continue().catch(() => undefined);
    });
    await page.goto("/", { waitUntil: "commit" });
    await expect
      .poll(async () => (await loadScreen(page)).still, { timeout: 8_000 })
      .toBe("/loading/reel.webp");
    expect(asked).toBe(true);
    expect(released).toBe(false);
  });

  if (process.platform !== "linux") {
    test("a returning driver's slow loads show racing footage at once, then the chosen circuit's own reel with a fresh count of a steady total and a lap that fills to the end", async ({
      page,
      context,
    }) => {
      test.setTimeout(420_000);
      await seedPlayer(context);
      await pastSchool(context);
      await page.addInitScript(logLoadBytes);
      await slowNetwork(page, 40);
      const trailers = watchTrailer(page);
      await page.goto("/");
      await expect
        .poll(async () => (await loadScreen(page)).still, { timeout: 30_000 })
        .toBe("/loading/reel.webp");
      await expect(page.locator(".front-hub")).toBeVisible({
        timeout: 180_000,
      });
      await page.getByRole("button", { name: /^Race/ }).click();
      await startEvent(page);
      await expect
        .poll(async () => (await loadScreen(page)).showing, {
          timeout: 30_000,
        })
        .toBe(true);

      const samples: LoadScreen[] = [];
      for (let second = 0; second < 300; second += 1) {
        const sample = await loadScreen(page);
        if (!sample.showing) break;
        if (sample.total > 0) samples.push(sample);
        await page.waitForTimeout(1000);
      }

      expect(samples.length).toBeGreaterThan(10);
      expect(samples[0]?.received).toBeLessThan((samples[0]?.total ?? 0) / 2);
      expect(samples[0]?.bar).toBeLessThan(50);
      expect(new Set(samples.map((sample) => sample.circuit))).toEqual(
        new Set(["Austin"]),
      );
      const clips = samples.map((sample) => sample.clip).filter(Boolean);
      expect(clips.length).toBeGreaterThan(samples.length * 0.75);
      expect(new Set(clips).size).toBeGreaterThan(1);
      expect(samples.every((sample) => sample.music === "menu")).toBe(true);
      expect(rising(samples.map((sample) => sample.received))).toBe(true);
      expect(rising(samples.map((sample) => sample.bar))).toBe(true);
      const totals = samples.map((sample) => sample.total);
      expect(Math.max(...totals)).toBeGreaterThan(50);
      expect(Math.max(...totals) / Math.min(...totals)).toBeLessThan(1.1);
      const counted = await page.evaluate(() => window.loadBytesLog.at(-1));
      const [, received, total] =
        /([\d.]+) MB \/ ([\d.]+) MB/.exec(counted ?? "") ?? [];
      expect(received).toBeDefined();
      expect(received).toBe(total);
      expect(trailers).toEqual([]);

      await page.waitForFunction(
        () => document.body.dataset["driveStatus"] === "running",
      );
    });
  }
});
