import { expect, type Page, test } from "@playwright/test";
import { PNG } from "pngjs";
import { drawnObjects } from "../support/drawn-objects.ts";
import { countGpuObjects } from "../support/gpu-counters.ts";
import { stillClock } from "../support/still-clock.ts";

const visible = 4;
const moments = [1, 59, 300];

async function openRace(page: Page, still = false): Promise<void> {
  await stillClock(page, still);
  await page.addInitScript(countGpuObjects);
  await page.addInitScript(() => {
    localStorage.setItem(
      "revracers.settings",
      JSON.stringify({ version: 2, session: "race", buildUp: false }),
    );
  });
  await page.goto("/?autostart=1&autopilot&debug&fullres", {
    waitUntil: "commit",
  });
}

async function racing(page: Page): Promise<void> {
  const status = page.locator("body");
  await expect(status).toHaveAttribute(
    "data-drive-status",
    /^(running|error)$/,
    { timeout: 360_000 },
  );
  await expect(status).toHaveAttribute("data-drive-status", "running");
}

async function crash(page: Page): Promise<void> {
  await page.waitForTimeout(12_000);
  await page.keyboard.down("ArrowUp");
  await page.evaluate(() => {
    window.f1Debug?.engine.autopilot(false);
  });
  await page.waitForTimeout(3000);
  await page.keyboard.down("ArrowLeft");
  await expect(page.locator("[data-hud=toast-title]")).toHaveText(
    /damage|puncture|failure/i,
    { timeout: 20_000 },
  );
  await page.waitForTimeout(3000);
  await page.keyboard.up("ArrowLeft");
  await page.keyboard.up("ArrowUp");
}

async function restart(page: Page): Promise<void> {
  await page.keyboard.press("Escape");
  await page.locator("[data-menu=start]").click();
}

async function pictures(page: Page): Promise<PNG[]> {
  const shots: PNG[] = [];
  for (const frames of moments) {
    await page.evaluate((count) => window.stillClock.run(count), frames);
    shots.push(
      PNG.sync.read(await page.screenshot({ animations: "disabled" })),
    );
  }
  return shots;
}

function changedShare(a: PNG, b: PNG): number {
  let changed = 0;
  for (let at = 0; at < a.data.length; at += 4)
    if (
      [0, 1, 2].some(
        (k) =>
          Math.abs((a.data[at + k] ?? 0) - (b.data[at + k] ?? 0)) > visible,
      )
    )
      changed++;
  return changed / (a.width * a.height);
}

if (process.platform !== "linux") {
  test.setTimeout(600_000);

  test("a race restarted after a crash looks like a freshly loaded one, on the same page", async ({
    context,
  }) => {
    const first = await context.newPage();
    await openRace(first, true);
    await racing(first);
    const fresh = await pictures(first);
    const freshObjects = await drawnObjects(first);
    await first.close();

    const page = await context.newPage();
    await openRace(page);
    await racing(page);
    await crash(page);
    const reloads: string[] = [];
    page.on("domcontentloaded", () => reloads.push(page.url()));
    await page.evaluate(() => {
      window.stillClock.freezeNextRace();
    });
    await restart(page);
    await racing(page);
    const again = await pictures(page);
    expect(reloads).toEqual([]);
    expect(await drawnObjects(page)).toEqual(freshObjects);
    expect(
      fresh.map((shot, i) => changedShare(shot, again[i] ?? shot)),
    ).toEqual(moments.map(() => expect.closeTo(0, 3)));
  });

  test("restarting again and again puts nothing more on the GPU or the page", async ({
    page,
  }) => {
    await openRace(page);
    await racing(page);
    const held = [];
    for (let i = 0; i < 4; i++) {
      await page.waitForTimeout(2000);
      await restart(page);
      await expect(page.locator("[data-menu=root]")).toBeHidden();
      await racing(page);
      held.push(
        await page.evaluate(() => ({
          buffers: window.gpuCounters.buffers,
          roots: document.body.childElementCount,
        })),
      );
    }
    expect(held.slice(2)).toEqual([held[1], held[1]]);
  });

  test("a restart that cannot reset the session loads the page again", async ({
    page,
  }) => {
    await openRace(page);
    await racing(page);
    await page.waitForTimeout(2000);
    const loaded = page.waitForEvent("domcontentloaded", { timeout: 30_000 });
    await page.locator("[data-results=root]").evaluate((results) => {
      results.remove();
    });
    await restart(page);
    await expect(loaded).resolves.toBeDefined();
    await racing(page);
  });
}
