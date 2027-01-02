import { describe, expect, it } from "vitest";
import { buildDemoSeed } from "@/lib/data/demoSeed";
import { Account, Loan, Purchase, RecurringTemplate, Transaction } from "@/lib/data/types";
import { buildCardBook } from "../cards";
import { withDebtDefaults } from "../debt";
import { debtFinishes, debtPayments, monthCells, monthTotals } from "../debtCalendar";
import { addMonthsClamped, todayISO } from "../recurrence";

const today = "2026-10-19";

const account = (id: string, extra: Partial<Account> = {}): Account => ({
  id,
  name: id,
  currency: "TRY",
  kind: "fiat",
  openingBalance: 0,
  archived: false,
  paymentAccountId: null,
  paymentDay: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  ...extra,
});
const bank = account("bank");
const card = account("card", { kind: "credit_card", paymentAccountId: "bank", paymentDay: 15 });

let seq = 0;
const tx = (accountId: string, dueDate: string, amount: number, extra: Partial<Transaction> = {}): Transaction => ({
  id: `t${++seq}`,
  accountId,
  direction: "expense",
  categoryId: null,
  amount,
  status: "planned",
  dueDate,
  completedAt: null,
  description: "",
  fxSnapshot: null,
  transferGroupId: null,
  transferMarketRate: null,
  recurringTemplateId: null,
  loanId: null,
  victvsPayoutId: null,
  purchaseId: null,
  legacy: false,
  createdAt: "2026-01-01T00:00:00.000Z",
  ...extra,
});

/** 1,000 a month for `term` months, the first a month after `startDate`, no interest. */
const loan = (term: number, startDate: string, extra: Partial<Loan> = {}): Loan =>
  withDebtDefaults({
    id: "loan",
    name: "Car",
    kind: "consumer",
    currency: "TRY",
    principal: term * 1000,
    monthlyRatePct: 0,
    termMonths: term,
    startDate,
    installment: 1000,
    scheduleKind: "annuity",
    kkdfPct: 0,
    bsmvPct: 0,
    customInstalments: null,
    recurringTemplateId: null,
    direction: "owe",
    counterparty: null,
    depositAccountId: null,
    payAccountId: "bank",
    payoffDate: null,
    createdAt: startDate,
    ...extra,
  } as Loan);

const repayments = (start: string, months: number, paid: number, extra: Partial<Transaction> = {}) =>
  Array.from({ length: months }, (_, i) =>
    tx("bank", addMonthsClamped(start, i + 1), 1000, { loanId: "loan", status: i < paid ? "completed" : "planned", ...extra })
  );

function input(parts: { accounts?: Account[]; transactions?: Transaction[]; loans?: Loan[]; purchases?: Purchase[]; templates?: RecurringTemplate[] }) {
  const accounts = parts.accounts ?? [bank, card];
  const transactions = parts.transactions ?? [];
  return {
    accounts,
    transactions,
    loans: parts.loans ?? [],
    purchases: parts.purchases ?? [],
    templates: parts.templates ?? [],
    book: buildCardBook(accounts, transactions),
    today,
  };
}

describe("debtPayments", () => {
  it("has each instalment once: its row while there is one, its schedule after that", () => {
    // 24 months from Aug 2026, rows created for the first 12 only
    const payments = debtPayments(input({ loans: [loan(24, "2026-08-05")], transactions: repayments("2026-08-05", 12, 2) }));
    expect(payments).toHaveLength(24);
    expect(new Set(payments.map((p) => p.date)).size).toBe(24);
    expect(payments.slice(0, 3).map((p) => p.status)).toEqual(["paid", "paid", "planned"]);
    expect(payments.filter((p) => p.scheduled)).toHaveLength(12);
    expect(payments.at(-1)).toMatchObject({ date: "2028-08-05", amount: 1000 });
  });

  it("marks an instalment nobody recorded as late", () => {
    const payments = debtPayments(input({ loans: [loan(4, "2026-08-05")], transactions: repayments("2026-08-05", 4, 1) }));
    expect(payments.map((p) => p.status)).toEqual(["paid", "overdue", "planned", "planned"]);
  });

  it("shows a taksit inside the statement that pays it, to the last one", () => {
    const transactions = Array.from({ length: 18 }, (_, i) => tx("card", addMonthsClamped("2026-11-01", i), 500, { purchaseId: "p1" }));
    const payments = debtPayments(input({ transactions }));
    expect(payments.every((p) => p.kind === "card")).toBe(true);
    expect(payments.reduce((sum, p) => sum + p.amount, 0)).toBeCloseTo(18 * 500);
    expect(new Set(payments.map((p) => p.date.slice(0, 7))).size).toBe(18);
  });

  it("counts a debt repaid through a card once, as the card's", () => {
    const purchase: Purchase = {
      id: "p1", name: "Advance", accountId: "card", amount: 1000, purchaseDate: "2026-10-01", installmentCount: 2, firstDue: "2026-11-01",
      details: "", reflected: true, categoryId: null, createdAt: "2026-10-01",
    };
    const transactions = [0, 1].map((i) => tx("card", addMonthsClamped("2026-11-01", i), 500, { purchaseId: "p1" }));
    const payments = debtPayments(input({ loans: [loan(2, "2026-10-01", { purchaseId: "p1" })], purchases: [purchase], transactions }));
    expect(payments.map((p) => p.kind)).toEqual(["card", "card"]);
  });
});

describe("debtFinishes", () => {
  it("is reached on the day the last payment was made, not because its date has passed", () => {
    const over = (paid: number) => debtFinishes(input({ loans: [loan(3, "2026-06-05")], transactions: repayments("2026-06-05", 3, paid) }))[0];
    expect(over(3)).toMatchObject({ key: "end:loan:loan", date: "2026-09-05", reachedOn: "2026-09-05", paid: 3, total: 3, pct: 100, amount: 3000 });
    expect(over(2)).toMatchObject({ reachedOn: null, paid: 2 });
  });

  it("is reached today at the latest when the last payments are ticked off early", () => {
    const [m] = debtFinishes(input({ loans: [loan(4, "2026-08-05")], transactions: repayments("2026-08-05", 4, 4) }));
    expect(m.reachedOn).toBe(today);
  });

  it("knows a debt repaid when it could be, which has no last payment until it's made", () => {
    const open = loan(1, "2026-08-05", { kind: "personal", scheduleKind: "lumpSum", principal: 1000 });
    expect(debtFinishes(input({ loans: [open] }))).toEqual([]);
    const paid = debtFinishes(input({ loans: [open], transactions: repayments("2026-08-05", 1, 1) }));
    expect(paid).toEqual([expect.objectContaining({ reachedOn: "2026-09-05", amount: 1000 })]);
  });

  it("finishes a taksit only when its card's payments have covered it", () => {
    const purchase: Purchase = {
      id: "p1", name: "Phone", accountId: "card", amount: 1000, purchaseDate: "2026-08-01", installmentCount: 2, firstDue: "2026-08-01",
      details: "", reflected: true, categoryId: null, createdAt: "2026-08-01",
    };
    const charges = ["2026-08-01", "2026-09-01"].map((d) => tx("card", d, 500, { purchaseId: "p1", status: "completed" }));
    const pay = (date: string) => [
      tx("bank", date, 500, { transferGroupId: date, status: "completed" }),
      tx("card", date, 500, { transferGroupId: date, status: "completed", direction: "income" }),
    ];
    const finish = (transactions: Transaction[]) => debtFinishes(input({ purchases: [purchase], transactions }))[0];
    expect(finish(charges)).toMatchObject({ what: "purchase", reachedOn: null });
    const done = finish([...charges, ...pay("2026-08-15"), ...pay("2026-09-15")]);
    expect(done.reachedOn).toBe("2026-09-15");
    // a purchase only noted down has nothing to say it was paid
    expect(finish([]).reachedOn).toBeNull();
  });
});

describe("the month", () => {
  it("is whole weeks from a Monday", () => {
    for (const month of ["2026-02", "2026-10", "2027-01", "2027-02", "2028-02"]) {
      const cells = monthCells(month);
      expect(cells.length % 7).toBe(0);
      expect(new Date(`${cells[0]}T00:00:00Z`).getUTCDay()).toBe(1);
      expect(cells).toContain(`${month}-01`);
      expect(cells.filter((d) => d.startsWith(month)).length).toBeGreaterThanOrEqual(28);
      expect(cells.slice(6).every((d) => d >= `${month}-01`)).toBe(true);
    }
    expect(monthCells("2027-02")).toHaveLength(28);
  });

  it("adds up what's paid, what's to pay and what comes back", () => {
    const owed = debtPayments(input({ loans: [loan(4, "2026-08-05")], transactions: repayments("2026-08-05", 4, 1) }));
    const lent = debtPayments(
      input({ loans: [loan(4, "2026-08-05", { direction: "lent" })], transactions: repayments("2026-08-05", 4, 0, { direction: "income" }) })
    );
    expect(monthTotals([...owed, ...lent], "2026-09", "TRY", null)).toEqual({ paid: 1000, due: 0, back: 1000 });
    expect(monthTotals(owed, "2026-10", "USD", { USD: 1, TRY: 0.025, EUR: 1, BTC: 1, XAU_G: 1 })).toEqual({ paid: 0, due: 25, back: 0 });
    expect(monthTotals(owed, "2026-10", "USD", null).due).toBe(0);
  });
});

it("reads the demo without a payment twice or a finish without a name", () => {
  const seed = buildDemoSeed();
  const all = { ...seed, book: buildCardBook(seed.accounts, seed.transactions), today: todayISO() };
  const payments = debtPayments(all);
  expect(new Set(payments.map((p) => p.key)).size).toBe(payments.length);
  expect(debtFinishes(all).every((m) => m.name && m.date)).toBe(true);
});
