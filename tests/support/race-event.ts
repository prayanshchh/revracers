import { expect, type Page } from "@playwright/test";

async function stepBack(page: Page, label: string, value: string) {
  const previous = page.getByRole("button", {
    name: `Previous ${label}`,
    exact: true,
  });
  const row = previous.locator("xpath=..");
  for (let k = 0; k < 8; k++) {
    if ((await row.textContent())?.includes(value)) break;
    await previous.click({ timeout: 10_000 });
  }
  await expect(row).toContainText(value);
}

export async function startEvent(
  page: Page,
  earlier: Record<string, string> = {},
  onSettings: () => Promise<void> = () => Promise.resolve(),
): Promise<void> {
  await expect(page.locator(".ev-circuits")).toBeVisible();
  await page.locator("[data-event=next]").click();
  await expect(page.locator(".ev-conditions")).toBeVisible();
  await page.locator("[data-event=next]").click();
  await expect(page.locator(".ev-settings")).toBeVisible();
  for (const [label, value] of Object.entries(earlier))
    await stepBack(page, label, value);
  await onSettings();
  await page.locator("[data-event=start]").click();
}
