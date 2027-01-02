import { expect, Page, test } from "@playwright/test";
import { testNow } from "./support/clock";
import { pinRates } from "./support/rates";

// the same rates in every run, offline or in CI (see support/rates.ts)
test.beforeEach(async ({ page }) => {
  await pinRates(page);
});

/**
 * One month, one figure (lib/ui/monthly.ts): the dashboards' Month card and
 * cashflow chart read a month the way Reports → Monthly does, and Monthly took
 * in Cash flow. Runs in the demo.
 */

const DEMO_KEY = "renovator-demo-v5";

async function enterDemo(page: Page) {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/welcome");
  await page.getByRole("button", { name: /demo/i }).click();
  await expect(page.getByText(/Net worth|Toplam varlık/).first()).toBeVisible({ timeout: 15_000 });
}

/**
 * A figure once it has stopped moving: on the demo's first load the
 * recurring rows are still being laid out, and every screen shows the month
 * filling in for a moment.
 */
async function settled(page: Page, locator: ReturnType<Page["locator"]>, attr: string): Promise<string> {
  let last = "";
  let same = 0;
  for (let i = 0; i < 30; i++) {
    const now = (await locator.getAttribute(attr)) ?? "";
    same = now && now === last ? same + 1 : 0;
    if (same >= 3) return now;
    last = now;
    await page.waitForTimeout(400);
  }
  return last;
}

const monthKey = (offset: number) => {
  const d = testNow();
  const m = new Date(d.getFullYear(), d.getMonth() + offset, 1);
  return `${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, "0")}`;
};

test("the Month card and Reports → Monthly say the same about this month, last month and next", async ({ page }) => {
  await enterDemo(page);
  // the first open lays the recurring rows out; read both screens from what it saved
  await expect(page.locator('[data-card="attention"], [data-reminders="banners"]').first()).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(1500);
  await page.reload();
  const card = page.locator('[data-card="month"]');
  const totals = card.locator("[data-month-totals]");
  const read: Record<string, string> = {};
  await expect(totals).toBeVisible({ timeout: 15_000 });
  read[monthKey(0)] = await settled(page, totals, "data-month-totals");
  await card.getByRole("button", { name: "Previous month" }).click();
  await expect(card.locator("[data-month-step]")).toHaveAttribute("data-month-step", monthKey(-1));
  read[monthKey(-1)] = await settled(page, card.locator("[data-month-totals]"), "data-month-totals");
  await card.getByRole("button", { name: "Next month" }).click();
  await card.getByRole("button", { name: "Next month" }).click();
  await expect(card.locator("[data-month-step]")).toHaveAttribute("data-month-step", monthKey(1));
  read[monthKey(1)] = await settled(page, card.locator("[data-month-totals]"), "data-month-totals");

  await page.goto("/reports");
  for (const [month, figures] of Object.entries(read)) {
    await expect(page.locator(`[data-monthly-table] tr[data-month="${month}"]`)).toHaveAttribute("data-month-figures", figures, { timeout: 15_000 });
  }
  // and the months have something in them, so the match means something
  expect(Object.values(read).some((f) => f !== "0.00|0.00")).toBe(true);
});

test("Cash flow is Monthly now: its old address lands there, chart and table", async ({ page }) => {
  await enterDemo(page);
  await page.goto("/reports?tab=cashflow");
  await expect(page.getByRole("tab", { name: "Monthly" })).toHaveAttribute("aria-selected", "true", { timeout: 15_000 });
  await expect(page.getByRole("tab", { name: "Cash flow" })).toHaveCount(0);
  await expect(page.locator("[data-monthly-chart]")).toBeVisible();
  await expect(page.locator("[data-monthly-table]")).toBeVisible();
});

test("the cashflow chart runs six months or twelve, done or with what's planned", async ({ page }) => {
  await enterDemo(page);
  const chart = page.locator('[data-card="monthly-flow"]');
  await expect(chart.locator("[data-flow-months]")).toHaveAttribute("data-flow-months", "6");
  await expect(chart.locator("[data-flow-planned]")).toHaveCount(0);

  // Classic's dashboard has no ⚙: its options are under its row in Settings
  await page.goto("/settings?tab=dashboard");
  const row = page.locator('[data-card-row="monthly-flow"]');
  await row.getByRole("group", { name: "Months shown" }).getByRole("button", { name: "12 months" }).click();
  await row.getByRole("checkbox", { name: /Include what's planned/ }).check();
  await expect
    .poll(() => page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? "{}").settings?.dashboardLayout?.cardOptions?.["monthly-flow"], DEMO_KEY))
    .toEqual({ months: 12, planned: true });

  await page.goto("/");
  await expect(chart.locator("[data-flow-months]")).toHaveAttribute("data-flow-months", "12", { timeout: 15_000 });
  await expect(chart.locator("[data-flow-planned]")).toHaveText("with what's planned");
});
