import { type Browser, test as base } from "@playwright/test";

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
