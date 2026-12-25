import { expect, type Page, test } from "@playwright/test";
import { PNG } from "pngjs";
import { countGpuObjects } from "../support/gpu-counters.ts";

declare global {
  interface Window {
    firstPage?: boolean;
  }
}

const ready = "[data-ready=root]";
const visible = 4;

async function openRace(page: Page): Promise<void> {
  await page.addInitScript(countGpuObjects);
  await page.addInitScript(() => {
    if (sessionStorage.getItem("opened")) return;
    sessionStorage.setItem("opened", "1");
    sessionStorage.setItem("revracers.autostart", "1");
    localStorage.setItem(
      "revracers.settings",
      JSON.stringify({ version: 2, session: "race", buildUp: false }),
    );
  });
  await page.goto("/?fullres", { waitUntil: "commit" });
  await onTheGrid(page);
  await page.evaluate(() => {
    window.firstPage = true;
  });
}

async function onTheGrid(page: Page): Promise<void> {
  await expect(page.locator(ready)).toBeVisible({ timeout: 360_000 });
  await expect(page.locator("body")).toHaveAttribute(
    "data-drive-status",
    "running",
  );
}

async function crash(page: Page): Promise<void> {
  await page.keyboard.press("Enter");
  await expect(page.locator(ready)).toBeHidden();
  await page.waitForTimeout(6000);
  await page.keyboard.down("ArrowUp");
  await expect
    .poll(
      async () =>
        Number(await page.locator('[data-hud="speed"]').textContent()),
      { timeout: 60_000, intervals: [50] },
    )
    .toBeGreaterThanOrEqual(175);
  await page.keyboard.down("ArrowLeft");
  await expect(page.locator("[data-hud=toast-title]")).toHaveText(
    /damage|puncture|failure/i,
    { timeout: 10_000 },
  );
  await page.keyboard.up("ArrowLeft");
  await page.keyboard.up("ArrowUp");
}

async function restart(page: Page): Promise<void> {
  await page.keyboard.press("Escape");
  await page.locator("[data-menu=start]").click();
  await onTheGrid(page);
}

async function picture(page: Page): Promise<PNG> {
  await page.waitForTimeout(1000);
  return PNG.sync.read(await page.screenshot({ animations: "disabled" }));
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
  test.setTimeout(480_000);

  test("a restart after a crash looks like a freshly loaded race, on the same page and with nothing more on the GPU", async ({
    page,
  }) => {
    await openRace(page);
    const fresh = await picture(page);
    await crash(page);
    await restart(page);
    expect(await page.evaluate(() => window.firstPage)).toBe(true);
    expect(changedShare(fresh, await picture(page))).toBeLessThan(0.001);

    const held = await page.evaluate(() => ({ ...window.gpuCounters }));
    await page.keyboard.press("Enter");
    await page.waitForTimeout(3000);
    await restart(page);
    expect(await page.evaluate(() => ({ ...window.gpuCounters }))).toEqual(
      held,
    );
  });

  test("a restart that cannot reset the session loads the page again", async ({
    page,
  }) => {
    await openRace(page);
    await page.keyboard.press("Enter");
    await expect(page.locator(ready)).toBeHidden();
    await page.locator(ready).evaluate((card) => {
      card.remove();
    });
    await restart(page);
    expect(await page.evaluate(() => window.firstPage)).toBeUndefined();
  });
}
