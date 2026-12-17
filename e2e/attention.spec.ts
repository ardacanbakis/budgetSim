import { expect, Page, test } from "@playwright/test";
import { pinRates } from "./support/rates";

// the same rates in every run, offline or in CI (see support/rates.ts)
test.beforeEach(async ({ page }) => {
  await pinRates(page);
});

/**
 * Needs attention (components/attention.tsx): what's waiting on you, as one
 * card leading the version-2 dashboard and a small notice in the header of
 * every other page. The demo has two things overdue: the rent (a bill) and
 * the Bonus Card's statement.
 */

const DEMO_KEY = "renovator-demo-v5";

async function enterCalm(page: Page) {
  await page.setViewportSize({ width: 1440, height: 1100 });
  await page.goto("/welcome");
  await page.getByRole("button", { name: /demo/i }).click();
  await expect(page.getByText(/Net worth|Toplam varlık/).first()).toBeVisible({ timeout: 15_000 });
  await page.evaluate(() => localStorage.setItem("renovator-ui-style", "calm"));
  await page.reload();
  await expect(page.getByText(/Net worth · USD/)).toBeVisible({ timeout: 15_000 });
}

const attention = (page: Page) => page.locator('[data-dashboard-grid] > [data-card="attention"]');
const notice = (page: Page) => page.locator("[data-attention-notice]");

test("leads the dashboard with what's late, and replaces the banners", async ({ page }) => {
  await enterCalm(page);
  const order = await page.locator("[data-dashboard-grid] > [data-card]").evaluateAll((els) => els.map((el) => el.getAttribute("data-card")));
  expect(order[0]).toBe("attention");
  await expect(attention(page).locator("[data-attention]")).toHaveAttribute("data-attention", "2");
  await expect(attention(page)).toContainText("2 to do");
  await expect(attention(page).locator('[data-reminder="overdue"]')).toHaveCount(2);
  await expect(attention(page).getByRole("button", { name: "Mark paid" })).toBeVisible();
  await expect(attention(page).getByRole("button", { name: "Record payment" })).toBeVisible();
  // said once: no banners above the grid, and no notice on the dashboard itself
  await expect(page.locator('[data-reminders="banners"]')).toHaveCount(0);
  await expect(notice(page)).toHaveCount(0);
});

test("every other page has a small notice that counts the same and leads back", async ({ page }) => {
  await enterCalm(page);
  await page.goto("/cards");
  await expect(notice(page)).toHaveText("2 to do", { timeout: 15_000 });
  await expect(notice(page)).toHaveAttribute("data-attention-notice", "overdue");

  // put one off until tomorrow, from the dashboard: the notice follows
  await notice(page).click();
  await expect(page).toHaveURL(/\/$/);
  await attention(page).locator('[data-reminder="overdue"]').filter({ hasText: "Rent" }).getByRole("button", { name: "Not now" }).click();
  await expect(attention(page).locator("[data-attention]")).toHaveAttribute("data-attention", "1");
  await expect(attention(page)).toContainText("1 put off until tomorrow");
  await page.goto("/transactions");
  await expect(notice(page)).toHaveText("1 to do", { timeout: 15_000 });
});

test("its options choose what it lists, and say so when all is clear", async ({ page }) => {
  await enterCalm(page);
  await page.getByRole("button", { name: /Edit layout/ }).click();
  await page.getByRole("button", { name: "Options: Needs attention" }).click();
  const dialog = page.locator("[data-modal]");
  await dialog.getByRole("checkbox", { name: /^Card statements/ }).uncheck();
  await dialog.getByRole("checkbox", { name: /^Loan instalments and bills/ }).uncheck();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Done" }).click();
  await expect(attention(page).locator("[data-attention]")).toHaveAttribute("data-attention", "0");
  await expect(attention(page)).toContainText("All paid and up to date");
  // the notice counts what the card lists
  await page.goto("/cards");
  // once the cards are on screen, what the notice counts has loaded too
  await expect(page.getByRole("main").getByText("Bonus Card").first()).toBeVisible({ timeout: 15_000 });
  await expect(notice(page)).toHaveCount(0);

  const saved = await page.evaluate(
    (key) => JSON.parse(localStorage.getItem(key) ?? "{}").settings?.dashboardLayout?.cardOptions?.attention,
    DEMO_KEY
  );
  expect(saved?.off).toEqual(["cards", "bills"]);

  // and with "leave while clear", it leaves
  await page.goto("/settings?tab=dashboard");
  await page.locator("[data-grid-preview]").getByRole("button", { name: /^Needs attention, / }).click();
  await page.locator('[data-inspector="attention"]').getByRole("checkbox", { name: /Leave the dashboard while there's nothing to do/ }).check();
  await page.goto("/");
  await expect(page.getByText(/Net worth · USD/)).toBeVisible({ timeout: 15_000 });
  await expect(attention(page)).toHaveCount(0);
});

test("turned off, the reminders come back as banners above the grid", async ({ page }) => {
  await enterCalm(page);
  await page.getByRole("button", { name: /Edit layout/ }).click();
  await page.getByRole("button", { name: "Hide Needs attention" }).click();
  await page.getByRole("button", { name: "Done" }).click();
  await expect(attention(page)).toHaveCount(0);
  await expect(page.locator('[data-reminders="banners"] [data-reminder="overdue"]')).toHaveCount(2);
});
