import {
  type Browser,
  type BrowserContext,
  expect,
  type Page,
} from "@playwright/test";
import { bestLap } from "../support/laps.ts";
import { asha, seedPlayer } from "../support/player.ts";
import { startEvent } from "../support/race-event.ts";
import { test } from "../support/rival-browser.ts";

const linkCode = /\/race\/([23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6})$/;
const lena = { ...asha, firstName: "Lena", lastName: "Sato", number: 12 };
const lfsCheckedOut = process.platform !== "linux";

async function guest(
  browser: Browser,
  baseURL: string | undefined,
): Promise<{ context: BrowserContext; page: Page }> {
  if (!baseURL) throw new Error("the lobby tests need a baseURL");
  const context = await browser.newContext({ baseURL });
  await context.addInitScript(() => {
    const states: string[] = [];
    Object.assign(window, { lobbyStates: states });
    new MutationObserver(() => {
      const state = document.body.dataset["lobby"];
      if (state && states.at(-1) !== state) states.push(state);
    }).observe(document, {
      attributes: true,
      subtree: true,
      attributeFilter: ["data-lobby"],
    });
  });
  return { context, page: await context.newPage() };
}

async function hostRoom(
  page: Page,
  context: BrowserContext,
  onSettings?: () => Promise<void>,
): Promise<string> {
  await seedPlayer(context);
  await page.goto("/?intro=off");
  await page.mouse.move(1, 1);
  await expect(page.locator(".front-hub")).toBeVisible({ timeout: 60_000 });
  await page.getByRole("button", { name: /Multiplayer/ }).click();
  await startEvent(page, {}, onSettings);
  await expect(page.locator("body")).toHaveAttribute("data-lobby", "open", {
    timeout: 30_000,
  });
  const code = linkCode.exec(new URL(page.url()).pathname)?.[1];
  if (!code) throw new Error(`the host is not on a race link: ${page.url()}`);
  return code;
}

function slot(page: Page, name: string) {
  return page.locator(".lobby-slot[data-driver]", { hasText: name });
}

async function returningMate(
  browser: Browser,
  baseURL: string | undefined,
  code: string,
): Promise<{ context: BrowserContext; page: Page }> {
  const mate = await guest(browser, baseURL);
  await seedPlayer(mate.context, lena);
  await mate.page.goto(`/race/${code}`);
  await expect(mate.page.locator("body")).toHaveAttribute(
    "data-lobby",
    "open",
    { timeout: 60_000 },
  );
  return mate;
}

test.describe("multiplayer lobby and race links", () => {
  test.setTimeout(240_000);

  test("a host sets up a qualifying-and-race event from Multiplayer with no AI or skip options and gets a lobby with a link, a copy button, a QR code and the qualifying format", async ({
    page,
    context,
    baseURL,
  }) => {
    const code = await hostRoom(page, context, async () => {
      const rows = page.locator(".ev-settings [data-row]");
      await expect(rows).toHaveCount(3);
      expect(
        await rows.evaluateAll((all) =>
          all.map((row) => (row as HTMLElement).dataset["row"]),
        ),
      ).toEqual(["laps", "compound", "tyreWear"]);
      await expect(page.locator(".ev-summary")).toContainText(
        "Qualifying + Race",
      );
    });
    await expect(page.locator("[data-lobby=link]")).toHaveText(
      `${new URL(baseURL ?? "").host}/race/${code}`,
    );
    await expect(page.locator("[data-lobby=copy]")).toBeVisible();
    await expect(page.locator(".lobby-qr svg")).toBeVisible();
    const me = slot(page, "Rao");
    await expect(me).toHaveAttribute("data-host", "true");
    await expect(me).toHaveAttribute("data-connected", "true");
    await expect(me.locator(".lobby-badges")).toContainText("Host");
    await expect(page.locator(".lobby-slot.open")).toHaveCount(21);
    await expect(page.locator("[data-lobby=format]")).toHaveText(
      "Qualifying: one 3-minute session",
    );
    await expect(page.locator(".lobby-card")).toContainText("Starting on");
    await expect(page.locator(".lobby-card")).toContainText(
      "Qualifying + Race",
    );
    const summary = await page.request.get(`/api/rooms/${code}`);
    expect(await summary.json()).toMatchObject({
      room: { drivers: 1, host: { firstName: "Asha", lastName: "Rao" } },
    });
  });

  test("a new visitor opening the link goes through onboarding for this race, sees taken seats and numbers greyed out, and appears in the host's lobby", async ({
    page,
    context,
    browser,
    rival,
    baseURL,
  }) => {
    const code = await hostRoom(page, context);
    const mate = await returningMate(browser, baseURL, code);
    await expect(slot(page, "Sato")).toBeVisible();

    const visitor = await guest(rival, baseURL);
    const fresh = visitor.page;
    await fresh.goto(`/race/${code.toLowerCase()}`);
    await expect(fresh.locator("[data-front=room-banner]")).toContainText(
      "Joining Asha Rao's race",
      { timeout: 60_000 },
    );
    const name = fresh.locator("[data-front=name]");
    await name.fill("Noor");
    await fresh.keyboard.press("Enter");
    await name.fill("Haddad");
    await fresh.keyboard.press("Enter");
    await fresh.locator(".front-search").fill("Egypt");
    await fresh.locator('.front-country[data-code="EG"]').click();
    await expect(fresh.locator(".front-numbers")).toBeVisible();
    await expect(fresh.locator("[data-front=room-banner]")).toBeVisible();
    for (const taken of ["44", "12"])
      await expect(
        fresh.getByRole("button", { name: taken, exact: true }),
      ).toBeDisabled();
    await fresh.getByRole("button", { name: "7", exact: true }).click();
    await fresh.keyboard.press("Enter");
    const corvus = fresh.locator('.front-team-tile[data-team="corvus"]');
    await expect(corvus).toHaveClass(/taken/);
    await expect(corvus).toContainText("Full");
    await expect(
      fresh.locator(".front-insight-row", { hasText: "Corvus" }),
    ).toContainText("Full");
    const picked = fresh.locator(".front-team-tile:not(.taken)").first();
    await expect(picked).toHaveClass(/active/);
    await corvus.click();
    await expect(fresh.locator("[data-front=team-notice]")).toHaveText(
      "Team chosen. Both Corvus seats are taken, please choose a different team.",
    );
    await expect(corvus).not.toHaveClass(/active/);
    await expect(picked).toHaveClass(/active/);
    await fresh.keyboard.press("Enter");
    await expect(fresh.locator(".front-driver-card")).toContainText("Haddad");
    await fresh.keyboard.press("Enter");

    await expect(fresh.locator("body")).toHaveAttribute("data-lobby", "open", {
      timeout: 30_000,
    });
    await expect(slot(page, "Haddad")).toBeVisible();
    await expect(slot(page, "Haddad")).toHaveAttribute("data-host", "false");
    await expect(page.locator(".lobby-slot[data-driver]")).toHaveCount(3);
    await expect(slot(fresh, "Rao")).toHaveAttribute("data-host", "true");
    expect(
      await fresh.evaluate(() => localStorage.getItem("revracers.player")),
    ).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(fresh.url()).not.toContain(
      (await fresh.evaluate(() => localStorage.getItem("revracers.player"))) ??
        "no key",
    );
    await visitor.context.close();
    await mate.context.close();
  });

  test("a driver who ranks higher on the leaderboards takes a seat in a full team, and the lower-ranked driver is sent to pick another team and comes back on it", async ({
    page,
    context,
    browser,
    rival,
    baseURL,
  }) => {
    const code = await hostRoom(page, context);
    const mate = await returningMate(browser, baseURL, code);
    await expect(slot(page, "Sato")).toContainText("Corvus");

    const quick = await guest(rival, baseURL);
    const headers = await seedPlayer(quick.context, {
      ...lena,
      firstName: "Noor",
      lastName: "Haddad",
      number: 7,
    });
    await bestLap(
      quick.context.request,
      headers,
      "hill-country",
      "corvus",
      61_000,
    );
    await quick.page.goto(`/race/${code}`);
    await expect(quick.page.locator("body")).toHaveAttribute(
      "data-lobby",
      "open",
      { timeout: 60_000 },
    );
    await expect(slot(page, "Haddad")).toContainText("Corvus");
    await expect(slot(page, "Sato")).toContainText("No team");
    await expect(slot(page, "Sato")).toContainText("Choosing Team");

    const banner = mate.page.locator("[data-front=room-banner]");
    await expect(banner).toContainText(
      "Noor Haddad ranks higher on the leaderboards and took your Corvus seat. Please choose a different team.",
      { timeout: 30_000 },
    );
    await expect(banner).toContainText("Joining Asha Rao's race");
    await expect(
      mate.page.locator('.front-team-tile[data-team="corvus"]'),
    ).toContainText("Full");
    await mate.page.locator('.front-team-tile[data-team="halden"]').click();
    await mate.page.keyboard.press("Enter");
    await expect(mate.page.locator(".front-driver-card")).toContainText("Sato");
    await mate.page.keyboard.press("Enter");
    await expect(mate.page.locator("body")).toHaveAttribute(
      "data-lobby",
      "open",
      { timeout: 30_000 },
    );
    await expect(slot(page, "Sato")).toContainText("Halden");
    await expect(slot(page, "Sato")).toContainText("Not Ready");
    await expect(page.locator(".lobby-slot[data-driver]")).toHaveCount(3);
    await quick.context.close();
    await mate.context.close();
  });

  if (lfsCheckedOut) {
    test("the host can start once one other driver is ready, is warned who will sit the race out, and the driver who wasn't ready waits in the lobby while the others qualify", async ({
      page,
      context,
      rival,
      baseURL,
    }) => {
      const code = await hostRoom(page, context);
      const start = page.locator("[data-lobby=start]");
      await expect(start).toHaveAttribute("aria-disabled", "true");
      await expect(page.locator("[data-lobby=ready]")).toBeHidden();
      await expect(slot(page, "Rao")).toHaveAttribute("data-ready", "true");

      const mate = await returningMate(rival, baseURL, code);
      await expect(mate.page.locator("[data-lobby=format]")).toHaveText(
        "Qualifying: one 3-minute session",
      );
      expect(
        await mate.page.evaluate(
          () => (window as unknown as { lobbyStates: string[] }).lobbyStates,
        ),
      ).toEqual(["connecting", "open"]);
      await expect(slot(page, "Sato")).toHaveAttribute("data-ready", "false");
      await expect(start).toHaveAttribute("aria-disabled", "true");
      await mate.page.locator("[data-lobby=ready]").click();
      await expect(slot(page, "Sato")).toHaveAttribute("data-ready", "true");
      await expect(start).toHaveAttribute("aria-disabled", "false");
      await expect(mate.page.locator("[data-lobby=start]")).toBeHidden();

      const late = await guest(rival, baseURL);
      await seedPlayer(late.context, {
        ...lena,
        firstName: "Noor",
        lastName: "Haddad",
        number: 7,
        team: "halden",
      });
      await late.page.goto(`/race/${code}`);
      await expect(late.page.locator("body")).toHaveAttribute(
        "data-lobby",
        "open",
        { timeout: 60_000 },
      );
      await expect(page.locator(".lobby-status")).toContainText(
        "2 of 3 drivers ready",
      );

      const warning = page.locator("[data-lobby=confirm]");
      await start.click();
      await expect(warning).toBeVisible();
      await expect(warning).toContainText("Only 2 of 3 drivers are ready");
      await expect(warning).toContainText("Noor Haddad isn't ready");
      await expect(warning).toContainText(
        "2 drivers race · Qualifying: one 3-minute session",
      );
      await page.keyboard.press("Escape");
      await expect(warning).toBeHidden();
      await expect(page.locator("body")).toHaveAttribute("data-lobby", "open");
      await start.click();
      await page.locator("[data-lobby=confirm-start]").click();

      for (const each of [page, mate.page]) {
        await expect(each.locator("body")).toHaveAttribute(
          "data-multiplayer-race",
          "session",
          { timeout: 240_000 },
        );
        await expect(each.locator("[data-garage=title]")).toHaveText(
          "Qualifying",
        );
        await expect(each.locator("[data-garage=rows] tr")).toHaveCount(2);
      }

      await expect(late.page.locator("body")).toHaveAttribute(
        "data-lobby",
        "racing",
      );
      for (const name of ["Rao", "Sato"])
        await expect(slot(late.page, name).locator(".lobby-state")).toHaveText(
          "Racing",
        );
      await expect(
        slot(late.page, "Haddad").locator(".lobby-state"),
      ).toHaveText("Waiting");
      await late.context.close();
      await mate.context.close();
    });
  }

  test("an expired or unknown race link and a malformed one each get their own screen", async ({
    page,
  }) => {
    await page.goto("/race/ZZZZZZ");
    await expect(page.locator("body")).toHaveAttribute(
      "data-lobby",
      "expired",
      { timeout: 60_000 },
    );
    await expect(page.locator(".front-heading h1")).toHaveText(
      "This race link has expired",
    );
    await expect(page.locator("[data-lobby=menu]")).toBeVisible();
    await expect(page.locator("[data-front=name]")).toHaveCount(0);

    await page.goto("/race/not-a-code");
    await expect(page.locator("body")).toHaveAttribute(
      "data-lobby",
      "invalid",
      { timeout: 60_000 },
    );
    await expect(page.locator(".front-heading h1")).toHaveText(
      "That race link isn't right",
    );
  });
});
