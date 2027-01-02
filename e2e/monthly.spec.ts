import { expect, Page, test } from "@playwright/test";
import { testNow } from "./support/clock";
import { pinRates } from "./support/rates";

// the same rates in every run, offline or in CI (see support/rates.ts)
test.beforeEach(async ({ page }) => {
  await pinRates(page);
});

/**
 * The Monthly report (/reports, Reports' first tab): the month table, and
 * one month opened under it with ‹ › stepping. Runs in the demo, Classic at
 * 1280×800 and Pocket at 390×844.
 */

const SHOTS = "e2e/screenshots";

async function enterDemo(page: Page, opts: { width?: number; pocket?: boolean } = {}) {
  await page.setViewportSize({ width: opts.width ?? 1280, height: opts.pocket ? 844 : 800 });
  await page.goto("/welcome");
  await page.getByRole("button", { name: /demo/i }).click();
  await expect(page.getByText(/Net worth|Toplam varlık/).first()).toBeVisible({ timeout: 15_000 });
  await page.evaluate((pocket) => {
    for (const key of ["renovator-timeline-expected", "renovator-report-legacy"]) localStorage.removeItem(key);
    if (pocket) localStorage.setItem("renovator-phone-layout", "pocket");
  }, opts.pocket === true);
}

/** yyyy-mm, local, `months` from this one */
function monthFromNow(months: number): string {
  const d = testNow();
  d.setDate(1);
  d.setMonth(d.getMonth() + months);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

const table = (page: Page) => page.locator("[data-monthly-table]");
const detail = (page: Page) => page.locator("[data-month-detail]");

test.describe("Monthly report", () => {
  test("Reports opens on it: the past twelve months and the next six, this month open", async ({ page }) => {
    await enterDemo(page);
    await page.goto("/reports");
    await expect(page.getByRole("tab", { name: "Monthly" })).toHaveAttribute("aria-selected", "true");
    const rows = table(page).locator("tbody tr");
    await expect(rows).toHaveCount(19);
    await expect(rows.first()).toHaveAttribute("data-month", monthFromNow(-12));
    await expect(rows.last()).toHaveAttribute("data-month", monthFromNow(6));
    await expect(table(page).locator(`tr[data-month="${monthFromNow(0)}"]`)).toHaveAttribute("aria-selected", "true");
    await expect(detail(page)).toHaveAttribute("data-month-detail", monthFromNow(0));
    await expect(table(page).locator("tfoot tr")).toHaveCount(2);
    // this month: done so far and still to come
    await expect(page.locator("[data-month-progress]")).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/monthly-classic.png`, fullPage: true });

    // a row opens its month; ‹ › step from there
    await table(page).locator(`tr[data-month="${monthFromNow(-2)}"]`).click();
    await expect(detail(page)).toHaveAttribute("data-month-detail", monthFromNow(-2));
    await expect(page.locator("[data-month-progress]")).toHaveCount(0);
    await page.getByRole("button", { name: "Next month" }).click();
    await expect(detail(page)).toHaveAttribute("data-month-detail", monthFromNow(-1));
    await page.getByRole("button", { name: "Previous month" }).click();
    await page.getByRole("button", { name: "Previous month" }).click();
    await expect(detail(page)).toHaveAttribute("data-month-detail", monthFromNow(-3));

    // earlier months on request
    await page.getByRole("button", { name: /Show 12 earlier months/ }).click();
    await expect(rows).toHaveCount(31);
  });

  test("a card's payment opens to what it covers, by category", async ({ page }) => {
    await enterDemo(page);
    await page.goto("/reports");
    await expect(detail(page)).toBeVisible({ timeout: 15_000 });
    // the demo's Bonus Card has this month's statement
    const card = detail(page).locator('[data-card="Bonus Card"]');
    await expect(card).toBeVisible();
    await card.locator("summary").first().click();
    await expect(card.getByText("What it covers")).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/monthly-card-open.png`, fullPage: true });
  });

  test("Pocket: the same report under the picker, fitting a phone", async ({ page }) => {
    await enterDemo(page, { pocket: true, width: 390 });
    await page.goto("/reports");
    await expect(page.locator("[data-pocket-shell]")).toBeVisible({ timeout: 15_000 });
    const picker = page.getByRole("group", { name: /^(Report|Rapor)$/ });
    await expect(picker.getByRole("button", { name: "Monthly" })).toHaveAttribute("aria-pressed", "true");
    await expect(table(page).locator("tbody tr")).toHaveCount(19);
    await expect(detail(page)).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await page.screenshot({ path: `${SHOTS}/monthly-pocket.png`, fullPage: true });
  });
});
