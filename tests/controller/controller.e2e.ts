import { expect, type Page, test } from "@playwright/test";
import type { VirtualPad } from "../../apps/client/src/game/virtual-controller.ts";
import { pastSchool, seedPlayer } from "../support/player.ts";

type Input =
  | "A"
  | "B"
  | "X"
  | "Y"
  | "LB"
  | "RB"
  | "RT"
  | "View"
  | "Menu"
  | "Up"
  | "Down"
  | "Right"
  | "LS-Left";

async function set(page: Page, input: Input, value: number) {
  await page.evaluate(
    ([name, v]) => {
      const pad: VirtualPad | undefined = window.virtualPad;
      if (!pad) throw new Error("virtual controller is not mounted");
      pad.set(name, v);
    },
    [input, value] as const,
  );
}

async function press(page: Page, input: Input, times = 1) {
  for (let i = 0; i < times; i++)
    await page.evaluate(async (name) => {
      const pad: VirtualPad | undefined = window.virtualPad;
      if (!pad) throw new Error("virtual controller is not mounted");
      const seen = async () => {
        const start = pad.polls;
        while (pad.polls === start)
          await new Promise((resolve) => setTimeout(resolve, 2));
      };
      pad.set(name, 1);
      await seen();
      pad.set(name, 0);
      await seen();
    }, input);
}

const padRow = (page: Page, action: string) =>
  page.locator(`[data-pad-action=${action}] .ctl-key`);
const tuning = (page: Page, id: string) =>
  page.locator(`[data-pad-tuning=${id}] output`);

async function openControls(page: Page) {
  await page.goto("/?intro=off&virtualpad");
  await expect(page.locator(".front-hub")).toBeVisible({ timeout: 60_000 });
  await expect(page.locator("[data-virtual-pad]")).toBeVisible();
  await press(page, "Up");
  await press(page, "A");
  await expect(page.locator("[data-controls=screen]")).toBeVisible();
  await expect(page.locator(".controls-tabs .tab.active")).toHaveText(
    "Controller",
  );
}

async function speed(page: Page): Promise<number> {
  return Number(await page.locator('[data-hud="speed"]').textContent());
}

async function steer(page: Page): Promise<number> {
  return page.evaluate(() => {
    const debug = (
      window as unknown as {
        f1Debug: { engine: { frame: () => Float64Array } };
      }
    ).f1Debug;
    return debug.engine.frame()[55] ?? 0;
  });
}

test.beforeEach(async ({ context }) => {
  await seedPlayer(context);
  await pastSchool(context);
});

test("with only a controller a player opens Controls, changes a button and the steering deadzone, the prompts show controller buttons, and it is all still there after a reload", async ({
  page,
}) => {
  await openControls(page);
  const foot = page.locator("[data-controls=screen] .front-foot .btn-glyph");
  await expect(foot).toHaveText(["X", "B"]);
  await expect(padRow(page, "gearUp")).toHaveText("A");
  await expect(padRow(page, "straightMode")).toHaveText("Y");

  await press(page, "Down", 4);
  await press(page, "A");
  await expect(padRow(page, "gearUp")).toHaveText("Press a button");
  await press(page, "Y");
  await expect(padRow(page, "gearUp")).toHaveText("Y");
  await expect(padRow(page, "straightMode")).toHaveText("—");
  await expect(page.locator("[data-controls=pad-status]")).toHaveText(
    "Y moved here from Activate S Mode.",
  );
  await expect(page.locator("[data-controls=screen]")).toBeVisible();

  await expect(tuning(page, "steerDeadzone")).toHaveText("8%");
  await press(page, "Up", 12);
  await expect(page.locator("[data-pad-tuning=steerDeadzone]")).toHaveClass(
    /focus/,
  );
  await press(page, "Right", 2);
  await expect(tuning(page, "steerDeadzone")).toHaveText("10%");

  await set(page, "RT", 0.7);
  await expect(page.locator("[data-controls=pad-state]")).toHaveText(
    /Controller \d connected\./,
  );
  await expect(page.locator("[data-controls=pad-held]")).toHaveText(
    "Pressed: RT",
  );
  await set(page, "RT", 0);

  await press(page, "LB");
  await expect(page.locator(".controls-tabs .tab.active")).toHaveText(
    "Keyboard",
  );
  await press(page, "B");
  await expect(page.locator(".front-hub")).toBeVisible();

  await openControls(page);
  await expect(padRow(page, "gearUp")).toHaveText("Y");
  await expect(padRow(page, "straightMode")).toHaveText("—");
  await expect(tuning(page, "steerDeadzone")).toHaveText("10%");
});

if (process.platform !== "linux") {
  test("a controller drives a race: the trigger accelerates, the stick steers within grip, Menu pauses, B resumes, View opens the replay and the HUD names controller buttons", async ({
    page,
  }) => {
    test.setTimeout(480_000);
    await page.goto("/?intro=off");
    await page.evaluate(() => {
      localStorage.setItem(
        "revracers.settings",
        JSON.stringify({ session: "race", buildUp: false }),
      );
    });
    await page.goto("/?autostart=1&virtualpad&debug", { waitUntil: "commit" });
    await page.waitForFunction(
      () => document.body.dataset["driveStatus"] === "running",
      null,
      { timeout: 360_000 },
    );
    await page.waitForTimeout(6000);
    await press(page, "X");
    await expect(page.locator(".boost-prompt kbd")).toHaveText("LB");

    await set(page, "RT", 1);
    await page.waitForTimeout(6000);
    expect(await speed(page)).toBeGreaterThan(60);
    await set(page, "LS-Left", 1);
    await page.waitForTimeout(400);
    const turned = await steer(page);
    expect(turned).toBeGreaterThan(0.05);
    expect(turned).toBeLessThan(0.45);
    await set(page, "LS-Left", 0);
    await set(page, "RT", 0);

    await press(page, "Menu");
    await expect(page.locator("[data-menu=root]")).toBeVisible();
    await expect(page.locator("[data-menu=resume] .btn-glyph")).toHaveText("B");
    await expect(page.locator("[data-menu=start] .btn-glyph")).toHaveText("Y");
    await press(page, "B");
    await expect(page.locator("[data-menu=root]")).toBeHidden();

    await press(page, "View");
    await expect(page.locator("[data-replay-root]")).toBeVisible();
    await press(page, "B");
    await expect(page.locator("[data-replay-root]")).toBeHidden();
  });
}
