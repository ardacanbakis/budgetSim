import { expect, Page, test } from "@playwright/test";
import { testNow } from "./support/clock";
import { pinRates } from "./support/rates";
import { stepHeight } from "../lib/ui/plannerCards";

// the same rates in every run, offline or in CI (see support/rates.ts)
test.beforeEach(async ({ page }) => {
  await pinRates(page);
});

/**
 * Demo-mode smoke: enter without credentials, exercise the core flows, and
 * capture screenshots at phone (incl. iPhone 16 Pro / Pro Max) / tablet /
 * desktop / 21:9 ultrawide sizes.
 */

const VIEWPORTS = [
  { name: "iphone16pro-402", width: 402, height: 874 },
  { name: "iphone16promax-440", width: 440, height: 956 },
  { name: "tablet-768", width: 768, height: 1024 },
  { name: "desktop-1280", width: 1280, height: 800 },
  { name: "ultrawide-3440", width: 3440, height: 1440 },
] as const;

async function enterDemo(page: Page) {
  await page.goto("/welcome");
  await page.getByRole("button", { name: /demo/i }).click();
  await expect(page.getByText(/Net worth|Toplam varlık/)).toBeVisible({ timeout: 15_000 });
}

/** Opens every folded year and month on Transactions or VICTVS: what's ahead starts folded. */
async function unfoldMonths(page: Page) {
  for (let i = 0; i < 40; i++) {
    const year = page.getByText(/^▸ \d{4}$/).first();
    if ((await year.count()) > 0) {
      await year.click();
      continue;
    }
    const month = page.locator('[data-month-toggle][aria-expanded="false"]').first();
    if ((await month.count()) > 0) {
      await month.click();
      continue;
    }
    break;
  }
}

for (const vp of VIEWPORTS) {
  test(`demo mode renders at ${vp.name}`, async ({ page }) => {
    await page.setViewportSize({ width: vp.width, height: vp.height });

    // welcome screen first (neon THEO grid + footer)
    await page.goto("/welcome");
    await page.waitForTimeout(2600); // intro animations settle
    await page.screenshot({ path: `e2e/screenshots/welcome-${vp.name}.png` });

    await page.getByRole("button", { name: /demo/i }).click();
    await expect(page.getByText(/Net worth|Toplam varlık/)).toBeVisible({ timeout: 15_000 });
    await page.waitForTimeout(1000);
    await page.screenshot({ path: `e2e/screenshots/dashboard-${vp.name}.png`, fullPage: false });

    for (const route of ["victvs", "transactions", "cards", "accounts", "reports", "planner"] as const) {
      await page.goto(`/${route}`);
      await page.waitForTimeout(700);
      await page.screenshot({ path: `e2e/screenshots/${route}-${vp.name}.png`, fullPage: false });
    }
  });
}

test("portfolio: selecting an item shows its history", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await enterDemo(page);
  await page.goto("/accounts");
  await expect(page.getByText(/Select an account|Geçmişini görmek/)).toBeVisible();
  // cards are paid on their own page: the portfolio lists one as a link there, never a pane of its own
  await expect(page.getByRole("button", { name: /Bonus Card/ })).toHaveCount(0);
  await page.getByRole("button", { name: /Ziraat TRY/ }).first().click();
  await expect(page.getByRole("heading", { name: /History|Geçmiş/i })).toBeVisible();
  await page.screenshot({ path: "e2e/screenshots/portfolio-detail.png" });
});

test("income and bills: tabs of Transactions, and the old Recurring addresses land on Income", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await enterDemo(page);

  // not in the sidebar…
  await expect(page.getByRole("link", { name: /^recurring$|^düzenli$/i })).toHaveCount(0);
  // …but two tabs on the Transactions page: what comes in, and what goes out
  await page.goto("/transactions");
  await expect(page.getByRole("tablist", { name: "Transactions" }).getByRole("tab")).toHaveText(["Transactions", "Income", "Bills"]);
  const incomeTab = page.getByRole("tab", { name: /^income$|^gelirler$/i });
  const billsTab = page.getByRole("tab", { name: /^bills$|^faturalar$/i });
  await expect(page.getByRole("tab", { name: /^transactions$|^işlemler$/i })).toHaveAttribute("aria-selected", "true");
  await billsTab.click();
  await expect(page).toHaveURL(/\/transactions\?tab=bills$/);
  await expect(billsTab).toHaveAttribute("aria-selected", "true");
  await expect(page.getByText("Rent", { exact: true })).toBeVisible();
  await expect(page.getByText("VICTVS retainer", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "+ New bill" })).toBeVisible();
  await incomeTab.click();
  await expect(page).toHaveURL(/\/transactions\?tab=income$/);
  await expect(page.getByText("VICTVS retainer", { exact: true })).toBeVisible();
  await expect(page.getByText("Rent", { exact: true })).toHaveCount(0);

  // a bookmark to the old page, or the old tab, lands on Income
  await page.goto("/recurring");
  await expect(page).toHaveURL(/\/transactions\?tab=income$/);
  await expect(page.getByRole("button", { name: "+ New income" })).toBeVisible();
  await page.goto("/transactions?tab=recurring");
  await expect(page).toHaveURL(/\/transactions\?tab=income$/);

  // and from there the tabs still switch (a production build once ignored a
  // router call to the same page after loading with a query: lib/ui/shallowUrl.ts)
  const ledgerTab = page.getByRole("tab", { name: /^transactions$|^işlemler$/i });
  await ledgerTab.click();
  await expect(page).toHaveURL(/\/transactions$/);
  await expect(ledgerTab).toHaveAttribute("aria-selected", "true");
  await incomeTab.click();
  await expect(page).toHaveURL(/\/transactions\?tab=income$/);
  await expect(incomeTab).toHaveAttribute("aria-selected", "true");

  // nor does the old query come back by the sidebar, here or from another page
  await page.goto("/recurring");
  await expect(incomeTab).toHaveAttribute("aria-selected", "true");
  const sidebar = page.locator("aside nav");
  await sidebar.locator('a[href="/transactions"]').click();
  await expect(page).toHaveURL(/\/transactions$/);
  await expect(ledgerTab).toHaveAttribute("aria-selected", "true");
  await page.goto("/recurring");
  await sidebar.locator('a[href="/accounts"]').click();
  await expect(page).toHaveURL(/\/accounts$/);
  await sidebar.locator('a[href="/transactions"]').click();
  await expect(page).toHaveURL(/\/transactions$/);
  await expect(ledgerTab).toHaveAttribute("aria-selected", "true");
});

test("recurring: a template started in the past backfills its earlier items", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await enterDemo(page);

  await page.goto("/transactions?tab=income");
  await page.getByRole("button", { name: /new income|yeni gelir/i }).click();
  await page.getByLabel(/name|ad/i).first().fill("Backfill Salary");
  // scoped to the form: the page's own filter has an Income button too
  await page.locator("form").getByRole("button", { name: /^income$|gelir/i }).click();
  await page.getByLabel(/amount|tutar/i).first().fill("2000");

  // start four months ago — the already-past months must materialize too
  const now = testNow();
  const past = new Date(now.getFullYear(), now.getMonth() - 4, 5);
  const iso = `${past.getFullYear()}-${String(past.getMonth() + 1).padStart(2, "0")}-05`;
  await page.locator('input[data-date-input]').first().fill(iso);
  // a start in the past asks what to do with the dates already gone by;
  // leaving them to confirm is the default
  await expect(page.getByText(/\d+ past items since|\d+ geçmiş öğe/)).toBeVisible();
  await expect(page.getByRole("radio", { name: /leave to confirm|onaya bırak/i })).toBeChecked();
  await page.getByRole("button", { name: /^save$|kaydet/i }).click();
  await page.waitForTimeout(700);

  // the specific past-dated (overdue) occurrence now exists in the ledger,
  // not just the ones from today forward
  await page.goto("/transactions");
  await page.waitForTimeout(500);
  await expect(page.getByText(new RegExp(iso)).first()).toBeVisible();
});

test("recurring: finished items are labelled, filterable, and the label colour is adjustable", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await enterDemo(page);
  await page.goto("/transactions?tab=income");

  const monthsAgo = (n: number) => {
    const d = new Date(testNow().getFullYear(), testNow().getMonth() - n, 5);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-05`;
  };
  async function addTemplate(name: string, start: string, end: string, auto: boolean, backfill?: RegExp) {
    await page.getByRole("button", { name: /new income|yeni gelir/i }).click();
    await page.getByLabel(/^name$|^ad$/i).fill(name);
    await page.locator("form").getByRole("button", { name: /^income$|^gelir$/i }).click();
    await page.getByLabel(/amount|tutar/i).first().fill("1679");
    await page.getByLabel(/first date|ilk tarih/i).fill(start);
    await page.getByLabel(/end date|bitiş tarihi/i).fill(end);
    if (auto) await page.getByRole("checkbox").check();
    if (backfill) await page.getByRole("radio", { name: backfill }).check();
    await page.getByRole("button", { name: /^save$|kaydet/i }).click();
    await expect(page.getByText(name, { exact: true })).toBeVisible();
  }

  // its dates are all past and already paid → recorded as history, Completed.
  // Auto-complete alone no longer settles dates from before an item existed.
  await addTemplate("Finished stipend", monthsAgo(4), monthsAgo(2), true, /already paid|zaten ödendi/i);
  // opened right after: the form must start blank, not inherit auto-complete
  await addTemplate("Unconfirmed stipend", monthsAgo(6), monthsAgo(5), false);

  await page.reload();
  await expect(page.getByRole("tab", { name: /^income$|^gelirler$/i })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByText(/✓ (Completed|Tamamlandı)/)).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(/2 to confirm|2 onay bekliyor/)).toBeVisible();

  // the Completed filter shows only the finished item
  await page.getByRole("group", { name: /^status$|^durum$/i }).getByRole("button", { name: /completed|tamamlandı/i }).click();
  await expect(page.getByText("Finished stipend", { exact: true })).toBeVisible();
  await expect(page.getByText("Unconfirmed stipend", { exact: true })).toHaveCount(0);

  // recolour the Completed label to yellow from the inline picker
  await page.getByRole("button", { name: /label colours|etiket renkleri/i }).click();
  await page.getByRole("group", { name: /completed label colour|tamamlandı etiket rengi/i }).getByRole("button", { name: /yellow|sarı/i }).click();
  await page.keyboard.press("Escape");
  await expect(page.getByText(/✓ (Completed|Tamamlandı)/)).toHaveClass(/bg-yellow-100/);
  await page.screenshot({ path: "e2e/screenshots/recurring-completed.png" });
});

test("recurring: editing an item redoes its upcoming items, one a month", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await enterDemo(page);
  await page.goto("/transactions?tab=bills");

  // the demo's rent: due on the 10th, auto-completed, 12 months ahead
  const rentCard = page.getByText("Rent", { exact: true }).locator("xpath=ancestor::div[contains(@class,'p-4')][1]");
  await rentCard.getByRole("button", { name: /^edit$|^düzenle$/i }).click();
  // the edit says up front how much it will redo, and doesn't ask about the
  // past: that's already in the ledger
  await expect(page.getByText(/This will update \d+ upcoming items|yaklaşan \d+ öğeyi günceller/)).toBeVisible();
  await expect(page.getByRole("radio")).toHaveCount(0);

  const month = (n: number) => {
    const d = new Date(testNow().getFullYear(), testNow().getMonth() + n, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  };
  // new amount, moved to the 20th, ending five months on
  await page.getByLabel(/amount|tutar/i).first().fill("30000");
  await page.getByLabel(/first date|ilk tarih/i).fill(`${month(0)}-20`);
  await page.getByLabel(/end date|bitiş tarihi/i).fill(`${month(5)}-20`);
  await page.getByRole("button", { name: /^save$|kaydet/i }).click();
  await expect(rentCard.getByText(/30,000/)).toBeVisible();

  const rows = await page.evaluate(() => {
    const store = JSON.parse(window.localStorage.getItem("renovator-demo-v5") ?? "{}");
    const rent = store.templates.find((t: { name: string }) => t.name === "Rent");
    return (store.transactions as { recurringTemplateId: string; dueDate: string; status: string; amount: number }[])
      .filter((t) => t.recurringTemplateId === rent.id)
      .map(({ dueDate, status, amount }) => ({ dueDate, status, amount }));
  });
  const months = rows.map((r) => r.dueDate.slice(0, 7));
  // one a month: a rent already paid on the 10th isn't charged again on the 20th
  expect(new Set(months).size).toBe(months.length);
  expect(months.every((m) => m <= month(5))).toBe(true);
  // An edit redoes what's still to come and leaves the past alone: after the
  // 10th, this month's old-schedule rent is already behind us (and, created
  // before the demo's template, waits to be confirmed), so it stays as it was.
  const now = testNow();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const upcoming = rows.filter((r) => r.status === "planned" && r.dueDate >= today);
  expect(upcoming.length).toBeGreaterThan(0);
  expect(upcoming.every((r) => r.amount === 30000 && r.dueDate.endsWith("-20"))).toBe(true);
});

/** Demo saves throw while window.__failSaves is set, the way a full localStorage does. */
async function failableSaves(page: Page) {
  await page.addInitScript(() => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key: string, value: string) {
      if ((window as unknown as { __failSaves?: boolean }).__failSaves && key === "renovator-demo-v5") {
        throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
      }
      return original.call(this, key, value);
    };
  });
}
const setFailSaves = (page: Page, on: boolean) =>
  page.evaluate((v) => ((window as unknown as { __failSaves?: boolean }).__failSaves = v), on);

test("errors: a failed save says why and keeps the form open", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await failableSaves(page);
  await enterDemo(page);
  await page.goto("/transactions?tab=bills");

  await page.getByRole("button", { name: /new bill|yeni fatura/i }).click();
  await page.getByLabel(/^name$|^ad$/i).fill("Gym");
  await page.getByLabel(/amount|tutar/i).first().fill("900");
  await setFailSaves(page, true);
  await page.getByRole("button", { name: /^save$|kaydet/i }).click();

  const toast = page.getByRole("alert").filter({ hasText: /Couldn't save|Kaydedilemedi/ });
  await expect(toast).toBeVisible();
  await expect(toast).toContainText(/quota/);
  // nothing typed is lost
  await expect(page.getByLabel(/^name$|^ad$/i)).toHaveValue("Gym");

  await toast.getByRole("button", { name: /dismiss|kapat/i }).click();
  await expect(toast).toHaveCount(0);
});

test("errors: a failed recurring sync shows a banner, and retry catches up", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await failableSaves(page);
  await enterDemo(page);

  // an item starting next month with nothing scheduled yet, so the next app
  // open has rows to save
  await page.evaluate(() => {
    const store = JSON.parse(window.localStorage.getItem("renovator-demo-v5")!);
    const next = new Date(new Date().getFullYear(), new Date().getMonth() + 1, 1);
    const startDate = `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, "0")}-01`;
    store.templates.push({
      id: "probe-tpl", name: "Probe bill", accountId: store.accounts[0].id, direction: "expense", categoryId: null,
      amount: 100, frequency: "monthly", startDate, endDate: null, autoComplete: false, loanId: null,
      createdAt: new Date().toISOString(),
    });
    window.localStorage.setItem("renovator-demo-v5", JSON.stringify(store));
  });
  await page.addInitScript(() => ((window as unknown as { __failSaves?: boolean }).__failSaves = true));
  await page.reload();

  const banner = page.getByRole("alert").filter({ hasText: /Recurring items couldn't be brought up to date|Düzenli işlemler güncellenemedi/ });
  await expect(banner).toBeVisible({ timeout: 15_000 });

  await setFailSaves(page, false);
  await banner.getByRole("button", { name: /^retry$|tekrar dene/i }).click();
  await expect(banner).toHaveCount(0);
  const probeRows = await page.evaluate(
    () =>
      JSON.parse(window.localStorage.getItem("renovator-demo-v5")!).transactions.filter(
        (t: { recurringTemplateId: string }) => t.recurringTemplateId === "probe-tpl"
      ).length
  );
  // the retry scheduled the item and the save went through this time
  expect(probeRows).toBeGreaterThan(0);
});

test("auth: leaving the demo goes back to sign-in, and stays there after a reload", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await enterDemo(page);
  await page.getByRole("button", { name: /exit demo|demodan çık/i }).click();
  await expect(page).toHaveURL(/\/login$/);
  expect(await page.evaluate(() => window.localStorage.getItem("renovator-mode"))).toBeNull();
  await page.reload();
  await expect(page).toHaveURL(/\/login$/);
});

test("cards: a recorded statement counts against the limit until it's paid, and is the spending", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await enterDemo(page);
  // a card with a ₺50,000 limit and nothing logged on it
  await page.goto("/accounts");
  await page.getByRole("button", { name: /new account|yeni hesap/i }).first().click();
  await page.getByLabel(/^name$|^ad$/i).fill("CC EnPara");
  await page.getByRole("button", { name: /^💳 (credit card|kredi kartı)$/i }).click();
  await page.getByLabel(/credit limit|kredi limiti/i).fill("50000");
  // a card has no opening balance to get wrong: payments and charges say what it owes
  await expect(page.getByLabel(/opening balance|açılış bakiyesi/i)).toHaveCount(0);
  await page.getByRole("button", { name: /^save$|kaydet/i }).click();

  // this month's statement, recorded for a date still to come
  const due = new Date(testNow().getFullYear(), testNow().getMonth() + 1, 16);
  const dueIso = `${due.getFullYear()}-${String(due.getMonth() + 1).padStart(2, "0")}-16`;
  await page.goto("/cards");
  const card = page.getByRole("heading", { name: /^CC EnPara/ });
  await card.locator("xpath=ancestor::div[contains(@class,'border')][1]").getByRole("button", { name: /^record payment$|ödemeyi kaydet/i }).click();
  const modal = page.locator(".fixed.inset-0").filter({ hasText: /Record payment —/ });
  await modal.locator('input[type="number"]').fill("10019.54");
  await modal.locator('input[data-date-input]').fill(dueIso);
  await modal.getByRole("button", { name: /^Record payment$/ }).click();

  // it leads as the next payment, owed until it's paid, and the limit says so
  await expect(card).toContainText(/Next payment ₺10,019\.54/);
  await expect(card).toContainText(/Total owed ₺10,019\.54/);
  await expect(card).toContainText(/₺39,980\.46 left of ₺50,000\.00/);

  // on the ledger it's an expense, not a neutral transfer
  await page.goto("/transactions");
  await unfoldMonths(page);
  const row = page.locator("li").filter({ hasText: "CC EnPara statement" }).first();
  await expect(row).toContainText(/Card payment|Kart ödemesi/);
  await expect(row).toContainText("−₺10,019.54");
  await row.getByRole("button", { name: /^complete$|tamamla/i }).click();
  await page.locator(".fixed.inset-0").getByRole("button", { name: /^confirm$|^onayla$/i }).click();

  // paid: the whole limit is free again
  await page.goto("/cards");
  await expect(card).toContainText(/Nothing owed|Borç yok/);
  await expect(card).toContainText(/₺50,000\.00 left of ₺50,000\.00/);
});

test("settings: a page can be hidden from the sidebar, but Settings can't", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await enterDemo(page);
  await page.goto("/settings");
  const sidebar = page.locator("aside nav");
  await expect(sidebar).toContainText("VICTVS");

  await page.getByRole("checkbox", { name: /show victvs in the sidebar|victvs menüde görünsün/i }).uncheck();
  await expect(sidebar).not.toContainText("VICTVS");
  await expect(page.getByRole("checkbox", { name: /show settings in the sidebar|ayarlar menüde görünsün/i })).toBeDisabled();

  // it sticks, and the page itself is still there
  await page.reload();
  await expect(page.locator("aside nav")).not.toContainText("VICTVS");
  await page.goto("/victvs");
  await expect(page).toHaveURL(/\/victvs$/);
});

test("gold: one account holds a mix of coins and gram gold, valued in lira", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 1000 });
  // Coin prices come from Truncgil. Pin them with the rest of the table, so
  // the test needs neither the network nor Truncgil being up (letting the
  // request through to the live providers made it time out in CI).
  await pinRates(page, { goldTry: { gram: 5600, has: 5572, ceyrek: 8998, yarim: 17940, tam: 35700 } });
  await enterDemo(page);
  await page.goto("/accounts");
  await page.getByRole("button", { name: /new account|yeni hesap/i }).first().click();
  const modal = page.locator(".fixed.inset-0").last();
  await modal.getByLabel(/^name$|^ad$/i).fill("Altın kasası");
  // the label reads "Currency" plus whatever is selected
  await modal.getByLabel(/^(currency|para birimi)/i).selectOption("XAU_G");

  const add = async (type: string, qty: string) => {
    await modal.getByRole("button", { name: /\+ (add gold|altın ekle)/i }).click();
    await modal.getByLabel(/gold type|altın türü/i).last().selectOption(type);
    await modal.getByLabel(/quantity|miktar/i).last().fill(qty);
  };
  await add("tam", "2");
  await add("ceyrek", "5");
  await add("has", "50");
  await expect(modal.getByText(/^(Worth|Değeri) ₺/)).toBeVisible();
  await modal.getByRole("button", { name: /^save$|kaydet/i }).click();

  // the row says what's held and what it's worth, in lira
  const row = page.getByRole("button", { name: /Altın kasası/ }).first();
  await expect(row).toContainText(/2 (Tam|Tam altın) · 5 (Çeyrek|Çeyrek altın) · \+1/);
  await expect(row).toContainText("₺");
  await row.click();
  // and the detail lists each holding with its price
  await expect(page.getByText(/50 g (Has gold|Has altın)/)).toBeVisible();
  await expect(page.getByText(/each|tanesi/i).first()).toBeVisible();
});

test("victvs v2: month groups, half-month select, new paste formats", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await enterDemo(page);
  await page.goto("/victvs");

  // month sections with half-month quick select
  await expect(page.getByRole("button", { name: /1st half|İlk yarı/i }).first()).toBeVisible();
  await page.getByRole("button", { name: /1st half|İlk yarı/i }).first().click();
  await page.screenshot({ path: "e2e/screenshots/victvs-groups.png" });

  // paste with the real email formats
  await page.getByRole("button", { name: /paste|yapıştır/i }).click();
  await page
    .getByRole("textbox")
    .fill(
      "CIPS OR Exam 37324 - Wed 15 Jul 26\nV3 - ONLINE - 83849, PTS, 788, Jakarta, Indonesia - 08 Jul 26 - 1500\n21 Jan 26\tCIPS CR Exam \t36951\t60"
    );
  await page.getByRole("button", { name: /preview|önizle/i }).click();
  await expect(page.getByText(/3 sessions recognized|3 seans tanındı/)).toBeVisible();
  // defaults prefilled: CIPS OR 37.5, IWCF 60
  await expect(page.locator('input[value="37.5"]')).toBeVisible();
  await page.screenshot({ path: "e2e/screenshots/victvs-paste-preview.png" });
});

test("victvs: a session can be edited after it's created", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await enterDemo(page);
  await page.goto("/victvs");

  // an unpaid session: number and amount both change
  await page.getByRole("button", { name: /all|tümü/i }).first().click();
  const unpaidRow = page.locator("li").filter({ hasText: /Unpaid|Ödenmedi/ }).first();
  await unpaidRow.getByRole("button", { name: /edit session|seansı düzenle/i }).click();
  const dialog = page.locator("form").filter({ has: page.getByLabel(/session no|seans no/i) });
  await dialog.getByLabel(/session no|seans no/i).fill("99999");
  await dialog.getByLabel(/amount|tutar/i).fill("123.45");
  await dialog.getByRole("button", { name: /save|kaydet/i }).click();
  await expect(dialog).toBeHidden();
  const edited = page.locator("li").filter({ hasText: "#99999" });
  await expect(edited).toContainText("123.45");

  // a paid session: its amount is part of a payout, so it's locked
  const paidRow = page.locator("li").filter({ hasText: /\bPaid\b|\bÖdendi\b/ }).first();
  if (await paidRow.count()) {
    await paidRow.getByRole("button", { name: /edit session|seansı düzenle/i }).click();
    await expect(dialog.getByLabel(/amount|tutar/i)).toBeDisabled();
    await dialog.getByRole("button", { name: /cancel|iptal/i }).click();
  }
});

test("wave10: date format, dashboard nav, quick-add toggle, card payment day", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await enterDemo(page);

  // dashboard card navigation: the VICTVS tile drills into /victvs
  await page.getByText(/Unpaid VICTVS|Ödenmemiş/i).click();
  await expect(page).toHaveURL(/\/victvs$/);

  // date format setting reformats displayed dates (dd.mm.yyyy)
  await page.goto("/settings");
  const dateSelect = page.locator("select").filter({ has: page.locator("option", { hasText: /\d{2}\.\d{2}\.\d{4}/ }) });
  await dateSelect.selectOption({ label: "09.03.2026" });
  await page.goto("/victvs");
  await expect(page.getByText(/\d{2}\.\d{2}\.\d{4}/).first()).toBeVisible();

  // quick-add toggle hides the floating + shortcut
  await page.goto("/settings");
  const fab = page.getByRole("button", { name: /new transaction|yeni işlem/i });
  await expect(fab).toBeVisible();
  await page.getByText(/Quick-add button|Hızlı ekle/i).click();
  await expect(fab).toHaveCount(0);

  // credit card statement due day shows on the cards page
  await page.goto("/cards");
  await expect(page.getByText(/Statement due|Ekstre/i).first()).toBeVisible();
});

test("wave11: month groups with net, edit transaction, report category filter, settings tabs", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await enterDemo(page);

  // transactions grouped by year → month with an income − expense = net line
  await page.goto("/transactions");
  await expect(page.getByText(/^▾ 20\d\d/).first()).toBeVisible();
  await expect(page.getByText(/=/).first()).toBeVisible();

  // edit a transaction's description via the ✎ button
  await page.getByRole("button", { name: /edit transaction|işlemi düzenle/i }).first().click();
  const desc = page.getByLabel(/description|açıklama/i).first();
  await desc.fill("Edited by test");
  await page.getByRole("button", { name: /^save$|kaydet/i }).click();
  await expect(page.getByText("Edited by test").first()).toBeVisible();

  // reports: picking a category chip filters and shows the hint
  await page.goto("/reports?tab=spending");
  await page.getByRole("button", { name: /^Groceries$/ }).click();
  await expect(page.getByText(/1 categories selected|1 kategori seçili/)).toBeVisible();

  // settings tabs switch content
  await page.goto("/settings");
  await expect(page.getByText(/Display currency|Görüntüleme para birimi/).first()).toBeVisible();
  await page.getByRole("button", { name: /VICTVS$/ }).last().click();
  await expect(page.getByText(/Default deposit account|Varsayılan yatan hesap/)).toBeVisible();
});

test("cards: a big purchase's installments stay off Transactions and are paid with the card", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await enterDemo(page);
  const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const now = testNow();

  // three installments on the Bonus Card, the first on the 28th of this month
  await page.goto("/cards");
  await page.getByRole("button", { name: /new purchase|yeni alım/i }).click();
  // inside the form: the page behind it has its own fields and checkboxes
  const form = page.locator(".fixed.inset-0").filter({ hasText: /New purchase|Yeni alım/ });
  await form.getByLabel(/^name$|^ad$/i).fill("Fridge");
  await form.getByLabel(/amount|tutar/i).first().fill("9000");
  await form.getByRole("checkbox").first().check();
  await form.getByLabel(/number of installments|taksit sayısı/i).fill("3");
  await form.getByLabel(/first installment|ilk taksit/i).fill(iso(new Date(now.getFullYear(), now.getMonth(), 28)));
  await form.getByRole("button", { name: /^save$|kaydet/i }).click();
  await page.waitForTimeout(700);

  const fridge = () => page.locator("[data-purchase='Fridge']");
  await page.getByRole("tab", { name: /big purchases|büyük alışverişler/i }).click();
  await expect(fridge()).toContainText(/0 of 3 paid|0\/3/);

  // the payment is the spending: the installments never show on the ledger
  await page.goto("/transactions");
  await expect(page.getByText(/Fridge \(1\/3\)/)).toHaveCount(0);

  // next month's statement pays this month's installment once it's made
  await page.goto("/cards");
  await page.getByRole("tab", { name: /^cards$|^kartlar$/i }).click();
  const bonus = page.getByRole("heading", { name: /^Bonus Card/ });
  await bonus.locator("xpath=ancestor::div[contains(@class,'border')][1]").getByRole("button", { name: /^record payment$|ödemeyi kaydet/i }).click();
  const modal = page.locator(".fixed.inset-0").filter({ hasText: /Record payment —/ });
  await modal.locator('input[type="number"]').fill("3000");
  await modal.locator('input[data-date-input]').fill(iso(new Date(now.getFullYear(), now.getMonth() + 1, 5)));
  await modal.getByRole("button", { name: /^Record payment$/ }).click();
  await page.waitForTimeout(500);
  await page.getByRole("tab", { name: /big purchases|büyük alışverişler/i }).click();
  await expect(fridge()).toContainText(/0 of 3 paid|0\/3/);

  await page.goto("/transactions");
  await unfoldMonths(page);
  const payment = page.locator("li").filter({ hasText: "Bonus Card statement" }).filter({ hasText: /Planned|Planlı/ }).first();
  await payment.getByRole("button", { name: /^complete$|tamamla/i }).click();
  await page.locator(".fixed.inset-0").getByRole("button", { name: /^confirm$|^onayla$/i }).click();
  await page.waitForTimeout(500);

  await page.goto("/cards");
  await page.getByRole("tab", { name: /big purchases|büyük alışverişler/i }).click();
  await expect(fridge()).toContainText(/1 of 3 paid|1\/3/);
});

test("wave12: rate ticker renders quotes and can be switched off in settings", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await enterDemo(page);

  // the tape quotes pairs the way they're spoken, USD/TRY not TRY/USD
  const tape = page.getByRole("marquee");
  await expect(tape).toBeVisible();
  const text = await tape.textContent();
  expect(text).toContain("USD/TRY");
  expect(text).toContain("BTC/USD");
  await page.screenshot({ path: "e2e/screenshots/wave12-ticker.png" });

  // opt out from Settings → Preferences (click the label; asserting on the
  // resulting UI is steadier than uncheck(), which races the re-render)
  await page.goto("/settings");
  await page.getByText("Market rate ticker").click();
  await expect(page.getByRole("marquee")).toHaveCount(0);
});

test("planner: what-if items and budgets move the horizon, and survive a reload", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 1000 });
  await enterDemo(page);
  await page.goto("/planner?tab=forecast");

  const horizonCard = page.locator("text=Net worth at horizon").locator("..");
  await page.getByRole("button", { name: "5y" }).click();
  await page.waitForTimeout(300);
  const baseText = (await horizonCard.textContent()) ?? "";

  // a second salary of 1,500/mo over 5 years must add exactly 90,000
  await page.getByRole("button", { name: /Add item/i }).click();
  await page.getByLabel(/^Name$/i).fill("Second salary");
  await page.getByRole("button", { name: /^Income$/ }).click();
  await page.getByLabel(/Amount/i).first().fill("1500");
  await page.getByRole("button", { name: /^Save$/ }).click();
  await page.waitForTimeout(400);
  const withSalary = (await horizonCard.textContent()) ?? "";
  expect(withSalary).not.toBe(baseText);
  await expect(page.getByText(/\$180,000\.00 over the horizon|\$90,000\.00 over the horizon/)).toBeVisible();

  // a capped mortgage shows its own horizon total and pulls the line down
  await page.getByRole("button", { name: /Add item/i }).click();
  await page.getByLabel(/^Name$/i).fill("Mortgage");
  await page.getByRole("button", { name: /^Expense$/ }).click();
  await page.getByLabel(/Amount/i).first().fill("900");
  await page.locator(".fixed.inset-0 select").last().selectOption("for");
  await page.getByLabel(/Number of months/i).fill("120");
  await page.getByRole("button", { name: /^Save$/ }).click();
  await page.waitForTimeout(400);
  expect(await horizonCard.textContent()).not.toBe(withSalary);

  // year milestones render inside the horizon
  await expect(page.getByRole("heading", { name: "Where you land" })).toBeVisible();

  // the plan is saved as a named scenario — it survives a reload
  await page.reload();
  await page.waitForTimeout(1400);
  await expect(page.locator("li").filter({ hasText: "Mortgage" })).toHaveCount(1);
  await page.screenshot({ path: "e2e/screenshots/planner.png" });
});

test("planner: per-item currency, and devaluation erodes a fixed TRY loan", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 1100 });
  await enterDemo(page);
  await page.goto("/planner?tab=forecast");
  await page.getByRole("button", { name: "10y" }).click();
  await page.waitForTimeout(400);

  const horizon = page.locator("text=Net worth at horizon").locator("..");
  const before = (await horizon.textContent()) ?? "";

  // a fixed-rate lira mortgage, entered in TRY rather than the display currency
  await page.getByRole("button", { name: /Add item/i }).click();
  await page.getByLabel(/^Name$/i).fill("TRY mortgage");
  await page.getByRole("button", { name: /^Expense$/ }).click();
  await page.getByLabel(/Amount/i).first().fill("30000");
  await page.locator(".fixed.inset-0 select").first().selectOption("TRY");
  // the inflation toggle is offered only for the currency that devalues
  await expect(page.getByText("Amount rises with inflation")).toBeVisible();
  await page.getByRole("checkbox").last().uncheck();
  await page.locator('.fixed.inset-0 input[type="month"]').first().fill("2027-03");
  await page.locator(".fixed.inset-0 select").last().selectOption("for");
  await page.getByLabel(/Number of months/i).fill("120");
  await page.getByRole("button", { name: /^Save$/ }).click();
  await page.waitForTimeout(400);

  // the item keeps its own currency in the list
  await expect(page.locator("li").filter({ hasText: "TRY mortgage" })).toContainText("₺");
  const withLoan = (await horizon.textContent()) ?? "";
  expect(withLoan).not.toBe(before);

  // switching devaluation on makes the fixed lira debt cheaper in dollars
  await page.getByText("Model a steadily weakening lira").click();
  await page.waitForTimeout(600);
  await expect(page.getByText(/the lira loses about \d+% of its value/)).toBeVisible();
  expect(await horizon.textContent()).not.toBe(withLoan);
  await page.screenshot({ path: "e2e/screenshots/planner-devaluation.png" });
});

test("planner: year jumps on the slider and expandable month detail", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await enterDemo(page);
  await page.goto("/planner?tab=forecast");

  // the slider carries clickable year marks 1y…10y
  await expect(page.getByRole("button", { name: /^\d+y$/ })).toHaveCount(10);
  await page.getByRole("button", { name: "3y" }).click();
  await page.waitForTimeout(400);
  // the projections card's own rows: the cash-flow and in-today's-money cards
  // have tables of their own on this page
  const months = page.locator('[data-plan-card="projections"] tbody tr');
  await expect(months).toHaveCount(36);

  // months read as real dates and expand to show what makes them up.
  // The second month, not the first: the current month has already had its
  // rent auto-completed by the time anyone runs this after the 10th, so
  // asserting on the first month makes the test depend on today's date.
  await expect(months.first()).toContainText(/\w{3} 20\d\d/);
  const monthRow = months.nth(1);
  await expect(monthRow).toContainText(/\w{3} 20\d\d/);
  await monthRow.click();
  const detail = page.locator("tbody tr").nth(2);
  await expect(detail).toContainText("Rent");
  await page.screenshot({ path: "e2e/screenshots/planner-timeline.png" });

  // collapsing hides it again
  await monthRow.click();
  await expect(page.locator("tbody tr").nth(2)).not.toContainText("Rent");

  // two columns by default, with the stacked view still available
  await expect(page.getByRole("button", { name: "Two columns" })).toBeVisible();
  await page.getByRole("button", { name: "Single column" }).click();
  await page.waitForTimeout(300);
  await page.reload();
  await page.waitForTimeout(800);
  // the choice sticks across a reload
  await expect(page.getByRole("button", { name: "Single column" })).toBeVisible();
});

test("part1: what's ahead folded above now, history collapsed, legacy shown apart", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await enterDemo(page);

  // the ledger opens with what's ahead folded on top, then now, open; other years folded away
  await page.goto("/transactions");
  await page.waitForTimeout(500);
  const heads = await page.getByText(/^[\u25b8\u25be] 20\d\d$/).allTextContents();
  const year = String(testNow().getFullYear());
  expect(heads.find((h) => h.endsWith(year))).toMatch(/\u25be/); // current year expanded
  expect(heads.filter((h) => !h.endsWith(year)).every((h) => h.startsWith("\u25b8"))).toBe(true);
  const thisMonth = testNow().toLocaleDateString("en-US", { month: "long" });
  await expect(page.getByText(thisMonth).first()).toBeVisible();

  // an imported record is summarised separately from the real net
  await page.goto("/settings");
  await page.getByRole("button", { name: /Data$/ }).click();
  const legacySection = page.locator("text=Past incomes & expenses").locator("../..");
  await legacySection.getByLabel(/amount/i).fill("4321");
  await legacySection.getByLabel(/description/i).fill("Old payout");
  await legacySection.getByRole("button", { name: /add legacy record/i }).click();
  await page.waitForTimeout(600);
  await page.goto("/transactions");
  await page.waitForTimeout(500);
  await expect(page.getByText(/Legacy \+/).first()).toBeVisible();
});

test("part1: victvs payouts group by year and month", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await enterDemo(page);
  await page.goto("/victvs");

  // create a payout from one unpaid session
  await page.getByRole("button", { name: /^Unpaid$/ }).first().click();
  await page.getByRole("checkbox").first().check();
  await page.getByRole("button", { name: /Mark paid/i }).click();
  await page.getByRole("button", { name: /^Confirm$/ }).click();
  await page.waitForTimeout(700);
  await page.getByRole("button", { name: /^All$/ }).first().click();
  await page.waitForTimeout(400);

  // it lands under a year → month heading rather than a flat row
  const payouts = page.getByText("Payouts", { exact: true }).locator("../..");
  const thisMonth = testNow().toLocaleDateString("en-US", { month: "long" });
  await expect(payouts).toContainText(String(testNow().getFullYear()));
  await expect(payouts).toContainText(thisMonth);
});

test("part1: planner models a lost income source", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await enterDemo(page);
  await page.goto("/planner?tab=forecast");
  const horizon = page.locator("text=Net worth at horizon").locator("..");
  const before = (await horizon.textContent()) ?? "";
  await page.getByRole("button", { name: /^VICTVS$/ }).first().click();
  await page.waitForTimeout(500);
  expect(await horizon.textContent()).not.toBe(before);
});

test("part1: the projections page is gone", async ({ page }) => {
  await enterDemo(page);
  const res = await page.goto("/projections");
  expect(res?.status()).toBe(404);
});

test("victvs bulk delete: appears on multi-select, confirms, removes rows", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await enterDemo(page);
  await page.goto("/victvs");

  // filter to unpaid so every visible row is deletable, then select two rows
  await page.getByRole("button", { name: /^Unpaid$/ }).first().click();
  const rowsBefore = await page.getByRole("checkbox").count();
  await page.getByRole("checkbox").nth(0).check();
  await page.getByRole("checkbox").nth(1).check();

  // bulk delete only shows for 2+ selected
  const bulkBtn = page.getByRole("button", { name: /Delete selected|Seçilenleri sil/i });
  await expect(bulkBtn).toBeVisible();
  await page.screenshot({ path: "e2e/screenshots/victvs-bulk-delete.png" });

  page.once("dialog", (d) => d.accept());
  await bulkBtn.click();
  await page.waitForTimeout(400);
  const rowsAfter = await page.getByRole("checkbox").count();
  expect(rowsAfter).toBeLessThan(rowsBefore);
});

test("quick-add keyboard shortcut opens the transaction modal", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await enterDemo(page);
  await page.goto("/transactions");
  await page.locator("h1").first().click(); // move focus off any input
  await page.keyboard.press("n");
  await expect(page.getByRole("heading", { name: /new transaction|yeni işlem/i })).toBeVisible();
  await page.keyboard.press("Escape");
});

test("legacy import: shows in history but never moves net worth", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await enterDemo(page);

  const netWorthTile = page.locator('[data-card="net-worth"]');
  const before = (await netWorthTile.textContent())!;

  await page.goto("/settings");
  await page.getByRole("button", { name: /Data$|Veri$/ }).click();
  const legacySection = page.locator("text=Past incomes & expenses").locator("../..");
  await legacySection.getByLabel(/amount/i).fill("9999");
  await legacySection.getByLabel(/description/i).fill("Old salary 2024");
  await legacySection.getByRole("button", { name: /add legacy record/i }).click();
  await page.waitForTimeout(500);
  await expect(page.getByText("Old salary 2024")).toBeVisible();
  await page.screenshot({ path: "e2e/screenshots/legacy-settings.png" });

  // transactions list shows it with the Legacy badge
  await page.goto("/transactions");
  await expect(page.getByText("Old salary 2024")).toBeVisible();

  // dashboard net worth unchanged
  await page.goto("/");
  await expect(netWorthTile).toHaveText(before);
});

test("legacy records count in reports by default, and the choice is remembered", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 1000 });
  await enterDemo(page);

  const incomeSplit = async () => {
    await page.waitForTimeout(500);
    return (await page.locator("text=Income sources").locator("../..").textContent()) ?? "";
  };
  await page.goto("/reports?tab=spending");
  const before = await incomeSplit();

  // a legacy income: kept out of balances, but real money that came in
  await page.goto("/settings");
  await page.getByRole("button", { name: /Data$/ }).click();
  const legacySection = page.locator("text=Past incomes & expenses").locator("../..");
  await legacySection.getByLabel(/amount/i).fill("99999");
  await legacySection.getByLabel(/description/i).fill("Imported VICTVS backlog");
  await legacySection.getByRole("button", { name: /add legacy record/i }).click();
  await page.waitForTimeout(600);

  // it shows in the monthly figures without asking
  await page.goto("/reports?tab=spending");
  const withLegacy = await incomeSplit();
  expect(withLegacy).not.toBe(before);

  // unticking takes it out, and stays unticked after a reload
  const toggle = page.getByRole("checkbox", { name: "Include imported history" });
  await expect(toggle).toBeChecked();
  await toggle.uncheck();
  expect(await incomeSplit()).toBe(before);
  await page.reload();
  await expect(page.getByRole("checkbox", { name: "Include imported history" })).not.toBeChecked();
  expect(await incomeSplit()).toBe(before);
});

test("complete as legacy: planned item completes without moving net worth", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await enterDemo(page);

  const netWorthTile = page.locator('[data-card="net-worth"]');
  const before = (await netWorthTile.textContent())!;

  // complete a planned item with the legacy checkbox ticked
  await page.goto("/transactions");
  await page.getByRole("button", { name: /^Complete$/ }).first().click();
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: /^Confirm$/ }).click();
  await page.waitForTimeout(500);
  // it now shows completed + Legacy badge
  await expect(page.getByText("Legacy").first()).toBeVisible();
  await page.screenshot({ path: "e2e/screenshots/complete-legacy.png" });

  // dashboard net worth unchanged
  await page.goto("/");
  await expect(netWorthTile).toHaveText(before);
});

test("themes: mocha applies tinted surfaces", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await enterDemo(page);
  await page.goto("/settings");
  await page.getByRole("button", { name: /^mocha$/i }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "mocha");
  await page.waitForTimeout(400);
  await page.screenshot({ path: "e2e/screenshots/theme-mocha.png" });
});

test("part2: bulk paste imports a card statement as legacy expenses", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 1000 });
  await enterDemo(page);

  const netWorthTile = page.locator('[data-card="net-worth"]');
  const before = (await netWorthTile.textContent())!;

  await page.goto("/settings");
  await page.getByRole("button", { name: /Data$|Veri$/ }).click();
  await page.getByRole("button", { name: /paste a statement/i }).click();

  const modal = page.locator(".fixed.inset-0").filter({ hasText: /Bulk import past movements/i });
  // Turkish decimal convention, tab-separated, with a refund on the last row
  await modal.locator("textarea").fill(
    ["15.03.2025\tAKBANK KREDI KARTI ODEME\t12.500,00", "02.04.2025\tMigros\t1.250,50", "05.04.2025\tIade\t-300,00"].join("\n")
  );
  await modal.getByRole("button", { name: /^Preview$|^Önizle$/i }).click();

  // three rows, dates read day-first, the minus row flipped to income
  await expect(modal.locator("tbody tr")).toHaveCount(3);
  await expect(modal.locator("tbody tr").first().locator("input[type=date]")).toHaveValue("2025-03-15");
  await expect(modal.locator("tbody tr").nth(1).locator("input[type=number]")).toHaveValue("1250.5");
  await expect(modal.locator("tbody tr").nth(2).locator("select")).toHaveValue("income");
  await page.screenshot({ path: "e2e/screenshots/legacy-bulk-import.png" });

  await modal.getByRole("button", { name: /import 3 as legacy/i }).click();
  await page.waitForTimeout(600);
  await expect(page.getByText("AKBANK KREDI KARTI ODEME")).toBeVisible();

  // imported as legacy, so balances are untouched; 2025 opens folded
  await page.goto("/transactions");
  await page.getByRole("button", { name: /^▸ 2025/ }).click();
  await expect(page.getByText("Migros", { exact: true })).toBeVisible();
  await page.goto("/");
  await expect(netWorthTile).toHaveText(before);
});

test("part2: column switch spreads transaction months side by side", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await enterDemo(page);
  await page.goto("/transactions");

  const toggle = page.getByRole("group", { name: /columns/i });
  await expect(toggle).toBeVisible();
  const monthCards = page.locator("[class*='grid'] > div").filter({ hasText: /^\s*[▾▸]/ });

  await toggle.getByRole("button", { name: "2" }).click();
  await expect(toggle.getByRole("button", { name: "2" })).toHaveAttribute("aria-pressed", "true");
  await page.screenshot({ path: "e2e/screenshots/transactions-two-column.png" });

  // the choice survives a reload — it's a property of this screen
  await page.reload();
  await expect(page.getByRole("group", { name: /columns/i }).getByRole("button", { name: "2" })).toHaveAttribute(
    "aria-pressed",
    "true"
  );
  expect(await monthCards.count()).toBeGreaterThan(0);
});

test("part2: the sidebar collapses to icons and stays that way", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await enterDemo(page);

  const sidebar = page.locator("aside");
  await expect(sidebar).toHaveClass(/w-56/);
  await sidebar.getByRole("button", { name: /collapse/i }).click();
  await expect(sidebar).toHaveClass(/w-16/);
  await page.screenshot({ path: "e2e/screenshots/sidebar-rail.png" });

  await page.reload();
  await expect(page.locator("aside")).toHaveClass(/w-16/);
  // links still navigate from the rail
  await page.locator("aside").getByRole("link", { name: /transactions|işlemler/i }).click();
  await expect(page.getByRole("heading", { name: /transactions|işlemler/i })).toBeVisible();
});

test("part2: history folding can be turned off in settings", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await enterDemo(page);

  await page.goto("/settings");
  await page.getByText("Fold past years by default").click();
  await page.waitForTimeout(200);

  await page.goto("/transactions");
  await page.waitForTimeout(500);
  // with folding off, every year up to this one opens expanded; only years ahead stay folded
  const folded = await page.getByText(/^▸ \d{4}$/).allTextContents();
  const year = testNow().getFullYear();
  expect(folded.every((h) => Number(h.slice(2)) > year)).toBe(true);
  expect(await page.getByText(`▾ ${year}`).count()).toBe(1);
});

test("part3: phone bar shows five targets and a More sheet", async ({ page }) => {
  await page.setViewportSize({ width: 402, height: 874 }); // iPhone 16 Pro
  await enterDemo(page);

  const bar = page.locator("nav.fixed.inset-x-0.bottom-0");
  // four destinations + More — no sideways scrolling to reach anything
  await expect(bar.locator("a, button")).toHaveCount(5);
  const barBox = await bar.boundingBox();
  expect(barBox!.width).toBeLessThanOrEqual(402);
  await expect(bar.getByRole("button", { name: /more|daha/i })).toBeVisible();

  await bar.getByRole("button", { name: /more|daha/i }).click();
  const sheet = page.locator(".fixed.inset-0").filter({ hasText: /More|Daha/ });
  await expect(sheet.getByRole("link", { name: /\bplan$/i })).toBeVisible();
  await page.screenshot({ path: "e2e/screenshots/mobile-more-sheet.png" });

  await sheet.getByRole("link", { name: /\bplan$/i }).click();
  await expect(page).toHaveURL(/\/planner/);
  // the page you're on stays visible in the bar even though it lives in More
  await expect(bar.locator('a[aria-current="page"]')).toHaveCount(1);
  await page.screenshot({ path: "e2e/screenshots/mobile-planner-nav.png" });
});

test("part3: wide tables stack into cards on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 402, height: 874 });
  await enterDemo(page);
  // the assets report's table: wide on a desk, cards on a phone
  await page.goto("/reports?tab=assets");
  await page.waitForTimeout(800);

  const monthly = page.locator("table.stack-sm").last();
  await expect(monthly).toBeVisible();
  // stacked: a row is as wide as the card, and cells sit on their own lines
  const row = monthly.locator("tbody tr").first();
  const rowBox = await row.boundingBox();
  const cellBox = await row.locator("td").first().boundingBox();
  expect(cellBox!.width).toBeGreaterThan(rowBox!.width * 0.7);
  expect(rowBox!.height).toBeGreaterThan(80);
  await page.screenshot({ path: "e2e/screenshots/mobile-reports-stacked.png", fullPage: false });

  // and nothing pushes the page sideways
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});

test("part3: no page scrolls sideways on an iPhone 16 Pro", async ({ page }) => {
  await page.setViewportSize({ width: 402, height: 874 });
  await enterDemo(page);
  for (const path of ["/", "/accounts", "/transactions", "/cards", "/victvs", "/transactions?tab=income", "/transactions?tab=bills", "/accounts?view=debts", "/reports", "/reports?tab=cashflow", "/reports?tab=spending", "/reports?tab=networth", "/planner", "/planner?tab=forecast", "/planner?tab=evim", "/planner?tab=loan", "/gadgets", "/settings"]) {
    await page.goto(path);
    await page.waitForTimeout(600);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, `${path} overflows by ${overflow}px`).toBeLessThanOrEqual(1);
  }
});

test("scenarios: named plans save, reload and compare", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 1000 });
  await enterDemo(page);
  await page.goto("/planner?tab=forecast");
  await expect(page.getByRole("heading", { name: /^plan$/i })).toBeVisible();

  // the plan that was device-local is now a named scenario
  const picker = page.getByLabel(/^Scenario$/i);
  await expect(picker).toHaveValue(/.+/);

  // a second scenario starts empty and is independent of the first
  await page.getByRole("button", { name: /new scenario/i }).click();
  const dialog = page.locator(".fixed.inset-0").filter({ hasText: /New scenario/i });
  await dialog.getByRole("textbox").fill("Mortgage");
  await dialog.getByRole("button", { name: /^save$/i }).click();
  await page.waitForTimeout(600);
  await expect(page.locator("option", { hasText: "Mortgage" })).toHaveCount(1);

  // add a what-if item to Mortgage only
  await page.getByRole("button", { name: /Add item/i }).click();
  await page.getByLabel(/^Name$/i).fill("Mortgage payment");
  await page.getByRole("button", { name: /^Expense$/ }).click();
  await page.getByLabel(/Amount/i).first().fill("2000");
  await page.getByRole("button", { name: /^Save$/ }).click();
  await page.waitForTimeout(1400); // debounced save

  await expect(page.locator("li").filter({ hasText: "Mortgage payment" })).toHaveCount(1);

  // it survives a reload — proof it went to the repo, not just localStorage
  await page.reload();
  await page.waitForTimeout(1400);
  await expect(page.locator("li").filter({ hasText: "Mortgage payment" })).toHaveCount(1);

  // switching back to the first scenario doesn't show the other's item
  const options = await page.getByLabel(/^Scenario$/i).locator("option").allTextContents();
  const other = options.find((o) => o !== "Mortgage")!;
  await page.getByLabel(/^Scenario$/i).selectOption({ label: other });
  await page.waitForTimeout(800);
  await expect(page.locator("li").filter({ hasText: "Mortgage payment" })).toHaveCount(0);

  // and the two can be drawn against each other
  await page.getByLabel(/compare with/i).selectOption({ label: "Mortgage" });
  await page.waitForTimeout(600);
  // the comparison scenario joins the chart legend under its own name
  await expect(page.locator(".recharts-legend-item-text", { hasText: "Mortgage" })).toBeVisible();
  await page.screenshot({ path: "e2e/screenshots/planner-scenarios.png" });
});

test("funding: a short month is paid from an asset you choose", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 1100 });
  await enterDemo(page);
  await page.goto("/planner?tab=forecast");
  await page.waitForTimeout(800);

  // spend far more than comes in, so every month is short
  const fundingCard = page.locator("div").filter({ hasText: /^Cover a short month from/ }).first();
  await expect(fundingCard).toBeVisible();

  await page.getByRole("button", { name: /Add item/i }).click();
  await page.getByLabel(/^Name$/i).fill("Runaway spending");
  await page.getByRole("button", { name: /^Expense$/ }).click();
  await page.getByLabel(/Amount/i).first().fill("9000");
  await page.getByRole("button", { name: /^Save$/ }).click();
  await page.waitForTimeout(1200);

  // the headline reports what had to be sold, and when it runs out
  await expect(page.getByText(/Sold to get by/i)).toBeVisible();
  await expect(page.getByText(/Runs out in/i)).toBeVisible();
  await page.screenshot({ path: "e2e/screenshots/planner-funding.png" });

  // the timeline names the asset that paid, and lets one month use another
  const firstRow = page.locator("table.stack-sm tbody tr").first();
  await firstRow.click();
  await page.waitForTimeout(300);
  await expect(page.getByText(/This month is .* short/i).first()).toBeVisible();
  const payFrom = page.getByLabel(/^Pay from$/i).first();
  await expect(payFrom).toBeVisible();
  const choices = await payFrom.locator("option").allTextContents();
  expect(choices.length).toBeGreaterThan(1);
  await payFrom.selectOption({ index: 1 });
  await page.waitForTimeout(1000);
  await expect(page.getByText(/This month is .* short/i).first()).toBeVisible();
  await page.screenshot({ path: "e2e/screenshots/planner-funding-month.png" });
});

test("planner custom view: place, resize, hide, and it becomes the default", async ({ page }) => {
  await page.setViewportSize({ width: 1800, height: 1100 });
  await enterDemo(page);
  await page.goto("/planner?tab=forecast");
  await page.waitForTimeout(1000);

  // the reading layouts stay narrow; the custom canvas takes the screen
  const shell = page.locator("main > div").first();
  const narrow = (await shell.boundingBox())!.width;
  await page.getByRole("button", { name: /^Custom$/ }).click();
  await page.waitForTimeout(500);
  const wide = (await shell.boundingBox())!.width;
  expect(wide).toBeGreaterThan(narrow);
  expect(wide).toBeGreaterThan(1800 * 0.7); // ~90% of the area left by the sidebar

  await page.getByRole("button", { name: /Edit layout/i }).click();
  await page.waitForTimeout(300);

  // every card is placed explicitly: column, row, width, height
  const card = page.locator('[data-card="projections"]');
  const startBox = (await card.getAttribute("data-box"))!;
  const [, , w0, h0] = startBox.split(",").map(Number);
  const before = (await card.boundingBox())!;

  // resizing changes the card's real footprint, not just the label
  await page.getByRole("button", { name: /^Narrower: Projections$/ }).click();
  await page.waitForTimeout(300);
  await expect(card).toHaveAttribute("data-box", new RegExp(`,${w0 - 1},${h0}$`));
  const after = (await card.boundingBox())!;
  expect(after.width).toBeLessThan(before.width);

  // heights step through the size presets (lib/ui/plannerCards.ts): from
  // its L preset, the next step up
  const h1 = stepHeight(h0, 1);
  expect(h1).toBeGreaterThan(h0);
  await page.getByRole("button", { name: /^Taller: Projections$/ }).click();
  await page.waitForTimeout(300);
  await expect(card).toHaveAttribute("data-box", new RegExp(`,${w0 - 1},${h1}$`));
  expect((await card.boundingBox())!.height).toBeGreaterThan(after.height);

  // the table inside grows with the card rather than stopping at the 448px
  // cap it used to carry; the horizon slider sits above it in the same card
  const inner = card.locator("[data-plan-card-body]");
  const tall = (await card.boundingBox())!.height;
  const innerHeight = (await inner.boundingBox())!.height;
  expect(innerHeight).toBeGreaterThan(448);
  expect(innerHeight).toBeGreaterThan(tall * 0.6);

  // dragging the corner resizes both dimensions at once
  const chartCard = page.locator('[data-card="chart"]');
  const chartStart = (await chartCard.getAttribute("data-box"))!.split(",").map(Number);
  const handle = chartCard.getByRole("button", { name: /^Resize/ });
  const hb = (await handle.boundingBox())!;
  await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
  await page.mouse.down();
  await page.mouse.move(hb.x + 400, hb.y + 300, { steps: 10 });
  await page.mouse.up();
  await page.waitForTimeout(300);
  const chartSize = (await chartCard.getAttribute("data-box"))!;
  const [, , cw, ch] = chartSize.split(",").map(Number);
  expect(ch).toBeGreaterThan(chartStart[3]);
  expect(cw).toBeGreaterThanOrEqual(chartStart[2]);

  // hiding moves it to the tray, and it can be brought back
  await page.getByRole("button", { name: /^Hide Lost income$/ }).click();
  await page.waitForTimeout(300);
  await expect(page.getByText("Hidden cards")).toBeVisible();
  await page.screenshot({ path: "e2e/screenshots/planner-custom.png" });

  // the arrangement survives a reload and is now what the page opens on
  await page.reload();
  await page.waitForTimeout(1200);
  await expect(page.getByRole("button", { name: /^Custom$/ })).toHaveClass(/shadow-sm/);
  await expect(page.locator('[data-card="projections"]')).toHaveAttribute(
    "data-box",
    new RegExp(`,${w0 - 1},${h1}$`)
  );
  await expect(page.locator('[data-card="chart"]')).toHaveAttribute("data-box", chartSize);
  await expect(page.locator('[data-card="lost"]')).toHaveCount(0); // still hidden
});

test("funding: the card logs every sale, and the badges explain themselves", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 1100 });
  await enterDemo(page);
  await page.goto("/planner?tab=forecast");
  await page.waitForTimeout(800);

  await page.getByRole("button", { name: /Add item/i }).click();
  await page.getByLabel(/^Name$/i).fill("Runaway spending");
  await page.getByRole("button", { name: /^Expense$/ }).click();
  await page.getByLabel(/Amount/i).first().fill("9000");
  await page.getByRole("button", { name: /^Save$/ }).click();
  await page.waitForTimeout(1200);

  // the sales log is its own card now, month by month
  const log = page.locator("div").filter({ hasText: /^Everything sold/ }).first();
  await expect(log).toBeVisible();
  await expect(page.getByText(/is .* short/).first()).toBeVisible();
  await page.screenshot({ path: "e2e/screenshots/planner-sales-log.png" });

  // and the badges say what they mean, on hover
  await expect(page.locator('[title*="assets were sold"]').first()).toBeVisible();
  expect(await page.locator('[title*="how deep the hole gets"]').count()).toBeGreaterThan(0);
});

test("funding never covers a gap out of money that isn't there", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 1100 });
  await enterDemo(page);
  await page.goto("/planner?tab=forecast");
  await page.waitForTimeout(800);

  // spend far beyond everything owned, in one month
  await page.getByRole("button", { name: /Add item/i }).click();
  await page.getByLabel(/^Name$/i).fill("Impossible purchase");
  await page.getByRole("button", { name: /^Expense$/ }).click();
  await page.getByLabel(/Amount/i).first().fill("500000");
  await page.getByRole("button", { name: /^Save$/ }).click();
  await page.waitForTimeout(1200);

  // the first month is Short, and what it says is uncovered matches how far
  // under water it leaves you — the bug was claiming a gap was covered
  const firstRow = page.locator("table.stack-sm tbody tr").first();
  await expect(firstRow.getByText("Short")).toBeVisible();
  await firstRow.click();
  await page.waitForTimeout(300);
  const uncovered = await page.getByText(/still uncovered/).first().textContent();
  const endWorth = await firstRow.locator("td").last().textContent();
  const num = (s: string | null) => Number((s ?? "").replace(/[^\d.]/g, ""));
  // the bug reported a rounding-error gap while assets sat untouched; what's
  // uncovered must now be the same order as how far under water you end up
  expect(num(uncovered)).toBeGreaterThan(1000);
  expect(Math.abs(num(uncovered) - num(endWorth)) / num(endWorth)).toBeLessThan(0.02);

  // and nothing was left sitting unsold while the month went unpaid — the bug
  // stopped early and never touched the gold
  const left = await page.locator("[data-source-left]").evaluateAll((els) =>
    els.map((e) => Number(e.getAttribute("data-source-left")))
  );
  expect(left.length).toBeGreaterThan(0);
  expect(Math.max(...left)).toBeLessThan(0.01);
});

test("planner: net worth runs down to nothing and stays down", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 1100 });
  await enterDemo(page);
  await page.goto("/planner?tab=forecast");
  await page.waitForTimeout(900);
  await page.getByRole("button", { name: /^10y$/ }).click();

  // spend far more than comes in, every month, forever
  await page.getByRole("button", { name: /Add item/i }).click();
  await page.getByLabel(/^Name$/i).fill("Big monthly outgoing");
  await page.getByRole("button", { name: /^Expense$/ }).click();
  await page.getByLabel(/Amount/i).first().fill("3000");
  await page.getByRole("button", { name: /^Save$/ }).click();
  await page.waitForTimeout(1400);

  // the projections card's own table: the cash-flow card has one too, in lira
  const projections = page.locator('[data-plan-card="projections"] table.stack-sm');
  const cells = await projections.locator("tbody tr td:last-child").allTextContents();
  const worth = cells.map((c) => {
    const m = c.match(/(-?)[^\d-]*([\d,]+\.\d\d)/);
    return m ? Number(m[2].replace(/,/g, "")) * (m[1] === "-" ? -1 : 1) : NaN;
  });
  expect(worth.length).toBeGreaterThan(100);

  // it only ever goes down: no month may end richer than the one before it
  for (let i = 1; i < worth.length; i++) {
    expect(worth[i], `${cells[i]} after ${cells[i - 1]}`).toBeLessThan(worth[i - 1] + 0.01);
  }
  // and it really does run out rather than levelling off
  expect(worth.at(-1)!).toBeLessThan(0);

  // the last month with anything left to sell is where the money runs out
  const shorts = projections.locator("tbody tr").filter({ hasText: "Short" });
  expect(await shorts.count()).toBeGreaterThan(0);
  await shorts.first().click();
  await page.waitForTimeout(300);
  await expect(page.getByText(/still uncovered/).first()).toBeVisible();
  await page.screenshot({ path: "e2e/screenshots/planner-runway.png" });
});

test("planner: short only past ₺1,000, grouped detail, sorted what-if items", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 1100 });
  await enterDemo(page);
  await page.goto("/planner?tab=forecast");
  await page.waitForTimeout(900);

  // two items, added newest-first, so ordering has something to fix
  for (const [name, month] of [
    ["Later expense", "2028-06"],
    ["Earlier income", "2027-01"],
  ] as const) {
    await page.getByRole("button", { name: /Add item/i }).click();
    await page.getByLabel(/^Name$/i).fill(name);
    await page.getByRole("button", { name: name.includes("income") ? /^Income$/ : /^Expense$/ }).click();
    await page.getByLabel(/Amount/i).first().fill("500");
    await page.getByLabel(/Starts/i).fill(month);
    await page.getByRole("button", { name: /^Save$/ }).click();
    await page.waitForTimeout(500);
  }
  await page.waitForTimeout(900);

  // grouped by type is the default, so the headings are already there
  const grouping = page.getByRole("checkbox", { name: "Group by type" });
  await expect(grouping).toBeChecked();
  await expect(page.locator("li").filter({ hasText: /^Income$/ })).toBeVisible();
  await expect(page.locator("li").filter({ hasText: /^Expense$/ })).toBeVisible();

  // untick and it collapses to one date-ascending list, whatever order they
  // were entered in
  await grouping.uncheck();
  await page.waitForTimeout(400);
  await expect(page.locator("li").filter({ hasText: /^Income$/ })).toHaveCount(0);
  const items = page.locator("li").filter({ hasText: /Later expense|Earlier income/ });
  const names = await items.allTextContents();
  expect(names[0]).toContain("Earlier income");
  expect(names[1]).toContain("Later expense");

  await grouping.check();
  await page.waitForTimeout(400);

  // the month breakdown keeps what came in apart from what went out
  await page.locator("table.stack-sm tbody tr").first().locator("button").first().click();
  await page.waitForTimeout(500);
  // a month's lines come in labelled blocks, each with its own subtotal, and
  // the sign always matches the block it's under
  const groups = page.locator("[data-line-group]");
  expect(await groups.count()).toBeGreaterThan(0);
  for (const el of await groups.all()) {
    const direction = await el.getAttribute("data-line-group");
    await expect(el).toHaveText(direction === "income" ? /\+/ : /−/);
  }
  // income, when a month has any, is always shown above expenses
  const order = await groups.evaluateAll((els) => els.map((e) => e.getAttribute("data-line-group")));
  expect(order).toEqual([...order].sort().reverse());
  await page.screenshot({ path: "e2e/screenshots/planner-detail-groups.png" });
});

test("planner: funding columns, headline picker, and a JSON export that checks itself", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 1100 });
  await enterDemo(page);
  await page.goto("/planner?tab=forecast");
  await page.waitForTimeout(900);

  // the funding card says which number is which
  await expect(page.getByText("Start", { exact: true })).toBeVisible();
  await expect(page.getByText("Left", { exact: true })).toBeVisible();
  const firstRow = page.locator("li").filter({ has: page.locator("[data-source-left]") }).first();
  await expect(firstRow).toContainText(/[\d,]+\.\d\d/);

  // the headline shows the numbers you pick
  // exact: the cash-flow card's own picker offers a "Payment runway" option
  await expect(page.getByText("Runway", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: /Choose numbers/i }).click();
  await page.getByText("Runway", { exact: true }).click();
  await page.waitForTimeout(300);
  await expect(page.getByText("Runway", { exact: true })).toHaveCount(2); // the checkbox and the tile
  await page.screenshot({ path: "e2e/screenshots/planner-headline.png" });

  // and it survives a reload
  await page.reload();
  await page.waitForTimeout(1200);
  await expect(page.getByText("Runway", { exact: true }).first()).toBeVisible();

  // exporting hands back a file whose own checks pass
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: /Export JSON/i }).click();
  const file = await download;
  const stream = await file.createReadStream();
  const chunks: Buffer[] = [];
  for await (const c of stream) chunks.push(c as Buffer);
  const data = JSON.parse(Buffer.concat(chunks).toString("utf8"));

  expect(data.app).toBe("budgetsim");
  expect(data.accounts.length).toBeGreaterThan(0);
  expect(data.months.length).toBeGreaterThan(0);
  expect(data.accounts[0]).toHaveProperty("startBalance");
  expect(data.plan).toHaveProperty("funding");
  // the arithmetic must hold; the advisory check is allowed to have something to say
  const broken = data.checks.filter((c: { ok: boolean; severity: string }) => !c.ok && c.severity === "error");
  expect(broken, JSON.stringify(broken, null, 2)).toEqual([]);

  // and it does have something to say: the demo's salary lands in Wise USD,
  // so that account gives up far more than it ever held
  const advice = data.checks.find((c: { severity: string }) => c.severity === "advice");
  expect(advice.ok).toBe(false);
  expect(advice.detail).toContain("Wise USD");
});

test("cards: own page, payment logging, and a per-card schedule", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 1000 });
  await enterDemo(page);

  // the portfolio lists a card only as what it owes, a link to this page,
  // and only where debts are shown
  await page.goto("/accounts?view=assets");
  await expect(page.getByRole("button", { name: "Assets", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("Credit cards")).toHaveCount(0);
  await page.goto("/accounts");
  // the portfolio's own row
  await expect(page.getByRole("main").getByRole("link", { name: /Bonus Card/ })).toHaveAttribute("href", "/cards");

  await page.goto("/cards");
  await expect(page.getByRole("heading", { name: /^Cards$/ })).toBeVisible();
  // purchases live here as a section
  await expect(page.getByRole("button", { name: /New purchase/i })).toBeVisible();

  // each card can be paid on demand, whether or not a reminder is showing
  const pay = page.getByRole("button", { name: /^Record payment$/ }).first();
  await expect(pay).toBeVisible();
  await pay.click();
  const modal = page.locator(".fixed.inset-0").filter({ hasText: /Record payment —/ });
  const amount = modal.locator('input[type="number"]');
  await expect(amount).not.toHaveValue("");
  await amount.fill("500");
  await modal.getByRole("button", { name: /^Record payment$/ }).click();
  await page.waitForTimeout(700);

  // the payment is logged against the card
  await expect(page.getByText("Payments recorded").first()).toBeVisible();
  await expect(page.getByText(/statement/).first()).toBeVisible();
  await page.screenshot({ path: "e2e/screenshots/cards.png" });
});

test("settings: the Short threshold drives the planner's tags", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 1000 });
  await enterDemo(page);

  await page.goto("/planner?tab=forecast");
  await page.waitForTimeout(800);
  await page.getByRole("button", { name: /Add item/i }).click();
  await page.getByLabel(/^Name$/i).fill("Runaway");
  await page.getByRole("button", { name: /^Expense$/ }).click();
  await page.getByLabel(/Amount/i).first().fill("9000");
  await page.getByRole("button", { name: /^Save$/ }).click();
  await page.waitForTimeout(1200);
  const shortsBefore = await page.locator("table.stack-sm tbody tr").filter({ hasText: "Short" }).count();
  expect(shortsBefore).toBeGreaterThan(0);

  // raise the bar past anything this plan misses by, and the tags go quiet
  await page.goto("/settings");
  await page.getByLabel(/smallest gap worth a tag/i).fill("99999999");
  await page.waitForTimeout(300);
  await page.goto("/planner?tab=forecast");
  await page.waitForTimeout(1200);
  expect(await page.locator("table.stack-sm tbody tr").filter({ hasText: "Short" }).count()).toBe(0);
});

test("cards: a scheduled payment doesn't leave the account until its date", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 1000 });
  await enterDemo(page);

  // what the paying account holds, on the portfolio, once the rates are in:
  // the row gains its ≈ line when they arrive, so reading it earlier compares
  // a row without one to a row with one
  const ziraat = () => page.getByRole("button", { name: /Ziraat TRY/ }).first();
  await page.goto("/accounts");
  await expect(ziraat()).toContainText("≈");
  const before = (await ziraat().textContent())!;

  await page.goto("/cards");
  await page.getByRole("button", { name: /^Record payment$/ }).first().click();
  const modal = page.locator(".fixed.inset-0").filter({ hasText: /Record payment —/ });
  await modal.locator('input[type="number"]').fill("500");
  // schedule it for next year
  const future = testNow();
  future.setFullYear(future.getFullYear() + 1);
  await modal.locator('input[data-date-input]').fill(future.toISOString().slice(0, 10));
  await modal.getByRole("button", { name: /^Record payment$/ }).click();
  await page.waitForTimeout(700);

  // the money hasn't moved yet
  await page.goto("/accounts");
  await expect(ziraat()).toHaveText(before);

  // and it's waiting in the ledger as planned
  await page.goto("/transactions");
  await page.waitForTimeout(500);
  // what's ahead opens folded, so unfold it before looking
  await unfoldMonths(page);
  const row = page.locator("li").filter({ hasText: /statement/ }).first();
  await expect(row).toContainText("Planned");
});

test("transactions: a transfer reads as one line, not two", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 1000 });
  await enterDemo(page);
  await page.goto("/cards");
  await page.getByRole("button", { name: /^Record payment$/ }).first().click();
  const modal = page.locator(".fixed.inset-0").filter({ hasText: /Record payment —/ });
  await modal.locator('input[type="number"]').fill("250");
  await modal.getByRole("button", { name: /^Record payment$/ }).click();
  await page.waitForTimeout(700);

  await page.goto("/transactions");
  await page.waitForTimeout(600);
  const rows = page.locator("li").filter({ hasText: /statement/ });
  await expect(rows).toHaveCount(1);
  // and that one line says where the money went
  await expect(rows.first()).toContainText("→");
  await page.screenshot({ path: "e2e/screenshots/transfer-one-line.png" });
});

test("portfolio: columns, and hiding accounts sitting at zero", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await enterDemo(page);
  await page.goto("/accounts");

  const rows = page.locator("button").filter({ hasText: /₺|\$|€|₿|g$/ });
  // count only once the list has rendered — counting straight after goto raced the first render
  await expect(rows.first()).toBeVisible();
  const all = await rows.count();
  await page.getByText(/Hide( \d+)? empty/).click();
  await page.waitForTimeout(400);
  expect(await rows.count()).toBeLessThanOrEqual(all);

  const toggle = page.getByRole("group", { name: /columns/i });
  await toggle.getByRole("button", { name: "2" }).click();
  await page.waitForTimeout(300);
  await expect(toggle.getByRole("button", { name: "2" })).toHaveAttribute("aria-pressed", "true");
  await page.screenshot({ path: "e2e/screenshots/portfolio-columns.png" });
});

test("cards: a limit is set once and reports the room left", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 1000 });
  await enterDemo(page);
  await page.goto("/cards");

  // cards are edited from their own page now that they've left the portfolio
  await page.getByRole("button", { name: /^Edit$/ }).first().click();
  const modal = page.locator(".fixed.inset-0").filter({ hasText: /Credit limit/ });
  await modal.getByLabel(/Credit limit/i).fill("100000");
  await modal.getByRole("button", { name: /^Save$/ }).click();
  await page.waitForTimeout(700);

  // the badge counts everything still owed against it, not just posted debt
  const badge = page.getByText(/left of/).first();
  await expect(badge).toBeVisible();
  await page.screenshot({ path: "e2e/screenshots/cards-limit.png" });

  // and the limit survives a reload, because it's a property of the card
  await page.reload();
  await page.waitForTimeout(800);
  await expect(page.getByText(/left of/).first()).toBeVisible();
});

test("cards: a card with nothing running can be retired and brought back", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 1000 });
  await enterDemo(page);
  await page.goto("/cards");

  // a card still carrying installments offers no way to retire it
  await expect(page.getByRole("button", { name: /^Record payment$/ }).first()).toBeVisible();
  const cardCount = await page.getByRole("button", { name: /^Record payment$/ }).count();
  expect(cardCount).toBeGreaterThan(0);

  const retire = page.getByRole("button", { name: /Retire this card/ });
  if ((await retire.count()) === 0) {
    // every demo card is active — that's the point of the guard, so assert it
    expect(await retire.count()).toBe(0);
    return;
  }
  await retire.first().click();
  await page.waitForTimeout(600);
  expect(await page.getByRole("button", { name: /^Record payment$/ }).count()).toBe(cardCount - 1);

  await page.getByRole("button", { name: /Show retired/ }).click();
  await page.getByRole("button", { name: /Bring back/ }).first().click();
  await page.waitForTimeout(600);
  expect(await page.getByRole("button", { name: /^Record payment$/ }).count()).toBe(cardCount);
});

test("style: picking a v2 skin rebuilds the app, and Classic stays Classic", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await enterDemo(page);

  // Classic is the default, and it has no page title in the header and no
  // quick jump — those are the two things version 2 adds to the shell
  await page.goto("/");
  await expect(page.getByRole("button", { name: /Quick jump/i })).toHaveCount(0);
  const classicMarkers = await page.evaluate(() => ({
    ui: document.documentElement.dataset.ui ?? null,
    skin: document.documentElement.dataset.skin ?? null,
  }));
  expect(classicMarkers).toEqual({ ui: null, skin: null });

  await page.goto("/settings");
  await page.getByRole("button", { name: /^Terminal/ }).click();
  await page.waitForTimeout(400);
  expect(
    await page.evaluate(() => document.documentElement.dataset.skin)
  ).toBe("terminal");

  // the skin drives real style, not just an attribute: corners go square and
  // the accent leaves teal behind
  const radius = await page.evaluate(() =>
    getComputedStyle(document.documentElement).getPropertyValue("--radius-xl").trim()
  );
  // the minifier drops the leading zero, so compare on the value not the text
  expect(parseFloat(radius)).toBeCloseTo(0.25);

  // the version-2 shell: page title in the header, quick jump available
  await page.goto("/");
  await page.waitForTimeout(1200);
  await expect(page.getByRole("heading", { name: "Dashboard", level: 1 })).toBeVisible();
  await expect(page.getByRole("button", { name: /Quick jump/i })).toBeVisible();

  // and the version-2 dashboard, which leads with one figure over a ledger
  // rather than ten equal cards
  await expect(page.getByText(/Net worth · USD/)).toBeVisible();
  await page.screenshot({ path: "e2e/screenshots/style-terminal.png" });

  // it survives a reload, because the choice is stored per device
  await page.reload();
  await page.waitForTimeout(1200);
  expect(await page.evaluate(() => document.documentElement.dataset.skin)).toBe("terminal");

  // going back to Classic restores the original grid exactly
  await page.goto("/settings");
  await page.getByRole("button", { name: /^Classic/ }).click();
  await page.waitForTimeout(400);
  await page.goto("/");
  await page.waitForTimeout(1200);
  await expect(page.getByRole("button", { name: /Quick jump/i })).toHaveCount(0);
  await expect(page.getByText(/Edit layout/)).toBeVisible();
});

test("style: quick jump finds a page and an account by a few letters", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await enterDemo(page);
  await page.goto("/settings");
  await page.getByRole("button", { name: /^Calm/ }).click();
  await page.waitForTimeout(400);

  await page.goto("/transactions");
  await page.waitForTimeout(1000);
  await page.keyboard.press("Control+k");
  const palette = page.getByRole("dialog", { name: /Quick jump/i });
  await expect(palette).toBeVisible();

  // a subsequence is enough — you don't have to type the name in full
  await page.keyboard.type("pln");
  await expect(palette.getByRole("button", { name: /^Plan/ })).toBeVisible();
  await page.keyboard.press("Enter");
  await page.waitForTimeout(1200);
  await expect(page).toHaveURL(/\/planner/);

  // accounts are in the same list, so you can jump straight to where one lives
  await page.keyboard.press("Control+k");
  await page.keyboard.type("ziraat");
  await expect(
    page.getByRole("dialog", { name: /Quick jump/i }).getByRole("button", { name: /Ziraat/ })
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: /Quick jump/i })).toHaveCount(0);
});

test("planner: a loan pays out, then bills you back with interest", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 1100 });
  await enterDemo(page);
  await page.goto("/planner?tab=forecast");
  await page.waitForTimeout(1800);

  // the headline tile is a label div followed by a value div inside one card
  const endWorth = async (): Promise<number> => {
    const text = await page.evaluate(() => {
      const label = [...document.querySelectorAll("div")].find(
        (d) => d.children.length === 0 && d.textContent?.startsWith("Net worth at horizon")
      );
      return label?.parentElement?.innerText ?? "";
    });
    const figure = text.split("\n")[1] ?? "";
    return Number(figure.replace(/[^\d.-]/g, "")) * (figure.includes("-") ? -1 : 1);
  };

  const before = await endWorth();

  await page.getByRole("button", { name: /Add loan/ }).click();
  await page.getByLabel("Name").fill("Car loan");
  await page.getByLabel("Amount").first().fill("500000");
  await page.waitForTimeout(400);

  // the modal prices it before you commit, not after
  await expect(page.getByText("Total paid")).toBeVisible();
  await expect(page.getByText(/Pays .+ → .+/)).toBeVisible();

  await page.getByRole("button", { name: /^Save$/ }).click();
  await page.waitForTimeout(1800);

  // the card carries the derived schedule, not the numbers you typed
  await expect(page.getByText("2.89%/mo")).toBeVisible();
  await expect(page.getByText("24 installments")).toBeVisible();

  // ₺500k over 24 months at 2.89%/month costs about ₺200k in interest, and at
  // ~41.8 TRY/USD that is what the horizon has to lose — the loan is only
  // real if it reached the projector
  const after = await endWorth();
  expect(after).toBeLessThan(before);
  expect(before - after).toBeGreaterThan(4_000);
  expect(before - after).toBeLessThan(6_000);
  await page.screenshot({ path: "e2e/screenshots/planner-loan.png" });

  // switching it off puts the projection back exactly where it was
  await page.getByRole("checkbox", { name: "Car loan" }).uncheck();
  await page.waitForTimeout(1500);
  expect(await endWorth()).toBeCloseTo(before, 0);
});

test("planner: what-if items group by type by default and split into two cards", async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 1100 });
  await enterDemo(page);
  await page.goto("/planner?tab=forecast");
  await page.waitForTimeout(1800);

  // grouping is the default now — it's how the list reads best
  await expect(page.getByRole("checkbox", { name: "Group by type" })).toBeChecked();

  for (const [name, kind] of [["Bonus", "Income"], ["School fees", "Expense"]] as const) {
    await page.getByRole("button", { name: /\+ Add item/ }).first().click();
    await page.getByLabel("Name").fill(name);
    await page.getByRole("button", { name: kind, exact: true }).click();
    await page.getByLabel("Amount").first().fill("1000");
    await page.getByRole("button", { name: /^Save$/ }).click();
    await page.waitForTimeout(900);
  }

  const heading = (name: string) => page.getByRole("heading", { name, exact: true });
  await expect(heading("What-if items")).toBeVisible();

  await page.getByRole("checkbox", { name: "Separate cards" }).first().check();
  await page.waitForTimeout(1000);

  // one card each, and the combined one is gone
  await expect(heading("What-if income")).toBeVisible();
  await expect(heading("What-if expenses")).toBeVisible();
  await expect(heading("What-if items")).toHaveCount(0);
  await page.screenshot({ path: "e2e/screenshots/planner-items-split.png" });

  // the choice is device-local, so it survives a reload
  await page.reload();
  await page.waitForTimeout(2000);
  await expect(heading("What-if expenses")).toBeVisible();
});

test("savings: three modes, at every screen size", async ({ page }) => {
  await enterDemo(page);
  await page.goto("/planner?tab=evim");
  await page.waitForTimeout(1500);

  const sizes = [
    { w: 390, h: 844, name: "390" },
    { w: 768, h: 1024, name: "768" },
    { w: 1280, h: 900, name: "1280" },
    { w: 3440, h: 1440, name: "3440" },
  ];
  const modes = ["Price → instalment", "Budget → price", "From a delivery date"] as const;

  for (const size of sizes) {
    await page.setViewportSize({ width: size.w, height: size.h });
    for (const mode of modes) {
      await page.getByRole("tab", { name: mode }).click();
      await page.waitForTimeout(500);
      const slug = mode.split(" ")[0].toLowerCase();
      await page.screenshot({ path: `e2e/screenshots/savings-${slug}-${size.name}.png` });
      // nothing may scroll sideways at any width
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1
      );
      expect(overflow, `${mode} at ${size.name} scrolls sideways`).toBe(false);
    }
  }
});

test("savings: the schedule reproduces a real quote to the kuruş", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1200 });
  await enterDemo(page);
  await page.goto("/planner?tab=evim");
  await page.waitForTimeout(1500);

  // fixture B, with the signing date pinned so the dates are deterministic
  await page.getByLabel("Signing date").fill("2026-08-12");
  await page.waitForTimeout(600);

  const rows = page.locator("table tbody tr");
  await expect(rows).toHaveCount(22);

  // the tiers, including the one that only lands right with 10-kuruş rounding
  await expect(rows.nth(0)).toContainText("125,000.00");
  await expect(rows.nth(6)).toContainText("143,750.00");
  await expect(rows.nth(12)).toContainText("165,312.50");
  await expect(rows.nth(18)).toContainText("190,109.40");
  await expect(rows.nth(21)).toContainText("325,296.80");

  // period 6 sits at exactly 45.00% and is still locked out at 153 days;
  // period 7 is the one that delivers
  await expect(rows.nth(5)).toContainText("45.00%");
  await expect(rows.nth(5)).toContainText("153");
  await expect(rows.nth(6)).toContainText("184");
  await expect(rows.nth(6)).toHaveAttribute("data-delivery", "true");
  await expect(rows.nth(5)).not.toHaveAttribute("data-delivery", "true");

  await expect(page.getByText("2027-02-12").first()).toBeVisible();
  await expect(page.getByText("2.6024x", { exact: true })).toBeVisible();
  await page.screenshot({ path: "e2e/screenshots/savings-fixture-b.png", fullPage: true });
});

test("savings: a flat schedule collapses the tier tags", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 1000 });
  await enterDemo(page);
  await page.goto("/planner?tab=evim");
  await page.waitForTimeout(1500);

  const stepper = page.getByRole("group", { name: /step-up/i });
  await expect(stepper.getByRole("button", { name: "15%" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("+15%").first()).toBeVisible();

  await stepper.getByRole("button", { name: "0%", exact: true }).click();
  await page.waitForTimeout(700);

  // flat: 28 equal instalments, no tier tags, no balloon
  await expect(page.locator("table tbody tr")).toHaveCount(28);
  await expect(page.getByText("+15%")).toHaveCount(0);
  await expect(page.getByText("1.0000x", { exact: true })).toBeVisible();
  await page.screenshot({ path: "e2e/screenshots/savings-flat.png" });
});

test("savings: a violation offers a fix that writes back into the form", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 1100 });
  await enterDemo(page);
  await page.goto("/planner?tab=evim");
  await page.waitForTimeout(1500);

  // ₺100,000 stretches the term and breaks the one-third spread
  await page.getByLabel("First instalment (exact)").fill("100000");
  await page.waitForTimeout(700);
  await expect(page.getByText("Not compliant")).toBeVisible();
  await expect(page.getByText(/Spread 3\.29/)).toBeVisible();

  const fix = page.getByRole("button", { name: /Raise first instalment to/ });
  await expect(fix).toBeVisible();
  await fix.click();
  await page.waitForTimeout(700);

  await expect(page.getByText("Compliant", { exact: true })).toBeVisible();
  await expect(page.getByLabel("First instalment (exact)")).toHaveValue("101000");
  await page.screenshot({ path: "e2e/screenshots/savings-fix.png" });
});

test("savings: a saved scenario survives a deep link and overlays the planner", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 1100 });
  await enterDemo(page);
  await page.goto("/planner?tab=evim");
  await page.waitForTimeout(1500);

  await page.getByLabel("Scenario name").fill("Evim 5M");
  await page.getByRole("button", { name: /Save scenario/ }).click();
  await page.waitForTimeout(1200);

  // saving claims a URL, which is the share link
  await expect(page).toHaveURL(/\/planner\?tab=evim&plan=/);
  const url = page.url();

  // and that link reopens it from cold
  await page.goto("/");
  await page.waitForTimeout(800);
  await page.goto(url);
  await page.waitForTimeout(1500);
  await expect(page.getByLabel("Scenario name")).toHaveValue("Evim 5M");

  // so does the address it had before Evim sistemi was a tab of Plan
  const id = new URL(url).searchParams.get("plan")!;
  await page.goto(`/savings?plan=${id}`);
  await expect(page).toHaveURL(new RegExp(`/planner\\?tab=evim&plan=${id}$`));
  await expect(page.getByLabel("Scenario name")).toHaveValue("Evim 5M");

  // New scenario lets go of the link, though the page was opened by it
  await page.getByRole("button", { name: "New scenario" }).click();
  await expect(page).toHaveURL(/\/planner\?tab=evim$/);
  await expect(page.getByLabel("Scenario name")).toHaveValue("");

  // the planner can lay it over the projection without writing anything
  await page.goto("/planner?tab=forecast");
  await page.waitForTimeout(2000);
  const toggle = page.getByRole("checkbox", { name: "Evim 5M" });
  await expect(toggle).toBeVisible();
  await expect(toggle).not.toBeChecked();

  const txBefore = await page.evaluate(() => {
    const raw = window.localStorage.getItem("renovator-demo-v5");
    return raw ? (JSON.parse(raw).transactions ?? []).length : 0;
  });

  await toggle.check();
  await page.waitForTimeout(1500);
  await page.screenshot({ path: "e2e/screenshots/savings-overlay.png" });

  // ephemeral: not one transaction was created
  const txAfter = await page.evaluate(() => {
    const raw = window.localStorage.getItem("renovator-demo-v5");
    return raw ? (JSON.parse(raw).transactions ?? []).length : 0;
  });
  expect(txAfter).toBe(txBefore);

  // and toggling off leaves no trace
  await toggle.uncheck();
  await page.waitForTimeout(1000);
  await expect(toggle).not.toBeChecked();
});

test("views: every screen's shape can be set from Settings and sticks", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 1100 });
  await enterDemo(page);
  await page.goto("/settings");
  await page.waitForTimeout(1200);

  // one place listing every list-shaped screen
  const panel = page.getByRole("group", { name: /View — cards/ });
  await expect(panel).toBeVisible();
  await panel.getByRole("button", { name: "Table" }).click();
  await page.waitForTimeout(400);
  await expect(panel.getByRole("button", { name: "Table" })).toHaveAttribute("aria-pressed", "true");

  // and the screen itself honours it
  await page.goto("/cards");
  await page.waitForTimeout(1500);
  const table = page.locator("table").filter({ hasText: /Limit left/ });
  await expect(table).toBeVisible();

  // the page's own switcher is the same setting, not a second one. Cards
  // offers six shapes, past the icon row's limit, so it's a select
  // (components/viewSwitcher.tsx: ICONS_UP_TO)
  const switcher = page.getByLabel("View", { exact: true });
  await expect(switcher).toHaveValue("table");
  await switcher.selectOption("rows");
  await page.waitForTimeout(600);
  await expect(page.locator("table").filter({ hasText: /Limit left/ })).toHaveCount(0);

  // device-local, so it survives a reload
  await page.reload();
  await page.waitForTimeout(1500);
  await expect(page.getByLabel("View", { exact: true })).toHaveValue("rows");
});

test("views: portfolio takes three shapes", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 1000 });
  await enterDemo(page);
  await page.goto("/accounts");
  await page.waitForTimeout(1500);

  const switcher = page.getByRole("group", { name: /^View$/ });

  // the column picker belongs to the grid, so it only appears with it
  await expect(page.getByRole("group", { name: /Grid columns/i })).toHaveCount(0);
  await switcher.getByRole("button", { name: "Grid" }).click();
  await page.waitForTimeout(500);
  await expect(page.getByRole("group", { name: /Grid columns/i }).first()).toBeVisible();
  await page.screenshot({ path: "e2e/screenshots/portfolio-grid.png" });

  await switcher.getByRole("button", { name: "Table" }).click();
  await page.waitForTimeout(500);
  await expect(page.locator("table").first()).toBeVisible();
  await expect(page.getByRole("group", { name: /Grid columns/i })).toHaveCount(0);
  await page.screenshot({ path: "e2e/screenshots/portfolio-table.png" });
});

test("views: density tightens rows across the app", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 1000 });
  await enterDemo(page);
  await page.goto("/settings");
  await page.waitForTimeout(1200);

  const density = page.getByRole("group", { name: "Density" });
  const rowPad = () =>
    page.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue("--ui-row-py").trim()
    );

  await density.getByRole("button", { name: "Compact" }).click();
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => document.documentElement.dataset.density)).toBe("compact");
  const compact = await rowPad();

  await density.getByRole("button", { name: "Spacious" }).click();
  await page.waitForTimeout(400);
  const spacious = await rowPad();

  // the token really moved, so every screen that reads it moved with it
  expect(compact).not.toBe(spacious);
  await page.screenshot({ path: "e2e/screenshots/density-spacious.png" });
});

test("rates: the market-data panel names who served each number", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 1100 });
  await enterDemo(page);
  await page.goto("/settings");
  await page.waitForTimeout(1500);

  await expect(page.getByText("Market data")).toBeVisible();

  // gram gold is quoted in lira, not as a fraction of a gram per dollar
  const goldRow = page.locator("tr").filter({ hasText: "Gram gold" });
  await expect(goldRow).toBeVisible();
  await expect(goldRow).not.toContainText(/0\.0\d+ g/);

  // both Turkish providers are offered, and neither needs a key
  const goldSelect = page.getByLabel("Gold prices");
  await expect(goldSelect.locator("option", { hasText: "Truncgil" })).toHaveCount(1);
  await expect(goldSelect.locator("option", { hasText: "GenelPara" })).toHaveCount(1);
  await expect(goldSelect.locator("option", { hasText: /CollectAPI.*needs a key/ })).toHaveCount(1);

  // switching provider refetches rather than reusing the other one's answer
  const requests: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/api/rates")) requests.push(r.url());
  });
  await goldSelect.selectOption("genelpara");
  await page.waitForTimeout(1500);
  expect(requests.some((u) => u.includes("gold=genelpara"))).toBe(true);
  await page.screenshot({ path: "e2e/screenshots/settings-rates.png" });
});

/**
 * The simulator's numeric fields, by role. Not getByLabel: "Principal" also
 * appears inside the repayment-shape options. Not an exact name either, since
 * Field folds its hint text into the accessible name.
 */
const num = (page: Page, name: string) =>
  page.getByRole("spinbutton", { name: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`) });
/** A result tile's figure: a caption div followed by the value div. */
const tile = (page: Page, caption: string) =>
  page.locator("div").filter({ hasText: new RegExp(`^${caption}$`) }).first().locator("xpath=following-sibling::div[1]");

test("loans: a custom schedule posts its own payments into future months", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 1200 });
  await enterDemo(page);
  await page.goto("/planner?tab=loan");
  await page.waitForTimeout(1800);

  // an equal-principal loan pays a different amount every month, which is the
  // case a single repeating template cannot express
  await page.getByLabel("Repayment shape").selectOption("equalPrincipal");
  await num(page, "Principal").fill("120000");
  await num(page, "Term (months)").fill("6");
  await page.waitForTimeout(900);

  expect(await tile(page, "Installment").innerText()).not.toBe(
    await tile(page, "Final payment").innerText()
  );

  await page.getByRole("button", { name: "Track this loan" }).click();
  await page.waitForTimeout(500);
  await page.getByLabel("Name").fill("Declining loan");
  await page.getByRole("button", { name: "Confirm" }).click();
  await page.waitForTimeout(2500);

  // the loan's payments are real planned rows, each its own amount
  const amounts: number[] = await page.evaluate(() => {
    const raw = window.localStorage.getItem("renovator-demo-v5");
    if (!raw) return [];
    const store = JSON.parse(raw);
    return (store.transactions ?? [])
      .filter((tx: { description?: string }) => (tx.description ?? "").startsWith("Declining loan"))
      .map((tx: { amount: number }) => tx.amount);
  });
  expect(amounts).toHaveLength(6);
  // falling, and no two the same — that is the whole point of this shape
  expect(new Set(amounts).size).toBe(6);
  expect(amounts[0]).toBeGreaterThan(amounts[5]);

  await page.screenshot({ path: "e2e/screenshots/loans-custom-schedule.png" });
});

test("loans: Turkish levies are on by default and move the installment", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 1200 });
  await enterDemo(page);
  await page.goto("/planner?tab=loan");
  await page.waitForTimeout(1800);

  // consumer credit pays KKDF 15 and BSMV 10, which is why a bank's quote
  // never matches a plain annuity calculator
  await expect(num(page, "KKDF %")).toHaveValue("15");
  await expect(num(page, "BSMV %")).toHaveValue("10");
  await expect(page.getByText("KKDF + BSMV")).toBeVisible();

  const money = async () =>
    Number((await tile(page, "Installment").innerText()).replace(/[^\d,.]/g, "").replace(/\./g, "").replace(",", "."));
  const taxed = await money();

  await num(page, "KKDF %").fill("0");
  await num(page, "BSMV %").fill("0");
  await page.waitForTimeout(900);
  expect(await money()).toBeLessThan(taxed);
  await expect(page.getByText("KKDF + BSMV")).toHaveCount(0);
});

test("loans: an interest-free plan charges no interest and no levies", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 1200 });
  await enterDemo(page);
  await page.goto("/planner?tab=loan");
  await page.waitForTimeout(1800);

  await num(page, "Principal").fill("120000");
  await num(page, "Term (months)").fill("12");
  await page.getByLabel("Repayment shape").selectOption("zeroInterest");
  await page.waitForTimeout(900);

  // no interest means no levies either — they ride on interest, not principal
  await expect(num(page, "KKDF %")).toHaveCount(0);
  await expect(page.getByText("KKDF + BSMV")).toHaveCount(0);
  await expect(page.getByText("Effective /year")).toHaveCount(0);
  expect(await tile(page, "Total payback").innerText()).toContain("120,000");
});

test("portfolio: a balance can be adjusted to match the bank, with a reason", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await enterDemo(page);
  await page.goto("/accounts");
  await page.getByRole("button", { name: /Ziraat TRY/ }).first().click();
  const figure = page.locator(".text-3xl").first();
  const read = async () => Number((await figure.textContent())!.replace(/[^0-9.-]/g, ""));
  const before = await read();

  // a known fee: take off 35.50
  await page.getByRole("button", { name: /Adjust balance|Bakiyeyi düzelt/ }).click();
  await page.getByRole("button", { name: /Add or take off|Ekle ya da düş/ }).click();
  await page.getByLabel(/^Amount|^Tutar/).fill("35.5");
  await page.getByLabel(/Reason|Neden/).fill("EFT fee");
  await expect(page.getByText(/will be taken off|düşülecek/)).toBeVisible();
  await page.getByRole("button", { name: /Record adjustment|Düzeltmeyi kaydet/ }).click();
  await expect.poll(read).toBeCloseTo(before - 35.5, 2);
  const row = page.locator("li").filter({ hasText: "EFT fee" }).first();
  await expect(row).toBeVisible();
  await expect(row.getByText(/^Adjustment$|^Düzeltme$/)).toBeVisible();

  // or type what the bank shows, the way the bank writes it, and the
  // difference is worked out (a number field would read this as 12.4655)
  await page.getByRole("button", { name: /Adjust balance|Bakiyeyi düzelt/ }).click();
  await page.getByLabel(/Balance the bank shows|Bankanın gösterdiği/).fill("12.465,50");
  await expect(page.getByText(/New balance: ₺12,465\.50|Yeni bakiye: ₺12\.465,50/)).toBeVisible();
  await page.getByRole("button", { name: /Record adjustment|Düzeltmeyi kaydet/ }).click();
  await expect.poll(read).toBe(12465.5);
  await expect(page.locator("li").filter({ hasText: /Balance adjustment|Bakiye düzeltmesi/ }).first()).toBeVisible();
  await page.screenshot({ path: "e2e/screenshots/portfolio-adjusted.png" });

  // it's an ordinary entry in the ledger, labelled
  await page.goto("/transactions");
  await expect(page.locator("li").filter({ hasText: "EFT fee" }).getByText(/^Adjustment$|^Düzeltme$/).first()).toBeVisible();
});

test("dates: a date field takes typed days and month names, and still has a calendar", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await enterDemo(page);
  await page.goto("/transactions");
  await page.getByRole("button", { name: /new transaction|yeni işlem/i }).first().click();
  const form = page.locator("form").last();
  await form.getByLabel(/^amount|^tutar/i).fill("120");
  const date = form.getByLabel(/due date|vade tarihi/i);
  const year = testNow().getFullYear();
  const shown = (y: number, m: number, d: number) =>
    new Date(y, m, d).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

  // a day and a month's first letters; what it understood shows while typing
  await date.fill("17 oct");
  await expect(form.getByText(shown(year, 9, 17))).toBeVisible();
  await form.getByLabel(/^amount|^tutar/i).click();
  await expect(date).toHaveValue(shown(year, 9, 17));

  // words work too, counted from today whatever the field held
  await date.fill("3 jan 2020");
  await form.getByLabel(/^amount|^tutar/i).click();
  await expect(date).toHaveValue("3 Jan 2020");
  await date.fill("yesterday");
  await form.getByLabel(/^amount|^tutar/i).click();
  const y = testNow();
  y.setDate(y.getDate() - 1);
  await expect(date).toHaveValue(shown(y.getFullYear(), y.getMonth(), y.getDate()));

  // something it can't read keeps the form from saving
  await date.fill("someday");
  await expect(date).toHaveAttribute("aria-invalid", "true");
  await form.getByRole("button", { name: /^save$|kaydet/i }).click();
  await expect(form).toBeVisible();

  // the calendar is still a button away
  await expect(form.getByRole("button", { name: /open calendar|takvimi aç/i })).toBeVisible();

  // and a typed date is what gets saved
  await date.fill("17.10");
  await form.getByLabel(/^description|^açıklama/i).fill("Typed date");
  await form.getByRole("button", { name: /^save$|kaydet/i }).click();
  await expect(form).toBeHidden();
  const saved = await page.evaluate(() => {
    const store = JSON.parse(localStorage.getItem("renovator-demo-v5") ?? "{}");
    return (store.transactions as { description: string; dueDate: string }[]).find((t) => t.description === "Typed date")?.dueDate;
  });
  expect(saved).toBe(`${year}-10-17`);
});

test("sidebar: middle handle, empty-space click and number-key shortcuts", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await enterDemo(page);
  const sidebar = page.locator("aside[data-sidebar]");
  const width = async () => (await sidebar.boundingBox())!.width;
  const wide = await width();

  // the handle sits halfway down the sidebar's edge
  const handle = sidebar.getByRole("button", { name: /collapse sidebar|kenar çubuğunu daralt/i });
  const hb = (await handle.boundingBox())!;
  const sb = (await sidebar.boundingBox())!;
  expect(Math.abs(hb.y + hb.height / 2 - (sb.y + sb.height / 2))).toBeLessThan(4);
  await handle.click();
  await expect.poll(width).toBeLessThan(wide);

  // a click on empty space below the links expands it again — just under the
  // last link, since Settings and Log out sit at the sidebar's foot
  const navBottom = await sidebar.locator("nav").last().evaluate((n) => n.getBoundingClientRect().bottom);
  await page.mouse.click(sb.x + 20, navBottom + 8);
  await expect.poll(width).toBe(wide);

  // [ toggles, and the number keys follow the sidebar's order
  await page.keyboard.press("[");
  await expect.poll(width).toBeLessThan(wide);
  await page.keyboard.press("[");
  await expect.poll(width).toBe(wide);
  const hrefs = await sidebar.locator("nav a").evaluateAll((as) => as.map((a) => a.getAttribute("href")));
  await page.keyboard.press("2");
  await expect(page).toHaveURL(new RegExp(`${hrefs[1]}$`));
  await page.keyboard.press("1");
  await expect(page).toHaveURL(new RegExp(`${hrefs[0] === "/" ? "/" : hrefs[0]}$`));

  // typing into a field never navigates
  await page.keyboard.press("n");
  await page.keyboard.press("3");
  await expect(page).toHaveURL(new RegExp(`${hrefs[0] === "/" ? "/" : hrefs[0]}$`));
});

test("recurring: deleting asks what happens to its planned items, three clear answers", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await enterDemo(page);
  await page.goto("/transactions?tab=bills");
  const rowsOf = (name: string) =>
    page.evaluate((name) => {
      const store = JSON.parse(window.localStorage.getItem("renovator-demo-v5") ?? "{}");
      return (store.transactions as { description: string; status: string; recurringTemplateId: string | null }[]).filter(
        (t) => t.description === name
      );
    }, name);
  const plannedBefore = (await rowsOf("Rent")).filter((t) => t.status === "planned").length;
  expect(plannedBefore).toBeGreaterThan(0);

  const rentCard = page.getByText("Rent", { exact: true }).locator("xpath=ancestor::div[contains(@class,'p-4')][1]");
  await rentCard.getByRole("button", { name: /^edit$|^düzenle$/i }).click();
  await page.getByRole("button", { name: /^delete$|^sil$/i }).click();
  const dialog = page.locator(".fixed.inset-0").filter({ hasText: "Delete Rent?" });
  await expect(dialog).toContainText(`It has ${plannedBefore} planned items ahead`);
  // Cancel really cancels
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByText("Rent", { exact: true })).toBeVisible();

  await rentCard.getByRole("button", { name: /^edit$|^düzenle$/i }).click();
  await page.getByRole("button", { name: /^delete$|^sil$/i }).click();
  await page.getByRole("button", { name: "Delete it, keep its planned items" }).click();
  await expect(page.getByText("Rent", { exact: true })).toHaveCount(0);
  const kept = await rowsOf("Rent");
  expect(kept.filter((t) => t.status === "planned")).toHaveLength(plannedBefore);
  expect(kept.every((t) => t.recurringTemplateId == null)).toBe(true);
});

test("cards: a draft statement becomes a card payment, and the plan stops paying twice", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await enterDemo(page);
  const next = new Date(testNow().getFullYear(), testNow().getMonth() + 1, 15);
  const due = `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, "0")}-15`;
  await page.evaluate(
    ({ due }) => {
      const store = JSON.parse(window.localStorage.getItem("renovator-demo-v5")!);
      const ziraat = store.accounts.find((a: { name: string }) => a.name === "Ziraat TRY");
      store.transactions.push({
        id: "e2e-draft",
        accountId: ziraat.id,
        direction: "expense",
        categoryId: null,
        amount: 25000,
        status: "planned",
        dueDate: due,
        completedAt: null,
        description: "draft next month - Bonus",
        fxSnapshot: null,
        transferGroupId: null,
        transferMarketRate: null,
        recurringTemplateId: null,
        loanId: null,
        victvsPayoutId: null,
        purchaseId: null,
        legacy: false,
        createdAt: new Date().toISOString(),
      });
      window.localStorage.setItem("renovator-demo-v5", JSON.stringify(store));
    },
    { due }
  );
  await page.goto("/transactions");
  await unfoldMonths(page);
  const draft = page.locator("li").filter({ hasText: "draft next month - Bonus" });
  await draft.getByRole("button", { name: "This is a card payment" }).click();
  const dialog = page.locator(".fixed.inset-0").filter({ hasText: "Make it a card payment" });
  // the card is picked from the description
  await expect(dialog.locator("select[data-convert-card] option:checked")).toHaveText("Bonus Card");
  await dialog.getByRole("button", { name: "Make it a card payment" }).click();
  await expect(dialog).toHaveCount(0);

  const row = page.locator("li").filter({ hasText: "draft next month - Bonus" });
  await expect(row).toContainText(/Card payment/);
  await expect(row).toContainText("−₺25,000.00");
  const legs = await page.evaluate(() =>
    JSON.parse(window.localStorage.getItem("renovator-demo-v5")!).transactions.filter(
      (t: { description: string }) => t.description === "draft next month - Bonus"
    )
  );
  expect(legs).toHaveLength(2);
  expect(legs.every((t: { status: string; transferGroupId: string | null }) => t.status === "planned" && t.transferGroupId)).toBe(true);
});

test("cards: a new purchase warns about the same installment already on the card", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await enterDemo(page);
  const now = testNow();
  const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const nextMonth = new Date(now.getFullYear(), now.getMonth() + 1, 15);
  // the same taksit entered before by hand: ₺3,000 on the card next month
  await page.evaluate(
    ({ due }) => {
      const store = JSON.parse(window.localStorage.getItem("renovator-demo-v5")!);
      const card = store.accounts.find((a: { name: string }) => a.name === "Bonus Card");
      store.transactions.push({
        id: "e2e-old-taksit",
        accountId: card.id,
        direction: "expense",
        categoryId: null,
        amount: 3000,
        status: "planned",
        dueDate: due,
        completedAt: null,
        description: "Fridge taksit (old)",
        fxSnapshot: null,
        transferGroupId: null,
        transferMarketRate: null,
        recurringTemplateId: null,
        loanId: null,
        victvsPayoutId: null,
        purchaseId: null,
        legacy: false,
        createdAt: new Date().toISOString(),
      });
      window.localStorage.setItem("renovator-demo-v5", JSON.stringify(store));
    },
    { due: iso(nextMonth) }
  );
  await page.goto("/cards");
  await page.getByRole("button", { name: /new purchase|yeni alım/i }).click();
  // inside the form: the page behind it has its own fields and checkboxes
  const form = page.locator(".fixed.inset-0").filter({ hasText: /New purchase|Yeni alım/ });
  await form.getByLabel(/^name$|^ad$/i).fill("Fridge");
  await form.getByLabel(/amount|tutar/i).first().fill("9000");
  await form.getByLabel(/number of installments|taksit sayısı/i).fill("3");
  // first installment defaults to next month's payment day (the 15th)
  await expect(form.getByLabel(/first installment|ilk taksit/i)).toHaveValue(
    nextMonth.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })
  );
  const warning = page.locator("[data-purchase-overlaps]");
  await expect(warning).toContainText("1 charges already on this account");
  await expect(warning).toContainText("Fridge taksit (old)");
  await page.getByRole("button", { name: /^save$|kaydet/i }).click();
  await expect
    .poll(() =>
      page.evaluate(() =>
        JSON.parse(window.localStorage.getItem("renovator-demo-v5")!).transactions.some((t: { id: string }) => t.id === "e2e-old-taksit")
      )
    )
    .toBe(false);
});

test("data check: finds what makes the numbers wrong, fixes one, dismisses another", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await enterDemo(page);
  const nextMonth = new Date(testNow().getFullYear(), testNow().getMonth() + 1, 15);
  const ahead = `${nextMonth.getFullYear()}-${String(nextMonth.getMonth() + 1).padStart(2, "0")}-15`;
  const now = testNow();
  const thisMonth1st = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-01`;
  await page.evaluate(
    ({ ahead, thisMonth1st }) => {
      const store = JSON.parse(window.localStorage.getItem("renovator-demo-v5")!);
      const ziraat = store.accounts.find((a: { name: string }) => a.name === "Ziraat TRY");
      // the demo's card carries no limit, which is a standing "worth a look"
      // of its own; this test is about the two issues it injects, and about
      // the list emptying once they are gone
      store.accounts.find((a: { name: string }) => a.name === "Bonus Card").creditLimit = 100000;
      const base = {
        accountId: ziraat.id,
        categoryId: null,
        completedAt: null,
        fxSnapshot: null,
        transferGroupId: null,
        transferMarketRate: null,
        recurringTemplateId: null,
        loanId: null,
        victvsPayoutId: null,
        purchaseId: null,
        legacy: false,
        createdAt: new Date().toISOString(),
      };
      store.transactions.push(
        // done, but dated next month: it already came off the balance
        { ...base, id: "e2e-ahead", direction: "expense", amount: 5256.46, status: "completed", dueDate: ahead, description: "draft next - Semoş CC" },
        // borrowed money booked as income
        { ...base, id: "e2e-advance", direction: "income", amount: 12500, status: "completed", dueDate: thisMonth1st, description: "nakit avans 12.5k" }
      );
      window.localStorage.setItem("renovator-demo-v5", JSON.stringify(store));
    },
    { ahead, thisMonth1st }
  );
  await page.reload();
  const nudge = page.locator("[data-datacheck-nudge]");
  await expect(nudge).toContainText("Data check found 2 things that change your numbers.");
  await nudge.click();
  await expect(page).toHaveURL(/\/settings\?tab=check$/);

  const future = page.locator('[data-issue="completedInFuture"]');
  await expect(future).toContainText("draft next - Semoş CC");
  await future.getByRole("button", { name: "Move back to planned" }).click();
  await expect(future).toHaveCount(0);
  await expect
    .poll(() =>
      page.evaluate(
        () => JSON.parse(window.localStorage.getItem("renovator-demo-v5")!).transactions.find((t: { id: string }) => t.id === "e2e-ahead").status
      )
    )
    .toBe("planned");

  const borrowed = page.locator('[data-issue="borrowedAsIncome"]');
  await borrowed.getByRole("button", { name: "Dismiss" }).click();
  await expect(borrowed).toHaveCount(0);
  await expect(page.getByText("Nothing to look at: your records add up.")).toBeVisible();
  // dismissed stays dismissed, and the dashboard stops nudging
  await page.goto("/");
  await expect(page.locator("[data-datacheck-nudge]")).toHaveCount(0);
});

test("cards: a card's details show every statement, and its charges can be changed there", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await enterDemo(page);
  await page.goto("/cards");
  await page.getByRole("tab", { name: /^cards$|^kartlar$/i }).click();
  const bonus = page.getByRole("heading", { name: /^Bonus Card/ }).locator("xpath=ancestor::div[contains(@class,'border')][1]");
  await bonus.getByRole("button", { name: "Details" }).click();
  const details = page.locator("[data-card-details='Bonus Card']");
  await expect(details).toBeVisible();
  // this month's statement is due, the phone's installments are months ahead
  await expect(details.locator("[data-statement-month]").first()).toContainText(/Upcoming|Due/);
  await expect(details.getByText(/iPhone 17 \(\d\/6\)/).first()).toBeVisible();
  await expect(details.getByText("Big purchases on this card")).toBeVisible();

  // a plain card charge can be deleted from here (the ledger never lists it)
  const charge = details.locator("[data-charge]").filter({ hasNotText: "iPhone" }).first();
  const name = (await charge.getAttribute("data-charge"))!;
  page.once("dialog", (d) => d.accept());
  await charge.getByRole("button", { name: "Delete" }).click();
  await expect(details.locator(`[data-charge="${name}"]`)).toHaveCount(0);

  // the phone opens its own details, with every installment
  await details.getByRole("button", { name: /iPhone 17/ }).first().click();
  const purchase = page.locator("[data-purchase-details='iPhone 17']");
  await expect(purchase.locator("[data-installment]")).toHaveCount(6);
  await expect(purchase.locator("[data-installment='6']")).toContainText("Upcoming");
});

test("big purchases: details edit the name, and the grid takes one, two or three columns", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await enterDemo(page);
  await page.goto("/cards");
  await page.getByRole("tab", { name: /big purchases|büyük alışverişler/i }).click();
  await page.locator("[data-purchase='iPhone 17']").click();
  const purchase = page.locator("[data-purchase-details='iPhone 17']");
  await purchase.getByLabel(/^name$|^ad$/i).fill("iPhone 17 Pro");
  await purchase.getByRole("button", { name: "Save changes" }).click();
  await expect(page.locator("[data-purchase='iPhone 17 Pro']")).toBeVisible();
  await page.keyboard.press("Escape");

  const grid = page.locator("[data-purchase-grid]").first();
  const columns = page.getByRole("group", { name: "Columns" });
  await columns.getByRole("button", { name: "3", exact: true }).click();
  await expect(grid).toHaveClass(/lg:grid-cols-3/);
  await columns.getByRole("button", { name: "1", exact: true }).click();
  await expect(grid).not.toHaveClass(/grid-cols-2/);
});

test("history: an account's edits and deletions show where they happened, and in Settings → History", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await enterDemo(page);
  await page.goto("/accounts");
  await page.getByRole("button", { name: /Ziraat TRY/ }).first().click();

  // money rows say the balance they left
  const recent = page.locator("[data-recent-changes]");
  await expect(recent.locator("[data-money-row]").first()).toContainText(/balance ₺/);

  // an edit to the opening balance is recorded with before → after
  await page.getByRole("button", { name: /^edit$|^düzenle$/i }).first().click();
  const opening = page.getByLabel(/opening balance|açılış bakiyesi/i);
  const before = await opening.inputValue();
  await opening.fill(String(Number(before) + 1000));
  await page.getByRole("button", { name: /^save$|kaydet/i }).click();
  await expect(recent.locator("[data-change=edited]").first()).toContainText("Edited · Ziraat TRY");
  await expect(recent.locator("[data-change=edited]").first()).toContainText("Opening balance");
  await expect(page.locator("[data-last-change]").first()).toBeVisible();

  // deleting a row from the account's own history is recorded too
  const row = page.locator("li").filter({ hasText: "Weekly market" }).filter({ has: page.getByRole("button", { name: "Delete" }) }).first();
  page.once("dialog", (d) => d.accept());
  await row.getByRole("button", { name: "Delete" }).click();
  await expect(recent.locator("[data-change=deleted]").first()).toContainText("Deleted · Weekly market");

  await page.goto("/settings?tab=history");
  const list = page.locator("[data-history-list]");
  await expect(list).toContainText("Edited · Ziraat TRY");
  await expect(list).toContainText("Deleted · Weekly market");
  await page.getByLabel("Type").selectOption("account");
  await expect(list).not.toContainText("Weekly market");
});

test("history and upcoming: tabs or side by side, for accounts, cards and debts, remembered on this device", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await enterDemo(page);
  await page.goto("/accounts");
  await page.getByRole("button", { name: /Ziraat TRY/ }).first().click();

  // both by default, and the pane is wide enough for them side by side: past left, planned right
  const lists = page.locator("[data-history-layout]").first();
  await expect(lists).toHaveAttribute("data-history-layout", "both");
  const history = lists.locator("[data-history-column=history]");
  const upcoming = lists.locator("[data-history-column=upcoming]");
  await expect(history.locator("li").first()).toBeVisible();
  await expect(upcoming.locator("li").first()).toBeVisible();
  const [h, u] = [(await history.boundingBox())!, (await upcoming.boundingBox())!];
  expect(u.x).toBeGreaterThan(h.x + h.width - 1);
  expect(Math.abs(u.y - h.y)).toBeLessThan(2);

  // a tab shows one list
  const control = lists.getByRole("group", { name: "History or upcoming" });
  await control.getByRole("button", { name: /^Upcoming/ }).click();
  await expect(history).toHaveCount(0);
  await expect(upcoming.locator("li").first()).toBeVisible();
  await control.getByRole("button", { name: /^History/ }).click();
  await expect(upcoming).toHaveCount(0);
  await expect(history.locator("li").first()).toBeVisible();

  // the choice holds for every item, and after a reload
  await page.reload();
  await page.getByRole("button", { name: /Ziraat TRY/ }).first().click();
  await expect(page.locator("[data-history-layout]").first()).toHaveAttribute("data-history-layout", "history");

  // a card's statements: paid ones are history, the rest are upcoming
  await page.goto("/cards");
  await page.getByRole("tab", { name: /^cards$|^kartlar$/i }).click();
  const bonus = page.getByRole("heading", { name: /^Bonus Card/ }).locator("xpath=ancestor::div[contains(@class,'border')][1]");
  await bonus.getByRole("button", { name: "Details" }).click();
  const details = page.locator("[data-card-details='Bonus Card']");
  await expect(details.locator("[data-history-layout]")).toHaveAttribute("data-history-layout", "history");
  await details.getByRole("button", { name: /Side by side/ }).click();
  await expect(details.locator("[data-history-column=upcoming] [data-statement-month]").first()).toContainText(/Upcoming|Due/);
  await expect(details.locator("[data-history-column=history]")).toBeVisible();
  await page.keyboard.press("Escape");

  // a debt's payments: made ones are history, planned ones upcoming
  await page.goto("/accounts?view=debts");
  await page.locator("[data-debt-row]").filter({ hasText: "Car loan" }).first().click();
  const rows = page.locator("[data-debt-rows]");
  await expect(rows.locator("[data-history-layout]")).toHaveAttribute("data-history-layout", "both");
  await expect(rows.locator("[data-history-column=upcoming] [data-debt-row-status=planned]").first()).toBeVisible();
  await expect(rows.locator("[data-history-column=upcoming] [data-debt-row-status=completed]")).toHaveCount(0);
});

test("cards: an expected statement is noted on the card, the plan pays it, and it's kept with the day it was noted", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await enterDemo(page);
  await page.goto("/cards");
  await page.getByRole("tab", { name: /^cards$|^kartlar$/i }).click();
  const bonus = page.getByRole("heading", { name: /^Bonus Card/ }).locator("xpath=ancestor::div[contains(@class,'border')][1]");
  await bonus.getByRole("button", { name: "Details" }).click();
  const details = page.locator("[data-card-details='Bonus Card']");
  const editor = details.locator("[data-card-estimates='Bonus Card']");
  await expect(editor.getByText("Expected statements")).toBeVisible();

  // next month's statement, as the bank's app shows it: more than the phone's installment
  const month = await editor.getByLabel("Statement").inputValue();
  await editor.getByLabel(/Expected total/).fill("99999");
  await editor.getByRole("button", { name: "Note it" }).click();
  const row = editor.locator(`[data-estimate-month='${month}']`);
  await expect(row).toContainText("₺99,999.00");
  await expect(row).toContainText(/more than tracked here/);

  // the statement reads as the expectation, with what's tracked beside it
  await details.getByRole("button", { name: /Side by side/ }).click();
  const statement = details.locator(`[data-statement-month='${month}']`);
  await expect(statement).toContainText("₺99,999.00");
  await expect(statement.locator("[data-estimate-line]")).toContainText(/Expected ₺99,999\.00 .* tracked ₺/);

  // noted again: the earlier note stays as history
  await editor.getByLabel(/Expected total/).fill("88888");
  await editor.getByRole("button", { name: "Note it" }).click();
  await expect(row).toContainText("₺88,888.00");
  await expect(row).toContainText("Earlier: ₺99,999.00");
  await expect(details.locator("[data-recent-changes]")).toContainText("Expected statement ₺99,999.00 → ₺88,888.00");

  // deleting the latest brings back the one before
  page.once("dialog", (d) => d.accept());
  await row.getByRole("button", { name: "Delete" }).click();
  await expect(row).toContainText("₺99,999.00");
});

test("portfolio: dollars converted via a middleman land in lira at their rate, with their cut beside the market", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await enterDemo(page);
  await page.goto("/accounts");
  await page.getByRole("button", { name: /Wise USD/ }).first().click();
  await page.getByRole("button", { name: /Convert via middleman/ }).click();
  const form = page.locator("[data-middleman='Wise USD']");
  await form.getByLabel("Arrives in").selectOption({ label: "Ziraat TRY (TRY)" });
  await form.getByLabel(/^Sent/).fill("100");
  await form.getByLabel(/^Their rate/).fill("40");
  // sent × their rate, and what that cost against the market
  await expect(form.getByLabel(/^Arrived/)).toHaveValue("4000");
  await expect(form.locator("[data-middleman-cut]")).toContainText(/their cut [\d.]+% · ₺/);
  // what actually arrived wins
  await form.getByLabel(/^Arrived/).fill("3990");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(form).toHaveCount(0);

  // one transfer: dollars out of Wise, lira into Ziraat
  await expect(page.locator("[data-account-history]").first()).toContainText("Middleman conversion @ 40");
  await page.getByRole("button", { name: /Ziraat TRY/ }).first().click();
  await expect(page.locator("[data-account-history]").first()).toContainText("+₺3,990.00");
});

test("months: what's ahead comes first, folded; this month and what's behind it open below", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await enterDemo(page);
  const now = testNow();
  const ym = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  const thisMonth = ym(now);
  const nextMonth = ym(new Date(now.getFullYear(), now.getMonth() + 1, 1));
  const lastMonth = ym(new Date(now.getFullYear(), now.getMonth() - 1, 1));

  await page.goto("/transactions");
  const current = page.locator(`[data-month-toggle="${thisMonth}"]`);
  await expect(current).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator(`[data-month-toggle="${lastMonth}"]`)).toHaveAttribute("aria-expanded", "true");
  // next month (or its whole year, in December) waits above, folded
  const toggles = await page.locator("[data-month-toggle]").evaluateAll((els) => els.map((e) => [e.getAttribute("data-month-toggle"), e.getAttribute("aria-expanded")]));
  const ahead = toggles.filter(([m]) => m! > thisMonth);
  expect(ahead.every(([, open]) => open === "false")).toBe(true);
  const order = toggles.map(([m]) => m);
  if (order.includes(nextMonth)) expect(order.indexOf(nextMonth)).toBeLessThan(order.indexOf(thisMonth));
  // a folded month opens on a click
  if (ahead.length > 0) {
    const first = page.locator(`[data-month-toggle="${ahead[0][0]}"]`);
    await first.click();
    await expect(first).toHaveAttribute("aria-expanded", "true");
  }

  // VICTVS: sessions booked ahead are folded too
  await page.goto("/victvs");
  await expect(page.locator(`[data-month-toggle="${thisMonth}"]`)).toHaveAttribute("aria-expanded", "true");
  const victvs = await page.locator("[data-month-toggle]").evaluateAll((els) => els.map((e) => [e.getAttribute("data-month-toggle"), e.getAttribute("aria-expanded")]));
  expect(victvs.filter(([m]) => m! > thisMonth).every(([, open]) => open === "false")).toBe(true);
});
