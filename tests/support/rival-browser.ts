import {
  type Browser,
  type BrowserContext,
  expect,
  type Page,
  test as base,
} from "@playwright/test";
import { asha, seedPlayer } from "./player.ts";

export const test = base.extend<object, { rival: Browser }>({
  rival: [
    async ({ playwright, launchOptions, channel }, use) => {
      const browser = await playwright.chromium.launch({
        ...launchOptions,
        ...(channel ? { channel } : {}),
      });
      await use(browser);
      await browser.close();
    },
    { scope: "worker" },
  ],
});

export const lena = {
  ...asha,
  firstName: "Lena",
  lastName: "Sato",
  number: 12,
};

export async function startWithGuest(
  page: Page,
  rival: Browser,
  baseURL: string,
  link: string,
): Promise<{ mate: Page; guest: BrowserContext }> {
  const guest = await rival.newContext({ baseURL });
  await seedPlayer(guest, lena);
  const mate = await guest.newPage();
  await mate.goto(link);
  await expect(mate.locator("body")).toHaveAttribute("data-lobby", "open", {
    timeout: 60_000,
  });
  await mate.locator("[data-lobby=ready]").click();
  await page.keyboard.press("Enter");
  const start = page.locator("[data-lobby=start]");
  await expect(start).toHaveAttribute("aria-disabled", "false");
  await start.click();
  return { mate, guest };
}
