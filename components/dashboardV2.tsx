"use client";

import Link from "next/link";
import { ReactNode, useState } from "react";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { AttentionCard, useAttention } from "@/components/attention";
import { PendingConversions } from "@/components/convertedIncome";
import { AvgSpendCard } from "@/components/avgSpendCard";
import { BudgetsCard } from "@/components/budgetsCard";
import { CardPaymentReminders } from "@/components/cardPaymentReminder";
import { DataCheckNudge } from "@/components/dataCheck";
import { FixedCostsPart, OPTIONAL_CARDS, OptionalCard, OptionalCardId } from "@/components/dashboardCards";
import { DashboardGrid, GridCard } from "@/components/dashboardGrid";
import { AccountsLeftOut } from "@/components/dashboardParts";
import { UpcomingCard, useUpcomingItems } from "@/components/dashboardUpcoming";
import { GoalsCard } from "@/components/goalsCard";
import { GoldLensCard } from "@/components/goldLens";
import { HoldingsSummary } from "@/components/goldHoldings";
import { Button, Card, CardHeader, EmptyState, Figure, Spinner } from "@/components/ui";
import { useApp } from "@/lib/data/provider";
import { formatAmount } from "@/lib/domain/currencies";
import { useDashboardData } from "@/lib/useDashboardData";
import { useI18n } from "@/lib/i18n";
import { useRates } from "@/lib/data/queries";
import { attentionOptions, upcomingOptions } from "@/lib/ui/cardOptions";
import { withoutAttention } from "@/lib/ui/dashboardCards";
import { gridCards, headlineStats, isOnIn, profileLayout } from "@/lib/ui/dashboardGrid";
import { CardId } from "@/lib/ui/dashboardLayout";
import { dashboardAccountRows } from "@/lib/ui/dashboardAccounts";
import { isMixedGold } from "@/lib/ui/pocket/portfolioSections";
import { useDashboardLayout } from "@/lib/ui/useDashboardLayout";
import { useDashboardProfile } from "@/lib/ui/useDashboardProfile";

const tooltipStyle = {
  backgroundColor: "var(--viz-tooltip-bg)",
  border: "1px solid var(--viz-grid)",
  borderRadius: 8,
  fontSize: 12,
};

/**
 * The version-2 dashboard: one hero figure, then the ledger, then what's
 * coming.
 *
 * The v1 grid gave ten cards equal billing, so the number you actually open
 * the app for — what am I worth, and can I spend — competed with a goals
 * widget for attention. Here the headline leads with the supporting figures
 * hanging off it as a rule-separated row, and the rest follows in the order
 * you ask the questions in.
 *
 * The cards sit on a grid you arrange (components/dashboardGrid.tsx, the
 * rules in lib/ui/dashboardGrid.ts): each at its own width and height, packed
 * so nothing leaves a hole, in one of two layouts, the wide screen's or the
 * tablet's and phone's (useDashboardProfile). Edit layout arranges it here;
 * Settings → Dashboard holds both layouts and every option. The headline
 * always shows, and which figures sit under it is one of its options.
 * What needs doing leads, in the Needs attention card (components/
 * attention.tsx); with that card off, as banners above the grid.
 */
export function DashboardV2() {
  const { t, locale } = useI18n();
  const { displayCurrency } = useApp();
  const rates = useRates();
  const d = useDashboardData(displayCurrency);
  const { layout, navHrefs, update } = useDashboardLayout();
  const device = useDashboardProfile();
  const [editing, setEditing] = useState(false);
  const p = layout ? profileLayout(layout, device.profile) : null;
  const upcoming = useUpcomingItems(d, layout, p ? isOnIn(p, "victvs", navHrefs) : false);
  const attention = useAttention(layout);

  if (!d || !layout || !p || !device.loaded) return <Spinner />;

  const money = (n: number) => formatAmount(n, displayCurrency, locale);
  const positive = d.netWorth.total >= 0;

  const live = d.accounts.filter((a) => !a.archived);

  // biggest holding first, cards last: the ledger is for finding a number,
  // not for admiring the order you happened to create accounts in. Every
  // account, less those chosen away in Settings (the totals still count them).
  const accountRows = dashboardAccountRows({ ...d, usdPer: rates.data?.usdPer, display: displayCurrency }, layout.accounts);

  const statFor = (id: CardId) => {
    switch (id) {
      case "safe-to-spend":
        return { id, href: "/reports?tab=timeline", label: t("dashboard.safeToSpend"), value: money(d.safe.total), tone: d.safe.total >= 0 ? "pos" : "neg" };
      case "cc-debt":
        return {
          id,
          href: "/cards",
          label: t("purchases.ccDebtTile"),
          value: money(d.cardsOwed),
          tone: d.cardsOwed > 0 ? "neg" : undefined,
          // the headline is the whole tail; this month's statements are what
          // the cards actually bill now
          note: d.cardsThisMonth.all > 0.005 ? t("purchases.ccThisMonth", { amount: money(d.cardsThisMonth.all) }) : undefined,
        };
      case "victvs":
        return { id, href: "/victvs", label: t("dashboard.unpaidVictvs"), value: formatAmount(d.unpaidVictvs, "USD", locale) };
      default:
        return null;
    }
  };
  const stats = headlineStats(p, navHrefs)
    .map(statFor)
    .filter((s) => s != null) as Array<{ id: string; href: string; label: string; value: string; tone?: "pos" | "neg"; note?: string }>;
  // three sit side by side from sm up; on a phone the third takes a row of its own
  const statGrid = stats.length === 1 ? "grid-cols-1" : stats.length === 2 ? "grid-cols-2" : "grid-cols-2 sm:grid-cols-3";

  const headline = (
    <Card className="h-full">
      <div className="px-[var(--ui-card-pad-x)] py-[calc(var(--ui-card-pad-y)*1.5)]">
        <div
          className="text-[length:var(--ui-head-size)] text-[color:var(--ui-head-color)]"
          style={{
            fontWeight: "var(--ui-head-weight)" as unknown as number,
            letterSpacing: "var(--ui-head-tracking)",
            textTransform: "var(--ui-head-transform)" as React.CSSProperties["textTransform"],
          }}
        >
          {t("dashboard.netWorth")} · {displayCurrency}
        </div>
        <div className="mt-1 flex flex-wrap items-baseline gap-3">
          <Figure size="xl" tone={positive ? undefined : "neg"}>
            {money(d.netWorth.total)}
          </Figure>
          {d.cardsOwed > 0 ? (
            <span className="text-xs text-zinc-500">
              −{money(d.cardsOwed)} {t("purchases.inclInstallments")}
            </span>
          ) : null}
        </div>
        {d.netWorth.skippedAccountIds.length > 0 ? (
          <div className="mt-1 text-xs text-amber-600 dark:text-amber-400">{t("dashboard.skippedAccounts")}</div>
        ) : null}
      </div>
      {stats.length > 0 ? (
        <div className={`grid ${statGrid} divide-x divide-[var(--edge-soft)] border-t border-[var(--edge-soft)]`}>
          {stats.map((s, i) => (
            <HeroStat
              key={s.id}
              id={s.id}
              href={s.href}
              label={s.label}
              value={s.value}
              tone={s.tone}
              note={s.note}
              className={
                stats.length === 3 && i === 2 ? "col-span-2 border-t border-[var(--edge-soft)] sm:col-span-1 sm:border-t-0" : undefined
              }
            />
          ))}
        </div>
      ) : null}
    </Card>
  );

  const accountsCard = (
    <Card className="h-full">
      <CardHeader
        title={t("dashboard.accounts")}
        action={
          <Link href="/accounts" className="text-xs text-teal-600 hover:underline dark:text-teal-400">
            {t("dashboard.seeAll")}
          </Link>
        }
      />
      <div className="divide-y divide-[var(--edge-soft)]">
        {live.length === 0 ? (
          <div className="p-[var(--ui-card-pad-x)]">
            <EmptyState>{t("accounts.empty")}</EmptyState>
          </div>
        ) : (
          accountRows.rows.map(({ account: a, shown, converted, card, balance }) =>
            card ? (
              // a card shows what it's owed, not its ledger balance (lib/domain/cards.ts)
              <LedgerRow
                key={a.id}
                name={a.name}
                meta={t("nav.cards")}
                raw={formatAmount(balance, a.currency, locale)}
                converted={a.currency === displayCurrency ? null : money(converted ?? 0)}
                tone={card.owed > 0.005 ? "neg" : undefined}
              />
            ) : (
              // a gold account holding a mix reads in lira, with what it holds as its label
              <LedgerRow
                key={a.id}
                name={a.name}
                meta={isMixedGold(a) ? <HoldingsSummary holdings={a.holdings!} /> : a.currency === "XAU_G" ? "GOLD g" : a.currency}
                raw={formatAmount(shown.amount, shown.currency, locale)}
                converted={shown.currency === displayCurrency ? null : money(converted ?? 0)}
              />
            )
          )
        )}
      </div>
      <AccountsLeftOut
        hidden={accountRows.hiddenCount}
        empty={accountRows.emptyHidden}
        className="mt-0 border-t border-[var(--edge-soft)] px-[var(--ui-card-pad-x)] py-[var(--ui-row-py)]"
      />
    </Card>
  );

  const flowCard = (
    <Card className="h-full">
      <CardHeader title={t("dashboard.monthlyFlow")} />
      <div className="h-64 p-[var(--ui-card-pad-x)]">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={d.flow}>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--viz-grid)" vertical={false} />
            <XAxis dataKey="month" stroke="var(--viz-axis)" fontSize={11} tickLine={false} axisLine={false} />
            <YAxis stroke="var(--viz-axis)" fontSize={11} tickLine={false} axisLine={false} width={64} />
            <Tooltip contentStyle={tooltipStyle} formatter={(v) => money(Number(v))} />
            <Legend wrapperStyle={{ fontSize: 12 }} />
            <Bar dataKey="income" name={t("dashboard.income")} fill="var(--viz-series-2)" radius={[3, 3, 0, 0]} />
            <Bar dataKey="expense" name={t("dashboard.expense")} fill="var(--viz-series-3)" radius={[3, 3, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </Card>
  );

  // Needs attention can leave while there's nothing to do; with it off, the
  // reminders come back as banners above the grid
  const attentionShown = gridCards(p, navHrefs).includes("attention");
  // Upcoming leaves out what that card already says, unless told not to
  const upcomingOpts = upcomingOptions(layout);
  const upcomingItems =
    upcoming && attention && attentionShown && upcomingOpts.skipAttention
      ? withoutAttention(upcoming, { billIds: attention.bills.map((b) => b.tx.id), cardIds: attention.reminders.map((r) => r.account.id) })
      : upcoming;
  const clear = attention != null && attention.count === 0 && attentionOptions(layout).hideWhenClear;
  // what each card on the grid draws; the stats live in the headline
  const nodes: Partial<Record<CardId, ReactNode>> = {
    attention: <AttentionCard attention={attention} className="h-full" />,
    "net-worth": headline,
    accounts: accountsCard,
    upcoming: upcomingItems ? (
      <UpcomingCard
        d={d}
        items={upcomingItems}
        days={layout.upcomingDays}
        variant="v2"
        className="h-full"
        footer={upcomingOpts.fixedCosts ? <FixedCostsPart d={d} /> : undefined}
      />
    ) : null,
    "monthly-flow": flowCard,
    "gold-lens": <GoldLensCard className="h-full" />,
    budgets: <BudgetsCard className="h-full" />,
    goals: <GoalsCard className="h-full" />,
    "avg-spend": <AvgSpendCard className="h-full" />,
    ...(Object.fromEntries(
      OPTIONAL_CARDS.map((id) => [id, <OptionalCard key={id} id={id} d={d} frame="card" className="h-full" />])
    ) as Record<OptionalCardId, ReactNode>),
  };
  const cards: GridCard[] = gridCards(p, navHrefs)
    .filter((id) => id in nodes && !(id === "attention" && clear && !editing))
    .map((id) => ({ id, node: nodes[id] }));

  return (
    <div className="space-y-[var(--ui-gap)]">
      {/* what needs doing comes before everything else: in its card, or with the card off, as banners */}
      {attentionShown ? null : (
        <>
          {d.paymentReminders.length + d.bills.length > 0 ? (
            <CardPaymentReminders reminders={d.paymentReminders} bills={d.bills} />
          ) : null}
          <DataCheckNudge />
          <PendingConversions />
        </>
      )}

      <div className="flex flex-wrap items-center justify-end gap-2">
        {editing ? (
          <span className="mr-auto text-xs text-zinc-500" data-grid-editing={device.profile}>
            {t("grid.editing", { profile: t(`grid.profile_${device.profile}`) })} · {t("grid.hint")}
          </span>
        ) : null}
        <Button variant={editing ? "primary" : "ghost"} onClick={() => setEditing(!editing)}>
          {editing ? t("layout.done") : `⠿ ${t("layout.edit")}`}
        </Button>
      </div>

      <DashboardGrid cards={cards} layout={layout} profile={device.profile} navHrefs={navHrefs} update={update} editing={editing} />

      {editing ? null : (
        <div className="flex justify-end">
          <Link href="/settings?tab=dashboard" className="text-xs text-teal-600 hover:underline dark:text-teal-400">
            {t("dashboard.customise")} →
          </Link>
        </div>
      )}
    </div>
  );
}

function HeroStat({
  id,
  label,
  value,
  href,
  tone,
  note,
  className,
}: {
  id: string;
  label: string;
  value: string;
  href: string;
  tone?: "pos" | "neg";
  /** a line under the figure: what the headline doesn't say on its own */
  note?: string;
  className?: string;
}) {
  return (
    <Link
      href={href}
      data-card={id}
      className={`block px-[var(--ui-card-pad-x)] py-[var(--ui-card-pad-y)] transition-colors hover:bg-[var(--edge-soft)] ${className ?? ""}`}
    >
      <div className="truncate text-xs text-zinc-500">{label}</div>
      <Figure size="md" tone={tone} className="mt-0.5 block">
        {value}
      </Figure>
      {note ? <div className="mt-0.5 truncate text-xs text-zinc-400">{note}</div> : null}
    </Link>
  );
}

/**
 * One holding. The name is free to be long and the figure is free to be exact,
 * because they're on opposite ends of a row with tabular digits — which is the
 * whole reason columns of money are readable at all.
 */
function LedgerRow({
  name,
  meta,
  raw,
  converted,
  tone,
}: {
  name: string;
  meta: React.ReactNode;
  raw: string;
  converted: string | null;
  tone?: "pos" | "neg";
}) {
  return (
    <div className="flex items-center justify-between gap-3 px-[var(--ui-card-pad-x)] py-[var(--ui-row-py)]">
      <div className="min-w-0">
        <div className="truncate text-sm">{name}</div>
        <div className="truncate text-xs text-zinc-500">{meta}</div>
      </div>
      <div className="shrink-0 text-right">
        <Figure size="sm" tone={tone} className="block">
          {raw}
        </Figure>
        {converted ? <div className="text-xs text-zinc-400 tnum">{converted}</div> : null}
      </div>
    </div>
  );
}
