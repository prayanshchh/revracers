import { expect, type Page, test } from "@playwright/test";

const noAdapter = (page: Page) =>
  page.addInitScript(() => {
    GPU.prototype.requestAdapter = () => Promise.resolve(null);
  });

test("a browser with no WebGPU adapter drives Driving School on WebGL2", async ({
  page,
}) => {
  test.setTimeout(150_000);
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("console", (message) => {
    if (/GL_INVALID|GL ERROR/.test(message.text()))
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
          {
            ...options,
            failIfMajorPerformanceCaveat: false,
          },
        ]) as RenderingContext | null;
      },
    });
  });
  await page.goto("/");
  await expect(page.locator("body")).toHaveAttribute(
    "data-drive-status",
    "running",
    { timeout: 120_000 },
  );
  await expect(page.getByTestId("no-graphics")).toHaveCount(0);
  expect(problems).toEqual([]);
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
