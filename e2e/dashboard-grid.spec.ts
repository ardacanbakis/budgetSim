import { expect, Page, test } from "@playwright/test";
import { pinRates } from "./support/rates";

// the same rates in every run, offline or in CI (see support/rates.ts)
test.beforeEach(async ({ page }) => {
  await pinRates(page);
});

/**
 * The version-2 dashboard's grid (components/dashboardGrid.tsx): every card
 * at a size you pick, packed, in a layout for wide screens and another for a
 * tablet or phone, each saved in user_settings.dashboard_layout.profiles.
 * Runs in the demo, in the Calm style.
 */

const DEMO_KEY = "renovator-demo-v5";

interface StoredProfile {
  order: string[];
  hidden: string[];
  shown: string[];
  sizes: Record<string, { w: number; h: string }>;
}

async function enterCalm(page: Page, width = 1600, height = 1000) {
  await page.setViewportSize({ width, height });
  await page.goto("/welcome");
  await page.getByRole("button", { name: /demo/i }).click();
  await expect(page.getByText(/Net worth|Toplam varlık/).first()).toBeVisible({ timeout: 15_000 });
  await page.evaluate(() => localStorage.setItem("renovator-ui-style", "calm"));
  await page.reload();
  await expect(page.getByText(/Net worth · USD/)).toBeVisible({ timeout: 15_000 });
}

const storedProfile = (page: Page, profile: "desktop" | "tablet") =>
  page.evaluate(
    ([key, name]) =>
      (JSON.parse(localStorage.getItem(key) ?? "{}").settings?.dashboardLayout?.profiles?.[name] ?? null) as StoredProfile | null,
    [DEMO_KEY, profile] as const
  );

const cell = (page: Page, id: string) => page.locator(`[data-dashboard-grid] > [data-card="${id}"]`);
const box = async (page: Page, id: string) => (await cell(page, id).boundingBox())!;

test("a card's width and height change on the dashboard, pack, and survive a reload", async ({ page }) => {
  await enterCalm(page);
  await expect(page.locator("[data-dashboard-grid]")).toHaveAttribute("data-dashboard-grid", "desktop");
  // a third each, side by side, until told otherwise
  await expect(cell(page, "budgets")).toHaveAttribute("data-size", "4:fit");
  const goals = await box(page, "goals");
  expect(Math.abs((await box(page, "budgets")).y - goals.y)).toBeLessThan(2);

  await page.getByRole("button", { name: /Edit layout/ }).click();
  await expect(page.getByText(/Editing the desktop layout/)).toBeVisible();
  // a budgets list offers a quarter up to two thirds, not the whole row
  const widths = page.getByRole("group", { name: "Width of Budgets" }).getByRole("button");
  await expect(widths).toHaveText(["¼", "⅓", "½", "⅔"]);
  await page.getByRole("group", { name: "Width of Budgets" }).getByRole("button", { name: "Two thirds" }).click();
  await page.getByRole("combobox", { name: "Height of Budgets" }).selectOption("s");
  await expect(cell(page, "budgets")).toHaveAttribute("data-size", "8:s");
  await expect.poll(async () => (await storedProfile(page, "desktop"))?.sizes.budgets).toEqual({ w: 8, h: "s" });
  // the tablet's layout is untouched
  expect(await storedProfile(page, "tablet")).toBeNull();

  await page.getByRole("button", { name: "Done" }).click();
  await page.reload();
  await expect(cell(page, "budgets")).toHaveAttribute("data-size", "8:s");
  // two thirds of the row the full-width chart takes, less a share of the gaps
  const budgets = await box(page, "budgets");
  const flow = await box(page, "monthly-flow");
  expect(budgets.width / flow.width).toBeGreaterThan(0.64);
  expect(budgets.width / flow.width).toBeLessThan(0.67);
  // the short preset: a 240px box that scrolls what doesn't fit
  const content = cell(page, "budgets").locator(":scope > div > div").first();
  expect(Math.round((await content.boundingBox())!.height)).toBe(240);
});

test("a short card slides up into the gap a tall neighbour leaves", async ({ page }) => {
  await enterCalm(page);
  // in the demo the goals card is shorter than avg spending beside it, so In gold, next, goes under goals
  const goals = await box(page, "goals");
  const gold = await box(page, "gold-lens");
  expect(Math.abs(gold.x - goals.x)).toBeLessThan(2);
  expect(gold.y).toBeGreaterThan(goals.y);
  expect(gold.y - (goals.y + goals.height)).toBeLessThan(40);
});

test("the headline's figures, a card's place and the cards on show are edited on the dashboard", async ({ page }) => {
  await enterCalm(page);
  await page.getByRole("button", { name: /Edit layout/ }).click();

  // the headline's options choose its figures
  await page.getByRole("button", { name: "Options: Net worth" }).click();
  const dialog = page.locator("[data-modal]");
  await dialog.getByRole("checkbox", { name: "Owed on cards" }).uncheck();
  await page.keyboard.press("Escape");
  await expect(page.locator('[data-card="cc-debt"]')).toHaveCount(0);
  await expect(page.locator('[data-card="safe-to-spend"]')).toBeVisible();

  // a card steps earlier, and hides; a hidden one comes back from its chip
  const order = () =>
    page.locator("[data-dashboard-grid] > [data-card]").evaluateAll((els) => els.map((el) => el.getAttribute("data-card")));
  const before = await order();
  const at = before.indexOf("goals");
  await page.getByRole("button", { name: "Earlier: Goals" }).click();
  await expect.poll(async () => (await order()).indexOf("goals")).toBe(at - 1);
  await page.getByRole("button", { name: "Hide Goals" }).click();
  await expect(cell(page, "goals")).toHaveCount(0);
  await page.locator("[data-cards-off]").getByRole("button", { name: "+ Goals" }).click();
  await expect(cell(page, "goals")).toBeVisible();
  await page.locator("[data-cards-off]").getByRole("button", { name: "+ 12-month trend" }).click();
  await expect(cell(page, "trend")).toBeVisible();

  const saved = await storedProfile(page, "desktop");
  expect(saved?.hidden).toContain("cc-debt");
  expect(saved?.shown).toEqual(expect.arrayContaining(["goals", "trend"]));
  // the headline can't be hidden
  await expect(page.getByRole("button", { name: "Hide Net worth" })).toHaveCount(0);
});

test("a card dragged by its bar onto another's place takes it", async ({ page }) => {
  // tall enough that both cards are on screen: the mouse can't reach past it
  await enterCalm(page, 1600, 2400);
  await page.getByRole("button", { name: /Edit layout/ }).click();
  const handle = page.getByRole("button", { name: "Move Avg monthly spending" });
  const target = cell(page, "accounts");
  const from = (await handle.boundingBox())!;
  const to = (await target.boundingBox())!;
  await page.mouse.move(from.x + 20, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + 40, from.y + 20, { steps: 4 });
  await page.mouse.move(to.x + to.width / 2, to.y + 60, { steps: 12 });
  await expect(target).toHaveAttribute("data-drop-target", "");
  await page.mouse.up();
  await expect
    .poll(async () => {
      const p = await storedProfile(page, "desktop");
      return p ? p.order.indexOf("avg-spend") < p.order.indexOf("accounts") : false;
    })
    .toBe(true);
});

test("a tablet has its own layout, and a phone lays it out in one column", async ({ page }) => {
  await enterCalm(page, 1024, 1300);
  await expect(page.locator("[data-dashboard-grid]")).toHaveAttribute("data-dashboard-grid", "tablet");
  // a third on a wide screen is half on a tablet
  await expect(cell(page, "budgets")).toHaveAttribute("data-size", "6:fit");
  await page.getByRole("button", { name: /Edit layout/ }).click();
  await expect(page.getByText(/Editing the tablet & phone layout/)).toBeVisible();
  // a tablet offers half and all
  await expect(page.getByRole("group", { name: "Width of Budgets" }).getByRole("button")).toHaveCount(2);
  await page.getByRole("button", { name: "Hide Monthly cashflow" }).click();
  await expect.poll(async () => (await storedProfile(page, "tablet"))?.hidden).toContain("monthly-flow");
  expect(await storedProfile(page, "desktop")).toBeNull();

  // the wide screen still has it
  await page.setViewportSize({ width: 1600, height: 1000 });
  await expect(page.locator("[data-dashboard-grid]")).toHaveAttribute("data-dashboard-grid", "desktop");
  await expect(cell(page, "monthly-flow")).toBeVisible();

  // a phone: the tablet's layout, every card the whole width
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator("[data-dashboard-grid]")).toHaveAttribute("data-columns", "1");
  await expect(cell(page, "monthly-flow")).toHaveCount(0);
  const grid = (await page.locator("[data-dashboard-grid]").boundingBox())!;
  expect(Math.abs((await box(page, "budgets")).width - grid.width)).toBeLessThan(2);
});
