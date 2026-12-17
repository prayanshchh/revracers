import {
  type Browser,
  type BrowserContext,
  expect,
  type Page,
  test as base,
} from "@playwright/test";
import { asha, seedPlayer } from "./player.ts";
import { raceSettings } from "./race-room.ts";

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
  const start = page.locator("[data-lobby=start]");
  await expect(start).toHaveAttribute("aria-disabled", "false");
  await start.click();
  return { mate, guest };
}

const bots = "bot=1&botpace=0.85";

export interface TwoDrivers {
  page: Page;
  context: BrowserContext;
  rival: Browser;
  baseURL: string | undefined;
}

export async function twoDriverRoom(
  { page, context, rival, baseURL }: TwoDrivers,
  laps: number,
): Promise<{ mate: Page; guest: BrowserContext }> {
  if (!baseURL) throw new Error("the race room test needs a baseURL");
  const host = await seedPlayer(context);
  const opened = await context.request.post("/api/rooms", {
    data: { ...raceSettings("hill-country"), laps },
    headers: host,
  });
  expect(opened.status()).toBe(201);
  const { code } = (await opened.json()) as { code: string };
  await page.goto(`/race/${code}?intro=off&${bots}`);
  await expect(page.locator("body")).toHaveAttribute("data-lobby", "open", {
    timeout: 60_000,
  });
  return startWithGuest(page, rival, baseURL, `/race/${code}?${bots}`);
}
