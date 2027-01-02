"use client";

import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Card, CardHeader, EmptyState, Spinner } from "@/components/ui";
import { Segmented } from "@/components/pocket/kit";
import { useApp } from "@/lib/data/provider";
import { useAccounts, useRates, useSnapshots, useTransactions } from "@/lib/data/queries";
import { AssetTimeline, assetTimelines, buildRateSeries, totalByMonth } from "@/lib/domain/assetTimeline";
import { Currency, CURRENCY_META, formatAmount } from "@/lib/domain/currencies";
import { goldRatiosOf } from "@/lib/domain/gold";
import { RateHistory } from "@/lib/domain/rateHistory";
import { todayISO } from "@/lib/domain/recurrence";
import { PageCanvas, PageCanvasState } from "@/components/pageCanvas";
import { useI18n } from "@/lib/i18n";
import { ASSETS_MONTHS_KEY, useLocalChoice } from "@/lib/prefs";

const WINDOWS = ["6", "12", "24"] as const;
type Window = (typeof WINDOWS)[number];

const MODES = ["value", "amount"] as const;
type Mode = (typeof MODES)[number];

/** the quote currencies an asset's price move is reported against */
const QUOTES: Currency[] = ["TRY", "USD"];

/** fixed categorical slot per currency, as the net-worth report's donut uses */
const CURRENCY_SLOT: Record<Currency, string> = {
  TRY: "var(--viz-series-1)",
  USD: "var(--viz-series-2)",
  EUR: "var(--viz-series-3)",
  BTC: "var(--viz-series-4)",
  XAU_G: "var(--viz-series-5)",
};
const TOTAL_SLOT = "var(--viz-muted)";

const tooltipStyle = {
  backgroundColor: "var(--viz-tooltip-bg)",
  border: "1px solid var(--viz-grid)",
  borderRadius: 8,
  fontSize: 12,
};

const ESTIMATE_MARK = "≈";

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  return (await res.json()) as T;
}

/**
 * Reports → Assets: each asset you hold, month by month — how much of it you
 * had, what a unit was worth, and which part of the change was money going
 * in or out rather than the price moving (lib/domain/assetTimeline.ts).
 *
 * The amounts come from the ledger, so they're exact. The past rates come
 * from everything the app already knows a past day's rates from: the daily
 * market series of /api/rate-history for TRY, EUR and BTC, every monthly
 * net-worth snapshot, and every completed transaction's frozen fx_snapshot.
 * Gold has no public history source here, so its past rests on your own
 * snapshots, and a month the rates don't reach is marked.
 */
export function AssetsTab({ canvas }: { canvas: PageCanvasState }) {
  const { t, locale } = useI18n();
  const { displayCurrency } = useApp();
  const accounts = useAccounts();
  const transactions = useTransactions();
  const snapshots = useSnapshots();
  const rates = useRates();
  const { value: windowChoice, setValue: setWindow } = useLocalChoice<Window>(ASSETS_MONTHS_KEY, WINDOWS, "12");
  const [mode, setMode] = useState<Mode>("value");
  const [showTotal, setShowTotal] = useState(true);
  const [picked, setPicked] = useState<Currency | null>(null);

  // the daily market series fills in TRY, EUR and BTC for anyone without a
  // year of snapshots yet; a failure just leaves the snapshots to it
  const history = useQuery({
    queryKey: ["rate-history", 365],
    queryFn: () => getJson<RateHistory>("/api/rate-history?days=365"),
    staleTime: 60 * 60_000,
    retry: false,
  });

  const months = Number(windowChoice);
  const today = todayISO();
  const ready = accounts.data && transactions.data && rates.data && !snapshots.isLoading;

  const timelines = useMemo<AssetTimeline[]>(() => {
    if (!accounts.data || !transactions.data || !rates.data) return [];
    const series = buildRateSeries({
      snapshots: snapshots.data,
      transactions: transactions.data,
      history: history.data,
      now: { usdPer: rates.data.usdPer, date: today },
    });
    return assetTimelines({
      accounts: accounts.data,
      transactions: transactions.data,
      series,
      display: displayCurrency,
      months,
      today,
      goldRatios: goldRatiosOf(rates.data),
      quotes: QUOTES,
    });
  }, [accounts.data, transactions.data, snapshots.data, rates.data, history.data, displayCurrency, months, today]);

  if (!ready) return <Spinner />;

  const held = timelines.filter((timeline) => timeline.months.some((m) => m.qty !== 0));
  if (held.length === 0) {
    return (
      <Card>
        <CardHeader title={t("assets.title")} />
        <div className="p-4">
          <EmptyState>{t("assets.empty")}</EmptyState>
        </div>
      </Card>
    );
  }

  const asset = held.find((timeline) => timeline.currency === picked) ?? held[0];
  const list = asset.months.map((m) => m.month);
  const fmt = (v: number) => formatAmount(v, displayCurrency, locale);
  const intl = locale === "tr" ? "tr-TR" : "en-US";
  const compact = (v: number) => Intl.NumberFormat(intl, { notation: "compact" }).format(v);
  const signed = (v: number) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${fmt(Math.abs(v))}`;
  const pct = (v: number) =>
    `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toLocaleString(intl, { maximumFractionDigits: 1 })}%`;
  const tone = (v: number) => (v > 0 ? "text-emerald-600" : v < 0 ? "text-red-600" : "text-zinc-500");
  const name = (currency: Currency) => `${t(`currency.${currency}`)}`;
  const accountName = new Map((accounts.data ?? []).map((a) => [a.id, a.name] as const));
  const unitPrice = (v: number) => `${v.toLocaleString(intl, { maximumFractionDigits: v < 10 ? 4 : 2 })}`;

  // one row per month, a column per asset (value mode) or the asset's own
  // units (amount mode): a gram of gold and a million lira can't share an axis
  const chartData = list.map((month, i) => {
    const row: Record<string, number | string | null> = { month };
    if (mode === "value") {
      for (const timeline of held) row[timeline.currency] = timeline.months[i]?.value ?? null;
    } else {
      row[asset.currency] = asset.months[i]?.qty ?? null;
    }
    return row;
  });
  const totals = new Map(totalByMonth(held).map((p) => [p.month, p.value] as const));
  if (mode === "value" && showTotal && held.length > 1) {
    for (const row of chartData) row.__total = totals.get(String(row.month)) ?? null;
  }

  const anyEstimated = held.some((timeline) => timeline.estimated);

  // the page's sections, each drawn once: in its usual place below, or where Edit layout put it
  const chart = (
    <Card>
      <CardHeader
        title={mode === "value" ? t("assets.chartValue", { currency: displayCurrency }) : t("assets.chartAmount")}
        action={
          <div className="no-print flex flex-wrap items-center gap-2">
            <Segmented<Mode>
              label={t("assets.mode")}
              value={mode}
              options={MODES.map((m) => ({ value: m, label: t(m === "value" ? "assets.modeValue" : "assets.modeAmount") }))}
              onChange={setMode}
              fit
            />
            <Segmented<Window>
              label={t("assets.window")}
              value={windowChoice}
              options={WINDOWS.map((w) => ({ value: w, label: t("assets.months", { count: w }) }))}
              onChange={setWindow}
              fit
            />
          </div>
        }
      />
      <div className="space-y-2 p-3">
        <p className="max-w-3xl text-xs text-zinc-500">{t("assets.intro")}</p>
        {mode === "amount" ? (
          <AssetPicker assets={held} value={asset.currency} onChange={setPicked} label={t("assets.pickAsset")} name={name} />
        ) : held.length > 1 ? (
          <label className="flex cursor-pointer items-center gap-1.5 text-xs text-zinc-500">
            <input
              type="checkbox"
              className="h-4 w-4 accent-teal-600"
              checked={showTotal}
              onChange={(e) => setShowTotal(e.target.checked)}
            />
            {t("assets.total")}
          </label>
        ) : null}
        <div className="h-64">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={chartData} margin={{ top: 8, right: 12, bottom: 0, left: 8 }}>
              <CartesianGrid stroke="var(--viz-grid)" strokeWidth={1} vertical={false} />
              <XAxis dataKey="month" tick={{ fontSize: 11, fill: "var(--viz-muted)" }} tickLine={false} axisLine={{ stroke: "var(--viz-axis)" }} />
              <YAxis
                tick={{ fontSize: 11, fill: "var(--viz-muted)" }}
                tickLine={false}
                axisLine={false}
                width={70}
                tickFormatter={(v: number) => compact(v)}
              />
              <Tooltip
                contentStyle={tooltipStyle}
                formatter={(v, key) =>
                  mode === "value" ? fmt(Number(v)) : formatAmount(Number(v), key === "__total" ? displayCurrency : asset.currency, locale)
                }
              />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              {mode === "value" ? (
                held.map((timeline) => (
                  <Line
                    key={timeline.currency}
                    type="monotone"
                    dataKey={timeline.currency}
                    name={name(timeline.currency)}
                    stroke={CURRENCY_SLOT[timeline.currency]}
                    strokeWidth={2}
                    dot={false}
                    connectNulls
                    isAnimationActive={false}
                    activeDot={{ r: 4 }}
                  />
                ))
              ) : (
                <Line
                  type="monotone"
                  dataKey={asset.currency}
                  name={name(asset.currency)}
                  stroke={CURRENCY_SLOT[asset.currency]}
                  strokeWidth={2}
                  dot={false}
                  connectNulls
                  isAnimationActive={false}
                  activeDot={{ r: 4 }}
                />
              )}
              {mode === "value" && showTotal && held.length > 1 ? (
                <Line
                  type="monotone"
                  dataKey="__total"
                  name={t("assets.total")}
                  stroke={TOTAL_SLOT}
                  strokeWidth={2}
                  strokeDasharray="4 3"
                  dot={false}
                  connectNulls
                  isAnimationActive={false}
                />
              ) : null}
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>
    </Card>
  );
  // what each asset did over the window: the amount, the value, and the split
  const summary = (
    <Card>
      <CardHeader title={t("assets.summary", { count: months, currency: displayCurrency })} />
      <div className="overflow-x-auto p-2">
        <table className="stack-sm sticky-head w-full text-sm tabular-nums">
          <thead>
            <tr className="text-left text-xs text-zinc-400">
              <th className="px-2 py-1 font-medium">{t("assets.asset")}</th>
              <th className="px-2 py-1 text-right font-medium">{t("assets.held")}</th>
              <th className="px-2 py-1 text-right font-medium">{t("assets.value")}</th>
              <th className="px-2 py-1 text-right font-medium">{t("assets.change")}</th>
              <th className="px-2 py-1 text-right font-medium">{t("assets.moneyIn")}</th>
              <th className="px-2 py-1 text-right font-medium">{t("assets.priceMove")}</th>
              {QUOTES.map((quote) => (
                <th key={quote} className="px-2 py-1 text-right font-medium">
                  {t("assets.vs", { quote })}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {held.map((timeline) => {
              const { summary } = timeline;
              const change = summary.endValue != null && summary.startValue != null ? summary.endValue - summary.startValue : null;
              return (
                <tr
                  key={timeline.currency}
                  className="border-t border-zinc-100 dark:border-zinc-800"
                  data-asset={timeline.currency}
                  data-held={summary.endQty}
                  data-value={summary.endValue ?? ""}
                  data-change={change ?? ""}
                  data-flow={summary.endValue != null ? summary.flow : ""}
                  data-reval={summary.endValue != null ? summary.revaluation : ""}
                  data-pct-try={summary.price.TRY?.pct ?? ""}
                  data-pct-usd={summary.price.USD?.pct ?? ""}
                >
                  <td className="px-2 py-1.5 font-medium" data-label={t("assets.asset")}>
                    <span className="flex items-center gap-1.5">
                      <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ backgroundColor: CURRENCY_SLOT[timeline.currency] }} />
                      {name(timeline.currency)}
                      {timeline.estimated ? <span title={t("assets.estimated")}>{ESTIMATE_MARK}</span> : null}
                    </span>
                    {timeline.accountIds.length > 1 ? (
                      <span className="block text-xs font-normal text-zinc-400">
                        {timeline.accountIds.map((id) => accountName.get(id) ?? "—").join(" · ")}
                      </span>
                    ) : null}
                  </td>
                  <td className="px-2 py-1.5 text-right" data-label={t("assets.held")}>
                    {formatAmount(summary.endQty, timeline.currency, locale)}
                    {summary.endQty !== summary.startQty ? (
                      <span className="block text-xs text-zinc-400">{formatAmount(summary.startQty, timeline.currency, locale)} →</span>
                    ) : null}
                  </td>
                  <td className="px-2 py-1.5 text-right font-medium" data-label={t("assets.value")}>
                    {summary.endValue != null ? fmt(summary.endValue) : t("assets.noRate")}
                  </td>
                  <td className={`px-2 py-1.5 text-right font-medium ${change != null ? tone(change) : ""}`} data-label={t("assets.change")}>
                    {change != null ? signed(change) : "—"}
                    {summary.valuePct != null ? <span className="block text-xs font-normal text-zinc-400">{pct(summary.valuePct)}</span> : null}
                  </td>
                  <td className="px-2 py-1.5 text-right" data-label={t("assets.moneyIn")}>
                    {summary.endValue != null ? <span className={tone(summary.flow)}>{signed(summary.flow)}</span> : "—"}
                  </td>
                  <td className="px-2 py-1.5 text-right" data-label={t("assets.priceMove")}>
                    {summary.endValue != null ? <span className={tone(summary.revaluation)}>{signed(summary.revaluation)}</span> : "—"}
                  </td>
                  {QUOTES.map((quote) => {
                    const price = timeline.currency === quote ? undefined : summary.price[quote];
                    return (
                      <td key={quote} className="px-2 py-1.5 text-right" data-label={t("assets.vs", { quote })}>
                        {price ? (
                          <>
                            <span className={tone(price.pct)}>{pct(price.pct)}</span>
                            <span className="block text-xs text-zinc-400">
                              {unitPrice(price.start)} → {unitPrice(price.end)}
                            </span>
                          </>
                        ) : (
                          "—"
                        )}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );
  // one asset, month by month
  const detail = (
    <Card>
      <CardHeader
        title={t("assets.detail", { asset: name(asset.currency) })}
        action={<AssetPicker assets={held} value={asset.currency} onChange={setPicked} label={t("assets.pickAsset")} name={name} />}
      />
      <div className="overflow-x-auto p-2">
        <table className="stack-sm sticky-head w-full text-sm tabular-nums" data-asset-months={asset.currency}>
          <thead>
            <tr className="text-left text-xs text-zinc-400">
              <th className="px-2 py-1 font-medium">{t("assets.month")}</th>
              <th className="px-2 py-1 text-right font-medium">{t("assets.held")}</th>
              <th className="px-2 py-1 text-right font-medium">{`${t("assets.unitPrice")} (${displayCurrency})`}</th>
              <th className="px-2 py-1 text-right font-medium">{t("assets.value")}</th>
              <th className="px-2 py-1 text-right font-medium">{t("assets.change")}</th>
              <th className="px-2 py-1 text-right font-medium">{t("assets.moneyIn")}</th>
              <th className="px-2 py-1 text-right font-medium">{t("assets.priceMove")}</th>
            </tr>
          </thead>
          <tbody>
            {[...asset.months].reverse().map((row) => (
              <tr key={row.month} className="border-t border-zinc-100 dark:border-zinc-800">
                <td className="px-2 py-1.5 font-medium" data-label={t("assets.month")}>
                  {row.month}
                  {row.estimated ? <span title={t("assets.estimated")}> {ESTIMATE_MARK}</span> : null}
                </td>
                <td className="px-2 py-1.5 text-right" data-label={t("assets.held")}>
                  {formatAmount(row.qty, asset.currency, locale)}
                </td>
                <td className="px-2 py-1.5 text-right text-zinc-500" data-label={t("assets.unitPrice")}>
                  {row.price != null ? unitPrice(row.price) : "—"}
                </td>
                <td className="px-2 py-1.5 text-right font-medium" data-label={t("assets.value")}>
                  {row.value != null ? fmt(row.value) : "—"}
                </td>
                <td className={`px-2 py-1.5 text-right ${row.change != null ? tone(row.change) : ""}`} data-label={t("assets.change")}>
                  {row.change != null ? signed(row.change) : "—"}
                </td>
                <td className="px-2 py-1.5 text-right" data-label={t("assets.moneyIn")}>
                  {row.flow != null ? <span className={tone(row.flow)}>{signed(row.flow)}</span> : "—"}
                </td>
                <td className="px-2 py-1.5 text-right" data-label={t("assets.priceMove")}>
                  {row.revaluation != null ? <span className={tone(row.revaluation)}>{signed(row.revaluation)}</span> : "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="space-y-1 px-4 pb-4 text-xs text-zinc-500">
        {asset.summary.endValue == null ? <p>{t("assets.noRateNote", { asset: name(asset.currency) })}</p> : null}
        {anyEstimated ? <p>{t("assets.estimatedNote", { mark: ESTIMATE_MARK })}</p> : null}
      </div>
    </Card>
  );

  return (
    <div className="space-y-4" data-assets>
      <PageCanvas
        canvas={canvas}
        sections={[
          { id: "chart", label: t("assets.title"), w: 12, node: chart },
          { id: "summary", label: t("pageLayout.assetsTable"), w: 12, node: summary },
          { id: "detail", label: t("pageLayout.details"), w: 12, node: detail },
        ]}
      >
        {chart}
        {summary}
        {detail}
      </PageCanvas>
    </div>
  );
}

function AssetPicker({
  assets,
  value,
  onChange,
  label,
  name,
}: {
  assets: AssetTimeline[];
  value: Currency;
  onChange: (c: Currency) => void;
  label: string;
  name: (c: Currency) => string;
}) {
  return (
    <div role="group" aria-label={label} className="no-print flex flex-wrap gap-1.5">
      {assets.map((timeline) => {
        const active = timeline.currency === value;
        return (
          <button
            key={timeline.currency}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(timeline.currency)}
            className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
              active ? "border-teal-500 bg-teal-50 text-teal-700 dark:bg-teal-950 dark:text-teal-300" : "border-[var(--edge)] text-zinc-500 hover:border-teal-500/50"
            }`}
          >
            {CURRENCY_META[timeline.currency].symbol} {name(timeline.currency)}
          </button>
        );
      })}
    </div>
  );
}
