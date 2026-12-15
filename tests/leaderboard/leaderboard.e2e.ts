import { expect, type APIRequestContext, test } from "@playwright/test";
import { asha, seedPlayer } from "../support/player.ts";

async function bestLap(
  request: APIRequestContext,
  headers: { authorization: string },
  track: string,
  team: string,
  timeMs: number,
): Promise<void> {
  const session = crypto.randomUUID();
  const opened = await request.put(`/api/sessions/${session}`, {
    headers,
    data: {
      track,
      car: "revracer-26",
      team,
      kind: "practice",
      startedAt: new Date().toISOString(),
    },
  });
  expect(opened.ok()).toBe(true);
  const sent = await request.put(`/api/sessions/${session}/laps/1`, {
    headers,
    data: {
      timeMs,
      sectorsMs: [30_000, 30_000, timeMs - 60_000],
      compound: "soft",
    },
  });
  expect(sent.ok()).toBe(true);
}

test("the leaderboard ranks every driver at each circuit and marks your own lap", async ({
  page,
  context,
  browser,
  baseURL,
}) => {
  test.setTimeout(180_000);
  if (!baseURL) throw new Error("the leaderboard test needs a baseURL");
  const rival = await browser.newContext({ baseURL });
  const rivalHeaders = await seedPlayer(rival, {
    ...asha,
    firstName: "Mara",
    lastName: "Quillon",
    team: "halden",
  });
  await bestLap(rival.request, rivalHeaders, "hill-country", "halden", 61_111);
  await rival.close();
  const headers = await seedPlayer(context);
  await bestLap(context.request, headers, "hill-country", "corvus", 61_222);
  await bestLap(context.request, headers, "neon-boulevard", "corvus", 71_333);

  await page.goto("/?intro=off");
  await page.mouse.move(1, 1);
  await expect(page.locator(".front-hub")).toBeVisible({ timeout: 60_000 });
  await page.getByRole("button", { name: /Leaderboards/ }).click();

  const title = page.locator(".board-tabs .tab.active");
  const mine = page.locator(".board-table tr.you");
  await expect(title).toHaveText("Hill Country Circuit");
  await expect(mine).toHaveCount(1);
  await expect(mine).toContainText("1:01.222");
  await expect(mine).toContainText("+0.111");
  const rivalRow = page.locator(".board-table tr", { hasText: "Quillon" });
  await expect(rivalRow.first()).toContainText("1:01.111");
  await expect(page.locator(".records-stats")).toContainText("1:01.222");

  await page.keyboard.press("e");
  await expect(title).toHaveText("Neon Boulevard Circuit");
  await expect(mine).toContainText("1:11.333");
  await expect(page.locator(".board-table")).not.toContainText("Quillon");

  await page.keyboard.press("e");
  await expect(title).toHaveText("Dune Bay Circuit");
  await expect(page.locator(".records-body")).not.toContainText("Loading");
  await expect(mine).toHaveCount(0);

  await page.keyboard.press("Escape");
  await expect(page.locator(".front-hub")).toBeVisible();
});
