import { expect, type Page, test } from "@playwright/test";
import { pastSchool, seedPlayer } from "../support/player.ts";
import { RawWheel } from "../support/wheel.ts";

interface Raw {
  axes: number[];
  buttons: boolean[];
  polls: number;
}

type WheelWindow = Window & { rawWheel: Raw };

const buttons = { cross: 0, options: 9 };
const hatUp = -1;
const hatFree = 9 / 7;

async function set(
  page: Page,
  change: { axis?: number; button?: number },
  value: number,
) {
  await page.evaluate(
    async ([{ axis, button }, v]) => {
      const wheel = (window as unknown as WheelWindow).rawWheel;
      if (axis !== undefined) wheel.axes[axis] = v;
      if (button !== undefined) wheel.buttons[button] = v > 0;
      const start = wheel.polls;
      while (wheel.polls < start + 3)
        await new Promise((resolve) => setTimeout(resolve, 2));
    },
    [change, value] as const,
  );
}

async function press(page: Page, button: number) {
  await set(page, { button }, 1);
  await set(page, { button }, 0);
}

async function up(page: Page) {
  await set(page, { axis: 9 }, hatUp);
  await set(page, { axis: 9 }, hatFree);
}

test("with only a G29 a player reaches the Wheel page without the turned wheel moving the menu, sees the pedals live, and sets the wheel up again", async ({
  page,
  context,
}) => {
  await seedPlayer(context);
  await pastSchool(context);
  const { id, axes } = new RawWheel();
  await page.addInitScript(
    ([name, start]) => {
      const wheel: Raw = {
        axes: start,
        buttons: Array.from({ length: 25 }, () => false),
        polls: 0,
      };
      (window as unknown as WheelWindow).rawWheel = wheel;
      Object.defineProperty(navigator, "getGamepads", {
        value: () => {
          wheel.polls++;
          return [
            {
              id: name,
              index: 0,
              mapping: "",
              connected: true,
              axes: [...wheel.axes],
              buttons: wheel.buttons.map((pressed) => ({
                pressed,
                value: Number(pressed),
              })),
            },
          ];
        },
      });
    },
    [id, axes] as const,
  );
  await page.goto("/?intro=off");
  await expect(page.locator(".front-hub")).toBeVisible({ timeout: 60_000 });
  await set(page, { axis: 0 }, -0.9);
  await up(page);
  await press(page, buttons.cross);
  await expect(page.locator("[data-front=profile]")).toBeVisible();
  await up(page);
  await press(page, buttons.cross);
  await expect(page.locator(".controls-tabs .tab.active")).toHaveText("Wheel");
  await set(page, { axis: 0 }, 0);

  const held = page.locator("[data-controls=pad-held]");
  await expect(held).toHaveText("");
  await set(page, { axis: 2 }, -1);
  await expect(held).toHaveText("Pressed: Throttle Pedal");
  await set(page, { axis: 2 }, 1);
  await expect(page.locator("[data-pad-action=gearUp] .ctl-key")).toHaveText(
    "Right Paddle",
  );

  const setup = page.locator("[data-wheel-task=setup] .ctl-key");
  await press(page, buttons.cross);
  await expect(setup).toHaveText("Step 1 of 8");
  await set(page, { axis: 0 }, -0.3);
  await expect(setup).toHaveText("Step 2 of 8");
  await set(page, { axis: 0 }, 0);
  for (const axis of [2, 5]) {
    await set(page, { axis }, -1);
    await set(page, { axis }, 1);
  }
  await expect(setup).toHaveText("Step 4 of 8");
  for (const button of [4, 5, 0, 2, buttons.options]) await press(page, button);
  await expect(page.locator("[data-controls=pad-status]")).toHaveText(
    "Your wheel is set up and saved.",
  );
  await expect(setup).toHaveText("Start");
});
