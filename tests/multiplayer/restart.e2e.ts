import { expect, type Locator, type Page } from "@playwright/test";
import { test, twoDriverRoom } from "../support/rival-browser.ts";

const loadTime = 240_000;
const qualifyingTime = 900_000;
const lfsCheckedOut = process.platform !== "linux";

interface Marked {
  beforeRestart?: boolean;
}

function body(page: Page): Locator {
  return page.locator("body");
}

function card(page: Page): Locator {
  return page.locator("[data-host-restart=root]");
}

async function mark(pages: Page[]): Promise<void> {
  for (const each of pages)
    await each.evaluate(() => {
      (window as Marked).beforeRestart = true;
    });
}

async function reloaded(pages: Page[]): Promise<void> {
  for (const each of pages)
    await expect
      .poll(
        () =>
          each
            .evaluate(() => (window as Marked).beforeRestart === true)
            .catch(() => true),
        { timeout: 60_000 },
      )
      .toBe(false);
}

async function raceTick(page: Page): Promise<number> {
  return Number(await body(page).getAttribute("data-race-tick"));
}

if (lfsCheckedOut) {
  test.describe("multiplayer restarts", () => {
    test.setTimeout(2_400_000);

    test("the host restarts qualifying and then the race for both drivers, the guest cannot, and both are told once who restarted it", async ({
      page,
      context,
      rival,
      baseURL,
    }) => {
      const { mate, guest } = await twoDriverRoom(
        { page, context, rival, baseURL },
        3,
      );
      const both = [page, mate];

      for (const each of both)
        await expect(body(each)).toHaveAttribute(
          "data-multiplayer-race",
          "session",
          { timeout: loadTime },
        );
      await mark(both);
      await mate.keyboard.press("Escape");
      await expect(card(mate)).toHaveCount(0);
      await page.keyboard.press("Escape");
      await expect(card(page)).toBeVisible();
      await expect(card(page).locator("h2")).toHaveText("Restart qualifying?");
      await page.keyboard.press("Enter");
      await reloaded(both);
      for (const each of both)
        await expect(each.locator("[data-garage=note]")).toContainText(
          "The host restarted qualifying for everyone.",
          { timeout: loadTime },
        );

      for (const each of both)
        await expect(each.locator("[data-grid=root]")).toBeVisible({
          timeout: qualifyingTime,
        });
      for (const each of both) await each.locator("[data-grid=go]").click();
      for (const each of both)
        await expect
          .poll(() => raceTick(each), { timeout: loadTime })
          .toBeGreaterThan(3000);

      await mark(both);
      await page.keyboard.press("Escape");
      await expect(card(page).locator("h2")).toHaveText("Restart the race?");
      await page.keyboard.press("Enter");
      await reloaded(both);
      for (const each of both) {
        await expect(each.locator("[data-hud=steward-title]")).toHaveText(
          "Race restarted",
          { timeout: loadTime },
        );
        await expect(each.locator("[data-hud=steward-detail]")).toHaveText(
          "The host restarted the race for everyone",
        );
      }
      for (const each of both)
        await expect(body(each)).toHaveAttribute(
          "data-multiplayer-race",
          "racing",
          { timeout: loadTime },
        );
      expect(await raceTick(mate)).toBeLessThan(3000);
      await guest.close();
    });
  });
}
