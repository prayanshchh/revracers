import { expect, type Locator, type Page } from "@playwright/test";
import { seedPlayer } from "../support/player.ts";
import { raceSettings } from "../support/race-room.ts";
import { lena, test as base } from "../support/rival-browser.ts";

const fakeMicrophone = [
  "--use-fake-ui-for-media-stream",
  "--use-fake-device-for-media-stream",
];
const loadTime = 240_000;
const lfsCheckedOut = process.platform !== "linux";
const talkTime = 30_000;

const test = base.extend<object, object>({
  launchOptions: [
    async ({ launchOptions }, use) => {
      await use({
        ...launchOptions,
        args: [
          "--mute-audio",
          "--disable-speech-api",
          ...(launchOptions.args ?? []),
          ...fakeMicrophone,
        ],
      });
    },
    { scope: "worker" },
  ],
});

function body(page: Page): Locator {
  return page.locator("body");
}

function mark(page: Page, id: string): Locator {
  return page.locator(`.lobby-slot [data-voice="${id}"]`);
}

async function heardTalking(mark: Locator): Promise<void> {
  await expect(mark).toHaveAttribute("data-state", "talking", {
    timeout: talkTime,
  });
}

async function staysQuiet(mark: Locator, ms: number): Promise<void> {
  const page = mark.page();
  const until = Date.now() + ms;
  while (Date.now() < until) {
    expect(await mark.getAttribute("data-state")).not.toBe("talking");
    await page.waitForTimeout(150);
  }
}

if (lfsCheckedOut) {
  test.describe("multiplayer voice chat", () => {
    test.setTimeout(900_000);

    test("drivers hear each other straight from browser to browser, see who is talking in the lobby and the race, and a muted driver goes quiet", async ({
      page,
      context,
      rival,
      baseURL,
    }) => {
      if (!baseURL) throw new Error("the voice test needs a baseURL");
      const host = await seedPlayer(context);
      const opened = await context.request.post("/api/rooms", {
        data: { ...raceSettings("hill-country"), laps: 3 },
        headers: host,
      });
      const { code } = (await opened.json()) as { code: string };
      await page.goto(`/race/${code}?intro=off`);
      await expect(body(page)).toHaveAttribute("data-lobby", "open", {
        timeout: 60_000,
      });
      const guest = await rival.newContext({ baseURL });
      await seedPlayer(guest, lena);
      const mate = await guest.newPage();
      await mate.goto(`/race/${code}`);
      await expect(body(mate)).toHaveAttribute("data-lobby", "open", {
        timeout: 60_000,
      });
      const ids = async (from: Page) =>
        from
          .locator(".lobby-slot[data-driver]")
          .evaluateAll((rows) =>
            rows.map((row) => (row as HTMLElement).dataset["driver"] ?? ""),
          );
      await expect.poll(() => ids(page)).toHaveLength(2);
      const [hostId = "", guestId = ""] = await ids(page);

      await mate.locator("[data-lobby=ready]").click();
      await page.locator(".lobby-slot.you").click();
      await heardTalking(mark(page, guestId));
      await heardTalking(mark(mate, hostId));
      await heardTalking(mark(page, hostId));
      expect(
        await page.locator("[data-voice-sink] audio").count(),
      ).toBeGreaterThan(0);

      await mate.keyboard.press("v");
      await expect(mark(mate, guestId)).toHaveAttribute("data-state", "muted");
      await expect(mate.locator("[data-voice-prompt]")).toContainText(
        "Unmute Mic",
      );
      await page.waitForTimeout(1000);
      await staysQuiet(mark(page, guestId), 4000);
      await mate.locator("[data-voice-prompt]").click();
      await heardTalking(mark(page, guestId));

      const start = page.locator("[data-lobby=start]");
      await expect(start).toHaveAttribute("aria-disabled", "false");
      await start.click();
      for (const each of [page, mate])
        await expect(body(each)).toHaveAttribute(
          "data-multiplayer-race",
          /countdown|session/,
          { timeout: loadTime },
        );
      await mate.reload();
      await expect(body(mate)).toHaveAttribute(
        "data-multiplayer-race",
        /countdown|session/,
        { timeout: loadTime },
      );
      await mate.mouse.click(960, 300);
      await expect(
        page.locator(`[data-voice-list] [data-voice-talking="${guestId}"]`),
      ).toBeVisible({ timeout: talkTime });
      await expect(
        mate.locator(`[data-voice-list] [data-voice-talking="${hostId}"]`),
      ).toBeVisible({ timeout: talkTime });
      await guest.close();
    });
  });
}
