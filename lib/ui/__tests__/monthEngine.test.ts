import { describe, expect, it } from "vitest";
import { buildDemoSeed } from "@/lib/data/demoSeed";
import { Account, Transaction } from "@/lib/data/types";
import { buildCardBook } from "@/lib/domain/cards";
import { UsdPerMap } from "@/lib/domain/fx";
import { todayISO } from "@/lib/domain/recurrence";
import { buildTimeline, expectedVictvsEvents, ledgerEvents, statementEvents } from "@/lib/domain/timeline";
import { VictvsForecast } from "@/lib/domain/victvsForecast";
import { borrowedLines, ledgerMonths, monthCardLines, monthFlows, monthLines, monthlyReport, monthRange, stepMonth } from "../monthly";

/**
 * The one month engine (lib/ui/monthly.ts): the dashboards' chart, the Month
 * card, its pace and statements, and Reports → Monthly all read a month the
 * same way, so a month never shows two figures.
 */

const usdPer: UsdPerMap = { USD: 1, TRY: 1 / 40, EUR: 1 / 0.9, BTC: 60000, XAU_G: 100 };

const base: Account = {
  id: "bank", name: "EnPara TRY", currency: "TRY", kind: "fiat", openingBalance: 0, archived: false,
  paymentAccountId: null, paymentDay: null, creditLimit: null, createdAt: "2026-01-01T00:00:00.000Z",
};

describe("a month's lines", () => {
  const usd: Account = { ...base, id: "usd", name: "EnPara USD", currency: "USD" };
  const akbank: Account = { ...base, id: "akbank", name: "CC Akbank", kind: "credit_card", paymentAccountId: "bank", paymentDay: 16 };
  const enpara: Account = { ...base, id: "enpara", name: "CC EnPara", kind: "credit_card", paymentAccountId: "bank", paymentDay: 16 };
  const accounts = [base, usd, akbank, enpara];
  const accountsById = new Map(accounts.map((a) => [a.id, a] as const));
  const today = "2026-10-20";
  let n = 0;
  const row = (accountId: string, dueDate: string, amount: number, o: Partial<Transaction> = {}): Transaction => ({
    id: `r${++n}`, accountId, direction: "expense", categoryId: null, amount, status: "planned", dueDate, completedAt: null,
    description: `row ${n}`, fxSnapshot: null, transferGroupId: null, transferMarketRate: null, recurringTemplateId: null,
    loanId: null, victvsPayoutId: null, purchaseId: null, legacy: false, createdAt: "2026-01-01T00:00:00.000Z", ...o,
  });
  const transactions = [
    row("usd", "2026-10-05", 2090, { direction: "income", status: "completed", description: "WBL 2026" }),
    row("bank", "2026-10-04", 40476.14, { status: "completed", description: "Renault-Suzi Orfin" }),
    row("bank", "2026-10-26", 9046.8, { description: "Tansu Akbank 100k Kredi" }),
    // a card payment recorded: the payment counts, the charge it covers doesn't
    row("bank", "2026-10-16", 30000, { status: "completed", transferGroupId: "g", description: "CC Akbank statement" }),
    row("akbank", "2026-10-16", 30000, { direction: "income", status: "completed", transferGroupId: "g" }),
    row("akbank", "2026-09-20", 30000, { status: "completed", description: "Migros" }),
    // CC EnPara's October statement: nothing recorded, so it's expected
    row("enpara", "2026-09-28", 4000, { status: "completed", description: "Market" }),
    // a transfer between your own accounts is neither
    row("bank", "2026-10-10", 1000, { status: "completed", transferGroupId: "t" }),
    row("usd", "2026-10-10", 25, { direction: "income", status: "completed", transferGroupId: "t" }),
    // another month
    row("bank", "2026-11-04", 40476.14, { description: "Renault-Suzi Orfin" }),
  ];
  const monthOf = (month: string, txs = transactions) =>
    ledgerMonths({ transactions: txs, accounts, book: buildCardBook(accounts, txs), usdPer, display: "TRY", today, from: month, to: month })[0];
  const linesOf = (month: string) => monthLines(monthOf(month), { accountsById, victvsLabel: "VICTVS" });
  const oct = linesOf("2026-10");

  it("lists the month's incomes and expenses, done and still to come, and an expected card statement", () => {
    expect(oct.income.map((i) => [i.label, i.status, i.value])).toEqual([["WBL 2026", "done", 83600]]);
    expect(oct.expense.map((i) => [i.date, i.label, i.status])).toEqual([
      ["2026-10-04", "Renault-Suzi Orfin", "done"],
      ["2026-10-16", "CC Akbank statement", "done"],
      ["2026-10-16", "CC EnPara", "expected"],
      ["2026-10-26", "Tansu Akbank 100k Kredi", "planned"],
    ]);
  });

  it("splits the totals into done and still to come, which are the month's own figures", () => {
    expect(oct.totals).toEqual({ incomeDone: 83600, incomeAhead: 0, expenseDone: 70476.14, expenseAhead: 13046.8 });
    const month = monthOf("2026-10");
    expect(month.income).toBeCloseTo(oct.totals.incomeDone + oct.totals.incomeAhead, 6);
    expect(month.expense).toBeCloseTo(oct.totals.expenseDone + oct.totals.expenseAhead, 6);
  });

  it("reads another month the same way: no charge is an expense, and a past month expects no statement", () => {
    const nov = linesOf("2026-11");
    expect(nov.income).toEqual([]);
    expect(nov.expense.map((i) => [i.date, i.label, i.status])).toEqual([["2026-11-04", "Renault-Suzi Orfin", "planned"]]);
    // charges are what a payment covers, never an expense of their own; and
    // what's unpaid from an earlier month folds into this one
    expect(linesOf("2026-09").expense).toEqual([]);
  });

  // the shape behind "show the 50,000 from Adnan Amca as income this month":
  // borrowing isn't earning, so it counts only when asked for
  describe("with borrowed money counted as income", () => {
    const borrowed = row("bank", "2026-10-02", 50000, {
      direction: "income",
      status: "completed",
      description: "Adnan Amca",
      loanId: "adnan",
      loanPrincipal: true,
    });
    const txs = [...transactions, borrowed];
    const book = buildCardBook(accounts, txs);
    const linesWith = (asked: boolean, list = txs) =>
      monthLines(monthOf("2026-10", list), {
        accountsById,
        victvsLabel: "VICTVS",
        borrowed: asked ? borrowedLines({ transactions: list, accounts, book: buildCardBook(accounts, list), month: "2026-10", usdPer, display: "TRY" }) : [],
      });

    it("leaves it out by default, as the month itself does", () => {
      expect(linesWith(false).income.map((i) => i.label)).toEqual(["WBL 2026"]);
      expect(borrowedLines({ transactions: txs, accounts, book, month: "2026-11", usdPer, display: "TRY" })).toEqual([]);
    });

    it("counts it as income when asked, marked borrowed so the figure can be read right", () => {
      const on = linesWith(true);
      expect(on.income.map((i) => [i.label, i.status, i.borrowed, i.value])).toEqual([
        ["Adnan Amca", "done", true, 50000],
        ["WBL 2026", "done", undefined, 83600],
      ]);
      // and it lifts the month's income by exactly that, nothing else
      expect(on.totals.incomeDone - linesWith(false).totals.incomeDone).toBeCloseTo(50000, 10);
      expect(on.expense).toEqual(linesWith(false).expense);
    });

    it("never counts money repaid on a debt as income: that's spending", () => {
      const repay = row("bank", "2026-10-15", 50000, { status: "completed", description: "Adnan Amca", loanId: "adnan" });
      const lines = linesWith(true, [...txs, repay]);
      expect(lines.income.map((i) => i.label)).toEqual(["Adnan Amca", "WBL 2026"]);
      expect(lines.expense.some((i) => i.label === "Adnan Amca")).toBe(true);
    });
  });

  describe("with the VICTVS forecast", () => {
    const forecast = {
      cash: [
        { month: "2026-10", expected: 300, low: 200, high: 400, earned: 300 },
        { month: "2026-11", expected: 1500, low: 1000, high: 2000, earned: 0 },
        { month: "2026-12", expected: 0, low: 0, high: 0, earned: 0 },
      ],
    } as unknown as VictvsForecast;
    const book = buildCardBook(accounts, transactions);
    const expected = expectedVictvsEvents({ forecast, payoutDates: ["2026-08-12", "2026-09-12"], accountId: "usd", accounts, today, usdPer });
    const events = [...ledgerEvents(transactions, book, accountsById, today), ...statementEvents(book, accounts, today, "2026-12", usdPer), ...expected];
    const at = (month: string, countExpected = true) =>
      monthLines(monthlyReport(events, { book, accountsById, usdPer, display: "TRY", today, from: month, to: month, countExpected })[0], {
        accountsById,
        victvsLabel: "VICTVS",
      });

    it("adds the month's expected payout as income still to come, on the day payouts land", () => {
      const nov = at("2026-11");
      expect(nov.income.map((i) => [i.key, i.date, i.label, i.amount, i.currency, i.value, i.status])).toEqual([
        ["victvs:2026-11", "2026-11-12", "VICTVS", 1500, "USD", 60000, "forecast"],
      ]);
      expect(nov.totals.incomeAhead).toBe(60000);
    });

    it("never dates it before today, and counts it among what's still to come", () => {
      const october = at("2026-10");
      expect(october.income.map((i) => [i.label, i.date, i.status])).toEqual([
        ["WBL 2026", "2026-10-05", "done"],
        ["VICTVS", "2026-10-20", "forecast"],
      ]);
      expect(october.totals).toEqual({ ...oct.totals, incomeAhead: 12000 });
    });

    it("leaves out a month expecting nothing, and everything while it isn't counted", () => {
      expect(at("2026-12").income).toEqual([]);
      expect(at("2026-11", false).income).toEqual([]);
    });
  });
});

describe("a month's card statements", () => {
  const akbank: Account = { ...base, id: "akbank", name: "CC Akbank", kind: "credit_card", paymentAccountId: "bank", paymentDay: 16 };
  const enpara: Account = { ...base, id: "enpara", name: "CC EnPara", kind: "credit_card", paymentAccountId: "bank", paymentDay: 10 };
  const accounts = [base, akbank, enpara];
  const accountsById = new Map(accounts.map((a) => [a.id, a] as const));
  let n = 0;
  const row = (accountId: string, dueDate: string, amount: number, o: Partial<Transaction> = {}): Transaction => ({
    id: `s${++n}`, accountId, direction: "expense", categoryId: null, amount, status: "completed", dueDate, completedAt: null,
    description: "", fxSnapshot: null, transferGroupId: null, transferMarketRate: null, recurringTemplateId: null,
    loanId: null, victvsPayoutId: null, purchaseId: null, legacy: false, createdAt: "2026-01-01T00:00:00.000Z", ...o,
  });
  const pay = (card: string, date: string, amount: number, status: Transaction["status"] = "completed") => [
    row("bank", date, amount, { status, transferGroupId: `${card}-${date}` }),
    row(card, date, amount, { direction: "income", status, transferGroupId: `${card}-${date}` }),
  ];
  const transactions = [
    // September: both paid
    row("akbank", "2026-08-20", 12000),
    ...pay("akbank", "2026-09-16", 12000),
    row("enpara", "2026-08-25", 3000),
    ...pay("enpara", "2026-09-10", 3000),
    // October: Akbank's paid, EnPara's due with nothing recorded
    row("akbank", "2026-09-20", 8000),
    ...pay("akbank", "2026-10-16", 8000),
    row("enpara", "2026-09-28", 4000),
    // November: Akbank's payment set down, not made; EnPara's from what's been charged since
    row("akbank", "2026-10-18", 2500),
    ...pay("akbank", "2026-11-16", 2500, "planned"),
    row("enpara", "2026-10-05", 1500),
  ];
  const book = buildCardBook(accounts, transactions);
  const at = (month: string) =>
    monthCardLines(
      ledgerMonths({ transactions, accounts, book, usdPer, display: "USD", today: "2026-10-20", from: month, to: month })[0],
      accountsById,
      "USD"
    );

  it("adds up a past month's payments, biggest first, in each card's own currency", () => {
    const sep = at("2026-09");
    expect(sep.rows.map((r) => [r.account.id, r.date, r.amount, r.currency, r.status])).toEqual([
      ["akbank", "2026-09-16", 12000, "TRY", "paid"],
      ["enpara", "2026-09-10", 3000, "TRY", "paid"],
    ]);
    expect(sep.totals).toEqual({ all: 375, paid: 375, toPay: 0 });
  });

  it("mixes what's paid with what's expected this month", () => {
    const oct = at("2026-10");
    expect(oct.rows.map((r) => [r.account.id, r.amount, r.status])).toEqual([
      ["akbank", 8000, "paid"],
      ["enpara", 4000, "expected"],
    ]);
    expect(oct.totals).toEqual({ all: 300, paid: 200, toPay: 100 });
  });

  it("looks ahead: a payment set down is planned, a card with none expects its charges", () => {
    const nov = at("2026-11");
    expect(nov.rows.map((r) => [r.account.id, r.amount, r.status])).toEqual([
      ["akbank", 2500, "planned"],
      ["enpara", 1500, "expected"],
    ]);
    expect(nov.totals.toPay).toBe(100);
    expect(at("2027-03").rows).toEqual([]);
  });
});

describe("one month, one figure, on the demo's data", () => {
  const seed = buildDemoSeed();
  const today = todayISO();
  const book = buildCardBook(seed.accounts, seed.transactions);
  const accountsById = new Map(seed.accounts.map((a) => [a.id, a] as const));
  const range = monthRange(today, 12, 3);
  const common = { book, accountsById, usdPer, display: "USD" as const, today, from: range.from, to: range.to, legacy: true };

  // what Reports → Monthly reads: every event the Timeline has
  const timelineMonths = monthlyReport(
    buildTimeline(
      { accounts: seed.accounts, transactions: seed.transactions, templates: seed.templates, loans: seed.loans, purchases: seed.purchases, book, usdPer },
      { to: `${range.to}-28`, today }
    ),
    common
  );
  // what a screen with no Timeline to hand reads
  const quick = ledgerMonths({ transactions: seed.transactions, accounts: seed.accounts, book, usdPer, display: "USD", today, from: range.from, to: range.to, legacy: true });

  it("gives every month the same figures whichever way it's built", () => {
    expect(quick.map((m) => [m.month, m.income, m.expense, m.done, m.toCome])).toEqual(
      timelineMonths.map((m) => [m.month, m.income, m.expense, m.done, m.toCome])
    );
    // and the demo has months with something in them, done and still to come
    expect(quick.some((m) => m.done.expense > 0)).toBe(true);
    expect(quick.some((m) => m.toCome.expense > 0)).toBe(true);
  });

  it("charts what's done, or with what's planned, from those same months", () => {
    const thisMonth = today.slice(0, 7);
    const done = monthFlows(quick);
    const planned = monthFlows(quick, true);
    const month = quick.find((m) => m.month === thisMonth)!;
    expect(done.find((f) => f.month === thisMonth)).toEqual({ month: thisMonth, income: Math.round(month.done.income * 100) / 100, expense: Math.round(month.done.expense * 100) / 100 });
    expect(planned.find((f) => f.month === thisMonth)!.expense).toBeGreaterThanOrEqual(done.find((f) => f.month === thisMonth)!.expense);
    // a month later on has nothing done yet
    expect(done.find((f) => f.month === stepMonth(thisMonth, 2))).toMatchObject({ income: 0, expense: 0 });
  });

  it("lists a month in lines that add up to it, and statements that are its card payments", () => {
    for (const month of quick) {
      const lines = monthLines(month, { accountsById, victvsLabel: "VICTVS" });
      const sum = (list: typeof lines.income) => list.reduce((s, l) => s + l.value, 0);
      expect(sum(lines.income)).toBeCloseTo(month.income, 2);
      expect(sum(lines.expense)).toBeCloseTo(month.expense, 2);
      expect(monthCardLines(month, accountsById, "USD").totals.all).toBeCloseTo(month.cards, 2);
    }
  });
});
