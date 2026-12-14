import {
  type BrowserContext,
  expect,
  type Locator,
  type Page,
} from "@playwright/test";
import { asha, seedPlayer } from "../support/player.ts";
import { startEvent } from "../support/race-event.ts";
import { test } from "../support/rival-browser.ts";

const linkCode = /\/race\/([23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6})$/;
const lena = { ...asha, firstName: "Lena", lastName: "Sato", number: 12 };
const fast = "bot=4&botpace=0.85";
const slow = "bot=4&botpace=0.6";
const loadTime = 240_000;
const sessionTime = 360_000;
const lfsCheckedOut = process.platform !== "linux";

function body(page: Page): Locator {
  return page.locator("body");
}

function garageRow(page: Page, name: string): Locator {
  return page.locator("[data-garage=rows] tr", { hasText: name });
}

async function hostRace(page: Page, context: BrowserContext): Promise<string> {
  await seedPlayer(context);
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

function resultRow(page: Page, name: string): Locator {
  return page.locator("[data-results=laps] tr", { hasText: name });
}

async function results(pages: Page[], number: number, names: string[]) {
  for (const page of pages) {
    await expect(body(page)).toHaveAttribute(
      "data-multiplayer-race",
      "results",
      { timeout: sessionTime },
    );
    await expect(body(page)).toHaveAttribute(
      "data-multiplayer-session",
      String(number),
    );
    await expect(page.locator("[data-results=root]")).toBeVisible();
    for (const name of names)
      await expect(resultRow(page, name).locator(".time")).toHaveText(
        /^\d:\d\d\.\d{3}$/,
      );
  }
}

async function session(pages: Page[], number: number): Promise<void> {
  for (const page of pages)
    await expect(body(page)).toHaveAttribute(
      "data-multiplayer-session",
      String(number),
      { timeout: sessionTime },
    );
}

if (lfsCheckedOut) {
  test.describe("multiplayer qualifying", () => {
    test.setTimeout(1_500_000);

    test("two drivers run Q1 at the same time on their own tracks, see each other's official times, and both get Q2, Q3 and the final grid", async ({
      page,
      context,
      rival,
      baseURL,
    }) => {
      const code = await hostRace(page, context);
      if (!baseURL) throw new Error("the qualifying test needs a baseURL");
      const guestContext = await rival.newContext({ baseURL });
      await seedPlayer(guestContext, lena);
      const mate = await guestContext.newPage();
      await mate.goto(`/race/${code}?${slow}`);
      await expect(body(mate)).toHaveAttribute("data-lobby", "open", {
        timeout: 60_000,
      });
      await mate.locator("[data-lobby=ready]").click();
      await page.keyboard.press("Enter");
      const start = page.locator("[data-lobby=start]");
      await expect(start).toHaveAttribute("aria-disabled", "false");
      await start.click();

      const both = [page, mate];
      for (const each of both)
        await expect(body(each)).toHaveAttribute(
          "data-multiplayer-race",
          "session",
          { timeout: loadTime },
        );
      await session(both, 0);
      for (const each of both)
        await expect(body(each)).toHaveAttribute(
          "data-shared-run",
          /out|flying|claimed/,
          { timeout: 30_000 },
        );
      await results(both, 0, ["Rao", "Sato"]);
      const hostTime = await resultRow(page, "Rao")
        .locator(".time")
        .textContent();
      await expect(resultRow(mate, "Rao").locator(".time")).toHaveText(
        hostTime ?? "",
      );

      await session(both, 1);
      await expect(garageRow(mate, "Sato")).toHaveClass(/out/, {
        timeout: 30_000,
      });
      await expect(garageRow(mate, "Sato").locator(".state")).toHaveText(
        "Knocked Out",
      );
      await expect(mate.locator("[data-garage=go]")).toBeDisabled();
      await expect(mate.locator("[data-garage=note]")).toContainText(
        "knocked out",
      );
      await results(both, 1, ["Rao"]);
      await session(both, 2);

      for (const each of both)
        await expect(each.locator("[data-grid=root]")).toBeVisible({
          timeout: sessionTime,
        });
      const hostGrid = await page.locator(".grid-slot b").allTextContents();
      const mateGrid = await mate.locator(".grid-slot b").allTextContents();
      expect(hostGrid).toHaveLength(22);
      expect(mateGrid).toEqual(hostGrid);
      expect(hostGrid.indexOf("RAO")).toBeLessThan(16);
      expect(hostGrid.indexOf("SATO")).toBeGreaterThanOrEqual(16);

      for (const each of both) {
        await each.locator("[data-grid=go]").click();
        await expect(each.getByTestId("drive-status")).toContainText(
          "Race server not built yet",
        );
      }
      const order = await page
        .locator("body")
        .getAttribute("data-multiplayer-grid");
      expect(order).toBe(
        await mate.locator("body").getAttribute("data-multiplayer-grid"),
      );
      await guestContext.close();
    });
  });
}
