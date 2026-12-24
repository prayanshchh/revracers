import { expect, type Page, test } from "@playwright/test";
import { bestLap } from "../support/laps.ts";
import { asha, pastSchool, seedPlayer } from "../support/player.ts";

const boardAt = /\/api\/leaderboards\/hill-country\//;

async function openMap(page: Page): Promise<void> {
  await page.goto("/?intro=off");
  await page.mouse.move(1, 1);
  await expect(page.locator(".front-hub")).toBeVisible({ timeout: 60_000 });
  await page.getByRole("button", { name: /^Race/ }).click();
  await expect(page.locator(".cp-card")).toBeVisible();
}

function driver(position: number, you = false) {
  return {
    position,
    firstName: "Driver",
    lastName: `Number${String(position)}`,
    nationality: "IN",
    number: 7,
    timeMs: 80_000 + position * 10,
    compound: "soft",
    setAt: "2026-12-01T12:00:00.000Z",
    you,
  };
}

test.describe("circuit leaderboards", () => {
  test.setTimeout(180_000);

  test("each circuit on the map opens its own leaderboard with your lap marked, and leads back to the map or on to the race", async ({
    page,
    context,
    browser,
    baseURL,
  }) => {
    if (!baseURL) throw new Error("the leaderboard test needs a baseURL");
    const rival = await browser.newContext({ baseURL });
    const rivalHeaders = await seedPlayer(rival, {
      ...asha,
      firstName: "Mara",
      lastName: "Quillon",
      team: "halden",
    });
    await bestLap(
      rival.request,
      rivalHeaders,
      "hill-country",
      "halden",
      61_111,
    );
    await rival.close();
    const headers = await seedPlayer(context);
    await pastSchool(context);
    await bestLap(context.request, headers, "hill-country", "corvus", 61_222);
    await bestLap(context.request, headers, "monza", "corvus", 82_555);

    await openMap(page);
    const card = page.locator(".cp-card");
    const title = page.locator(".board-head h2");
    const sheet = page.locator(".board-sheet");
    const mine = page.locator(".board-table tr.you");

    await expect(card).toHaveAttribute("data-track", "hill-country");
    await card.getByRole("button", { name: /Leaderboard/ }).click();
    await expect(title).toHaveText("Austin");
    await expect(mine).toHaveCount(1);
    await expect(mine).toContainText("1:01.222");
    await expect(mine).toContainText("+0.111");
    await expect(sheet.locator("tr", { hasText: "Quillon" })).toContainText(
      "1:01.111",
    );
    await expect(page.locator(".board-stats")).toContainText("1:01.222");

    await page.keyboard.press("Escape");
    await expect(card).toHaveAttribute("data-track", "hill-country");
    await page.keyboard.press("ArrowRight");
    await expect(card).toHaveAttribute("data-track", "monza");
    await page.keyboard.press("l");
    await expect(title).toHaveText("Monza");
    await expect(mine).toContainText("1:22.555");
    await expect(sheet).not.toContainText("Quillon");

    await page.keyboard.press("Enter");
    await expect(page.locator(".ev-cond-head")).toContainText("Monza");
  });

  test("scrolling with the arrow keys loads the whole leaderboard and keeps your row in sight", async ({
    page,
    context,
  }) => {
    await seedPlayer(context);
    await pastSchool(context);
    const you = driver(140, true);
    await page.route(boardAt, async (route) => {
      const from = Number(
        new URL(route.request().url()).searchParams.get("offset") ?? 0,
      );
      const entries = Array.from({ length: 50 }, (_, i) =>
        driver(from + i + 1, from + i + 1 === you.position),
      ).filter(({ position }) => position <= 150);
      await route.fulfill({
        json: {
          drivers: 150,
          entries,
          you,
          next: from + 50 < 150 ? from + 50 : null,
        },
      });
    });
    await openMap(page);
    await page.keyboard.press("l");
    const mine = page.locator(".board-table tr.you .pos");
    await expect(mine).toHaveCount(1);
    await expect(mine).toBeInViewport();

    const last = page.locator(".board-table tr", { hasText: "Number150" });
    await expect(async () => {
      await page.keyboard.press("ArrowDown");
      await expect(last).toBeInViewport({ timeout: 50 });
    }).toPass({ timeout: 60_000, intervals: [50] });
    await expect(page.locator(".board-table .pos")).toHaveCount(150);
    await expect(mine).toHaveCount(1);
    await expect(mine).toBeInViewport();
  });
});
