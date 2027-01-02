import { expect, Page, test } from "@playwright/test";
import { testNow } from "./support/clock";
import { pinRates } from "./support/rates";

// the same rates in every run, offline or in CI (see support/rates.ts)
test.beforeEach(async ({ page }) => {
  await pinRates(page);
});

/**
 * The installed iPad app's sidebar, Plan opening on today, the Debt
 * calendar, the finished debts the journal offers, and Edit layout on every
 * page. Runs in the demo.
 */

const DEMO_KEY = "renovator-demo-v5";

/** yyyy-mm-dd, `months` from today, on `day` */
function monthDay(months: number, day: number): string {
  const d = testNow();
  const at = new Date(d.getFullYear(), d.getMonth() + months, day);
  return `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, "0")}-${String(at.getDate()).padStart(2, "0")}`;
}

async function enterDemo(page: Page, width = 1280, height = 900) {
  await page.setViewportSize({ width, height });
  await page.goto("/welcome");
  await page.getByRole("button", { name: /demo/i }).click();
  await expect(page.getByText(/Net worth|Toplam varlık/).first()).toBeVisible({ timeout: 15_000 });
}

/** Two loans of 1,000 a month: one paid off two months ago, one with a year and a half to go. */
async function addLoans(page: Page) {
  const done = { id: "e2e-done", name: "Old car", term: 3, start: monthDay(-5, 4) };
  const open = { id: "e2e-open", name: "Kitchen loan", term: 20, start: monthDay(-2, 4) };
  const rows = [
    ...[1, 2, 3].map((n) => ({ loanId: done.id, n, dueDate: monthDay(-5 + n, 4), status: "completed" })),
    ...Array.from({ length: 12 }, (_, i) => ({ loanId: open.id, n: i + 1, dueDate: monthDay(-1 + i, 4), status: i < 1 ? "completed" : "planned" })),
  ];
  await page.evaluate(
    ([key, loans, rows]) => {
      const s = JSON.parse(localStorage.getItem(key)!);
      const sample = s.transactions.find((t: { transferGroupId: unknown; direction: string }) => !t.transferGroupId && t.direction === "expense");
      const bank = s.accounts.find((a: { kind: string; currency: string }) => a.kind === "fiat" && a.currency === "TRY");
      for (const l of loans) {
        s.loans.push({
          id: l.id, name: l.name, kind: "consumer", currency: "TRY", principal: l.term * 1000, monthlyRatePct: 0, termMonths: l.term,
          startDate: l.start, installment: 1000, scheduleKind: "annuity", kkdfPct: 0, bsmvPct: 0, customInstalments: null, recurringTemplateId: null,
          direction: "owe", counterparty: null, depositAccountId: null, payAccountId: bank.id, payoffDate: null, createdAt: l.start,
        });
      }
      for (const r of rows) {
        s.transactions.push({
          ...sample, id: `${r.loanId}-${r.n}`, accountId: bank.id, direction: "expense", amount: 1000, description: "Instalment", dueDate: r.dueDate,
          status: r.status, completedAt: r.status === "completed" ? `${r.dueDate}T10:00:00.000Z` : null, loanId: r.loanId, recurringTemplateId: null, purchaseId: null,
          transferGroupId: null, legacy: false, fxSnapshot: null,
        });
      }
      localStorage.setItem(key, JSON.stringify(s));
    },
    [DEMO_KEY, [done, open], rows] as const
  );
}

test("the sidebar's last buttons clear the bottom of an installed iPad app", async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport: { width: 1373, height: 954 }, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  await pinRates(page);
  // Chromium can't pretend to be an installed app, so the app's own stylesheet is served as one would read it
  let rules = 0;
  await page.route("**/*.css*", async (route) => {
    const response = await route.fetch();
    const body = (await response.text()).replace(/\(display-mode:\s*standalone\)/g, () => (rules++, "(min-width: 0px)"));
    await route.fulfill({ response, body });
  });
  await page.goto("/welcome");
  await page.getByRole("button", { name: /demo/i }).click();
  await expect(page.getByText(/Net worth/).first()).toBeVisible({ timeout: 15_000 });
  expect(rules).toBeGreaterThan(0);
  const sidebar = page.locator("aside").first();
  // the app is laid out 32px lower than the glass it has: that much at the bottom can't be seen
  for (const height of [954, 700, 560]) {
    await page.setViewportSize({ width: 1373, height });
    const lowest = await sidebar.evaluate((el) => Math.max(...[...el.querySelectorAll("a, button")].filter((b) => !b.closest("nav")).map((b) => b.getBoundingClientRect().bottom)));
    expect(lowest).toBeLessThanOrEqual(height - 32);
    await expect(sidebar.getByRole("link", { name: "Settings" })).toBeInViewport({ ratio: 1 });
  }
  await context.close();
});

test("Plan opens with today in the middle, and Today leads back to it", async ({ page }) => {
  await enterDemo(page);
  await page.goto("/planner");
  const divider = page.getByRole("separator", { name: /^Today/ });
  const middle = () =>
    divider.evaluate((el) => {
      const box = el.getBoundingClientRect();
      return Math.abs(box.top + box.height / 2 - innerHeight / 2);
    });
  await expect.poll(middle).toBeLessThan(60);
  const pill = page.locator("[data-jump-today]");
  await expect(pill).toHaveCount(0);

  await page.mouse.move(500, 450);
  await page.mouse.wheel(0, 6000);
  await expect(pill).toBeVisible();
  await pill.click();
  await expect.poll(middle).toBeLessThan(60);
  await expect(pill).toHaveCount(0);
  // the smooth scroll has to end first: a wheel turned during it is lost
  await expect(async () => {
    const before = await page.evaluate(() => scrollY);
    await page.waitForTimeout(150);
    expect(await page.evaluate(() => scrollY)).toBe(before);
  }).toPass();
  await page.mouse.wheel(0, -6000);
  // scrolled away by hand, it stays where it was put
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
});

test("the Debt calendar shows each payment, when a debt finishes, and the way back to today", async ({ page }) => {
  await enterDemo(page);
  await addLoans(page);
  await page.goto("/planner?tab=debts");
  const shown = page.locator("[data-calendar-month]");
  await expect(shown).toHaveAttribute("data-calendar-month", monthDay(0, 1).slice(0, 7));
  const list = page.locator("[data-calendar-list]");
  await expect(list.getByText("Kitchen loan")).toBeVisible();
  await expect(page.locator("[data-calendar-today]")).toHaveCount(0);

  // the last instalment is further off than its rows are created: the schedule has it
  const finish = monthDay(18, 4);
  const row = page.locator("[data-milestone]").filter({ hasText: "Kitchen loan" });
  await expect(row).toContainText("1 of 20 paid");
  await row.getByRole("button", { name: "Show Kitchen loan on the calendar" }).click();
  await expect(shown).toHaveAttribute("data-calendar-month", finish.slice(0, 7));
  await expect(page.locator(`[data-day="${finish}"]`)).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(`[data-day="${finish}"]`)).toHaveAttribute("aria-label", /Kitchen loan finishes/);
  await expect(list).toContainText("Finishes");

  await page.locator("[data-calendar-today]").click();
  await expect(shown).toHaveAttribute("data-calendar-month", monthDay(0, 1).slice(0, 7));
  await page.getByRole("button", { name: "Previous month" }).click();
  await expect(shown).toHaveAttribute("data-calendar-month", monthDay(-1, 1).slice(0, 7));
  await expect(list).toContainText("paid");
});

test("the journal offers a finished debt, with its amount or without, and only once", async ({ page }) => {
  await enterDemo(page);
  await addLoans(page);
  await page.goto("/gadgets?tab=journal");
  const offers = page.locator("[data-milestone-offers]");
  await expect(offers).toContainText("Old car");
  await expect(offers).not.toContainText("Kitchen loan");
  // nothing is written until it's asked for
  await expect(page.locator("[data-entry]").filter({ hasText: "Old car" })).toHaveCount(0);

  await offers.getByRole("button", { name: "Add to journal: Old car" }).click();
  const entry = page.locator("[data-entry]").filter({ hasText: "Debt-free: Old car" });
  await expect(entry).toContainText("3,000");
  await expect(page.getByRole("button", { name: "Add to journal: Old car" })).toHaveCount(0);
  await page.reload();
  await expect(entry).toBeVisible();
  await expect(page.getByRole("button", { name: "Add to journal: Old car" })).toHaveCount(0);

  // a fresh start, this time without the amount
  await page.evaluate((key) => {
    const s = JSON.parse(localStorage.getItem(key)!);
    s.journal = (s.journal ?? []).filter((e: { title: string | null }) => !e.title?.includes("Old car"));
    delete s.settings.dashboardLayout?.milestoneLog;
    localStorage.setItem(key, JSON.stringify(s));
  }, DEMO_KEY);
  await page.reload();
  await offers.getByLabel("Include amounts").uncheck();
  await offers.getByRole("button", { name: "Add to journal: Old car" }).click();
  await expect(entry).toContainText("The last payment on Old car is made.");
  await expect(entry).not.toContainText("3,000");
});

test("a page is rearranged, keeps it over a reload, and resets", async ({ page }) => {
  await enterDemo(page);
  await page.goto("/gadgets");
  const canvas = page.locator('[data-page-canvas="gadgets"]');
  const converter = page.locator('[data-gadget="converter"]');
  const timers = page.locator('[data-gadget="timers"]');
  await expect(timers).toBeVisible();
  await expect(canvas).toHaveCount(0);

  await page.getByRole("button", { name: "Edit layout" }).click();
  await expect(canvas).toBeVisible();
  await canvas.getByRole("button", { name: /^Hide.*Converter/i }).click();
  await expect(converter).toHaveCount(0);
  await canvas.getByRole("button", { name: /later.*Timers|Timers.*later/i }).click();
  await page.getByRole("button", { name: "Done" }).click();

  await page.reload();
  await expect(timers).toBeVisible();
  await expect(converter).toHaveCount(0);
  const order = await page.locator("[data-gadget]").evaluateAll((els) => els.map((el) => (el as HTMLElement).dataset.gadget));
  expect(order[0]).not.toBe("timers");

  // the journal beside it is its own page
  await page.goto("/gadgets?tab=journal");
  await expect(page.locator("[data-page-canvas]")).toHaveCount(0);
  await page.goto("/gadgets");

  await page.getByRole("button", { name: "Edit layout" }).click();
  await page.locator("[data-sections-off]").getByRole("button", { name: /Converter/ }).click();
  await expect(converter).toBeVisible();
  await page.getByRole("button", { name: "Reset this page" }).click();
  await page.getByRole("button", { name: "Done" }).click();
  await expect(canvas).toHaveCount(0);
  await expect(converter).toBeVisible();
});

test("every page can be edited, and its sections don't overlap or overflow", async ({ page }) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await enterDemo(page, 1180, 820);
  await addLoans(page);
  for (const path of [
    "/accounts", "/cards", "/transactions", "/transactions?tab=income", "/transactions?tab=bills", "/victvs", "/planner", "/planner?tab=debts",
    "/planner?tab=evim", "/planner?tab=loan", "/reports", "/reports?tab=spending", "/reports?tab=networth", "/reports?tab=assets", "/gadgets", "/gadgets?tab=journal",
  ]) {
    await page.goto(path);
    await page.locator("[data-page-edit]").click();
    const canvas = page.locator("[data-page-canvas]");
    await expect(canvas, path).toBeVisible();
    const cells = canvas.locator("[data-columns] > *");
    await expect(async () => {
      const boxes = await cells.evaluateAll((els) => els.map((el) => el.getBoundingClientRect()).map((b) => [b.left, b.top, b.right, b.bottom]));
      expect(boxes.length, path).toBeGreaterThan(0);
      for (const [i, a] of boxes.entries()) {
        for (const b of boxes.slice(i + 1)) {
          const over = Math.min(a[2], b[2]) - Math.max(a[0], b[0]) > 1 && Math.min(a[3], b[3]) - Math.max(a[1], b[1]) > 1;
          expect(over, `${path}: two sections overlap`).toBe(false);
        }
      }
      // what's in a section fits the room it was given
      const spill = await cells.evaluateAll((els) => els.map((el) => el.scrollHeight - el.clientHeight));
      expect(Math.max(...spill), `${path}: a section is cut short`).toBeLessThan(4);
    }).toPass({ timeout: 10_000 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${path} scrolls sideways`).toBeLessThanOrEqual(0);
  }
  expect(errors).toEqual([]);
});

test("the neon $ is the app's icon: in the tab, on an Apple home screen, installed, and beside the name", async ({ page, request }) => {
  await enterDemo(page);
  const apple = page.locator('link[rel="apple-touch-icon"]');
  await expect(apple).toHaveAttribute("sizes", "180x180");
  const manifest = await (await request.get("/manifest.webmanifest")).json();
  const urls = [
    await apple.getAttribute("href"),
    await page.locator('link[rel="icon"]').first().getAttribute("href"),
    ...manifest.icons.map((i: { src: string }) => i.src),
  ];
  for (const url of urls) {
    const response = await request.get(url!);
    expect(response.status(), url!).toBe(200);
    expect(response.headers()["content-type"], url!).toMatch(/^image\//);
  }
  const mark = page.locator("aside").getByRole("link", { name: "BudgetSim" }).locator("img");
  expect(await mark.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);
});
