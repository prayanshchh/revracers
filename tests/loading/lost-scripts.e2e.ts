import { expect, test } from "@playwright/test";
import { pastSchool, seedPlayer } from "../support/player.ts";

for (const [name, script] of [
  ["first", /\/assets\/index-[\w-]+\.js$/],
  ["main", /\/assets\/drive-[\w-]+\.js$/],
] as const)
  test(`the game opens by itself after the connection broke on its ${name} script`, async ({
    context,
    page,
  }) => {
    await seedPlayer(context);
    await pastSchool(context);
    let lost = 0;
    await page.route(
      script,
      (route) => {
        lost += 1;
        return route.abort("connectionreset");
      },
      { times: 2 },
    );
    await page.goto("/?intro=off");
    await expect(page.locator(".front-hub")).toBeVisible({
      timeout: 45_000,
    });
    expect(lost).toBe(2);
  });
