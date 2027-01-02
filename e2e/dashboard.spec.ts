import { expect, Page, test } from "@playwright/test";
import { testNow } from "./support/clock";
import { drop } from "./support/drag";
import { pinRates } from "./support/rates";

// the same rates in every run, offline or in CI (see support/rates.ts)
test.beforeEach(async ({ page }) => {
  await pinRates(page);
});

/**
 * The dashboards' cards and accounts: the layout the user keeps for them
 * (lib/ui/dashboardLayout.ts), synced in user_settings.dashboard_layout, and
 * what Classic, version 2 and Settings do with it. Runs in the demo.
 */

const DEMO_KEY = "renovator-demo-v5";

interface StoredLayout {
  order: string[];
  hidden: string[];
  shown?: string[];
  accounts?: { hidden: string[]; hideEmpty: boolean; limit: number | null };
  upcomingDays?: number;
  monthVictvs?: boolean;
  profiles?: Partial<Record<"desktop" | "tablet", { order: string[]; hidden: string[]; shown: string[] }>>;
}

async function enterDemo(page: Page) {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/welcome");
  await page.getByRole("button", { name: /demo/i }).click();
  await expect(page.getByText(/Net worth|Toplam varlık/)).toBeVisible({ timeout: 15_000 });
}

const storedLayout = (page: Page) =>
  page.evaluate(
    (key) => (JSON.parse(localStorage.getItem(key) ?? "{}").settings?.dashboardLayout ?? null) as StoredLayout | null,
    DEMO_KEY
  );

const card = (page: Page, id: string) => page.locator(`[data-card="${id}"]`);

// the saved order less Needs attention, which leads it but is off on Classic
const classicOrder = (layout: StoredLayout | null) => layout?.order.filter((id) => id !== "attention");

// the cards Classic starts without, as Edit layout offers them (Needs
// attention leads the order; Classic keeps its banners until it's turned on)
const OFF_CHIPS = [
  "+ Needs attention",
  "+ In gold",
  "+ 12-month trend",
  "+ Recent activity",
  "+ VICTVS outlook",
  "+ Cards & debt",
];

test.describe("Classic dashboard layout", () => {
  test("a hidden card comes back from a translated chip, and the choice survives a reload", async ({ page }) => {
    await enterDemo(page);
    await expect(card(page, "goals")).toBeVisible();
    // the gold lens has never been on Classic, and still isn't
    await expect(card(page, "gold-lens")).toHaveCount(0);
    // nothing is written just by looking
    expect(await storedLayout(page)).toBeNull();

    await page.getByRole("button", { name: /Edit layout/ }).click();
    const chips = page.locator("[data-cards-off] button");
    // the cards that are off by default are offered too, by name
    await expect(chips).toHaveText(OFF_CHIPS);
    await expect(page.getByRole("link", { name: /More options/ })).toHaveAttribute("href", "/settings?tab=dashboard");

    await card(page, "goals").getByRole("button", { name: "Hide" }).click();
    await expect(card(page, "goals")).toHaveCount(0);
    // in the layout's order: after Needs attention, which leads it
    await expect(chips).toHaveText([OFF_CHIPS[0], "+ Goals", ...OFF_CHIPS.slice(1)]);
    await expect.poll(async () => (await storedLayout(page))?.hidden).toEqual(["goals"]);

    await page.reload();
    await expect(card(page, "net-worth")).toBeVisible({ timeout: 15_000 });
    await expect(card(page, "goals")).toHaveCount(0);

    await page.getByRole("button", { name: /Edit layout/ }).click();
    await page.getByRole("button", { name: "+ Goals" }).click();
    await expect(card(page, "goals")).toBeVisible();
    await expect(chips).toHaveText(OFF_CHIPS);
    await expect.poll(async () => (await storedLayout(page))?.hidden).toEqual([]);

    // and a card that was off by default is turned on the same way
    await page.getByRole("button", { name: "+ In gold" }).click();
    await expect(card(page, "gold-lens")).toBeVisible();
    // an explicit choice either way, so it holds in every style
    await expect.poll(async () => (await storedLayout(page))?.shown).toEqual(["goals", "gold-lens"]);
  });

  test("the arrows move a card among those on screen and the order is saved", async ({ page }) => {
    await enterDemo(page);
    await page.getByRole("button", { name: /Edit layout/ }).click();
    await card(page, "safe-to-spend").getByRole("button", { name: "Move up" }).click();
    await expect.poll(async () => classicOrder(await storedLayout(page))?.slice(0, 2)).toEqual(["safe-to-spend", "net-worth"]);
    await expect(page.locator("[data-card]").first()).toHaveAttribute("data-card", "safe-to-spend");

    await page.reload();
    await expect(page.locator("[data-card]").first()).toHaveAttribute("data-card", "safe-to-spend", { timeout: 15_000 });
  });

  test("names the cards in Turkish", async ({ page }) => {
    await enterDemo(page);
    await page.evaluate(() => localStorage.setItem("renovator-locale", "tr"));
    await page.reload();
    await page.getByRole("button", { name: /Düzeni düzenle/ }).click();
    await expect(page.locator("[data-cards-off] button")).toHaveText([
      "+ Dikkat gerektirenler",
      "+ Altın cinsinden",
      "+ 12 aylık gidişat",
      "+ Son hareketler",
      "+ VICTVS görünümü",
      "+ Kartlar ve borç",
    ]);
    await expect(page.getByRole("link", { name: /Diğer seçenekler/ })).toBeVisible();
  });
});

/**
 * Changes the stored demo data the way another device's save would, then
 * reloads: a zero-balance account (the demo has none) and the dashboards'
 * account choices.
 */
async function seedAccounts(page: Page, accounts: Partial<NonNullable<StoredLayout["accounts"]>> | null, addEmpty = true) {
  await page.evaluate(
    ({ key, accounts, addEmpty }) => {
      const store = JSON.parse(localStorage.getItem(key) ?? "{}");
      if (addEmpty && !store.accounts.some((a: { name: string }) => a.name === "Empty drawer")) {
        const template = store.accounts.find((a: { name: string }) => a.name === "Ziraat TRY");
        store.accounts.push({ ...template, id: "e2e-empty-drawer", name: "Empty drawer", openingBalance: 0 });
      }
      const ziraat = store.accounts.find((a: { name: string }) => a.name === "Ziraat TRY").id;
      if (accounts) {
        const layout = store.settings.dashboardLayout ?? { order: [], hidden: [] };
        layout.accounts = {
          hidden: [],
          hideEmpty: false,
          limit: 5,
          ...accounts,
          // "ziraat" stands in for the demo's generated id
          ...(accounts.hidden ? { hidden: accounts.hidden.map((id) => (id === "ziraat" ? ziraat : id)) } : {}),
        };
        store.settings.dashboardLayout = layout;
      }
      localStorage.setItem(key, JSON.stringify(store));
    },
    { key: DEMO_KEY, accounts, addEmpty }
  );
  await page.reload();
  await expect(card(page, "net-worth")).toBeVisible({ timeout: 15_000 });
}

const accountsCard = (page: Page) => card(page, "accounts");

test.describe("Dashboard accounts", () => {
  test("Classic lists accounts by value with cards as owed, up to its limit", async ({ page }) => {
    await enterDemo(page);
    const rows = accountsCard(page).locator("div.flex.justify-between");
    // six open accounts, five shown: the biggest first, then "+1 more"
    await expect(rows).toHaveCount(5);
    await expect(accountsCard(page).getByRole("link", { name: "+1 more →" })).toHaveAttribute("href", "/accounts");
    await expect(accountsCard(page)).not.toContainText("Bonus Card");

    // with no limit the card comes last, at what it's owed
    await seedAccounts(page, { limit: null }, false);
    await expect(rows).toHaveCount(6);
    await expect(rows.last()).toContainText("Bonus Card");
    await expect(rows.last()).toContainText("−₺90,220.30");
  });

  test("hiding an account or the empty ones tidies every dashboard and moves no total", async ({ page }) => {
    await enterDemo(page);
    const netWorth = (await card(page, "net-worth").textContent())!;

    await seedAccounts(page, { limit: null });
    await expect(accountsCard(page)).toContainText("Empty drawer");
    await expect(card(page, "net-worth")).toHaveText(netWorth);

    await seedAccounts(page, { limit: null, hideEmpty: true, hidden: ["ziraat"] });
    await expect(accountsCard(page)).not.toContainText("Empty drawer");
    await expect(accountsCard(page)).not.toContainText("Ziraat TRY");
    await expect(accountsCard(page).locator("[data-accounts-left-out]")).toHaveText("1 hidden · 1 empty");
    await expect(accountsCard(page).locator("[data-accounts-left-out]")).toHaveAttribute(
      "href",
      "/settings?tab=dashboard#accounts"
    );
    await expect(card(page, "net-worth")).toHaveText(netWorth);

    // version 2 reads the same choices
    await page.evaluate(() => localStorage.setItem("renovator-ui-style", "calm"));
    await page.reload();
    await expect(page.getByText(/Net worth · USD/)).toBeVisible({ timeout: 15_000 });
    await expect(accountsCard(page).locator("[data-accounts-left-out]")).toHaveText("1 hidden · 1 empty");
    await expect(accountsCard(page)).toContainText("Wise USD");
    await expect(accountsCard(page)).not.toContainText("Ziraat TRY");
    await expect(accountsCard(page)).not.toContainText("Empty drawer");
  });
});

test.describe("Pocket accounts strip", () => {
  test("leaves out the hidden account and counts it on the end tile", async ({ page }) => {
    await enterDemo(page);
    await seedAccounts(page, { hidden: ["ziraat"] }, false);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => {
      localStorage.setItem("renovator-phone-layout", "pocket");
      localStorage.removeItem("renovator-pocket-home");
    });
    await page.reload();
    const strip = page.locator("section").filter({ has: page.getByRole("heading", { name: "Accounts" }) });
    await expect(strip.locator("li").last()).toContainText("All accounts", { timeout: 15_000 });
    await expect(strip.locator("li").last()).toContainText("+1");
    await expect(strip.getByRole("link", { name: /Wise USD/ })).toBeVisible();
    await expect(strip.getByRole("link", { name: /Ziraat TRY/ })).toHaveCount(0);
    // cards still come last among the tiles
    await expect(strip.locator("li").nth(-2)).toContainText("Bonus Card");
  });
});

// on a wide screen the tabs are the side nav, and the open one is the current page
// the Settings tabs, in their own nav: a tab's name can also be a button's on the page (Sidebar's "Dashboard")
const tabButton = (page: Page, name: RegExp) => page.getByRole("navigation", { name: /^(Settings|Ayarlar)$/ }).getByRole("button", { name });

test.describe("Settings → Dashboard", () => {
  test("opens by link, is remembered, and switching tabs keeps working after a query", async ({ page }) => {
    await enterDemo(page);
    await page.goto("/settings?tab=dashboard");
    await expect(tabButton(page, /Dashboard$/)).toHaveAttribute("aria-current", "page");
    await expect(page.getByRole("heading", { name: "Dashboard cards" })).toBeVisible();
    await expect(page.getByText(/This one uses the Classic style/)).toBeVisible();

    // the tabs still switch, and say so in the URL
    await tabButton(page, /Data$/).click();
    await expect(page).toHaveURL(/\/settings\?tab=data$/);
    await expect(tabButton(page, /Data$/)).toHaveAttribute("aria-current", "page");
    await tabButton(page, /Dashboard$/).click();
    await expect(page).toHaveURL(/\/settings\?tab=dashboard$/);

    // the sidebar's plain /settings brings no old query back, and opens the last tab
    const sidebar = page.locator("aside nav");
    await sidebar.locator('a[href="/accounts"]').click();
    await expect(page).toHaveURL(/\/accounts$/);
    // Settings sits in the sidebar's corner, beside Log out
    await page.locator('aside [data-sidebar-footer] a[href="/settings"]').click();
    await expect(page).toHaveURL(/\/settings$/);
    await expect(tabButton(page, /Dashboard$/)).toHaveAttribute("aria-current", "page");
    await tabButton(page, /Preferences$/).click();
    await expect(page).toHaveURL(/\/settings\?tab=preferences$/);
    await expect(page.getByText(/Display currency/).first()).toBeVisible();
  });

  test("a card switched on in Settings shows on the dashboard and stays on", async ({ page }) => {
    await enterDemo(page);
    await page.goto("/settings?tab=dashboard");
    const gold = page.getByRole("checkbox", { name: "Show In gold" });
    await expect(gold).not.toBeChecked();
    await gold.check();
    await expect(gold).toBeChecked();
    // Upcoming's range sits under it while it's on
    const range = page.getByRole("group", { name: "Looks ahead" });
    await expect(range.getByRole("button", { name: "30 days" })).toHaveAttribute("aria-pressed", "true");
    await range.getByRole("button", { name: "14 days" }).click();
    await expect.poll(async () => (await storedLayout(page))?.upcomingDays).toBe(14);
    await page.getByRole("checkbox", { name: "Show Upcoming" }).uncheck();
    await expect(range).toHaveCount(0);

    await page.goto("/");
    await expect(card(page, "gold-lens")).toBeVisible({ timeout: 15_000 });
    await expect(card(page, "upcoming")).toHaveCount(0);
    await page.reload();
    await expect(card(page, "gold-lens")).toBeVisible({ timeout: 15_000 });
    // the net-worth words stay the net-worth card's alone
    await expect(page.getByText(/Net worth|Toplam varlık/)).toBeVisible();

    // and Reset puts every card back
    await page.goto("/settings?tab=dashboard");
    await page.getByRole("button", { name: "Reset cards" }).click();
    await expect(gold).not.toBeChecked();
    await expect(page.getByRole("checkbox", { name: "Show Upcoming" })).toBeChecked();
  });

  test("the account choices tidy the dashboard and say totals don't change", async ({ page }) => {
    await enterDemo(page);
    const netWorth = (await card(page, "net-worth").textContent())!;
    await seedAccounts(page, null);
    await page.goto("/settings?tab=dashboard");
    await expect(page.getByText("Hidden accounts still count in every total")).toBeVisible();
    await page.getByRole("switch", { name: "Hide empty accounts (1 now)" }).check();
    await page.getByRole("checkbox", { name: "Show Ziraat TRY on the dashboards" }).uncheck();
    await page.getByRole("combobox").filter({ has: page.locator("option", { hasText: "All" }) }).selectOption("all");
    await expect.poll(async () => (await storedLayout(page))?.accounts).toMatchObject({ hideEmpty: true, limit: null });

    await page.goto("/");
    await expect(accountsCard(page)).toContainText("Wise USD", { timeout: 15_000 });
    await expect(accountsCard(page)).not.toContainText("Ziraat TRY");
    await expect(accountsCard(page)).not.toContainText("Empty drawer");
    await expect(card(page, "net-worth")).toHaveText(netWorth);

    // the footer leads back to the account list in Settings
    await accountsCard(page).locator("[data-accounts-left-out]").click();
    await expect(page).toHaveURL(/\/settings\?tab=dashboard#accounts$/);
    await expect(page.getByRole("heading", { name: "Dashboard accounts" })).toBeInViewport();
    await page.getByRole("button", { name: "Show all accounts" }).click();
    await expect(page.getByRole("checkbox", { name: "Show Ziraat TRY on the dashboards" })).toBeChecked();
  });

  test("reads in Turkish", async ({ page }) => {
    await enterDemo(page);
    await page.evaluate(() => localStorage.setItem("renovator-locale", "tr"));
    await page.goto("/settings?tab=dashboard");
    await expect(tabButton(page, /Özet$/)).toHaveAttribute("aria-current", "page");
    await expect(page.getByRole("heading", { name: "Özet kartları" })).toBeVisible();
    await expect(page.getByText(/Gizli hesaplar her toplamda sayılmaya devam eder/)).toBeVisible();
  });
});

test.describe("Version 2 dashboard", () => {
  test("follows the cards chosen in Settings and keeps its headline", async ({ page }) => {
    await enterDemo(page);
    await page.evaluate(() => localStorage.setItem("renovator-ui-style", "calm"));
    await page.reload();
    await expect(page.getByText(/Net worth · USD/)).toBeVisible({ timeout: 15_000 });
    for (const id of ["safe-to-spend", "cc-debt", "victvs", "accounts", "upcoming", "monthly-flow", "gold-lens", "budgets", "goals", "avg-spend"]) {
      await expect(card(page, id)).toBeVisible();
    }
    await expect(page.getByRole("link", { name: /Customise/ })).toHaveAttribute("href", "/settings?tab=dashboard");

    // a 1280px screen uses the wide layout, which nobody has arranged yet
    await page.goto("/settings?tab=dashboard");
    await expect(page.getByRole("tab", { name: /Desktop/ })).toHaveAttribute("aria-selected", "true");
    await expect(page.getByText(/Not arranged yet/)).toBeVisible();
    // the layout is drawn, and worked on there: the headline can't be taken
    // off in this style, and its figures are its options, in the panel
    const drawing = page.locator('[data-grid-preview="desktop"]');
    await expect(drawing.getByRole("button", { name: "Remove Net worth" })).toHaveCount(0);
    await drawing.getByRole("button", { name: "Remove In gold" }).click();
    await drawing.getByRole("button", { name: /^Net worth, / }).click();
    await expect(page.locator('[data-inspector="net-worth"]')).toContainText("Always shown in this style");
    await page.locator('[data-inspector="net-worth"]').getByRole("checkbox", { name: "Safe to spend", exact: true }).uncheck();
    await drawing.getByRole("button", { name: "Remove Upcoming" }).click();
    await drawing.getByRole("button", { name: /^Avg monthly spending, / }).click();
    await page.getByRole("button", { name: "Earlier: Avg monthly spending" }).click();
    await expect.poll(async () => (await storedLayout(page))?.profiles?.desktop?.hidden).toEqual(["gold-lens", "safe-to-spend", "upcoming"]);
    // Classic's choices, and the tablet's layout, are left as they were
    expect((await storedLayout(page))?.hidden).toEqual([]);
    expect((await storedLayout(page))?.profiles?.tablet).toBeUndefined();

    await page.goto("/");
    await expect(page.getByText(/Net worth · USD/)).toBeVisible({ timeout: 15_000 });
    await expect(card(page, "gold-lens")).toHaveCount(0);
    await expect(card(page, "safe-to-spend")).toHaveCount(0);
    await expect(card(page, "upcoming")).toHaveCount(0);
    await expect(card(page, "cc-debt")).toBeVisible();
    // the grid follows the layout's order
    const grid = page.locator("[data-card='budgets'], [data-card='goals'], [data-card='avg-spend']");
    await expect(grid).toHaveCount(3);
    expect(await grid.evaluateAll((els) => els.map((el) => el.getAttribute("data-card")))).toEqual(["budgets", "avg-spend", "goals"]);
  });
});

test.describe("Upcoming", () => {
  /** A planned transfer between two of your own accounts, `days` ahead, as both its legs. */
  async function seedTransfer(page: Page, days: number) {
    await page.evaluate(
      ({ key, days }) => {
        const store = JSON.parse(localStorage.getItem(key) ?? "{}");
        const id = (name: string) => store.accounts.find((a: { name: string }) => a.name === name).id;
        const d = new Date();
        d.setDate(d.getDate() + days);
        const due = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
        const leg = {
          categoryId: null,
          status: "planned",
          dueDate: due,
          completedAt: null,
          description: "Move to savings",
          fxSnapshot: null,
          transferGroupId: "e2e-transfer",
          transferMarketRate: null,
          recurringTemplateId: null,
          loanId: null,
          victvsPayoutId: null,
          purchaseId: null,
          legacy: false,
          createdAt: new Date().toISOString(),
        };
        store.transactions.push(
          { ...leg, id: "e2e-leg-out", accountId: id("Ziraat TRY"), direction: "expense", amount: 4000 },
          { ...leg, id: "e2e-leg-in", accountId: id("EUR Savings"), direction: "income", amount: 80 }
        );
        // only a week ahead, so the list stays short enough to show it
        store.settings.dashboardLayout = { order: [], hidden: [], upcomingDays: 7 };
        localStorage.setItem(key, JSON.stringify(store));
      },
      { key: DEMO_KEY, days }
    );
    await page.reload();
    await expect(card(page, "net-worth")).toBeVisible({ timeout: 15_000 });
  }

  test("Classic lists card statements with Pay, and a transfer once", async ({ page }) => {
    await enterDemo(page);
    const upcoming = card(page, "upcoming");
    const statement = upcoming.locator("[data-upcoming=card]").filter({ hasText: "Bonus Card" });
    await expect(statement).toBeVisible();
    // the VICTVS card shows the unpaid sessions, so Upcoming doesn't repeat them
    await expect(upcoming.locator("[data-upcoming=victvs]")).toHaveCount(0);

    // Pay opens the payment form over the dashboard instead of following the card's link
    await statement.getByRole("button", { name: "Pay Bonus Card" }).click();
    const form = page.getByText(/ — Bonus Card$/);
    await expect(form).toBeVisible();
    await expect(page).toHaveURL(/\/$/);
    await page.keyboard.press("Escape");
    await expect(form).toHaveCount(0);

    await seedTransfer(page, 3);
    await expect(upcoming.getByText("Move to savings")).toHaveCount(1);
    await expect(upcoming.getByRole("heading", { name: "Upcoming" })).toBeVisible();
  });

  test("version 2 lists the same, and the VICTVS row comes back when its card is off", async ({ page }) => {
    await enterDemo(page);
    await seedTransfer(page, 3);
    await page.evaluate(() => localStorage.setItem("renovator-ui-style", "calm"));
    await page.reload();
    const upcoming = card(page, "upcoming");
    await expect(upcoming.getByText("Move to savings")).toHaveCount(1, { timeout: 15_000 });
    // the late statement is Needs attention's to say, so Upcoming leaves it out
    await expect(card(page, "attention").getByText(/Bonus Card statement/)).toBeVisible();
    await expect(upcoming.locator("[data-upcoming=card]").filter({ hasText: "Bonus Card" })).toHaveCount(0);
    await expect(upcoming.getByRole("button", { name: /Complete/ }).first()).toBeVisible();
    await expect(upcoming.locator("[data-upcoming=victvs]")).toHaveCount(0);

    // off the headline (one of its figures in this style), the row comes back;
    // and told to list everything, Upcoming has the statement again, with Pay
    await page.goto("/settings?tab=dashboard");
    const drawing = page.locator("[data-grid-preview]");
    await drawing.getByRole("button", { name: /^Net worth, / }).click();
    await page.getByRole("checkbox", { name: "Unpaid VICTVS", exact: true }).uncheck();
    await drawing.getByRole("button", { name: /^Upcoming, / }).click();
    await page.getByRole("checkbox", { name: "Leave out what Needs attention already lists" }).uncheck();
    await page.goto("/");
    await expect(upcoming.locator("[data-upcoming=victvs]")).toContainText(/unpaid session/, { timeout: 15_000 });
    await expect(upcoming.locator("[data-upcoming=card]").filter({ hasText: "Bonus Card" })).toBeVisible();
  });
});

test.describe("Optional cards", () => {
  // each card, and something only it shows
  const CARDS: Array<[string, string, (scope: ReturnType<typeof card>) => ReturnType<typeof card>]> = [
    ["trend", "12-month trend", (c) => c.getByRole("img")],
    ["recent", "Recent activity", (c) => c.locator("[data-recent-section=money]")],
    ["victvs-outlook", "VICTVS outlook", (c) => c.locator("[data-victvs-forecast]")],
    ["cards-debt", "Cards & debt", (c) => c.locator('[data-statement="Bonus Card"]')],
  ];

  test("each turns on from Settings on Classic and version 2, and none says net worth", async ({ page }) => {
    await enterDemo(page);
    await page.goto("/settings?tab=dashboard");
    for (const [, label] of CARDS) await page.getByRole("checkbox", { name: `Show ${label}` }).check();
    await expect.poll(async () => (await storedLayout(page))?.shown?.length).toBe(CARDS.length);

    await page.goto("/");
    for (const [id, , mark] of CARDS) {
      await expect(card(page, id)).toBeVisible({ timeout: 15_000 });
      await expect(mark(card(page, id)).first()).toBeVisible();
    }
    // Cards & debt has both its parts; Recent its money, the edits waiting to be asked for
    await expect(card(page, "cards-debt").locator("[data-cards-section=debt]")).toContainText("Owed in all");
    await expect(card(page, "recent").locator("[data-recent-section=edits]")).toHaveCount(0);
    // the strict match the other specs enter the demo by still finds one element
    await expect(page.getByText(/Net worth|Toplam varlık/)).toBeVisible();

    // Pay on a statement opens the payment form, not the card's page
    await card(page, "cards-debt").getByRole("button", { name: "Pay Bonus Card" }).click();
    await expect(page.getByText(/ — Bonus Card$/)).toBeVisible();
    await expect(page).toHaveURL(/\/$/);
    await page.keyboard.press("Escape");

    await page.evaluate(() => localStorage.setItem("renovator-ui-style", "calm"));
    await page.reload();
    await expect(page.getByText(/Net worth · USD/)).toBeVisible({ timeout: 15_000 });
    for (const [id, , mark] of CARDS) await expect(mark(card(page, id)).first()).toBeVisible();
  });

  test("a layout from before the merges keeps what it showed, in the cards that took it in", async ({ page }) => {
    await enterDemo(page);
    await page.evaluate((key) => {
      const store = JSON.parse(localStorage.getItem(key) ?? "{}");
      // This month and Fixed costs on, Statements by month off
      store.settings.dashboardLayout = { order: [], hidden: ["month-statements"], shown: ["this-month", "commitments"] };
      localStorage.setItem(key, JSON.stringify(store));
    }, DEMO_KEY);
    await page.goto("/");
    const month = card(page, "month");
    await expect(month).toBeVisible({ timeout: 15_000 });
    // This month's pace, Month in & out's lists, no statements
    await expect(month.locator("[data-month-section=pace] [data-month-ahead]")).toContainText("By month end");
    const expense = month.locator("[data-top-list=expense]");
    await expect(expense).toContainText("Weekly market");
    // a card's statement shows as the payment, never as the charges it covers
    await expect(expense).not.toContainText("Migros + market");
    await expect(month.locator("[data-month-item=done]").first()).toBeVisible();
    await expect(month.locator("[data-month-item=planned], [data-month-item=expected]").first()).toBeVisible();
    await expect(month.locator("[data-month-section=statements]")).toHaveCount(0);
    // Fixed costs is Upcoming's line now
    await expect(card(page, "upcoming").locator("[data-upcoming-fixed]")).toContainText("Out a month");
    // nothing is written just by reading it
    expect((await storedLayout(page))?.shown).toEqual(["this-month", "commitments"]);
  });

  test("Cards & debt loses its debt part with the Portfolio, and the VICTVS cards go with their page", async ({ page }) => {
    await enterDemo(page);
    await page.evaluate((key) => {
      const store = JSON.parse(localStorage.getItem(key) ?? "{}");
      store.settings.dashboardLayout = { order: [], hidden: [], shown: ["debt", "victvs-outlook"] };
      // the menu without the Portfolio (where debts live) and VICTVS
      store.settings.navOrder = ["/", "/transactions", "/cards", "/reports", "/planner", "/settings", "!/accounts", "!/victvs"];
      localStorage.setItem(key, JSON.stringify(store));
    }, DEMO_KEY);
    await page.reload();
    await expect(card(page, "net-worth")).toBeVisible({ timeout: 15_000 });
    // only the debt part was asked for; without it, the statements stand in
    await expect(card(page, "cards-debt").locator("[data-cards-section=debt]")).toHaveCount(0);
    await expect(card(page, "cards-debt").locator('[data-statement="Bonus Card"]')).toBeVisible();
    await expect(card(page, "victvs-outlook")).toHaveCount(0);
    await expect(card(page, "victvs")).toHaveCount(0);
  });
});

test.describe("Month card", () => {
  const monthKey = (offset: number) => {
    const d = testNow();
    const m = new Date(d.getFullYear(), d.getMonth() + offset, 1);
    return `${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, "0")}`;
  };

  test("is on from the start, and steps a month back or ahead without leaving the dashboard", async ({ page }) => {
    await enterDemo(page);
    const c = card(page, "month");
    await expect(c).toBeVisible();
    await expect(c.locator("[data-month-section=inout]")).toBeVisible();
    await expect(c.locator("[data-month-section=statements]")).toBeVisible();
    const step = c.locator("[data-month-step]");
    await expect(step).toHaveAttribute("data-month-step", monthKey(0));
    await c.getByRole("button", { name: "Next month" }).click();
    await expect(step).toHaveAttribute("data-month-step", monthKey(1));
    // the arrows are the card's own: Classic's whole-card link stays put
    await expect(page).toHaveURL(/\/$/);
    await c.getByRole("button", { name: "Previous month" }).click();
    await c.getByRole("button", { name: "Previous month" }).click();
    await expect(step).toHaveAttribute("data-month-step", monthKey(-1));
    await c.getByRole("button", { name: "Back to this month" }).click();
    await expect(step).toHaveAttribute("data-month-step", monthKey(0));
    await expect(c.getByRole("button", { name: "Back to this month" })).toHaveCount(0);
    // nothing is written just by stepping
    expect(await storedLayout(page)).toBeNull();
  });

  test("counts the VICTVS forecast as income only once its option is on", async ({ page }) => {
    await enterDemo(page);
    const c = card(page, "month");
    await expect(c.locator('[data-month-item="forecast"]')).toHaveCount(0);
    // Classic's dashboard has no ⚙: the card's options are under its row in Settings
    await page.goto("/settings?tab=dashboard");
    await page.locator('[data-card-row="month"]').getByRole("checkbox", { name: "Include the VICTVS forecast as income" }).check();
    await expect.poll(async () => (await storedLayout(page))?.monthVictvs).toBe(true);
    await page.goto("/");
    await expect(c).toBeVisible({ timeout: 15_000 });
    // the demo's sessions forecast a payout in one of the next few months
    let found = false;
    for (let i = 0; i < 4 && !found; i++) {
      found = (await c.locator('[data-month-item="forecast"]').count()) > 0;
      if (!found) await c.getByRole("button", { name: "Next month" }).click();
    }
    expect(found).toBe(true);
    await expect(c.locator('[data-top-list="income"]')).toContainText("VICTVS");
  });
});

test.describe("Edit layout tiles", () => {
  test("shrink every card to a tile, so one can go from the bottom to the top in one move", async ({ page }) => {
    await enterDemo(page);
    await page.getByRole("button", { name: /Edit layout/ }).click();
    const tiles = page.locator("[data-card][data-editing]");
    await expect(tiles.first()).toBeVisible();
    const order = () => page.locator("[data-card]").evaluateAll((els) => els.map((el) => el.getAttribute("data-card")!));
    const last = (await order()).at(-1)!;

    // the button: straight to the top
    await card(page, last).getByRole("button", { name: "Move to the top" }).click();
    await expect.poll(async () => (await order())[0]).toBe(last);
    await expect(card(page, last).getByRole("button", { name: "Move to the top" })).toBeDisabled();
    await expect.poll(async () => classicOrder(await storedLayout(page))?.[0]).toBe(last);

    // a drag: from anywhere on the bottom tile onto the second place
    const from = (await order()).at(-1)!;
    const second = (await order())[1];
    const src = (await card(page, from).boundingBox())!;
    const dst = (await card(page, second).boundingBox())!;
    await page.mouse.move(src.x + 60, src.y + 20);
    await page.mouse.down();
    await page.mouse.move(src.x + 70, src.y + 10, { steps: 3 });
    await page.mouse.move(dst.x + dst.width / 2, dst.y + dst.height / 2, { steps: 15 });
    await expect(card(page, second)).toHaveAttribute("data-drop-target", "");
    await drop(page);
    await expect.poll(async () => (await order()).slice(0, 3)).toEqual([last, from, second]);

    // Done brings the cards back
    await page.getByRole("button", { name: "Done" }).click();
    await expect(page.locator("[data-card][data-editing]")).toHaveCount(0);
  });
});

test.describe("Rate ticker", () => {
  test("fills the width in an endless loop, and can be pulled either way", async ({ page }) => {
    await enterDemo(page);
    const tape = page.locator("[data-ticker]");
    await expect(tape).toBeVisible();
    const view = (await tape.boundingBox())!;
    // the track reaches past the right edge, whatever the offset
    const track = page.locator("[data-ticker-track]");
    await expect.poll(async () => {
      const b = (await track.boundingBox())!;
      return b.x + b.width >= view.x + view.width;
    }).toBe(true);
    // only the first set is read out
    await expect(page.getByRole("marquee").locator("[data-ticker-track] > div:not([aria-hidden])")).toHaveCount(1);

    const offset = () => track.evaluate((el) => Number(/translate3d\((-?[\d.]+)px/.exec(el.style.transform)?.[1] ?? 0));
    await page.mouse.move(view.x + 300, view.y + view.height / 2);
    await page.mouse.down();
    const start = await offset();
    await page.mouse.move(view.x + 360, view.y + view.height / 2, { steps: 6 });
    const pulled = await offset();
    await page.mouse.up();
    // pulled 60px to the right (unless the loop wrapped round in between)
    const moved = pulled - start;
    expect(Math.abs(moved - 60) < 2 || moved < -100).toBe(true);
  });
});
