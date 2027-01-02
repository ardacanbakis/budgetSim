import { expect, Page, test } from "@playwright/test";
import { testNow } from "./support/clock";
import { pinRates } from "./support/rates";

// the same rates in every run, offline or in CI (see support/rates.ts)
test.beforeEach(async ({ page }) => {
  await pinRates(page);
});

/**
 * Debts, in the Portfolio's Debts view: borrowed or lent, from a person or a
 * bank, with the money's own row, payments made, a date planned, the payoff
 * suggestion, and Move to Debts from Data check and from a recurring item.
 */

const DEMO_KEY = "renovator-demo-v5";

interface Store {
  accounts: Array<{ id: string; name: string }>;
  templates: Array<{ id: string; name: string; loanId: string | null }>;
  loans: Array<{ id: string; name: string; direction?: string; payoffDate?: string | null; recurringTemplateId: string | null }>;
  transactions: Array<{ id: string; accountId: string; loanId: string | null; direction: string; amount: number; status: string; dueDate: string; loanPrincipal?: boolean; description: string }>;
}

const store = (page: Page) => page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? "{}") as Store, DEMO_KEY);

async function enterDemo(page: Page, width = 1400, height = 1000) {
  await page.setViewportSize({ width, height });
  await page.goto("/welcome");
  await page.getByRole("button", { name: /demo/i }).click();
  await expect(page.getByText(/Net worth|Toplam varlık/).first()).toBeVisible({ timeout: 15_000 });
}

function iso(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** A date as the form's field shows it, for typing into it. */
const typed = (isoDate: string) => new Date(`${isoDate}T12:00:00`).toLocaleDateString("en-GB");

async function newDebt(page: Page) {
  await page.goto("/accounts?view=debts");
  await page.getByRole("button", { name: "+ New debt" }).click();
  const form = page.locator("[data-debt-form]");
  await expect(form).toBeVisible();
  return form;
}

test("borrowed from a person: the money lands, a payment counts, and a date plans the rest", async ({ page }) => {
  await enterDemo(page);
  const form = await newDebt(page);
  await form.getByLabel("Person", { exact: true }).fill("Ahmet");
  await form.getByLabel("Amount", { exact: true }).fill("12500");
  await page.getByRole("button", { name: "Save" }).click();

  const pane = page.locator("[data-loan-pane]");
  await expect(pane).toContainText("Ahmet");
  await expect(pane.getByText("You owe")).toBeVisible();
  await expect(pane.locator("[data-debt-remaining]")).toHaveText("−₺12,500.00");
  await expect(pane.locator("[data-debt-rows]")).toContainText("Borrowed");
  // the row on Ziraat TRY: the money itself, not income
  const s = await store(page);
  const loan = s.loans.find((l) => l.name === "Ahmet")!;
  const money = s.transactions.filter((t) => t.loanId === loan.id);
  expect(money).toEqual([expect.objectContaining({ direction: "income", amount: 12500, status: "completed", loanPrincipal: true })]);

  // 5,000 paid back: 7,500 left
  await pane.getByRole("button", { name: "Record a payment" }).click();
  const record = page.locator("[data-debt-record]");
  await record.getByLabel(/^Amount/).fill("5000");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(pane.locator("[data-debt-remaining]")).toHaveText("−₺7,500.00");
  await expect(pane).toContainText("₺5,000.00 of ₺12,500.00 repaid");

  // a date: the 7,500 is planned on it
  const later = testNow();
  later.setMonth(later.getMonth() + 2, 15);
  await pane.getByRole("button", { name: "Edit" }).click();
  await form.getByRole("radio", { name: "One payment on a date" }).check();
  await form.getByLabel("Repay on").fill(typed(iso(later)));
  await form.getByLabel("Repay on").press("Tab");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(pane).toContainText(/Repay on/);
  await expect
    .poll(async () => (await store(page)).transactions.filter((t) => t.loanId === loan.id && t.status === "planned").map((t) => [t.amount, t.dueDate]))
    .toEqual([[7500, iso(later)]]);
  // the edit is in its history
  await expect(pane.locator("[data-entity-changes]")).toContainText("Repay on");
});

test("borrowed earlier and already spent: no money row, only the repayment planned ahead", async ({ page }) => {
  await enterDemo(page);
  const form = await newDebt(page);
  await form.getByLabel("Person", { exact: true }).fill("Selin");
  await form.getByLabel("Amount", { exact: true }).fill("4000");
  const earlier = testNow();
  earlier.setMonth(earlier.getMonth() - 3, 10);
  await form.getByLabel("Borrowed on").fill(typed(iso(earlier)));
  await form.getByLabel("Borrowed on").press("Tab");
  // a past date: the money is already in the balances (or spent), so nothing lands
  await expect(form.getByLabel("Money landed in")).toHaveValue("");
  await expect(form).toContainText("only the repayments move your balance");
  const later = testNow();
  later.setMonth(later.getMonth() + 2, 15);
  await form.getByRole("radio", { name: "One payment on a date" }).check();
  await form.getByLabel("Repay on").fill(typed(iso(later)));
  await form.getByLabel("Repay on").press("Tab");
  await page.getByRole("button", { name: "Save" }).click();

  const pane = page.locator("[data-loan-pane]");
  await expect(pane).toContainText("Selin");
  await expect(pane.locator("[data-debt-remaining]")).toHaveText("−₺4,000.00");
  await expect
    .poll(async () => {
      const s = await store(page);
      const loan = s.loans.find((l) => l.name === "Selin");
      return s.transactions.filter((t) => t.loanId === loan?.id).map((t) => [t.direction, t.amount, t.status, t.dueDate]);
    })
    .toEqual([["expense", 4000, "planned", iso(later)]]);
});

test("from the paperwork: the total gives the payments to the kuruş, the rate is worked out, and the money landed stays picked", async ({ page }) => {
  await enterDemo(page);
  const form = await newDebt(page);
  await form.getByRole("button", { name: "Bank", exact: true }).click();
  await form.getByLabel("Bank", { exact: true }).fill("Garanti");
  await form.getByLabel("Amount", { exact: true }).fill("25000");
  const borrowed = testNow();
  borrowed.setMonth(borrowed.getMonth() - 1, 16);
  await form.getByLabel("Borrowed on").fill(typed(iso(borrowed)));
  await form.getByLabel("Borrowed on").press("Tab");
  // picked by hand after the date: it stays picked
  const landed = form.getByLabel("Money landed in");
  // not the first account, which a date in the future would put back
  const picked = await landed.locator("option").nth(2).getAttribute("value");
  await landed.selectOption(picked!);
  await form.getByRole("radio", { name: "Monthly installments: I know the payments" }).check();
  await form.getByLabel("Number of payments").fill("3");

  // nothing typed yet: what was borrowed, split three ways
  await expect(form.getByLabel("Monthly payment", { exact: true })).toHaveValue("8333.33");
  await expect(form.getByLabel("Total to repay")).toHaveValue("25000");

  // a total below what was borrowed can't be saved
  await form.getByLabel("Total to repay").fill("24000");
  await expect(form.locator("[data-debt-known-error]")).toContainText("less than the ₺25,000.00 borrowed");
  await expect(page.getByRole("button", { name: "Save" })).toBeDisabled();

  // the paperwork's total: the monthly payment follows, the last takes the kuruş left over
  await form.getByLabel("Total to repay").fill("27831.67");
  await expect(form.getByLabel("Monthly payment", { exact: true })).toHaveValue("9277.22");
  await expect(form.locator("[data-debt-known-payments]")).toContainText("₺9,277.23");
  await expect(form.locator("[data-debt-known-rate]")).toContainText("5.563% a month");
  await expect(form.locator("[data-debt-known-rate]")).toContainText("₺2,831.67 of interest");

  // a payment typed by hand moves the total
  await form.getByRole("button", { name: "Edit each payment" }).click();
  await form.getByLabel("Payment 1", { exact: true }).fill("9277.23");
  await expect(form.getByLabel("Total to repay")).toHaveValue("27831.68");
  await form.getByLabel("Payment 1", { exact: true }).fill("9277.22");
  await expect(form.getByLabel("Total to repay")).toHaveValue("27831.67");
  await expect(landed).toHaveValue(picked!);
  await page.getByRole("button", { name: "Save" }).click();

  const pane = page.locator("[data-loan-pane]");
  await expect(pane).toContainText("Garanti");
  const first = new Date(borrowed);
  first.setMonth(first.getMonth() + 1, 16);
  const due = (n: number) => {
    const d = new Date(first);
    d.setMonth(d.getMonth() + n, 16);
    return iso(d);
  };
  await expect
    .poll(async () => {
      const s = await store(page);
      const loan = s.loans.find((l) => l.name === "Garanti");
      return s.transactions
        .filter((t) => t.loanId === loan?.id)
        .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
        .map((t) => [t.direction, t.amount, t.dueDate, t.direction === "income" ? t.accountId === picked : null]);
    })
    .toEqual([
      ["income", 25000, iso(borrowed), true],
      ["expense", 9277.22, due(0), null],
      ["expense", 9277.22, due(1), null],
      ["expense", 9277.23, due(2), null],
    ]);
});

test("lent to a person: owed to you, in its own list, and the summary says so", async ({ page }) => {
  await enterDemo(page);
  const form = await newDebt(page);
  await form.getByRole("button", { name: "I lent" }).click();
  await form.getByLabel("Person", { exact: true }).fill("Mehmet");
  await form.getByLabel("Amount", { exact: true }).fill("3000");
  await page.getByRole("button", { name: "Save" }).click();

  const pane = page.locator("[data-loan-pane]");
  await expect(pane.getByText("Owed to you", { exact: true })).toBeVisible();
  await expect(pane.locator("[data-debt-remaining]")).toHaveText("+₺3,000.00");
  await expect(pane.getByRole("button", { name: "Record money back" })).toBeVisible();
  // no "when can you repay it": it isn't yours to repay
  await expect(pane.locator("[data-payoff]")).toHaveCount(0);
  await expect(page.locator("[data-owed-to-you-list]")).toContainText("Mehmet");
  await expect(page.locator("[data-owed-to-you]")).toContainText("Owed to you");
  const s = await store(page);
  const loan = s.loans.find((l) => l.name === "Mehmet")!;
  expect(loan.direction).toBe("lent");
  expect(s.transactions.filter((t) => t.loanId === loan.id)).toEqual([
    expect.objectContaining({ direction: "expense", amount: 3000, loanPrincipal: true }),
  ]);
});

test("the payoff suggestion plans the payment on its date, and the way back undoes it", async ({ page }) => {
  await enterDemo(page);
  const form = await newDebt(page);
  await form.getByLabel("Person", { exact: true }).fill("Ayşe");
  await form.getByLabel("Amount", { exact: true }).fill("500");
  await page.getByRole("button", { name: "Save" }).click();
  const pane = page.locator("[data-loan-pane]");
  const payoff = pane.locator("[data-payoff]");
  await expect(payoff.getByText("When can you repay it?")).toBeVisible();
  const option = payoff.locator("[data-payoff-option]").first();
  await expect(option).toBeVisible();
  await option.getByRole("button", { name: /^Plan it for / }).click();
  await expect(payoff).toContainText(/Planned for/);
  const s = await store(page);
  const loan = s.loans.find((l) => l.name === "Ayşe")!;
  expect(loan.payoffDate).toBeTruthy();
  expect(s.transactions.filter((t) => t.loanId === loan.id && t.status === "planned")).toEqual([
    expect.objectContaining({ amount: 500, dueDate: loan.payoffDate }),
  ]);
  await payoff.getByRole("button", { name: "Back to when I can" }).click();
  await expect(payoff).not.toContainText(/Planned for/);
  await expect.poll(async () => (await store(page)).transactions.filter((t) => t.loanId === loan.id && t.status === "planned").length).toBe(0);
});

test("Move to Debts from Data check: the borrowed income becomes the debt's money, not another row", async ({ page }) => {
  await enterDemo(page);
  const now = testNow();
  const first = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-01`;
  await page.evaluate(
    ({ key, first }) => {
      const s = JSON.parse(localStorage.getItem(key)!);
      const ziraat = s.accounts.find((a: { name: string }) => a.name === "Ziraat TRY");
      s.transactions.push({
        id: "e2e-advance",
        accountId: ziraat.id,
        direction: "income",
        categoryId: null,
        amount: 12500,
        status: "completed",
        dueDate: first,
        completedAt: null,
        description: "nakit avans 12.5k",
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
      localStorage.setItem(key, JSON.stringify(s));
    },
    { key: DEMO_KEY, first }
  );
  await page.goto("/settings?tab=check");
  const issue = page.locator('[data-issue="borrowedAsIncome"]');
  await expect(issue).toContainText("nakit avans 12.5k");
  await issue.getByRole("button", { name: "Move to Debts" }).click();
  const form = page.locator("[data-debt-form]");
  await expect(form).toContainText("Already on the ledger: nakit avans 12.5k");
  await form.getByLabel("Person", { exact: true }).fill("Card cash advance");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(issue).toHaveCount(0);
  const s = await store(page);
  const advance = s.transactions.find((t) => t.id === "e2e-advance")!;
  expect(advance.loanId).toBeTruthy();
  expect(advance.loanPrincipal).toBe(true);
  // one row: the one that was there
  expect(s.transactions.filter((t) => t.loanId === advance.loanId)).toHaveLength(1);
});

test("Move to Debts from a recurring item: its payments are the debt's, and what's left follows them", async ({ page }) => {
  await enterDemo(page);
  const start = testNow();
  start.setMonth(start.getMonth() - 2, 20);
  const end = new Date(start);
  end.setMonth(end.getMonth() + 11);
  await page.evaluate(
    ({ key, start, end }) => {
      const s = JSON.parse(localStorage.getItem(key)!);
      const ziraat = s.accounts.find((a: { name: string }) => a.name === "Ziraat TRY");
      s.templates.push({
        id: "e2e-qnb",
        name: "Semoş QNB 30k",
        accountId: ziraat.id,
        direction: "expense",
        categoryId: null,
        amount: 2500,
        frequency: "monthly",
        startDate: start,
        endDate: end,
        autoComplete: false,
        loanId: null,
        createdAt: new Date().toISOString(),
      });
      localStorage.setItem(key, JSON.stringify(s));
    },
    { key: DEMO_KEY, start: iso(start), end: iso(end) }
  );
  await page.goto("/transactions?tab=bills");
  const card = page.getByText("Semoş QNB 30k", { exact: true }).first().locator("xpath=ancestor::div[contains(@class,'border')][1]");
  await card.getByRole("button", { name: "Edit" }).click();
  await page.getByRole("button", { name: "Move to Debts" }).click();
  const form = page.locator("[data-debt-form]");
  await expect(form).toContainText("From the recurring item Semoş QNB 30k: 12 payments of ₺2,500.00");
  await form.getByRole("button", { name: "Bank" }).click();
  await form.getByLabel("Bank", { exact: true }).fill("QNB");
  await page.getByRole("button", { name: "Save" }).click();

  const s = await store(page);
  const loan = s.loans.find((l) => l.name === "Semoş QNB 30k")!;
  expect(loan.recurringTemplateId).toBe("e2e-qnb");
  expect(s.templates.find((t) => t.id === "e2e-qnb")!.loanId).toBe(loan.id);
  await page.goto(`/accounts?view=debts&loan=${loan.id}`);
  const pane = page.locator("[data-loan-pane]");
  // 12 × 2,500 = 30,000, none paid yet
  await expect(pane.locator("[data-debt-remaining]")).toHaveText("−₺30,000.00");
  await expect(page.locator("[data-debt-row='Semoş QNB 30k']")).toBeVisible();
});

test("Pocket: a debt's page records a payment and edits, and Debts has New debt", async ({ page }) => {
  await enterDemo(page, 390, 844);
  await page.evaluate(() => localStorage.setItem("renovator-phone-layout", "pocket"));
  await page.reload();
  await expect(page.locator("[data-pocket-shell]")).toBeVisible({ timeout: 15_000 });
  await page.goto("/accounts?view=debts");
  await page.getByRole("button", { name: "New debt" }).click();
  const form = page.locator("[data-debt-form]");
  await form.getByLabel("Person", { exact: true }).fill("Can");
  await form.getByLabel("Amount", { exact: true }).fill("2000");
  await page.locator("[data-pocket-sheet]").getByRole("button", { name: "Save" }).click();
  const detail = page.locator("[data-loan-detail]");
  await expect(detail).toBeVisible();
  await expect(detail.locator("[data-loan-remaining]")).toContainText("2,000.00");
  await detail.getByRole("button", { name: "Record a payment" }).click();
  await page.locator("[data-debt-record]").getByLabel(/^Amount/).fill("500");
  await page.locator("[data-pocket-sheet]").getByRole("button", { name: "Save" }).click();
  await expect(detail.locator("[data-loan-remaining]")).toContainText("1,500.00");
  await page.screenshot({ path: "e2e/screenshots/pocket-debt.png" });
});

test("a cash advance on a card: the debt follows the card's installments and plans nothing of its own", async ({ page }) => {
  await enterDemo(page);
  const form = await newDebt(page);
  await form.getByLabel("Person", { exact: true }).fill("Card cash advance");
  await form.getByLabel("Amount", { exact: true }).fill("84000");
  await form.getByLabel("Repaid through").selectOption({ label: "iPhone 17 · Bonus Card" });
  // nothing of its own to schedule
  await expect(form.getByRole("radiogroup", { name: "Repayment" })).toHaveCount(0);
  await page.getByRole("button", { name: "Save" }).click();

  const pane = page.locator("[data-loan-pane]");
  await expect(pane.locator("[data-debt-shape]")).toHaveText("Repaid through iPhone 17 on Bonus Card");
  await expect(pane.getByRole("button", { name: "Record a payment" })).toHaveCount(0);
  await expect(pane).toContainText(/of 6 installments paid/);
  // its payments are the phone's installments
  await expect(pane.locator("[data-debt-rows]")).toContainText("iPhone 17");
  const s = await store(page);
  const loan = s.loans.find((l) => l.name === "Card cash advance")!;
  expect(s.transactions.filter((t) => t.loanId === loan.id && t.direction === "expense")).toEqual([]);

  // back to its own payments from the edit form
  await pane.getByRole("button", { name: "Edit" }).click();
  await page.locator("[data-debt-form]").getByLabel("Repaid through").selectOption({ label: "Its own payments" });
  await page.getByRole("button", { name: "Save" }).click();
  await expect(pane.getByRole("button", { name: "Record a payment" })).toBeVisible();
});

test("the payment plan rewritten in Edit: fewer payments, a grace period, other amounts", async ({ page }) => {
  await enterDemo(page);
  const form = await newDebt(page);
  await form.getByRole("button", { name: "Bank", exact: true }).click();
  await form.getByLabel("Bank", { exact: true }).fill("Tansu Garanti");
  await form.getByLabel("Amount", { exact: true }).fill("25000");
  const borrowed = testNow();
  borrowed.setMonth(borrowed.getMonth() - 1, 16);
  await form.getByLabel("Borrowed on").fill(typed(iso(borrowed)));
  await form.getByLabel("Borrowed on").press("Tab");
  await form.getByRole("radio", { name: "Monthly installments: I know the payments" }).check();
  await form.getByLabel("Number of payments").fill("3");
  await form.getByLabel("Total to repay").fill("27831.67");
  await page.getByRole("button", { name: "Save" }).click();

  const pane = page.locator("[data-loan-pane]");
  await expect(pane).toContainText("Tansu Garanti");
  await pane.getByRole("button", { name: "Edit" }).click();
  await form.getByRole("button", { name: "Change the payments" }).click();
  const editor = form.locator("[data-payplan-editor]");
  await expect(editor.locator("[data-payplan-row]")).toHaveCount(3);

  // two payments, the first two months after borrowing
  const at = (months: number) => {
    const d = new Date(borrowed);
    d.setMonth(d.getMonth() + months, 16);
    return iso(d);
  };
  await editor.getByRole("button", { name: "Remove payment 3" }).click();
  await editor.getByLabel("Payment 2 · Date").fill(typed(at(3)));
  await editor.getByLabel("Payment 2 · Date").press("Tab");
  await editor.getByLabel("Payment 1 · Date").fill(typed(at(2)));
  await editor.getByLabel("Payment 1 · Date").press("Tab");
  await editor.getByLabel("Payment 1 · Amount").fill("13915.84");
  await editor.getByLabel("Payment 2 · Amount").fill("13915.84");
  await expect(editor.locator("[data-payplan-summary]")).toContainText("2 payments · ₺27,831.68 in all · ₺2,831.68 interest");
  await page.getByRole("button", { name: "Save" }).click();

  await expect(pane).toContainText(`Last payment: ${at(3)}`);
  await expect(pane).toContainText("Months 3 → 2");
  await expect
    .poll(async () => {
      const s = await store(page);
      const loan = s.loans.find((l) => l.name === "Tansu Garanti")!;
      return s.transactions
        .filter((t) => t.loanId === loan.id && t.status === "planned")
        .map((t) => [t.dueDate, t.amount])
        .sort();
    })
    .toEqual([
      [at(2), 13915.84],
      [at(3), 13915.84],
    ]);
});

test("a debt repaid in full leaves the list and shows under Show paid off", async ({ page }) => {
  await enterDemo(page);
  const form = await newDebt(page);
  await form.getByLabel("Person", { exact: true }).fill("Mert");
  await form.getByLabel("Amount", { exact: true }).fill("1000");
  await page.getByRole("button", { name: "Save" }).click();
  const pane = page.locator("[data-loan-pane]");
  await pane.getByRole("button", { name: "Record a payment" }).click();
  await page.locator("[data-debt-record]").getByLabel(/^Amount/).fill("1000");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(pane.getByText("Paid off", { exact: true })).toBeVisible();

  await page.goto("/accounts?view=debts");
  await expect(page.locator('[data-debt-row="Mert"]')).toHaveCount(0);
  await page.getByRole("button", { name: /Show paid off \(\d+\)/ }).click();
  const row = page.locator('[data-paid-off-row="Mert"]');
  await expect(row).toContainText("₺1,000.00 repaid");
  await row.click();
  await expect(page.locator("[data-loan-pane]")).toContainText("Mert");
});
