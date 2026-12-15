import { describe, expect, it } from "vitest";
import { Account, CardEstimate, Transaction } from "@/lib/data/types";
import { buildCardBook } from "@/lib/domain/cards";
import { balanceSeries, buildTimeline, TimelineEvent } from "@/lib/domain/timeline";
import { DEBT, monthlyReport, monthlyTotals, monthRange, stepMonth, UNCATEGORISED } from "../monthly";

const today = "2026-12-13";

const account = (id: string, kind: Account["kind"] = "fiat", extra: Partial<Account> = {}): Account => ({
  id,
  name: id,
  currency: "TRY",
  kind,
  openingBalance: 0,
  archived: false,
  paymentAccountId: null,
  paymentDay: null,
  creditLimit: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  ...extra,
});

let seq = 0;
function tx(accountId: string, dueDate: string, amount: number, overrides: Partial<Transaction> = {}): Transaction {
  seq += 1;
  return {
    id: `t${String(seq).padStart(3, "0")}`,
    accountId,
    direction: "expense",
    categoryId: null,
    amount,
    status: dueDate <= today ? "completed" : "planned",
    dueDate,
    completedAt: null,
    description: `row ${seq}`,
    fxSnapshot: null,
    transferGroupId: null,
    transferMarketRate: null,
    recurringTemplateId: null,
    loanId: null,
    victvsPayoutId: null,
    purchaseId: null,
    legacy: false,
    adjustment: false,
    createdAt: `2026-01-01T00:00:${String(seq % 60).padStart(2, "0")}.000Z`,
    ...overrides,
  };
}

/** a card payment: money leaving `from` for `card` */
const pay = (from: string, card: string, date: string, amount: number, status: Transaction["status"] = "completed") => {
  const group = `pay-${card}-${date}`;
  return [
    tx(from, date, amount, { transferGroupId: group, status }),
    tx(card, date, amount, { transferGroupId: group, direction: "income", status }),
  ];
};

const bank = account("bank", "fiat", { openingBalance: 100_000 });
const savings = account("savings", "fiat");
const card = account("card", "credit_card", { paymentDay: 15, paymentAccountId: "bank" });
const accounts = [bank, savings, card];
const accountsById = new Map(accounts.map((a) => [a.id, a]));
// USD per unit: 40 TRY to the dollar
const usdPer = { USD: 1, TRY: 0.025, EUR: 1.1, BTC: 100_000, XAU_G: 100 };

function report(ledger: Transaction[], extra: { estimates?: CardEstimate[]; expected?: TimelineEvent[]; countExpected?: boolean; legacy?: boolean } = {}) {
  const book = buildCardBook(accounts, ledger, extra.estimates ?? []);
  const events = buildTimeline({ accounts, transactions: ledger, book, usdPer, expected: extra.expected }, { to: "2027-12-31", today });
  const series = balanceSeries({ accounts, transactions: ledger, events, today, to: "2027-12-31" });
  return monthlyReport(events, {
    book,
    accountsById,
    usdPer,
    display: "TRY",
    today,
    from: "2026-10",
    to: "2027-02",
    countExpected: extra.countExpected,
    legacy: extra.legacy,
    series,
  });
}

const month = (months: ReturnType<typeof report>, m: string) => months.find((x) => x.month === m)!;

describe("monthlyReport", () => {
  it("lists every month in the range, empty ones too, and says which are behind and ahead", () => {
    const months = report([]);
    expect(months.map((m) => m.month)).toEqual(["2026-10", "2026-11", "2026-12", "2027-01", "2027-02"]);
    expect(months.map((m) => m.when)).toEqual(["past", "past", "current", "future", "future"]);
    expect(months.every((m) => m.income === 0 && m.expense === 0)).toBe(true);
  });

  it("sums income and spending by category, largest first, and leaves transfers and a debt's own money out", () => {
    const ledger = [
      tx("bank", "2026-11-01", 50_000, { direction: "income", categoryId: "salary" }),
      tx("bank", "2026-11-20", 5_000, { direction: "income", categoryId: "freelance" }),
      tx("bank", "2026-11-03", 2_000, { categoryId: "groceries" }),
      tx("bank", "2026-11-10", 3_000, { categoryId: "groceries" }),
      tx("bank", "2026-11-12", 9_000, { categoryId: "rent" }),
      tx("bank", "2026-11-14", 700),
      // repaying a loan with no category: its own group
      tx("bank", "2026-11-15", 1_500, { loanId: "loan1" }),
      // borrowed money: neither in nor out
      tx("bank", "2026-11-16", 20_000, { direction: "income", loanId: "loan1", loanPrincipal: true }),
      // between your own accounts
      tx("bank", "2026-11-18", 10_000, { transferGroupId: "move" }),
      tx("savings", "2026-11-18", 10_000, { transferGroupId: "move", direction: "income" }),
    ];
    const nov = month(report(ledger), "2026-11");
    expect(nov.income).toBe(55_000);
    expect(nov.spending).toBe(16_200);
    expect(nov.cards).toBe(0);
    expect(nov.expense).toBe(16_200);
    expect(nov.net).toBe(38_800);
    expect(nov.incomeGroups.map((g) => [g.key, g.total])).toEqual([
      ["salary", 50_000],
      ["freelance", 5_000],
    ]);
    expect(nov.spendingGroups.map((g) => [g.key, g.total])).toEqual([
      ["rent", 9_000],
      ["groceries", 5_000],
      [DEBT, 1_500],
      [UNCATEGORISED, 700],
    ]);
    // a group's rows by date
    expect(nov.spendingGroups[1].items.map((i) => i.date)).toEqual(["2026-11-03", "2026-11-10"]);
  });

  it("counts a card when it's paid, with the charges the payment covers by category", () => {
    const ledger = [
      tx("card", "2026-10-05", 1_000, { categoryId: "groceries" }),
      tx("card", "2026-10-20", 400, { categoryId: "fun" }),
      tx("card", "2026-10-25", 600, { categoryId: "groceries" }),
      ...pay("bank", "card", "2026-11-15", 2_000),
    ];
    const months = report(ledger);
    // the charges themselves aren't spending in October
    expect(month(months, "2026-10").expense).toBe(0);
    const nov = month(months, "2026-11");
    expect(nov.cards).toBe(2_000);
    expect(nov.spending).toBe(0);
    expect(nov.expense).toBe(2_000);
    expect(nov.cardGroups).toHaveLength(1);
    const c = nov.cardGroups[0];
    expect(c.cardId).toBe("card");
    expect(c.items.map((i) => i.status)).toEqual(["done"]);
    expect(c.breakdown.map((b) => [b.key, b.total, b.charges.length])).toEqual([
      ["groceries", 1_600, 2],
      ["fun", 400, 1],
    ]);
    expect(c.tracked).toBe(2_000);
    expect(c.untracked).toBe(0);
  });

  it("a partial payment: the charges come to more than it", () => {
    const ledger = [tx("card", "2026-10-05", 3_000, { categoryId: "groceries" }), ...pay("bank", "card", "2026-11-15", 1_000)];
    const c = month(report(ledger), "2026-11").cardGroups[0];
    expect(c.total).toBe(1_000);
    expect(c.tracked).toBe(3_000);
    expect(c.untracked).toBe(-2_000);
  });

  it("a month with no payment recorded has the statement, the expected amount beyond the charges as untracked", () => {
    const ledger = [
      // an installment due by December's payment day, and one for January
      tx("card", "2026-12-10", 1_000, { purchaseId: "p1", categoryId: "phone", status: "planned" }),
      tx("card", "2027-01-10", 1_000, { purchaseId: "p1", categoryId: "phone", status: "planned" }),
    ];
    const estimates: CardEstimate[] = [
      { id: "e1", accountId: "card", month: "2026-12", amount: 5_000, notedOn: "2026-12-01", createdAt: "2026-12-01T00:00:00.000Z" },
    ];
    const months = report(ledger, { estimates });
    const dec = month(months, "2026-12");
    expect(dec.cards).toBe(5_000);
    const c = dec.cardGroups[0];
    expect(c.items.map((i) => [i.event.kind, i.status])).toEqual([["statement", "planned"]]);
    expect(c.breakdown.map((b) => [b.key, b.total])).toEqual([["phone", 1_000]]);
    expect(c.untracked).toBe(4_000);
    // January: just the installment
    expect(month(months, "2027-01").cards).toBe(1_000);
    // still to come, as it isn't paid
    expect(dec.toCome.expense).toBe(5_000);
    expect(dec.done.expense).toBe(0);
  });

  it("splits the month in progress into done and still to come", () => {
    const ledger = [
      tx("bank", "2026-12-01", 40_000, { direction: "income", categoryId: "salary" }),
      tx("bank", "2026-12-05", 1_000, { categoryId: "groceries" }),
      tx("bank", "2026-12-20", 2_500, { categoryId: "rent" }),
      tx("bank", "2026-12-28", 3_000, { direction: "income", categoryId: "freelance" }),
    ];
    const dec = month(report(ledger), "2026-12");
    expect(dec.done).toEqual({ income: 40_000, expense: 1_000 });
    expect(dec.toCome).toEqual({ income: 3_000, expense: 2_500 });
    expect(dec.spendingGroups.find((g) => g.key === "rent")!.items[0].status).toBe("planned");
  });

  it("an overdue row is still to come, in the month it was due", () => {
    const ledger = [tx("bank", "2026-11-20", 800, { categoryId: "bills", status: "planned" })];
    const nov = month(report(ledger), "2026-11");
    expect(nov.spending).toBe(800);
    expect(nov.toCome.expense).toBe(800);
    expect(nov.spendingGroups[0].items[0].status).toBe("overdue");
  });

  it("imported history counts only when asked", () => {
    const ledger = [tx("bank", "2026-10-01", 30_000, { direction: "income", categoryId: "salary", legacy: true })];
    expect(month(report(ledger), "2026-10").income).toBe(0);
    const oct = month(report(ledger, { legacy: true }), "2026-10");
    expect(oct.income).toBe(30_000);
    expect(oct.incomeGroups[0].items[0].legacy).toBe(true);
  });

  it("expected payouts are listed apart unless they're counted", () => {
    const expected: TimelineEvent = {
      key: "victvs:2027-01",
      kind: "expected",
      status: "expected",
      date: "2027-01-15",
      effectiveDate: "2027-01-15",
      legs: [{ accountId: "bank", delta: 400 }],
      accountId: "bank",
      amount: 400,
      currency: "USD",
      direction: "income",
      expected: { low: 300, high: 500, earned: 100 },
    };
    const off = month(report([], { expected: [expected] }), "2027-01");
    expect(off.income).toBe(0);
    expect(off.expectedTotal).toBeCloseTo(16_000, 6);
    expect(off.expected).toHaveLength(1);
    const on = month(report([], { expected: [expected], countExpected: true }), "2027-01");
    expect(on.income).toBeCloseTo(16_000, 6);
    expect(on.expectedTotal).toBe(0);
    expect(on.incomeGroups[0].items[0].status).toBe("expected");
  });

  it("converts at the rate captured on a completed row, else today's, and marks the latter", () => {
    const ledger = [
      tx("bank", "2026-11-01", 100, { direction: "income", categoryId: "salary", fxSnapshot: { usdPer: { ...usdPer, TRY: 0.04 } } as Transaction["fxSnapshot"] }),
    ];
    const usd = account("usd", "fiat", { currency: "USD" });
    const all = [...accounts, usd];
    const ledger2 = [...ledger.map((t) => ({ ...t, accountId: "usd" })), tx("usd", "2027-01-01", 100, { direction: "income", categoryId: "salary" })];
    const book = buildCardBook(all, ledger2);
    const events = buildTimeline({ accounts: all, transactions: ledger2, book, usdPer }, { to: "2027-12-31", today });
    const months = monthlyReport(events, {
      book,
      accountsById: new Map(all.map((a) => [a.id, a])),
      usdPer,
      display: "TRY",
      today,
      from: "2026-11",
      to: "2027-01",
    });
    const nov = month(months, "2026-11");
    expect(nov.income).toBeCloseTo(2_500, 6);
    expect(nov.incomeGroups[0].items[0]).toMatchObject({ native: 100, currency: "USD", approx: false });
    const jan = month(months, "2027-01");
    expect(jan.income).toBeCloseTo(4_000, 6);
    expect(jan.incomeGroups[0].items[0].approx).toBe(true);
    expect(jan.approx).toBe(true);
  });

  it("reads the bank accounts at each month's end off the balance series", () => {
    const ledger = [
      tx("bank", "2026-11-01", 10_000, { direction: "income", categoryId: "salary" }),
      tx("bank", "2027-01-05", 4_000, { categoryId: "rent" }),
    ];
    const months = report(ledger);
    expect(month(months, "2026-10").cashEnd).toBe(100_000);
    expect(month(months, "2026-11").cashEnd).toBe(110_000);
    expect(month(months, "2026-12").cashEnd).toBe(110_000);
    expect(month(months, "2027-01").cashEnd).toBe(106_000);
  });
});

describe("monthlyTotals", () => {
  it("sums a run of months and averages it", () => {
    const ledger = [
      tx("bank", "2026-10-01", 10_000, { direction: "income" }),
      tx("bank", "2026-11-01", 20_000, { direction: "income" }),
      tx("bank", "2026-11-02", 6_000),
    ];
    const past = report(ledger).filter((m) => m.when === "past");
    const { sum, average } = monthlyTotals(past);
    expect(sum).toMatchObject({ income: 30_000, expense: 6_000, net: 24_000, count: 2 });
    expect(average).toMatchObject({ income: 15_000, expense: 3_000, net: 12_000, count: 2 });
    expect(monthlyTotals([]).average.income).toBe(0);
  });
});

describe("months", () => {
  it("steps across years and spans the past and the months ahead", () => {
    expect(stepMonth("2026-12", 1)).toBe("2027-01");
    expect(stepMonth("2026-01", -1)).toBe("2025-12");
    expect(monthRange("2026-12-13", 12, 6)).toEqual({ from: "2025-12", to: "2027-06" });
  });
});
