import { Account, NetWorthSnapshot, Transaction } from "@/lib/data/types";
import { Currency } from "./currencies";
import { UsdPerMap } from "./fx";
import { GoldRatios, holdingsInGrams } from "./gold";
import { fromMinor, toMinor } from "./money";
import { RateHistory } from "./rateHistory";
import { addDays, addMonthsClamped } from "./recurrence";

/**
 * How each asset you hold moved over time: not only how much of it you had,
 * but what it was worth, and which part of the change was you putting money
 * in or taking it out, and which part the price moving.
 *
 * Two halves, both exact where the data allows:
 *
 * - **How much.** Recomputed from the ledger at each month end, the same rule
 *   balances use (`opening_balance + Σ completed, non-legacy transactions`),
 *   so a month's holding is what it really was on that day, not an estimate.
 *   Accounts of one currency are one asset: "my gold", "my dollars".
 * - **What it was worth.** From a merged "USD per unit" history
 *   (`buildRateSeries`), oldest first, built from everything the app already
 *   knows the rates of a past day from: the daily market series of
 *   /api/rate-history (TRY, EUR, BTC), every monthly net-worth snapshot's
 *   rate table, every completed transaction's frozen `fx_snapshot`, and
 *   today's live table. Gold has no public history source here, so its past
 *   comes from your own snapshots — which is why a point can be flagged
 *   `estimated` (no rate was known at or before that date, and the earliest
 *   known one stood in).
 *
 * The split of one month's change is exact arithmetic, not an attribution
 * heuristic:
 *
 *     q₁r₁ − q₀r₀ = (q₁ − q₀)·r₁  +  q₀·(r₁ − r₀)
 *                   └── flow ──┘     └─ revaluation ─┘
 *
 * so `flow + revaluation` always equals the change in value. Flow is money
 * in or out valued at the price it happened near; revaluation is what the
 * price did to what you were already holding.
 */

/** [date, USD per one unit] */
export interface RatePoint {
  date: string;
  usdPer: number;
}

/** One currency's "USD per unit" history, oldest first, one point per date. */
export type RateSeries = Map<Currency, RatePoint[]>;

/**
 * Where a past rate came from, best first. A day the market series covers is
 * better than a snapshot of whatever the app happened to see that day, and
 * both beat a rate frozen onto a transaction.
 */
const SOURCE_RANK = { now: 4, market: 3, snapshot: 2, transaction: 1 } as const;

/**
 * Every rate the app knows for a past day, merged into one series per
 * currency. Later calls can't change a day a better source already covers
 * (SOURCE_RANK), so adding transactions never degrades a market series.
 */
export function buildRateSeries(params: {
  snapshots?: readonly NetWorthSnapshot[] | null;
  transactions?: readonly Transaction[] | null;
  /** /api/rate-history: daily market rates for TRY, EUR and BTC */
  history?: Pick<RateHistory, "series"> | null;
  /** today's live table, and the date to file it under */
  now?: { usdPer: UsdPerMap; date: string } | null;
}): RateSeries {
  const { snapshots, transactions, history, now } = params;
  // currency → date → { usdPer, rank }
  const seen = new Map<Currency, Map<string, { usdPer: number; rank: number }>>();

  const put = (currency: Currency, date: string, usdPer: unknown, rank: number) => {
    if (typeof usdPer !== "number" || !Number.isFinite(usdPer) || usdPer <= 0) return;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
    const byDate = seen.get(currency) ?? new Map();
    seen.set(currency, byDate);
    const existing = byDate.get(date);
    if (existing && existing.rank >= rank) return;
    byDate.set(date, { usdPer, rank });
  };

  const putTable = (date: string, table: Partial<UsdPerMap> | null | undefined, rank: number) => {
    for (const [code, value] of Object.entries(table ?? {})) put(code as Currency, date, value, rank);
  };

  for (const t of transactions ?? []) {
    if (!t.fxSnapshot) continue;
    // the day the rates were frozen, which is when it was completed
    putTable((t.completedAt ?? t.fxSnapshot.at ?? t.dueDate).slice(0, 10), t.fxSnapshot.usdPer, SOURCE_RANK.transaction);
  }
  for (const s of snapshots ?? []) putTable(s.snapshotDate, s.usdPer, SOURCE_RANK.snapshot);
  for (const [code, points] of Object.entries(history?.series ?? {})) {
    for (const [date, usdPer] of points ?? []) put(code as Currency, date, usdPer, SOURCE_RANK.market);
  }
  if (now) putTable(now.date, now.usdPer, SOURCE_RANK.now);

  const series: RateSeries = new Map();
  for (const [currency, byDate] of seen) {
    series.set(
      currency,
      [...byDate.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, { usdPer }]) => ({ date, usdPer }))
    );
  }
  return series;
}

export interface RateLookup {
  usdPer: number;
  /** the date the figure is really from */
  date: string;
  /** true when nothing was known at or before the asked date */
  estimated: boolean;
}

/**
 * What one unit was worth in USD on a date: the latest point at or before it.
 * With nothing that old, the earliest known point stands in and says so, so
 * a chart can draw the months before your history starts and mark them.
 */
export function usdPerOn(series: RateSeries, currency: Currency, date: string): RateLookup | null {
  if (currency === "USD") return { usdPer: 1, date, estimated: false };
  const points = series.get(currency);
  if (!points || points.length === 0) return null;
  let lo = 0;
  let hi = points.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (points[mid].date <= date) {
      found = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  const point = found >= 0 ? points[found] : points[0];
  return { usdPer: point.usdPer, date: point.date, estimated: found < 0 };
}

/** How many `quote` one `asset` bought on a date; null when either side is unknown. */
export function priceOn(series: RateSeries, asset: Currency, quote: Currency, date: string): RateLookup | null {
  if (asset === quote) return { usdPer: 1, date, estimated: false };
  const a = usdPerOn(series, asset, date);
  const b = usdPerOn(series, quote, date);
  if (!a || !b || b.usdPer === 0) return null;
  return {
    usdPer: a.usdPer / b.usdPer,
    // the older of the two is how far back the pair really reaches
    date: a.date < b.date ? a.date : b.date,
    estimated: a.estimated || b.estimated,
  };
}

export interface AssetMonth {
  /** yyyy-mm */
  month: string;
  /** the date the figures are taken on: the month's last day, or today in the current month */
  date: string;
  /** units held that day (grams of gram gold, dollars, bitcoin…) */
  qty: number;
  /** what one unit was worth in the display currency */
  price: number | null;
  value: number | null;
  /** the change in value since the previous month; null in the first */
  change: number | null;
  /** of that change, what money in or out brought, at this month's price */
  flow: number | null;
  /** of that change, what the price did to what was already held */
  revaluation: number | null;
  /** no rate was known this far back: the earliest one stood in */
  estimated: boolean;
}

export interface AssetSummary {
  startQty: number;
  endQty: number;
  startValue: number | null;
  endValue: number | null;
  /** money in (positive) or out (negative) over the window, at each month's price */
  flow: number;
  /** what the price did to what was held over the window */
  revaluation: number;
  /** the change in value over the window, as a percentage of where it started */
  valuePct: number | null;
  /** the unit price at the window's start and end, per quote currency */
  price: Partial<Record<Currency, { start: number; end: number; pct: number }>>;
}

export interface AssetTimeline {
  currency: Currency;
  /** the accounts it adds up, in the order given */
  accountIds: string[];
  months: AssetMonth[];
  summary: AssetSummary;
  /** any month's figures leaned on a rate from outside its own date */
  estimated: boolean;
}

/** The last day of a month, or today when the month is the current one. */
function monthEnd(month: string, today: string): string {
  const last = addDays(`${addMonthsClamped(`${month}-01`, 1).slice(0, 7)}-01`, -1);
  return last > today ? today : last;
}

/** The months of a window, oldest first, the one `today` falls in last. */
export function windowMonths(today: string, months: number): string[] {
  const list: string[] = [];
  for (let i = months - 1; i >= 0; i--) list.push(addMonthsClamped(today, -i).slice(0, 7));
  return list;
}

/** Holds value of its own: a card holds nothing, and an archived account is out of the picture. */
function isAsset(a: Account): boolean {
  return !a.archived && a.kind !== "credit_card";
}

/**
 * One timeline per currency held, biggest holding (by value today) first.
 * `quotes` are the currencies to report the unit price's move against — TRY
 * and USD by default, which is the question "and what did that do to it in
 * lira, or in dollars".
 */
export function assetTimelines(params: {
  accounts: readonly Account[];
  transactions: readonly Transaction[];
  series: RateSeries;
  display: Currency;
  months: number;
  today: string;
  /** today's gold ratios, for a gold account holding coins or bilezik */
  goldRatios?: GoldRatios;
  quotes?: readonly Currency[];
}): AssetTimeline[] {
  const { accounts, transactions, series, display, months, today, goldRatios, quotes = ["TRY", "USD"] } = params;
  const assets = accounts.filter(isAsset);
  const list = windowMonths(today, months);
  const dates = list.map((m) => monthEnd(m, today));

  // currency → opening position (opening balances + an undated holdings mix)
  const opening = new Map<Currency, number>();
  const accountIds = new Map<Currency, string[]>();
  const currencyOf = new Map<string, Currency>();
  for (const a of assets) {
    currencyOf.set(a.id, a.currency);
    const ids = accountIds.get(a.currency) ?? [];
    ids.push(a.id);
    accountIds.set(a.currency, ids);
    opening.set(a.currency, (opening.get(a.currency) ?? 0) + toMinor(a.openingBalance, a.currency));
  }
  // a holdings mix is a list on the account, with no date of its own, so it
  // counts as held throughout — its grams only move when its prices do
  const held = new Map<Currency, number>();
  for (const a of assets) {
    if (!a.holdings?.length) continue;
    held.set(a.currency, (held.get(a.currency) ?? 0) + holdingsInGrams(a.holdings, goldRatios));
  }

  // currency → month index → net movement in minor units (ledger, in order)
  const flowByMonth = new Map<Currency, number[]>();
  const before = new Map<Currency, number>();
  const firstDate = dates[0] ?? today;
  const monthIndex = new Map(list.map((m, i) => [m, i] as const));
  for (const t of transactions) {
    if (t.status !== "completed" || t.legacy) continue;
    const currency = currencyOf.get(t.accountId);
    if (currency == null) continue;
    const signed = (t.direction === "income" ? 1 : -1) * toMinor(t.amount, currency);
    if (t.dueDate <= firstDate) {
      before.set(currency, (before.get(currency) ?? 0) + signed);
      continue;
    }
    const index = monthIndex.get(t.dueDate.slice(0, 7));
    // ahead of the window, or dated into a month the window doesn't cover.
    // Index 0 goes with it: that month's position is read at `firstDate`, so
    // a row dated after it (a completed item dated ahead) isn't held yet.
    if (index == null || index === 0) continue;
    const row = flowByMonth.get(currency) ?? new Array(list.length).fill(0);
    row[index] += signed;
    flowByMonth.set(currency, row);
  }

  const timelines: AssetTimeline[] = [];
  for (const [currency, ids] of accountIds) {
    const movements = flowByMonth.get(currency) ?? new Array(list.length).fill(0);
    let minor = (opening.get(currency) ?? 0) + (before.get(currency) ?? 0);
    const holdings = held.get(currency) ?? 0;

    const rows: AssetMonth[] = [];
    let flowTotal = 0;
    let revaluationTotal = 0;
    for (let i = 0; i < list.length; i++) {
      // the first row is the position as the window opens; later ones add their month
      if (i > 0) minor += movements[i];
      const qty = fromMinor(minor, currency) + holdings;
      const lookup = priceOn(series, currency, display, dates[i]);
      const price = lookup?.usdPer ?? null;
      const value = price == null ? null : qty * price;
      const previous = rows[i - 1];
      let change: number | null = null;
      let flow: number | null = null;
      let revaluation: number | null = null;
      if (previous && previous.value != null && previous.price != null && value != null && price != null) {
        change = value - previous.value;
        flow = (qty - previous.qty) * price;
        revaluation = previous.qty * (price - previous.price);
        flowTotal += flow;
        revaluationTotal += revaluation;
      }
      rows.push({ month: list[i], date: dates[i], qty, price, value, change, flow, revaluation, estimated: lookup?.estimated ?? false });
    }

    const first = rows[0];
    const last = rows[rows.length - 1];
    const price: AssetSummary["price"] = {};
    for (const quote of quotes) {
      const start = priceOn(series, currency, quote, first?.date ?? today);
      const end = priceOn(series, currency, quote, last?.date ?? today);
      if (!start || !end || start.usdPer === 0) continue;
      price[quote] = { start: start.usdPer, end: end.usdPer, pct: ((end.usdPer - start.usdPer) / start.usdPer) * 100 };
    }

    timelines.push({
      currency,
      accountIds: ids,
      months: rows,
      estimated: rows.some((r) => r.estimated),
      summary: {
        startQty: first?.qty ?? 0,
        endQty: last?.qty ?? 0,
        startValue: first?.value ?? null,
        endValue: last?.value ?? null,
        flow: flowTotal,
        revaluation: revaluationTotal,
        valuePct:
          first?.value != null && first.value !== 0 && last?.value != null ? ((last.value - first.value) / Math.abs(first.value)) * 100 : null,
        price,
      },
    });
  }

  // biggest holding first, so the chart's legend reads like the portfolio
  return timelines.sort((a, b) => (b.summary.endValue ?? 0) - (a.summary.endValue ?? 0) || a.currency.localeCompare(b.currency));
}

/** The whole portfolio's value month by month, for one line over the assets' own. */
export function totalByMonth(timelines: readonly AssetTimeline[]): Array<{ month: string; value: number }> {
  const byMonth = new Map<string, number>();
  for (const timeline of timelines) {
    for (const row of timeline.months) {
      if (row.value == null) continue;
      byMonth.set(row.month, (byMonth.get(row.month) ?? 0) + row.value);
    }
  }
  return [...byMonth.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([month, value]) => ({ month, value }));
}
