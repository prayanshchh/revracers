import { expect, type Page, test } from "@playwright/test";
import { pastSchool, seedPlayer } from "../support/player.ts";

async function speedAfter(page: Page, key: string, ms: number) {
  await page.keyboard.down(key);
  await page.waitForTimeout(ms);
  await page.keyboard.up(key);
  return Number(await page.locator('[data-hud="speed"]').textContent());
}

test("a key changed in Controls on the main menu drives the car, the old key stops, and the pause menu and button prompts show it", async ({
  page,
  context,
}) => {
  test.setTimeout(480_000);
  await seedPlayer(context);
  await pastSchool(context);
  await page.goto("/?intro=off");
  await page.mouse.move(1, 1);
  const hub = page.locator(".front-hub");
  await expect(hub).toBeVisible({ timeout: 60_000 });
  await hub.getByRole("button", { name: /Controls/ }).click();

  const accelerate = page.locator("[data-control=accelerate]");
  await expect(accelerate.locator("[data-slot='0']")).toHaveText("W");
  await expect(accelerate.locator("[data-slot='1']")).toHaveText("↑");
  await accelerate.locator("[data-slot='0']").click();
  await expect(accelerate.locator("[data-slot='0']")).toHaveText("Press a key");
  await page.keyboard.press("Escape");
  await expect(accelerate.locator("[data-slot='0']")).toHaveText("W");
  await expect(page.locator("[data-controls=screen]")).toBeVisible();

  await accelerate.locator("[data-slot='0']").click();
  await page.keyboard.press("i");
  await expect(accelerate.locator("[data-slot='0']")).toHaveText("I");

  const boost = page.locator("[data-control=boost]");
  await boost.locator("[data-slot='1']").click();
  await page.keyboard.press("s");
  await expect(boost.locator("[data-slot='1']")).toHaveText("S");
  await expect(page.locator("[data-control=brake] [data-slot='0']")).toHaveText(
    "—",
  );
  await expect(page.locator("[data-controls=status]")).toHaveText(
    "S moved here from Brake/Reverse.",
  );

  await page.keyboard.press("Escape");
  await expect(hub).toBeVisible();

  await page.evaluate(() => {
    localStorage.setItem(
      "revracers.settings",
      JSON.stringify({ session: "race", buildUp: false }),
    );
  });
  await page.goto("/?autostart=1", { waitUntil: "commit" });
  await page.waitForFunction(
    () => document.body.dataset["driveStatus"] === "running",
    null,
    { timeout: 360_000 },
  );
  await page.waitForTimeout(6000);
  await expect(
    page.locator(".help kbd[data-key='accelerate steerLeft brake steerRight']"),
  ).toHaveText("I A ↓ D");
  await expect(page.locator(".boost-prompt kbd")).toHaveText("M");

  expect(await speedAfter(page, "w", 2500)).toBeLessThan(3);
  expect(await speedAfter(page, "i", 6000)).toBeGreaterThan(60);

  await page.keyboard.press("Escape");
  await page
    .locator("[data-menu=tabs]")
    .getByRole("button", { name: "Controls" })
    .click();
  await expect(
    page.locator("[data-menu=body] [data-control=accelerate] [data-slot='0']"),
  ).toHaveText("I");
});
