"use client";

import dynamic from "next/dynamic";
import { redirect, useSearchParams } from "next/navigation";
import { ReactNode, Suspense, useState } from "react";
import {
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Button, Card, CardHeader, EmptyState, Spinner } from "@/components/ui";
import { useApp, useRepo } from "@/lib/data/provider";
import {
  KEYS,
  useAccounts,
  useAppMutation,
  useCategories,
  useRates,
  useSnapshots,
  useTransactions,
} from "@/lib/data/queries";
import { computeBalances } from "@/lib/domain/balances";
import { goldRatiosOf } from "@/lib/domain/gold";
import { buildCardBook, netWorthNow } from "@/lib/domain/cards";
import { CURRENCIES, Currency, formatAmount } from "@/lib/domain/currencies";
import { convert } from "@/lib/domain/fx";
import { computeFxInsights } from "@/lib/domain/fxInsights";
import { middlemanCuts } from "@/lib/domain/convertedIncome";
import { deflateTryToLatest } from "@/lib/data/inflation";
import { todayISO } from "@/lib/domain/recurrence";
import { PageCanvas, PageCanvasState, PageLayoutButton, usePageCanvas } from "@/components/pageCanvas";
import { useI18n } from "@/lib/i18n";
import { ColumnsToggle, useColumns } from "@/components/columns";
import { PocketPage, Segmented } from "@/components/pocket/kit";
import { MonthlyTab } from "@/components/monthlyTab";
import { timelineHref } from "@/lib/ui/timeline";
import { REPORT_LEGACY_KEY, useLocalToggle } from "@/lib/prefs";
import { DEBT, ledgerMonths, MonthlyItem, stepMonth, UNCATEGORISED } from "@/lib/ui/monthly";
import { replaceQuery } from "@/lib/ui/shallowUrl";
import { parseTab } from "@/lib/ui/urlTab";
import { usePocket } from "@/lib/ui/usePocket";

const AssetsTab = dynamic(() => import("@/components/assetsTab").then((m) => m.AssetsTab), {
  ssr: false,
  loading: () => <Spinner />,
});


/** a key for card payments in the category trends: they have no category of their own */
const CARD_PAYMENTS = "__card_payments__";

const tooltipStyle = {
  backgroundColor: "var(--viz-tooltip-bg)",
  border: "1px solid var(--viz-grid)",
  borderRadius: 8,
  fontSize: 12,
};

/** fixed categorical slot per currency — order never changes (CVD-safe assignment) */
const CURRENCY_SLOT: Record<Currency, string> = {
  TRY: "var(--viz-series-1)",
  USD: "var(--viz-series-2)",
  EUR: "var(--viz-series-3)",
  BTC: "var(--viz-series-4)",
  XAU_G: "var(--viz-series-5)",
};
const TREND_SLOTS = [
  "var(--viz-series-1)",
  "var(--viz-series-2)",
  "var(--viz-series-3)",
  "var(--viz-series-4)",
  "var(--viz-series-5)",
];

// the past, one report at a time. Cash flow folded into Monthly (the same
// months, one engine): an old ?tab=cashflow link lands there, as any report
// this page doesn't know does. The Timeline is Plan's first tab now, and
// its old address here goes there (?account= with it).
const REPORTS = ["monthly", "spending", "networth", "assets"] as const;
type Report = (typeof REPORTS)[number];

export default function ReportsPage() {
  // useSearchParams needs a Suspense boundary on a prerendered page
  return (
    <Suspense fallback={<Spinner />}>
      <ReportsScreen />
    </Suspense>
  );
}

/**
 * The past, one report at a time, picked at the top and kept in the URL
 * (?tab=): Monthly first and by default (every month's income and expenses,
 * as a chart and a table, components/monthlyTab.tsx; it took in Cash flow,
 * whose old address lands there), then Spending (category trends and income
 * sources, from the same month engine), Net worth (its history, the currency
 * allocation and FX conversions) and Assets (each asset's amount and value
 * month by month, and what moved it). What's coming is Plan's: the
 * Timeline's old address here (?tab=timeline, ?account= with it) goes to
 * Plan's first tab. Switching replaces the history entry (replaceQuery), as
 * the Transactions tabs do. In Pocket the picker is a segmented control; the
 * reports keep their Classic markup there.
 */
function ReportsScreen() {
  const { t } = useI18n();
  const params = useSearchParams();
  const pocket = usePocket();
  if (params.get("tab") === "timeline") redirect(timelineHref(params.get("account")));
  const report: Report = parseTab(params.get("tab"), REPORTS, "monthly");
  const canvas = usePageCanvas(`reports-${report}`);
  const pick = (next: Report) => replaceQuery(next === "monthly" ? "/reports" : `/reports?tab=${next}`);

  const picker = pocket ? (
    <Segmented<Report>
      label={t("reports.picker")}
      value={report}
      options={REPORTS.map((r) => ({ value: r, label: t(`reports.tab_${r}`) }))}
      onChange={pick}
      fit
    />
  ) : (
    <div role="tablist" aria-label={t("reports.picker")} className="no-print flex gap-1 overflow-x-auto border-b border-[var(--edge)]">
      {REPORTS.map((r) => (
        <button
          key={r}
          role="tab"
          type="button"
          aria-selected={report === r}
          onClick={() => pick(r)}
          className={`-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium ${
            report === r
              ? "border-teal-600 text-teal-700 dark:text-teal-300"
              : "border-transparent text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-300"
          }`}
        >
          {t(`reports.tab_${r}`)}
        </button>
      ))}
    </div>
  );

  if (report === "monthly") {
    return pocket ? (
      <PocketPage title={t("reports.title")}>
        <MonthlyTab tabs={picker} heading={false} canvas={canvas} />
      </PocketPage>
    ) : (
      <MonthlyTab tabs={picker} canvas={canvas} actions={<PageLayoutButton canvas={canvas} />} />
    );
  }
  if (report === "assets") {
    return (
      <div className="mx-auto max-w-6xl space-y-4 3xl:max-w-[1700px]" data-report="assets">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-xl font-bold">{t("reports.title")}</h1>
          <div className="flex items-center gap-2">
            <PageLayoutButton canvas={canvas} />
            <Button variant="ghost" className="no-print pocket:hidden" onClick={() => window.print()}>
              🖶 {t("exports.printReport")}
            </Button>
          </div>
        </div>
        {picker}
        <AssetsTab canvas={canvas} />
      </div>
    );
  }
  return <ReportBody report={report} picker={picker} canvas={canvas} />;
}

/** Spending or Net worth: the figures both read, and each one's own cards. Spending's months are
 * the one month engine's (lib/ui/monthly.ts); Monthly and Assets have their own screens. */
function ReportBody({
  report: view,
  picker,
  canvas,
}: {
  report: Exclude<Report, "timeline" | "monthly" | "assets">;
  picker: ReactNode;
  canvas: PageCanvasState;
}) {
  const { t, locale } = useI18n();
  const repo = useRepo();
  const { displayCurrency } = useApp();
  const accounts = useAccounts();
  const transactions = useTransactions();
  const categories = useCategories();
  const snapshots = useSnapshots();
  const rates = useRates();

  const [realTry, setRealTry] = useState(false);
  const { value: includeLegacy, setValue: setIncludeLegacy } = useLocalToggle(REPORT_LEGACY_KEY, true);
  // reports default to the two-up grid they already shipped with
  const { columns, setColumns } = useColumns("renovator-cols-reports", 2);
  // category filter: empty = everything; otherwise only the picked categories
  // (chips toggle independently so tags can be viewed separately or together)
  const [selectedCats, setSelectedCats] = useState<Set<string>>(new Set());

  const toggleCat = (id: string) =>
    setSelectedCats((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const takeSnapshot = useAppMutation(async () => {
    if (!accounts.data || !transactions.data || !rates.data) return;
    const { total, balances } = netWorthNow({
      accounts: accounts.data,
      transactions: transactions.data,
      usdPer: rates.data.usdPer,
      goldTry: rates.data.goldTry,
      display: "USD",
      today: todayISO(),
    });
    await repo.takeSnapshot({
      snapshotDate: todayISO(),
      balances: Object.fromEntries(balances),
      usdPer: rates.data.usdPer,
      totalUsd: total,
    });
  }, [KEYS.snapshots]);

  if (!accounts.data || !transactions.data || !categories.data || !rates.data || snapshots.isLoading) {
    return <Spinner />;
  }

  const usdPer = rates.data.usdPer;
  const today = todayISO();
  const fmt = (v: number) => formatAmount(v, displayCurrency, locale);
  const categoryById = new Map(categories.data.map((c) => [c.id, c]));
  const hasLegacy = transactions.data.some((tx) => tx.legacy);
  // a card counts when it's paid: the payment is the spending, the charges it covers aren't (lib/domain/cards.ts)
  const book = buildCardBook(accounts.data, transactions.data);
  const categoryName = (id: string) =>
    id === CARD_PAYMENTS ? t("tx.cardPayment") : (categoryById.get(id)?.name ?? "—");

  // ---- net-worth history (snapshots are stored in USD; shown in display currency at current rates)
  const historyData = (snapshots.data ?? []).map((s) => ({
    date: s.snapshotDate,
    total: convert(s.totalUsd, "USD", displayCurrency, usdPer) ?? s.totalUsd,
  }));

  // ---- allocation by currency (current balances)
  const balances = computeBalances(accounts.data, transactions.data, goldRatiosOf(rates.data));
  const allocation = CURRENCIES.map((currency) => {
    let sum = 0;
    for (const a of accounts.data!) {
      // a card holds nothing; what it's owed isn't an allocation
      if (a.archived || a.kind === "credit_card" || a.currency !== currency) continue;
      const converted = convert(balances.get(a.id) ?? 0, a.currency, displayCurrency, usdPer);
      if (converted != null && converted > 0) sum += converted;
    }
    return { currency, value: Math.round(sum * 100) / 100 };
  }).filter((s) => s.value > 0);
  const allocationTotal = allocation.reduce((s, a) => s + a.value, 0);

  // ---- the last 12 months, from the one month engine (lib/ui/monthly.ts):
  // what's done, so a category's month here is that month on Reports → Monthly
  const thisMonth = today.slice(0, 7);
  const thisYear = today.slice(0, 4);
  const report = ledgerMonths({
    transactions: transactions.data,
    accounts: accounts.data,
    book,
    usdPer,
    display: displayCurrency,
    today,
    from: stepMonth(thisMonth, -11),
    to: thisMonth,
    legacy: includeLegacy,
  });
  const months = report.map((m) => m.month);
  const byCategory = new Map<string, number[]>();
  const incomeByCategory = new Map<string | null, number>();
  const picked = (key: string) => selectedCats.size === 0 || selectedCats.has(key);
  const doneOf = (items: readonly MonthlyItem[]) => items.reduce((sum, i) => (i.status === "done" ? sum + i.amount : sum), 0);
  const addTo = (key: string, idx: number, value: number) => {
    if (value === 0) return;
    const series = byCategory.get(key) ?? new Array(months.length).fill(0);
    series[idx] += value;
    byCategory.set(key, series);
  };
  report.forEach((m, idx) => {
    // spending by its category; one with none (or a debt payment with none) has no line of its own
    for (const g of m.spendingGroups) {
      if (g.key === UNCATEGORISED || g.key === DEBT || !picked(g.key)) continue;
      addTo(g.key, idx, doneOf(g.items));
    }
    // card payments have no category of their own, but they're a big part of spending
    if (selectedCats.size === 0) addTo(CARD_PAYMENTS, idx, doneOf(m.cardGroups.flatMap((c) => c.items)));
    if (m.month.slice(0, 4) !== thisYear) return;
    for (const g of m.incomeGroups) {
      if (!picked(g.key === UNCATEGORISED ? "" : g.key)) continue;
      const key = g.key === UNCATEGORISED ? null : g.key;
      incomeByCategory.set(key, (incomeByCategory.get(key) ?? 0) + doneOf(g.items));
    }
  });

  // inflation-adjusted view: deflate each month's TRY figure into today's lira
  const deflating = realTry && displayCurrency === "TRY";
  if (deflating) {
    for (const [, series] of byCategory) {
      for (let i = 0; i < series.length; i++) series[i] = deflateTryToLatest(series[i], months[i]);
    }
  }

  const topCategories = [...byCategory.entries()]
    .map(([id, series]) => ({ id, total: series.reduce((s, v) => s + v, 0), series }))
    .sort((a, b) => b.total - a.total)
    .slice(0, 5);
  const trendData = months.map((month, i) => {
    const row: Record<string, number | string> = { month };
    for (const c of topCategories) row[c.id] = Math.round(c.series[i] * 100) / 100;
    return row;
  });

  const incomeSplit = [...incomeByCategory.entries()]
    .map(([id, total]) => ({
      name: id ? (categoryById.get(id)?.name ?? "—") : "—",
      color: id ? (categoryById.get(id)?.color ?? "#898781") : "#898781",
      total,
    }))
    .sort((a, b) => b.total - a.total);
  const incomeMax = Math.max(...incomeSplit.map((s) => s.total), 1);

  const fx = computeFxInsights({ transactions: transactions.data, accounts: accounts.data, usdPer, display: displayCurrency });

  const spending = view === "spending";
  const networth = view === "networth";
  const wide = columns === 3;
  const grid =
    columns === 3
      ? "grid items-start gap-4 lg:grid-cols-2 2xl:grid-cols-3"
      : columns === 2
        ? "grid items-start gap-4 xl:grid-cols-2"
        : "space-y-4";

  // the page's sections, each drawn once: in its usual place below, or where Edit layout put it
  const history = (
    <Card>
      <CardHeader
        title={`${t("reports.netWorthHistory")} (${displayCurrency})`}
        action={
          <Button variant="ghost" onClick={() => takeSnapshot.mutate(undefined as never)} title={t("reports.snapshotHint")}>
            ⊙ {t("reports.snapshotNow")}
          </Button>
        }
      />
      <div className="h-64 p-3">
        {historyData.length === 0 ? (
          <EmptyState>{t("reports.noSnapshots")}</EmptyState>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={historyData} margin={{ top: 8, right: 12, bottom: 0, left: 8 }}>
              <CartesianGrid stroke="var(--viz-grid)" strokeWidth={1} vertical={false} />
              <XAxis dataKey="date" tick={{ fontSize: 11, fill: "var(--viz-muted)" }} tickLine={false} axisLine={{ stroke: "var(--viz-axis)" }} />
              <YAxis tick={{ fontSize: 11, fill: "var(--viz-muted)" }} tickLine={false} axisLine={false} width={70}
                tickFormatter={(v: number) => Intl.NumberFormat(locale, { notation: "compact" }).format(v)} />
              <Tooltip contentStyle={tooltipStyle} formatter={(v) => fmt(Number(v))} />
              <Line type="monotone" dataKey="total" name={t("dashboard.netWorth")} stroke="var(--viz-series-1)" strokeWidth={2} dot={{ r: 3 }} isAnimationActive={false} activeDot={{ r: 5 }} />
            </LineChart>
          </ResponsiveContainer>
        )}
      </div>
    </Card>
  );
  const allocationCard = (
    <Card>
      <CardHeader title={`${t("reports.allocation")} (${displayCurrency})`} />
      <div className="pocket-auto-h flex h-64 flex-wrap items-center justify-center gap-4 p-3">
        <div className="h-52 w-52">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie
                data={allocation}
                dataKey="value"
                nameKey="currency"
                cx="50%"
                cy="50%"
                innerRadius={58}
                outerRadius={92}
                paddingAngle={2}
                stroke="var(--viz-tooltip-bg)"
                strokeWidth={2}
                isAnimationActive={false}
              >
                {allocation.map((entry) => (
                  <Cell key={entry.currency} fill={CURRENCY_SLOT[entry.currency]} />
                ))}
              </Pie>
              <Tooltip contentStyle={tooltipStyle} formatter={(v) => fmt(Number(v))} />
            </PieChart>
          </ResponsiveContainer>
        </div>
        <div className="w-44 space-y-1.5 pocket:w-full">
          {allocation.map((entry) => (
            <div key={entry.currency} className="flex items-center justify-between text-xs">
              <span className="flex items-center gap-1.5">
                <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ backgroundColor: CURRENCY_SLOT[entry.currency] }} />
                {entry.currency === "XAU_G" ? "GOLD" : entry.currency}
              </span>
              <span className="tabular-nums text-zinc-500">
                {allocationTotal > 0 ? Math.round((entry.value / allocationTotal) * 100) : 0}% · {fmt(entry.value)}
              </span>
            </div>
          ))}
        </div>
      </div>
    </Card>
  );
  const trends = (
    <Card>
      <CardHeader title={`${t("reports.categoryTrends")} (${displayCurrency})`} />
      <div className="h-64 p-3">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={trendData} margin={{ top: 8, right: 12, bottom: 0, left: 8 }}>
            <CartesianGrid stroke="var(--viz-grid)" strokeWidth={1} vertical={false} />
            <XAxis dataKey="month" tick={{ fontSize: 11, fill: "var(--viz-muted)" }} tickLine={false} axisLine={{ stroke: "var(--viz-axis)" }} />
            <YAxis tick={{ fontSize: 11, fill: "var(--viz-muted)" }} tickLine={false} axisLine={false} width={70}
              tickFormatter={(v: number) => Intl.NumberFormat(locale, { notation: "compact" }).format(v)} />
            <Tooltip contentStyle={tooltipStyle} formatter={(v) => fmt(Number(v))} />
            <Legend wrapperStyle={{ fontSize: 12 }} />
            {topCategories.map((c, i) => (
              <Line
                key={c.id}
                type="monotone"
                dataKey={c.id}
                name={categoryName(c.id)}
                stroke={TREND_SLOTS[i]}
                strokeWidth={2}
                dot={false}
                isAnimationActive={false}
                activeDot={{ r: 4 }}
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
    </Card>
  );
  const incomeCard = (
    <Card>
      <CardHeader title={`${t("reports.incomeSplit")} — ${thisYear} (${displayCurrency})`} />
      <div className="space-y-2 p-4">
        {incomeSplit.length === 0 ? (
          <p className="text-sm text-zinc-400">—</p>
        ) : (
          incomeSplit.map((s) => (
            <div key={s.name}>
              <div className="mb-0.5 flex justify-between text-xs">
                <span className="flex items-center gap-1.5 text-zinc-600 dark:text-zinc-300">
                  <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ backgroundColor: s.color }} />
                  {s.name}
                </span>
                <span className="font-medium tabular-nums">{fmt(s.total)}</span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800">
                <div className="h-full rounded-full" style={{ width: `${(s.total / incomeMax) * 100}%`, backgroundColor: s.color }} />
              </div>
            </div>
          ))
        )}
      </div>
    </Card>
  );
  const fxCard = (
    <Card>
      <CardHeader title={`${t("reports.fxInsights")} (${displayCurrency})`} />
      {fx.conversions.length === 0 ? (
        <div className="p-4">
          <EmptyState>{t("reports.noConversions")}</EmptyState>
        </div>
      ) : (
        <div className="space-y-3 p-4">
          {middlemanCuts(fx.conversions, thisYear).map((m) => (
            <p key={`${m.from}>${m.to}`} className="text-sm" data-middleman={`${m.from}>${m.to}`}>
              <span className="font-medium">{t("converted.middleman", { from: m.from, to: m.to })}</span>
              <span className="text-zinc-500">
                {" · "}
                {t("converted.middlemanLine", {
                  pct: `${m.avgPct.toLocaleString(locale === "tr" ? "tr-TR" : "en-GB", { maximumFractionDigits: 2 })}%`,
                  amount: formatAmount(m.cost, m.to, locale),
                })}
              </span>
            </p>
          ))}
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-lg bg-zinc-50 p-3 dark:bg-zinc-800/60">
              <div className="text-xs text-zinc-500">{t("reports.avgSpread")}</div>
              <div className={`text-lg font-bold tabular-nums ${(fx.avgSpreadPct ?? 0) < 0 ? "text-red-600" : "text-emerald-600"}`}>
                {fx.avgSpreadPct != null ? `${fx.avgSpreadPct.toFixed(2)}%` : "—"}
              </div>
            </div>
            <div className="rounded-lg bg-zinc-50 p-3 dark:bg-zinc-800/60">
              <div className="text-xs text-zinc-500">{t("reports.totalSpreadCost")}</div>
              <div className="text-lg font-bold tabular-nums text-red-600">{fmt(fx.totalSpreadCost)}</div>
            </div>
            <div className="rounded-lg bg-zinc-50 p-3 text-xs dark:bg-zinc-800/60">
              <div className="text-zinc-500">
                {t("reports.bestConversion")}:{" "}
                <span className="font-medium text-emerald-600">{fx.best?.spread != null ? `${fx.best.spread.toFixed(2)}%` : "—"}</span>
              </div>
              <div className="mt-1 text-zinc-500">
                {t("reports.worstConversion")}:{" "}
                <span className="font-medium text-red-600">{fx.worst?.spread != null ? `${fx.worst.spread.toFixed(2)}%` : "—"}</span>
              </div>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="stack-sm sticky-head w-full text-sm tabular-nums pocket:max-sm:[&_tr]:grid! pocket:max-sm:[&_tr]:grid-cols-2 pocket:max-sm:[&_tr]:gap-x-5 pocket:max-sm:[&_td]:flex-wrap pocket:max-sm:[&_td]:gap-y-0! pocket:max-sm:[&_td]:border-0! pocket:max-sm:[&_td]:py-1! pocket:max-sm:[&_td:not(:first-child)]:justify-end! pocket:max-sm:[&_td:not(:first-child)::before]:mr-auto pocket:max-sm:[&_td:first-child]:col-span-2 pocket:max-sm:[&_td:first-child]:justify-start! pocket:max-sm:[&_td:first-child]:font-semibold pocket:max-sm:[&_td:nth-child(2)]:col-span-2">
              <thead>
                <tr className="text-left text-xs text-zinc-400">
                  <th className="px-2 py-1 font-medium">{t("common.date")}</th>
                  <th className="px-2 py-1 font-medium">{t("reports.conversions")}</th>
                  <th className="px-2 py-1 text-right font-medium">{t("reports.yourRate")}</th>
                  <th className="px-2 py-1 text-right font-medium">{t("reports.marketRate")}</th>
                  <th className="px-2 py-1 text-right font-medium">{t("transfer.spread")}</th>
                </tr>
              </thead>
              <tbody>
                {fx.conversions.slice(0, 20).map((c, i) => (
                  <tr key={i} className="border-t border-zinc-100 dark:border-zinc-800">
                    <td className="px-2 py-1.5" data-label={t("common.date")}>{c.date}</td>
                    <td className="px-2 py-1.5" data-label={t("reports.conversions")}>
                      {formatAmount(c.fromAmount, c.fromCurrency, locale)} → {formatAmount(c.toAmount, c.toCurrency, locale)}
                    </td>
                    <td className="px-2 py-1.5 text-right" data-label={t("reports.yourRate")}>{c.effective.toLocaleString(locale, { maximumFractionDigits: 4 })}</td>
                    <td className="px-2 py-1.5 text-right" data-label={t("reports.marketRate")}>{c.market != null ? c.market.toLocaleString(locale, { maximumFractionDigits: 4 }) : "—"}</td>
                    <td className={`px-2 py-1.5 text-right font-medium ${c.spread != null && c.spread < -0.05 ? "text-red-600" : "text-zinc-500"}`} data-label={t("transfer.spread")}>
                      {c.spread != null ? `${c.spread.toFixed(2)}%` : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </Card>
  );

  return (
    <div className={`mx-auto space-y-4 ${wide ? "max-w-none" : "max-w-6xl 3xl:max-w-[1700px]"}`} data-report={view}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-bold">{t("reports.title")}</h1>
        <div className="flex flex-wrap items-center gap-3 text-sm text-zinc-500">
          <ColumnsToggle columns={columns} onChange={setColumns} />
          {!networth && displayCurrency === "TRY" ? (
            <label className="no-print flex cursor-pointer items-center gap-1.5 text-xs">
              <input type="checkbox" className="h-4 w-4 accent-teal-600" checked={realTry} onChange={(e) => setRealTry(e.target.checked)} />
              {t("reports.realTry")}
            </label>
          ) : null}
          {!networth && hasLegacy ? (
            <label className="no-print flex cursor-pointer items-center gap-1.5 text-xs" title={t("reports.includeLegacyHint")}>
              <input
                type="checkbox"
                className="h-4 w-4 accent-teal-600"
                checked={includeLegacy}
                onChange={(e) => setIncludeLegacy(e.target.checked)}
              />
              {t("reports.includeLegacy")}
            </label>
          ) : null}
          <PageLayoutButton canvas={canvas} />
          <Button variant="ghost" className="no-print pocket:hidden" onClick={() => window.print()}>
            🖶 {t("exports.printReport")}
          </Button>
        </div>
      </div>

      {picker}

      {/* category filter chips — pick tags separately or combine them */}
      {networth ? null : (
        <div className="pocket-scroll-x no-print flex flex-wrap items-center gap-1.5 pocket:[&>*]:shrink-0">
          <button
            onClick={() => setSelectedCats(new Set())}
            className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
              selectedCats.size === 0
                ? "border-teal-500 bg-teal-50 text-teal-700 dark:bg-teal-950 dark:text-teal-300"
                : "border-[var(--edge)] text-zinc-500 hover:border-teal-500/50"
            }`}
          >
            {t("common.all")}
          </button>
          {categories.data.map((c) => {
            const active = selectedCats.has(c.id);
            return (
              <button
                key={c.id}
                onClick={() => toggleCat(c.id)}
                className={`rounded-full border px-3 py-1 text-xs font-medium transition-all ${
                  active ? "text-white" : "text-zinc-500 hover:opacity-80"
                }`}
                style={active ? { backgroundColor: c.color, borderColor: c.color } : { borderColor: c.color }}
              >
                {c.name}
              </button>
            );
          })}
          {selectedCats.size > 0 ? (
            <span className="text-xs text-zinc-400">{t("reports.filteredBy", { count: selectedCats.size })}</span>
          ) : null}
        </div>
      )}

      {networth ? (
        <PageCanvas
          canvas={canvas}
          sections={[
            { id: "history", label: t("reports.netWorthHistory"), w: 6, node: history },
            { id: "allocation", label: t("reports.allocation"), w: 6, node: allocationCard },
            { id: "fx", label: t("reports.fxInsights"), w: 12, node: fxCard },
          ]}
        >
          <div className={grid}>
            {history}
            {allocationCard}
          </div>
          {fxCard}
        </PageCanvas>
      ) : null}

      {spending ? (
        <PageCanvas
          canvas={canvas}
          sections={[
            { id: "trends", label: t("reports.categoryTrends"), w: 6, node: trends },
            { id: "income", label: t("reports.incomeSplit"), w: 6, node: incomeCard },
          ]}
        >
          <div className={grid}>
            {trends}
            {incomeCard}
          </div>
        </PageCanvas>
      ) : null}
    </div>
  );
}
