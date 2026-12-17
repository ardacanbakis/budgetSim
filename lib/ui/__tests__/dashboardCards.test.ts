import { describe, expect, it } from "vitest";
import { Account, NetWorthSnapshot, Transaction } from "@/lib/data/types";
import { buildCardBook } from "@/lib/domain/cards";
import { UsdPerMap } from "@/lib/domain/fx";
import { cardStandings, findDueCardPayments } from "@/lib/domain/purchases";
import { debtHref, statementRows, thisMonthSummary, topItems, trendPoints, withoutAttention } from "../dashboardCards";
import { MonthLine } from "../monthly";
import { ComingUpItem } from "../pocket/attention";

const usdPer: UsdPerMap = { USD: 1, TRY: 1 / 40, EUR: 1 / 0.9, BTC: 60000, XAU_G: 100 };
const today = "2026-10-16";

describe("thisMonthSummary", () => {
  const flow = [
    { month: "2026-05", income: 1000, expense: 600 },
    { month: "2026-06", income: 1000, expense: 800 },
    { month: "2026-07", income: 1000, expense: 700 },
    { month: "2026-08", income: 1000, expense: 900 },
    { month: "2026-09", income: 1000, expense: 1000 },
    { month: "2026-10", income: 2000, expense: 400 },
  ];

  it("takes in, out, net and the share kept from this month", () => {
    const m = thisMonthSummary(flow, today)!;
    expect(m).toMatchObject({ month: "2026-10", income: 2000, expense: 400, net: 1600 });
    expect(m.savingsRate).toBeCloseTo(0.8, 10);
  });

  it("compares with the mean of the earlier months, and paces spending against it", () => {
    const m = thisMonthSummary(flow, today)!;
    expect(m.usual).toEqual({ income: 1000, expense: 800, net: 200 });
    // 400 of a usual 800 spent, 16 of 31 days gone: on pace
    expect(m.pace!.pct).toBeCloseTo(50, 10);
    expect(m.pace!.tone).toBe("ok");
  });

  it("says nothing it can't: no income, no earlier months, no month at all", () => {
    const alone = thisMonthSummary([{ month: "2026-10", income: 0, expense: 50 }], today)!;
    expect(alone.savingsRate).toBeNull();
    expect(alone.usual).toBeNull();
    expect(alone.pace).toBeNull();
    expect(thisMonthSummary([], today)).toBeNull();
  });
});

describe("trendPoints", () => {
  const snap = (date: string, totalUsd: number): NetWorthSnapshot => ({
    id: date,
    snapshotDate: date,
    balances: {},
    usdPer,
    totalUsd,
  });

  it("keeps the last 12 months, one point a month, then now", () => {
    const snapshots = [
      snap("2025-09-01", 1),
      snap("2025-11-01", 100),
      snap("2026-09-01", 300),
      snap("2026-10-01", 400),
      snap("2026-10-02", 450),
    ];
    const trend = trendPoints({ snapshots, now: 20000, usdPer, display: "TRY", today });
    expect(trend.points.map((p) => p.month)).toEqual(["2025-11", "2026-09", "2026-10", "now"]);
    expect(trend.points[2].value).toBeCloseTo(18000, 6);
    expect(trend.change).toBeCloseTo(2000, 6);
    expect(trend.overPeriod).toBeCloseTo(16000, 6);
  });

  it("is just now without snapshots", () => {
    const trend = trendPoints({ snapshots: [], now: 5, usdPer, display: "USD", today });
    expect(trend).toEqual({ points: [{ month: "now", value: 5 }], change: null, overPeriod: null });
  });
});

describe("statementRows", () => {
  const card = (id: string, paymentDay: number | null): Account => ({
    id,
    name: id,
    currency: "TRY",
    kind: "credit_card",
    openingBalance: 0,
    archived: false,
    paymentAccountId: null,
    paymentDay,
    creditLimit: 10000,
    createdAt: "2026-01-01T00:00:00.000Z",
  });
  const charge = (accountId: string, dueDate: string, amount: number) =>
    ({
      id: `${accountId}-${dueDate}`,
      accountId,
      direction: "expense",
      categoryId: null,
      amount,
      status: "completed",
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
    }) as Transaction;

  it("lists cards with something to pay, soonest first, and sets the idle ones apart", () => {
    const accounts = [card("late", 25), card("soon", 20), card("idle", 5)];
    const book = buildCardBook(accounts, [charge("late", "2026-09-10", 1200), charge("soon", "2026-10-02", 300)]);
    const standings = cardStandings(accounts, book, today);
    const result = statementRows({ standings, book, today, duePayments: findDueCardPayments(accounts, book, today) });
    expect(result.active.map((r) => r.account.id)).toEqual(["soon", "late"]);
    expect(result.idle.map((a) => a.id)).toEqual(["idle"]);
    const late = result.active[1];
    expect(late.figure.amount).toBe(1200);
    expect(late.next).toEqual([{ month: "2026-10", total: 1200 }]);
    expect(result.active[0].next).toEqual([{ month: "2026-11", total: 300 }]);
  });
});

describe("debtHref", () => {
  it("opens the loans page", () => {
    expect(debtHref("loan-1")).toBe("/accounts?view=debts&loan=loan-1");
    expect(debtHref()).toBe("/accounts?view=debts");
  });
});

describe("topItems", () => {
  // a line without a rate is never made any more; a value of null reads as one that sorts last
  const item = (key: string, value: number | null, date = "2026-10-01"): MonthLine =>
    ({ key, date, label: key, direction: "expense", amount: value ?? 1, currency: "TRY", value, status: "done" }) as MonthLine;

  it("keeps the biggest by display value, then sums the rest", () => {
    const items = Array.from({ length: 13 }, (_, i) => item(`i${i}`, (i + 1) * 10));
    const { top, rest } = topItems(items, 10);
    expect(top.map((i) => i.key)).toEqual(["i12", "i11", "i10", "i9", "i8", "i7", "i6", "i5", "i4", "i3"]);
    expect(rest).toEqual({ count: 3, value: 60 });
  });

  it("puts a line without a rate last, and reads ties by date", () => {
    const { top, rest } = topItems([item("none", null), item("late", 5, "2026-10-20"), item("early", 5, "2026-10-02")], 10);
    expect(top.map((i) => i.key)).toEqual(["early", "late", "none"]);
    expect(rest).toEqual({ count: 0, value: 0 });
  });
});


describe("withoutAttention", () => {
  const planned = (id: string, direction: "income" | "expense") =>
    ({ kind: "planned", key: id, date: "2026-12-10", overdue: true, tx: { id, direction }, account: { id: "bank" } }) as unknown as ComingUpItem;
  const card = (id: string) => ({ kind: "card", key: `card-${id}`, date: "2026-12-15", overdue: true, account: { id } }) as unknown as ComingUpItem;
  const victvs = { kind: "victvs", key: "victvs", amountUsd: 100, count: 2 } as ComingUpItem;

  it("leaves out the bills and the cards Needs attention lists, and keeps the rest", () => {
    const items = [planned("rent", "expense"), planned("salary", "income"), card("bonus"), card("other"), victvs];
    const kept = withoutAttention(items, { billIds: ["rent"], cardIds: ["bonus"] });
    expect(kept.map((i) => i.key)).toEqual(["salary", "card-other", "victvs"]);
    expect(withoutAttention(items, { billIds: [], cardIds: [] })).toEqual(items);
  });
});
