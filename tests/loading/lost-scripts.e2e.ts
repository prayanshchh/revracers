import { expect, test } from "@playwright/test";

for (const [name, script] of [
  ["first", /\/assets\/index-[\w-]+\.js$/],
  ["main", /\/assets\/drive-[\w-]+\.js$/],
] as const)
  test(`the game opens by itself after the connection broke on its ${name} script`, async ({
    page,
  }) => {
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
    await expect(page.locator("[data-tutorial=root]")).toHaveAttribute(
      "data-step",
      /.+/,
      { timeout: 45_000 },
    );
    expect(lost).toBe(2);
  });
