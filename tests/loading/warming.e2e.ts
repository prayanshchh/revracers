import { expect, type Page, test } from "@playwright/test";
import type { AssetGroup } from "../../apps/client/src/game/packed-files.ts";
import { pastSchool, seedPlayer } from "../support/player.ts";
import { startEvent } from "../support/race-event.ts";
import { slowNetwork } from "../support/slow-network.ts";

interface Timed {
  runningAt?: number;
}

const lfsCheckedOut = process.platform !== "linux";
const roadFile = /\/assets\/road-[\w-]+\.glb$/;
const teamCar = /\/assets\/lod-[\w-]+\.glb$/;
const fullCar = /\/assets\/car-[\w-]+\.glb$/;
const raceFile =
  /\/assets\/[^/]+\.(?:glb|hdr|bin|xml|txt|json|jpg|png|webp|pave|pack)$/;
const gridPortrait = /\/assets\/portrait-[\w-]+\.webp$/;
const savedFirst = [
  roadFile,
  /\/assets\/circuit-env-[\w-]+\.hdr$/,
  fullCar,
  /\/assets\/tyre-condition-[\w-]+\.webp$/,
  /\/assets\/terrain_albedo-[\w-]+\.jpg$/,
];

function pathOf(url: string): string {
  return new URL(url).pathname;
}

async function openHub(page: Page): Promise<void> {
  await page.goto("/?intro=off");
  await expect(page.locator(".front-hub")).toBeVisible({ timeout: 60_000 });
}

async function running(page: Page): Promise<void> {
  await page.waitForFunction(
    () => document.body.dataset["driveStatus"] === "running",
    null,
    { timeout: 240_000 },
  );
}

async function noteRunning(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const watch = new MutationObserver(() => {
      if (document.body.dataset["driveStatus"] !== "running") return;
      (window as unknown as Timed).runningAt = performance.now();
      watch.disconnect();
    });
    document.addEventListener("DOMContentLoaded", () => {
      watch.observe(document.body, { attributeFilter: ["data-drive-status"] });
    });
  });
}

function saved(page: Page): Promise<string[]> {
  return page.evaluate(async () =>
    (await (await caches.open("revracers-assets")).keys()).map(
      (request) => new URL(request.url).pathname,
    ),
  );
}

async function savePreviousGrid(page: Page): Promise<string> {
  const scripts = /\/assets\/[^/]+\.js$/;
  await page.route(scripts, (route) => route.abort());
  await page.goto("/?intro=off");
  await page.unroute(scripts);
  return page.evaluate(async () => {
    const groups = JSON.parse(
      document.querySelector("[data-asset-groups]")?.textContent ?? "[]",
    ) as AssetGroup[];
    const grid = groups.find(({ file }) => file.startsWith("grid-"));
    if (!grid) throw new Error("missing race grid");
    const kept = await caches.open("revracers-assets");
    await kept.addAll(
      Object.keys(grid.ranges).map((name) => `/assets/${name}`),
    );
    return `/assets/${grid.file}`;
  });
}

function askedBetween(page: Page, from: number): Promise<string[]> {
  return page.evaluate((start) => {
    const end = (window as unknown as Timed).runningAt ?? Infinity;
    return performance
      .getEntriesByType("resource")
      .filter((entry) => entry.startTime >= start && entry.startTime <= end)
      .map((entry) => new URL(entry.name).pathname);
  }, from);
}

test.describe("saving the race's files ahead of the race", () => {
  test.setTimeout(420_000);

  if (lfsCheckedOut) {
    test("a driver who saved the previous race grid can use the new bundle without downloading it", async ({
      page,
      context,
    }) => {
      await seedPlayer(context);
      await pastSchool(context);
      const grid = await savePreviousGrid(page);
      const asked: string[] = [];
      page.on("request", (request) => {
        const path = pathOf(request.url());
        if (path === grid || teamCar.test(path)) asked.push(path);
      });
      await page.goto("/?intro=off&debug=1&autostart=1&track=neon-boulevard");
      await running(page);
      await expect.poll(() => saved(page)).toContain(grid);
      expect(asked).toEqual([]);
    });

    test("Data Saver skips paint for a late showroom car and loads the whole race on Start", async ({
      page,
      context,
    }) => {
      await seedPlayer(context);
      await pastSchool(context);
      await page.addInitScript(() => {
        Object.defineProperty(navigator, "connection", {
          value: { saveData: true },
        });
      });
      const roads: string[] = [];
      const grids: string[] = [];
      const models: string[] = [];
      const paint: string[] = [];
      let resume: () => void = () => undefined;
      const hold = new Promise<void>((resolve) => {
        resume = resolve;
      });
      await page.route(
        fullCar,
        async (route) => {
          await hold;
          await route.continue();
        },
        { times: 1 },
      );
      page.on("request", (request) => {
        const path = pathOf(request.url());
        if (roadFile.test(path)) roads.push(path);
        if (/\/grid-[\w-]+\.bin$/.test(path)) grids.push(path);
        if (fullCar.test(path)) models.push(path);
        if (/\/(?:glove|wheel-face|bump)-[\w-]+\.jpg$/.test(path))
          paint.push(path);
      });
      await openHub(page);
      await expect(page.locator(".front-car-loading")).toHaveCount(0, {
        timeout: 120_000,
      });
      await expect.poll(() => models.length, { timeout: 30_000 }).toBe(1);
      await page.getByRole("button", { name: /^Race/ }).click();
      await expect(page.locator(".ev-circuits")).toBeVisible();
      const arrived = page.waitForResponse(fullCar);
      resume();
      await (await arrived).finished();
      await page.waitForLoadState("networkidle");
      expect(paint).toHaveLength(0);
      await page.locator("[data-event=next]").click();
      await page.locator("[data-event=next]").click();
      await expect(page.locator(".ev-settings")).toBeVisible();
      expect(roads).toHaveLength(0);
      expect(grids).toHaveLength(0);
      await page.locator("[data-event=start]").click();
      await running(page);
      expect(roads).toHaveLength(1);
      expect(grids).toHaveLength(1);
      expect(paint.length).toBeGreaterThan(0);
    });

    test("a night race downloads the grid once and skips daylight and other circuits", async ({
      page,
      context,
    }) => {
      await seedPlayer(context);
      await pastSchool(context);
      const paths: string[] = [];
      page.on("request", (request) => {
        paths.push(pathOf(request.url()));
      });
      await page.goto("/?intro=off&debug=1&autostart=1&track=neon-boulevard");
      await running(page);
      await expect
        .poll(() => paths.some((p) => /\/asphalt_track_normal-/.test(p)))
        .toBe(true);
      for (const pattern of [
        /\/grid-[\w-]+\.bin$/,
        /\/surface-[\w-]+\.pack$/,
        /\.pave$/,
      ])
        expect(paths.filter((path) => pattern.test(path))).toHaveLength(1);
      expect(
        paths.filter(
          (path) =>
            roadFile.test(path) ||
            teamCar.test(path) ||
            /\.(?:hdr|track)$|\/pavement-.*\.png$|\/(?:dune-bay|hill-country|monza)-|\/__phone\/site/.test(
              path,
            ),
        ),
      ).toEqual([]);
    });

    test("the hub shows the driver's own car without waiting for the other ten teams' cars", async ({
      page,
      context,
    }) => {
      await seedPlayer(context);
      await pastSchool(context);
      await slowNetwork(page, 20);
      const arrived = new Set<string>();
      page.on("requestfinished", (request) => {
        const path = pathOf(request.url());
        if (teamCar.test(path)) arrived.add(path);
      });
      await openHub(page);
      await expect(page.locator(".front-car-loading")).toHaveCount(0, {
        timeout: 120_000,
      });
      expect(arrived.size).toBeGreaterThanOrEqual(1);
      expect(arrived.size).toBeLessThanOrEqual(2);
    });

    test("the circuit starts downloading while the driver is still in the menus, and a file that is still arriving when the race needs it is not downloaded twice", async ({
      page,
      context,
    }) => {
      await seedPlayer(context);
      await pastSchool(context);
      await slowNetwork(page, 60);
      const roads: string[] = [];
      page.on("request", (request) => {
        const path = pathOf(request.url());
        if (roadFile.test(path)) roads.push(path);
      });
      await openHub(page);
      await expect.poll(() => roads.length, { timeout: 60_000 }).toBe(1);
      await page.getByRole("button", { name: /^Race/ }).click();
      await startEvent(page);
      await running(page);
      expect(roads).toHaveLength(1);
    });

    test("once the menus have saved the race's files, pressing Start asks the network for none of them", async ({
      page,
      context,
    }) => {
      await seedPlayer(context);
      await pastSchool(context);
      await noteRunning(page);
      await openHub(page);
      await expect
        .poll(
          async () => {
            const paths = await saved(page);
            return savedFirst.every((file) =>
              paths.some((path) => file.test(path)),
            );
          },
          { timeout: 240_000, intervals: [1000] },
        )
        .toBe(true);
      let count = -1;
      await expect
        .poll(
          async () => {
            const now = (await saved(page)).length;
            const steady = now === count;
            count = now;
            return steady;
          },
          { timeout: 240_000, intervals: [3000] },
        )
        .toBe(true);
      await page.getByRole("button", { name: /^Race/ }).click();
      await expect(page.locator(".ev-circuits")).toBeVisible();
      await page.locator("[data-event=next]").click();
      await page.locator("[data-event=next]").click();
      await expect(page.locator(".ev-settings")).toBeVisible();
      const pressed = await page.evaluate(() => performance.now());
      await page.locator("[data-event=start]").click();
      await running(page);
      const asked = await askedBetween(page, pressed);
      expect(
        asked.filter((path) => raceFile.test(path) && !gridPortrait.test(path)),
      ).toEqual([]);
    });
  }
});
