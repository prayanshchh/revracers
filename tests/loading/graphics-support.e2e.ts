import { expect, type Page, test } from "@playwright/test";
import { lfsMissing } from "../support/lfs.ts";
import { seedPlayer } from "../support/player.ts";

const noAdapter = (page: Page) =>
  page.addInitScript(() => {
    GPU.prototype.requestAdapter = () => Promise.resolve(null);
  });

async function onlyWebgl(page: Page): Promise<string[]> {
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("console", (message) => {
    if (/GL_INVALID|context lost/i.test(message.text()))
      problems.push(message.text());
  });
  await noAdapter(page);
  await page.addInitScript(() => {
    const open = Reflect.get(HTMLCanvasElement.prototype, "getContext") as (
      ...values: unknown[]
    ) => unknown;
    Object.assign(HTMLCanvasElement.prototype, {
      getContext(this: HTMLCanvasElement, kind: string, options?: object) {
        return Reflect.apply(open, this, [
          kind,
          { ...options, failIfMajorPerformanceCaveat: false },
        ]) as RenderingContext | null;
      },
    });
  });
  return problems;
}

test("a returning player with no WebGPU adapter reaches the hub on WebGL2", async ({
  page,
  context,
}) => {
  test.setTimeout(150_000);
  await seedPlayer(context);
  const problems = await onlyWebgl(page);
  await page.goto("/?intro=off");
  await expect(page.locator(".front-hub")).toBeVisible({ timeout: 120_000 });
  await expect(page.getByTestId("no-graphics")).toHaveCount(0);
  expect(problems).toEqual([]);
});

if (
  !lfsMissing(
    "content/cars/velza/lite/car.bin",
    "content/tracks/training-ground/textures/terrain.webp",
  )
)
  test("a new player with no WebGPU adapter drives Driving School on WebGL2", async ({
    page,
  }) => {
    test.setTimeout(150_000);
    const problems = await onlyWebgl(page);
    await page.goto("/");
    await page.waitForFunction(
      () => document.body.dataset["driveStatus"] !== "loading",
      null,
      { timeout: 120_000 },
    );
    expect(problems).toEqual([]);
    await expect(page.locator("body")).toHaveAttribute(
      "data-drive-status",
      "running",
    );
  });

test("a browser with neither WebGPU nor WebGL2 is told how to fix it", async ({
  page,
}) => {
  await noAdapter(page);
  await page.addInitScript(() => {
    const open = Reflect.get(HTMLCanvasElement.prototype, "getContext") as (
      ...values: unknown[]
    ) => unknown;
    Object.assign(HTMLCanvasElement.prototype, {
      getContext(this: HTMLCanvasElement, kind: string, options?: object) {
        return kind === "webgl2"
          ? null
          : (Reflect.apply(open, this, [
              kind,
              options,
            ]) as RenderingContext | null);
      },
    });
  });
  await page.goto("/");
  await expect(page.getByTestId("no-graphics")).toBeVisible();
  await expect(page.locator("[data-school-still]")).toBeHidden();
});
