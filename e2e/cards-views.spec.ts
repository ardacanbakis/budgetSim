import { expect, test } from "@playwright/test";
import { pinRates } from "./support/rates";

// the same rates in every run, offline or in CI (see support/rates.ts)
test.beforeEach(async ({ page }) => {
  await pinRates(page);
});

/**
 * The Cards screen keeps how it was last looked at on this device: the view
 * (lib/ui/useViews.ts) and, in the statement matrix, how many months ahead
 * it runs. Runs in the demo.
 */
test("the Cards view and the matrix's months are remembered on this device", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/welcome");
  await page.getByRole("button", { name: /demo/i }).click();
  await expect(page.getByText(/Net worth|Toplam varlık/)).toBeVisible({ timeout: 15_000 });

  await page.goto("/cards");
  const view = page.locator('[data-view-select="cards"]');
  await expect(view).toHaveValue("rows", { timeout: 15_000 });
  await view.selectOption("matrix");
  const matrix = page.locator("[data-card-matrix]");
  await expect(matrix).toBeVisible();
  const months = () => matrix.locator("thead th").count();
  const six = await months();
  await page.getByRole("button", { name: "12 months" }).click();
  await expect(page.getByRole("button", { name: "12 months" })).toHaveAttribute("aria-pressed", "true");
  await expect.poll(months).toBe(six + 6);

  await page.reload();
  await expect(page.locator('[data-view-select="cards"]')).toHaveValue("matrix", { timeout: 15_000 });
  await expect(page.getByRole("button", { name: "12 months" })).toHaveAttribute("aria-pressed", "true");
  await expect.poll(months).toBe(six + 6);

  // another view, and back: the matrix still runs a year
  await page.locator('[data-view-select="cards"]').selectOption("calendar");
  await page.reload();
  await expect(page.locator('[data-view-select="cards"]')).toHaveValue("calendar", { timeout: 15_000 });
  await page.locator('[data-view-select="cards"]').selectOption("matrix");
  await expect(page.getByRole("button", { name: "12 months" })).toHaveAttribute("aria-pressed", "true");
});
