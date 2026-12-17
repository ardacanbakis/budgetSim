import { expect, Page, test } from "@playwright/test";
import { pinRates } from "./support/rates";

// the same rates in every run, offline or in CI (see support/rates.ts)
test.beforeEach(async ({ page }) => {
  await pinRates(page);
});

/**
 * Settings → How to use (components/settingsGuide.tsx): a tab of its own
 * under Help, in both languages, opened at a section by a link from the
 * dashboard's layout editor. Runs in the demo.
 */

async function enterDemo(page: Page, width = 1440, height = 1000) {
  await page.setViewportSize({ width, height });
  await page.goto("/welcome");
  await page.getByRole("button", { name: /demo/i }).click();
  await expect(page.getByText(/Net worth|Toplam varlık/).first()).toBeVisible({ timeout: 15_000 });
}

const SECTIONS = ["Your daily check", "Where things live", "Recording money", "Arranging the dashboard", "Looking ahead: Plan", "Looking back: Reports", "Phone and iPad", "Your data"];

test("How to use is a Settings tab under Help, with its contents and every section", async ({ page }) => {
  await enterDemo(page);
  await page.goto("/settings");
  const nav = page.getByRole("navigation", { name: "Settings" });
  await expect(nav.getByText("Help", { exact: true })).toBeVisible();
  await nav.getByRole("button", { name: /How to use/ }).click();
  await expect(page).toHaveURL(/\/settings\?tab=guide$/);
  const guide = page.locator("[data-guide]");
  await expect(guide.getByRole("heading", { name: "How to use BudgetSim" })).toBeVisible();
  const contents = guide.getByRole("navigation", { name: "On this page" }).getByRole("link");
  await expect(contents).toHaveText(SECTIONS.map((s, i) => `${i + 1}. ${s}`));
  await expect(guide.locator("[data-guide-section]")).toHaveCount(SECTIONS.length);
  // names on screen are in bold, as the app says them
  await expect(guide.locator('[data-guide-section="pages"] strong').first()).toHaveText("Dashboard");
  await expect(guide.locator('[data-guide-section="dashboard"]')).toContainText("drag its right edge to make it wider or narrower");
  // no stray markers left in the text
  expect(await guide.innerText()).not.toContain("**");
  // a contents link jumps to its section
  await contents.filter({ hasText: "Looking ahead: Plan" }).click();
  await expect(page.locator("#guide-ahead")).toBeInViewport();
  await page.screenshot({ path: "e2e/screenshots/settings-guide.png", fullPage: true });
});

test("the layout editor's How to use opens the guide at Arranging the dashboard", async ({ page }) => {
  await enterDemo(page, 1440, 900);
  await page.evaluate(() => localStorage.setItem("renovator-ui-style", "calm"));
  await page.goto("/settings?tab=dashboard");
  await page.getByRole("link", { name: "How to use" }).first().click();
  await expect(page).toHaveURL(/\/settings\?tab=guide#dashboard$/);
  await expect(page.locator("#guide-dashboard")).toBeInViewport();
});

test("reads naturally in Turkish", async ({ page }) => {
  await enterDemo(page);
  await page.evaluate(() => localStorage.setItem("renovator-locale", "tr"));
  await page.goto("/settings?tab=guide");
  const guide = page.locator("[data-guide]");
  await expect(guide.getByRole("heading", { name: "BudgetSim nasıl kullanılır" })).toBeVisible({ timeout: 15_000 });
  await expect(guide.getByRole("heading", { name: "4. Özeti düzenlemek" })).toBeVisible();
  await expect(guide.locator('[data-guide-section="pages"] strong').first()).toHaveText("Özet");
  expect(await guide.innerText()).not.toContain("**");
});
