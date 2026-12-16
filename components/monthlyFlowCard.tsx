"use client";

import { useMemo } from "react";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Card, CardHeader } from "@/components/ui";
import { useApp } from "@/lib/data/provider";
import { formatAmount } from "@/lib/domain/currencies";
import { useI18n } from "@/lib/i18n";
import { monthlyFlowOptions } from "@/lib/ui/cardOptions";
import { FlowMonth, ledgerMonths, monthFlows, stepMonth } from "@/lib/ui/monthly";
import { useDashboardLayout } from "@/lib/ui/useDashboardLayout";
import { DashboardData } from "@/lib/useDashboardData";

const tooltipStyle = {
  backgroundColor: "var(--viz-tooltip-bg)",
  border: "1px solid var(--viz-grid)",
  borderRadius: 8,
  fontSize: 12,
};

/**
 * The Monthly cashflow chart's months, as its options ask (lib/ui/cardOptions.ts
 * monthlyFlowOptions): six back or twelve, this one included, what's done
 * or with what's planned (the rest of this month, and anything overdue).
 * All from the one month engine (lib/ui/monthly.ts), so a bar is what Reports
 * → Monthly says about that month; the default is the dashboards' own six
 * months (d.flow), worked out once already.
 */
export function useFlowMonths(d: DashboardData | null): { flow: FlowMonth[]; planned: boolean } | null {
  const { displayCurrency } = useApp();
  const { layout } = useDashboardLayout();
  const options = layout ? monthlyFlowOptions(layout) : { months: 6, planned: false };
  const { months, planned } = options;
  return useMemo(() => {
    if (!d) return null;
    if (months === 6 && !planned) return { flow: d.flow, planned };
    const thisMonth = d.today.slice(0, 7);
    const report = ledgerMonths({
      transactions: d.transactions,
      accounts: d.accounts,
      book: d.book,
      usdPer: d.usdPer,
      display: displayCurrency,
      today: d.today,
      from: stepMonth(thisMonth, -(months - 1)),
      to: thisMonth,
      legacy: d.includeLegacy,
    });
    return { flow: monthFlows(report, planned), planned };
  }, [d, months, planned, displayCurrency]);
}

/** The dashboards' Monthly cashflow card: income against expenses, a bar each a month. */
export function MonthlyFlowCard({ d, variant, className }: { d: DashboardData; variant: "classic" | "v2"; className?: string }) {
  const { t, locale } = useI18n();
  const { displayCurrency } = useApp();
  const data = useFlowMonths(d);
  if (!data) return null;
  const money = (v: number) => formatAmount(v, displayCurrency, locale);
  const title = variant === "classic" ? `${t("dashboard.monthlyFlow")} (${displayCurrency})` : t("dashboard.monthlyFlow");
  return (
    <Card className={className}>
      <CardHeader
        title={
          <span>
            {title}
            {data.planned ? <span className="ml-2 text-xs font-normal text-zinc-500" data-flow-planned>{t("dashboard.flowWithPlanned")}</span> : null}
          </span>
        }
      />
      <div className={variant === "classic" ? "h-64 p-3" : "h-64 p-[var(--ui-card-pad-x)]"} data-flow-months={data.flow.length}>
        <ResponsiveContainer width="100%" height="100%">
          {variant === "classic" ? (
            <BarChart data={data.flow} margin={{ top: 8, right: 12, bottom: 0, left: 8 }} barGap={2}>
              <CartesianGrid stroke="var(--viz-grid)" strokeWidth={1} vertical={false} />
              <XAxis dataKey="month" tick={{ fontSize: 11, fill: "var(--viz-muted)" }} tickLine={false} axisLine={{ stroke: "var(--viz-axis)" }} />
              <YAxis
                tick={{ fontSize: 11, fill: "var(--viz-muted)" }}
                tickLine={false}
                axisLine={false}
                width={70}
                tickFormatter={(v: number) => Intl.NumberFormat(locale, { notation: "compact" }).format(v)}
              />
              <Tooltip contentStyle={tooltipStyle} formatter={(v) => money(Number(v))} cursor={{ fill: "var(--viz-grid)", opacity: 0.4 }} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Bar dataKey="income" name={t("dashboard.income")} fill="var(--viz-series-1)" radius={[4, 4, 0, 0]} maxBarSize={18} />
              <Bar dataKey="expense" name={t("dashboard.expense")} fill="var(--viz-series-2)" radius={[4, 4, 0, 0]} maxBarSize={18} />
            </BarChart>
          ) : (
            <BarChart data={data.flow}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--viz-grid)" vertical={false} />
              <XAxis dataKey="month" stroke="var(--viz-axis)" fontSize={11} tickLine={false} axisLine={false} />
              <YAxis stroke="var(--viz-axis)" fontSize={11} tickLine={false} axisLine={false} width={64} />
              <Tooltip contentStyle={tooltipStyle} formatter={(v) => money(Number(v))} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Bar dataKey="income" name={t("dashboard.income")} fill="var(--viz-series-2)" radius={[3, 3, 0, 0]} />
              <Bar dataKey="expense" name={t("dashboard.expense")} fill="var(--viz-series-3)" radius={[3, 3, 0, 0]} />
            </BarChart>
          )}
        </ResponsiveContainer>
      </div>
    </Card>
  );
}
