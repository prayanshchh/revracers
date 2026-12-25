import {
  type BrowserContext,
  expect,
  type Locator,
  type Page,
} from "@playwright/test";
import { countSubmits, drawnFrames } from "../support/drawn-frames.ts";
import { seedPlayer } from "../support/player.ts";
import { startEvent } from "../support/race-event.ts";
import { startWithGuest, test } from "../support/rival-browser.ts";

const linkCode = /\/race\/([23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6})$/;
const fast = "bot=4&botpace=0.85";
const slow = "bot=4&botpace=0.6";
const loadTime = 240_000;
const sessionTime = 600_000;
const lfsCheckedOut = process.platform !== "linux";

function body(page: Page): Locator {
  return page.locator("body");
}

function garageRow(page: Page, name: string): Locator {
  return page.locator("[data-garage=rows] tr", { hasText: name });
}

async function expectOneSession(page: Page): Promise<void> {
  await expect(page.locator("[data-garage=title]")).toHaveText("Qualifying");
  await expect(page.locator("[data-garage=note]")).toContainText(
    "Qualifying: one 3-minute session.",
  );
  for (const name of ["Rao", "Sato"])
    await expect(garageRow(page, name).locator(".state")).toHaveText("Garage");
  await expect(page.locator("[data-garage=rows] tr")).toHaveCount(2);
}

async function hostRace(page: Page, context: BrowserContext): Promise<string> {
  await seedPlayer(context);
  await page.addInitScript(countSubmits);
  await page.goto(`/?intro=off&${fast}`);
  await page.mouse.move(1, 1);
  await expect(page.locator(".front-hub")).toBeVisible({ timeout: 60_000 });
  await page.getByRole("button", { name: /Multiplayer/ }).click();
  await startEvent(page);
  await expect(body(page)).toHaveAttribute("data-lobby", "open", {
    timeout: 30_000,
  });
  const code = linkCode.exec(new URL(page.url()).pathname)?.[1];
  if (!code) throw new Error(`the host is not on a race link: ${page.url()}`);
  return code;
}

if (lfsCheckedOut) {
  test.describe("multiplayer qualifying", () => {
    test.setTimeout(1_500_000);

    test("two drivers get one three-minute session, each laps alone until the flag, and both line up on a two-car grid in lap-time order", async ({
      page,
      context,
      rival,
      baseURL,
    }) => {
      const code = await hostRace(page, context);
      if (!baseURL) throw new Error("the qualifying test needs a baseURL");
      const { mate, guest } = await startWithGuest(
        page,
        rival,
        baseURL,
        `/race/${code}?${slow}`,
      );

      const both = [page, mate];
      for (const each of both)
        await expect(body(each)).toHaveAttribute(
          "data-multiplayer-race",
          "countdown",
          { timeout: loadTime },
        );
      for (const each of both) await expectOneSession(each);
      for (const each of both)
        await expect(body(each)).toHaveAttribute(
          "data-multiplayer-race",
          "session",
          { timeout: loadTime },
        );
      for (const each of both) {
        await expect(body(each)).toHaveAttribute("data-shared-run", "flying", {
          timeout: sessionTime,
        });
        await expect(each.locator('[data-hud="session"]')).toHaveText(
          /^Qualifying \d:\d\d$/,
        );
      }

      for (const each of both)
        await expect(each.locator("[data-grid=root]")).toBeVisible({
          timeout: sessionTime,
        });
      await expect(body(page)).toHaveAttribute("data-shared-run", "claimed");
      await expect.poll(() => drawnFrames(page)).not.toContain(true);
      const hostGrid = await page.locator(".grid-slot b").allTextContents();
      const mateGrid = await mate.locator(".grid-slot b").allTextContents();
      expect(hostGrid).toEqual(["RAO", "SATO"]);
      expect(mateGrid).toEqual(hostGrid);
      for (const each of both)
        await expect(
          each.locator(".grid-slot", { hasText: "RAO" }).locator("small"),
        ).toHaveText(/^\d:\d\d\.\d{3}$/);

      for (const each of both) await each.locator("[data-grid=go]").click();
      for (const each of both)
        await expect(body(each)).toHaveAttribute(
          "data-multiplayer-race",
          "racing",
          { timeout: loadTime },
        );
      await guest.close();
    });
  });
}
