import { describe, expect, it } from "vitest";
import { Account, NetWorthSnapshot, Transaction } from "@/lib/data/types";
import { assetTimelines, buildRateSeries, priceOn, totalByMonth, usdPerOn, windowMonths } from "../assetTimeline";
import { emptyUsdPer, UsdPerMap } from "../fx";

const today = "2026-12-03";

const account = (id: string, o: Partial<Account> = {}): Account => ({
  id,
  name: id,
  currency: "TRY",
  kind: "fiat",
  openingBalance: 0,
  archived: false,
  paymentAccountId: null,
  paymentDay: null,
  creditLimit: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  ...o,
});

let n = 0;
const tx = (accountId: string, dueDate: string, amount: number, o: Partial<Transaction> = {}): Transaction => ({
  id: `t${++n}`,
  accountId,
  direction: "income",
  categoryId: null,
  amount,
  status: "completed",
  dueDate,
  completedAt: null,
  description: `row ${n}`,
  fxSnapshot: null,
  transferGroupId: null,
  transferMarketRate: null,
  recurringTemplateId: null,
  loanId: null,
  victvsPayoutId: null,
  purchaseId: null,
  legacy: false,
  createdAt: "2026-01-01T00:00:00.000Z",
  ...o,
});

const table = (o: Partial<UsdPerMap>): UsdPerMap => ({ ...emptyUsdPer(), USD: 1, ...o });

const snapshot = (date: string, usdPer: Partial<UsdPerMap>): NetWorthSnapshot => ({
  id: `s-${date}`,
  snapshotDate: date,
  balances: {},
  usdPer: table(usdPer),
  totalUsd: 0,
});

describe("buildRateSeries", () => {
  it("merges snapshots, transaction snapshots, the market series and today, oldest first", () => {
    const series = buildRateSeries({
      snapshots: [snapshot("2026-10-01", { TRY: 1 / 42, XAU_G: 80 })],
      transactions: [tx("a", "2026-09-15", 1, { completedAt: "2026-09-15T10:00:00.000Z", fxSnapshot: { usdPer: table({ XAU_G: 75 }), at: "2026-09-15T10:00:00.000Z" } })],
      history: { series: { TRY: [["2026-11-28", 1 / 43]] } },
      now: { usdPer: table({ TRY: 1 / 44, XAU_G: 86 }), date: today },
    });
    expect(series.get("XAU_G")).toEqual([
      { date: "2026-09-15", usdPer: 75 },
      { date: "2026-10-01", usdPer: 80 },
      { date: today, usdPer: 86 },
    ]);
    expect(series.get("TRY")?.map((p) => p.date)).toEqual(["2026-10-01", "2026-11-28", today]);
  });

  it("lets a better source win the same day, whatever the order", () => {
    const market = { series: { TRY: [["2026-10-01", 1 / 43] as [string, number]] } };
    const snap = [snapshot("2026-10-01", { TRY: 1 / 42 })];
    for (const series of [
      buildRateSeries({ snapshots: snap, history: market }),
      buildRateSeries({ history: market, snapshots: snap }),
    ]) {
      expect(series.get("TRY")).toEqual([{ date: "2026-10-01", usdPer: 1 / 43 }]);
    }
  });

  it("drops rates that aren't usable numbers", () => {
    const series = buildRateSeries({ snapshots: [snapshot("2026-10-01", { TRY: 0, EUR: null, BTC: Number.NaN })] });
    expect(series.get("TRY")).toBeUndefined();
    expect(series.get("EUR")).toBeUndefined();
    expect(series.get("BTC")).toBeUndefined();
  });
});

describe("usdPerOn / priceOn", () => {
  const series = buildRateSeries({
    snapshots: [snapshot("2026-06-30", { TRY: 1 / 40, XAU_G: 70 }), snapshot("2026-09-30", { TRY: 1 / 42, XAU_G: 80 })],
  });

  it("takes the latest rate at or before the date", () => {
    expect(usdPerOn(series, "XAU_G", "2026-08-15")).toEqual({ usdPer: 70, date: "2026-06-30", estimated: false });
    expect(usdPerOn(series, "XAU_G", "2026-09-30")).toEqual({ usdPer: 80, date: "2026-09-30", estimated: false });
  });

  it("stands the earliest rate in before the history starts, and says so", () => {
    expect(usdPerOn(series, "XAU_G", "2026-01-01")).toEqual({ usdPer: 70, date: "2026-06-30", estimated: true });
  });

  it("knows the dollar without any history, and nothing it has no history for", () => {
    expect(usdPerOn(series, "USD", "2020-01-01")).toEqual({ usdPer: 1, date: "2020-01-01", estimated: false });
    expect(usdPerOn(series, "EUR", today)).toBeNull();
  });

  it("prices a pair through the dollar, and carries the estimate flag", () => {
    expect(priceOn(series, "XAU_G", "TRY", "2026-09-30")?.usdPer).toBeCloseTo(80 * 42, 6);
    expect(priceOn(series, "XAU_G", "XAU_G", "2026-09-30")).toEqual({ usdPer: 1, date: "2026-09-30", estimated: false });
    expect(priceOn(series, "XAU_G", "TRY", "2026-01-01")?.estimated).toBe(true);
    expect(priceOn(series, "XAU_G", "EUR", today)).toBeNull();
  });
});

describe("windowMonths", () => {
  it("ends with the month the day falls in", () => {
    expect(windowMonths("2026-12-03", 3)).toEqual(["2026-10", "2026-11", "2026-12"]);
  });
});

describe("assetTimelines", () => {
  const gold = account("gold", { currency: "XAU_G", kind: "gold", openingBalance: 30 });
  // 60 → 80 → 100 TRY a gram over the three months
  const series = buildRateSeries({
    snapshots: [
      snapshot("2026-10-31", { TRY: 1 / 40, XAU_G: 1.5 }),
      snapshot("2026-11-30", { TRY: 1 / 40, XAU_G: 2 }),
    ],
    now: { usdPer: table({ TRY: 1 / 40, XAU_G: 2.5 }), date: today },
  });

  const run = (transactions: Transaction[] = [], o: Parameters<typeof assetTimelines>[0] | null = null) =>
    assetTimelines({
      accounts: [gold],
      transactions,
      series,
      display: "TRY",
      months: 3,
      today,
      ...(o ?? {}),
    });

  it("holds the amount from the ledger and values it at each month's price", () => {
    const [timeline] = run([tx("gold", "2026-11-10", 10), tx("gold", "2026-12-01", 5, { direction: "expense" })]);
    expect(timeline.currency).toBe("XAU_G");
    expect(timeline.accountIds).toEqual(["gold"]);
    expect(timeline.months.map((m) => [m.month, m.date, m.qty, m.value])).toEqual([
      ["2026-10", "2026-10-31", 30, 30 * 60],
      ["2026-11", "2026-11-30", 40, 40 * 80],
      ["2026-12", today, 35, 35 * 100],
    ]);
  });

  it("splits a month's change into money in or out and the price move, and they add up", () => {
    const [timeline] = run([tx("gold", "2026-11-10", 10)]);
    const november = timeline.months[1];
    expect(november.flow).toBeCloseTo(10 * 80, 6); // 10 g in, at November's price
    expect(november.revaluation).toBeCloseTo(30 * 20, 6); // the 30 g already held, up 20 TRY a gram
    expect(november.change).toBeCloseTo(november.flow! + november.revaluation!, 6);
    for (const month of timeline.months.slice(1)) {
      expect(month.change).toBeCloseTo(month.flow! + month.revaluation!, 6);
    }
    expect(timeline.months[0].change).toBeNull();
  });

  it("sums the window into a summary, with the price move against TRY and USD", () => {
    const [timeline] = run([tx("gold", "2026-11-10", 10)]);
    const { summary } = timeline;
    expect(summary.startQty).toBe(30);
    expect(summary.endQty).toBe(40);
    expect(summary.startValue).toBeCloseTo(1800, 6);
    expect(summary.endValue).toBeCloseTo(4000, 6);
    expect(summary.flow + summary.revaluation).toBeCloseTo(summary.endValue! - summary.startValue!, 6);
    expect(summary.valuePct).toBeCloseTo(((4000 - 1800) / 1800) * 100, 6);
    // 60 → 100 TRY a gram, and 1.5 → 2.5 USD a gram: both two-thirds up
    expect(summary.price.TRY).toMatchObject({ start: 60, end: 100 });
    expect(summary.price.TRY?.pct).toBeCloseTo(66.667, 3);
    expect(summary.price.USD?.pct).toBeCloseTo(66.667, 3);
  });

  it("counts a transaction before the window into the opening position", () => {
    const [timeline] = run([tx("gold", "2026-08-01", 7)]);
    expect(timeline.months[0].qty).toBe(37);
  });

  it("leaves out planned rows, legacy history and credit cards", () => {
    const [timeline] = run([
      tx("gold", "2026-11-10", 10, { status: "planned" }),
      tx("gold", "2026-11-11", 10, { legacy: true }),
    ]);
    expect(timeline.months[1].qty).toBe(30);
    const timelines = assetTimelines({
      accounts: [gold, account("card", { kind: "credit_card" }), account("old", { currency: "EUR", archived: true })],
      transactions: [],
      series,
      display: "TRY",
      months: 3,
      today,
    });
    expect(timelines.map((t) => t.currency)).toEqual(["XAU_G"]);
  });

  it("adds a gold account's coins at today's ratios, held throughout", () => {
    const timelines = assetTimelines({
      accounts: [account("mix", { currency: "XAU_G", kind: "gold", openingBalance: 0, holdings: [{ type: "ceyrek", qty: 2 }] })],
      transactions: [],
      series,
      display: "TRY",
      months: 3,
      today,
    });
    const grams = timelines[0].months[0].qty;
    expect(grams).toBeCloseTo(2 * 1.6067, 4);
    expect(timelines[0].months.every((m) => Math.abs(m.qty - grams) < 1e-9)).toBe(true);
  });

  it("marks months the rates don't reach, and still draws them", () => {
    const [timeline] = assetTimelines({ accounts: [gold], transactions: [], series, display: "TRY", months: 6, today });
    expect(timeline.months.slice(0, 3).every((m) => m.estimated)).toBe(true);
    expect(timeline.estimated).toBe(true);
    // the earliest known price stands in, so the line starts where the data does
    expect(timeline.months[0].value).toBeCloseTo(30 * 60, 6);
  });

  it("values nothing it has no rate for, and keeps the amount", () => {
    const [timeline] = assetTimelines({
      accounts: [account("euro", { currency: "EUR", openingBalance: 500 })],
      transactions: [],
      series,
      display: "TRY",
      months: 3,
      today,
    });
    expect(timeline.months.every((m) => m.qty === 500 && m.value === null && m.price === null)).toBe(true);
    expect(timeline.summary.valuePct).toBeNull();
    expect(timeline.summary.price).toEqual({});
  });

  it("puts the biggest holding first and totals the months", () => {
    const timelines = assetTimelines({
      accounts: [account("try", { currency: "TRY", openingBalance: 1000 }), gold],
      transactions: [],
      series,
      display: "TRY",
      months: 3,
      today,
    });
    // 30 g at 100 TRY beats 1000 TRY
    expect(timelines.map((t) => t.currency)).toEqual(["XAU_G", "TRY"]);
    expect(totalByMonth(timelines)).toEqual([
      { month: "2026-10", value: 30 * 60 + 1000 },
      { month: "2026-11", value: 30 * 80 + 1000 },
      { month: "2026-12", value: 30 * 100 + 1000 },
    ]);
  });
});
