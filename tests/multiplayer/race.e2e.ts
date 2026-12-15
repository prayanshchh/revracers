import { expect, type Locator, type Page } from "@playwright/test";
import { seedPlayer } from "../support/player.ts";
import { raceSettings } from "../support/race-room.ts";
import { startWithGuest, test } from "../support/rival-browser.ts";

const bots = "bot=1&botpace=0.85";
const loadTime = 240_000;
const raceTime = 420_000;
const qualifyingTime = 900_000;
const lfsCheckedOut = process.platform !== "linux";

function body(page: Page): Locator {
  return page.locator("body");
}

function resultRow(page: Page, name: string): Locator {
  return page.locator("[data-results=laps] tr", { hasText: name });
}

if (lfsCheckedOut) {
  test.describe("multiplayer race", () => {
    test.setTimeout(2_100_000);

    test("two drivers qualify, race one lap through the race room on a two-car grid, and both see the same classification", async ({
      page,
      context,
      rival,
      baseURL,
    }) => {
      if (!baseURL) throw new Error("the race test needs a baseURL");
      const host = await seedPlayer(context);
      const opened = await context.request.post("/api/rooms", {
        data: { ...raceSettings("hill-country"), laps: 1 },
        headers: host,
      });
      expect(opened.status()).toBe(201);
      const { code } = (await opened.json()) as { code: string };
      await page.goto(`/race/${code}?intro=off&${bots}`);
      await expect(body(page)).toHaveAttribute("data-lobby", "open", {
        timeout: 60_000,
      });
      const { mate, guest } = await startWithGuest(
        page,
        rival,
        baseURL,
        `/race/${code}?${bots}`,
      );

      const both = [page, mate];
      for (const each of both)
        await expect(each.locator("[data-grid=root]")).toBeVisible({
          timeout: qualifyingTime,
        });
      for (const each of both) await each.locator("[data-grid=go]").click();
      for (const each of both)
        await expect(body(each)).toHaveAttribute(
          "data-multiplayer-race",
          "racing",
          { timeout: loadTime },
        );
      for (const each of both)
        await expect
          .poll(
            async () => Number(await body(each).getAttribute("data-race-tick")),
            { timeout: 60_000 },
          )
          .toBeGreaterThan(5000);

      for (const each of both) {
        await expect(body(each)).toHaveAttribute(
          "data-multiplayer-race",
          "finished",
          { timeout: raceTime },
        );
        await expect(each.locator("[data-results=root]")).toBeVisible();
        await expect(each.locator("[data-results=laps] tr")).toHaveCount(2);
      }
      const order = async (each: Page) =>
        each.locator("[data-results=laps] tr").allTextContents();
      expect(await order(mate)).toEqual(await order(page));
      for (const name of ["Rao", "Sato"])
        await expect(resultRow(page, name)).not.toContainText("DNF");
      await expect(
        page.getByRole("button", { name: "Back To Lobby" }),
      ).toBeVisible();
      await guest.close();
    });
  });
}
