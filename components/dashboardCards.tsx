"use client";

import Link from "next/link";
import { ReactNode, useMemo, useState } from "react";
import { CardPaymentModal } from "@/components/cardPaymentModal";
import { Money, Section } from "@/components/pocket/kit";
import { AmountPhrase, PaceBar } from "@/components/pocket/paceBar";
import { Card, CardHeader, Spinner } from "@/components/ui";
import { useVictvsForecast, VictvsForecastView } from "@/components/victvsForecast";
import { ChangeLine } from "@/components/history";
import { useApp } from "@/lib/data/provider";
import { useActivity, useLoans, usePurchases, useRates, useSnapshots, useTemplates, useVictvsPayouts } from "@/lib/data/queries";
import { Account } from "@/lib/data/types";
import { chargeAmount } from "@/lib/domain/cards";
import { computeDebtOverview } from "@/lib/domain/debt";
import { addMonthKey } from "@/lib/domain/planner";
import { cardStandings } from "@/lib/domain/purchases";
import { templateProgress } from "@/lib/domain/templateStatus";
import { useI18n } from "@/lib/i18n";
import { RECURRING_HREF } from "@/lib/ui/recurringUrl";
import { cardsDebtOptions, MonthSection, monthOptions, recentOptions, victvsOutlookMonths } from "@/lib/ui/cardOptions";
import { CardId, setMonthBorrowed, setMonthVictvs } from "@/lib/ui/dashboardLayout";
import { useDashboardLayout } from "@/lib/ui/useDashboardLayout";
import { typicalPayoutDay } from "@/lib/domain/timeline";
import { CardPartId, debtHref, MonthItem, monthItems, monthStatements, statementRows, thisMonthSummary, topItems, trendPoints } from "@/lib/ui/dashboardCards";
import { monthlyCommitments } from "@/lib/ui/pocket/commitments";
import { formatRow, formatSigned } from "@/lib/ui/pocket/format";
import { AMOUNT_SLOT, recentRows, RECENT_DAYS } from "@/lib/ui/pocket/homeSections";
import { DashboardData, useDashboardData } from "@/lib/useDashboardData";
import { useFormatDate } from "@/lib/useFormatDate";

/**
 * The dashboards' optional cards, off until turned on in Settings →
 * Dashboard: This month, Card statements, 12-month trend, Debts, Fixed
 * costs, Recent activity and the VICTVS outlook; and the two month
 * browsers, on from the start: Month in & out (a month's ten biggest
 * incomes and expenses) and Statements by month, each stepping a month
 * back or ahead at a time. One body each, drawn in a
 * Card on Classic and version 2 (frame "card") and as a Section on Pocket's
 * Home (frame "section"). The arithmetic is lib/ui/dashboardCards.ts and the
 * domain's own; every figure is a Money, so Pocket's Hide amounts blurs it.
 *
 * A card only mounts while it's on, so what it computes (and the data it
 * asks for: snapshots, loans, templates, the VICTVS forecast) costs nothing
 * while it's off. Buttons and links inside stop their clicks: on Classic the
 * whole card is a link to its page.
 */

/** The dashboards' cards OptionalCard draws, by their catalogue id. */
export type OptionalCardId = Extract<CardId, "month" | "cards-debt" | "trend" | "recent" | "victvs-outlook">;

export const OPTIONAL_CARDS: readonly OptionalCardId[] = ["month", "cards-debt", "trend", "recent", "victvs-outlook"];

/**
 * What OptionalCard can draw: the dashboards' cards, and the parts the merged
 * cards are made of, which Pocket's Home still shows one at a time
 * (lib/ui/pocket/homeSections.ts SECTION_CARD).
 */
export type BodyId = OptionalCardId | CardPartId;

const stop = (e: React.MouseEvent) => e.stopPropagation();
const linkClass = "text-xs text-teal-600 hover:underline dark:text-teal-400";
const muted = "text-xs text-zinc-500 dark:text-zinc-400";

export function OptionalCard({
  id,
  d,
  frame,
  className,
}: {
  id: BodyId;
  d: DashboardData;
  frame: "card" | "section";
  className?: string;
}) {
  const { t } = useI18n();
  const title = t(`dashboard.card_${id}`);
  const body = (() => {
    switch (id) {
      case "month":
        return <MonthBody d={d} />;
      case "cards-debt":
        return <CardsDebtBody d={d} />;
      case "trend":
        return <TrendBody d={d} />;
      case "recent":
        return <RecentCardBody d={d} />;
      case "victvs-outlook":
        return <VictvsOutlookBody />;
      // the parts, one at a time
      case "this-month":
        return <ThisMonthBody d={d} />;
      case "card-statements":
        return <StatementsBody d={d} />;
      case "debt":
        return <DebtBody d={d} />;
      case "commitments":
        return <FixedCostsBody d={d} />;
      case "changes":
        return <ChangesBody />;
      case "month-top":
        return <MonthTopBody d={d} />;
      case "month-statements":
        return <MonthStatementsBody d={d} />;
    }
  })();
  if (frame === "section") {
    return (
      <Section title={title}>
        <div data-optional-card={id}>
          {body}
        </div>
      </Section>
    );
  }
  return (
    <Card className={className}>
      <CardHeader title={title} />
      <div data-optional-card={id} className="p-4">
        {body}
      </div>
    </Card>
  );
}

function Line({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-0.5 text-sm">
      <span className="min-w-0 truncate text-zinc-600 dark:text-zinc-300">{label}</span>
      <span className="shrink-0 font-semibold">{children}</span>
    </div>
  );
}

/* ------------------------------------------------------------ this month */

/** This month against a usual one; `lists`: every line of it under the figures, as the card of its own had. */
function ThisMonthBody({ d, lists = true }: { d: DashboardData; lists?: boolean }) {
  const { t, locale } = useI18n();
  const { displayCurrency } = useApp();
  const m = useMemo(() => thisMonthSummary(d.flow, d.today), [d.flow, d.today]);
  const items = useMemo(
    () =>
      monthItems({
        transactions: d.transactions,
        accounts: d.accounts,
        book: d.book,
        today: d.today,
        usdPer: d.usdPer,
        display: displayCurrency,
        includeLegacy: d.includeLegacy,
      }),
    [d.transactions, d.accounts, d.book, d.today, d.usdPer, d.includeLegacy, displayCurrency]
  );
  if (!m) return <p className={muted}>{t("dashboard.noMonth")}</p>;
  const { incomeAhead, expenseAhead } = items.totals;
  const ahead = incomeAhead > 0.005 || expenseAhead > 0.005;
  return (
    <div className="space-y-2">
      <div>
        <Line label={t("dashboard.income")}>
          <Money amount={m.income} currency={displayCurrency} sign="in" tone={m.income > 0.005 ? "pos" : undefined} />
        </Line>
        <Line label={t("dashboard.expense")}>
          <Money amount={m.expense} currency={displayCurrency} sign="out" />
        </Line>
        <Line
          label={
            <>
              {t("dashboard.kept")}
              {m.savingsRate != null ? (
                <span className="ml-1.5 text-xs text-zinc-400">{t("dashboard.keptRate", { pct: Math.round(m.savingsRate * 100) })}</span>
              ) : null}
            </>
          }
        >
          <Money amount={m.net} currency={displayCurrency} tone={m.net < 0 ? "neg" : "pos"} />
        </Line>
        {/* what's planned for the rest of the month, and where that leaves it */}
        {ahead ? (
          <div data-month-ahead>
            <Line label={t("dashboard.monthAhead")}>
              <span className="flex gap-2">
                <Money amount={incomeAhead} currency={displayCurrency} sign="in" tone={incomeAhead > 0.005 ? "pos" : undefined} />
                <Money amount={expenseAhead} currency={displayCurrency} sign="out" />
              </span>
            </Line>
            <Line label={t("dashboard.monthEnd")}>
              <Money
                amount={m.net + incomeAhead - expenseAhead}
                currency={displayCurrency}
                tone={m.net + incomeAhead - expenseAhead < 0 ? "neg" : "pos"}
              />
            </Line>
          </div>
        ) : null}
        {m.usual ? (
          <p className={`${muted} text-right`}>
            <AmountPhrase text={t("dashboard.usualNet", { amount: AMOUNT_SLOT })} amount={formatSigned(m.usual.net, displayCurrency, locale)} />
          </p>
        ) : null}
      </div>
      {m.pace && m.usual ? (
        <div data-month-pace={m.pace.tone}>
          <p className={`text-xs ${m.pace.tone === "ok" ? "text-zinc-500 dark:text-zinc-400" : "text-amber-700 dark:text-amber-400"}`}>
            {t(m.pace.tone === "ok" ? "dashboard.paceOk" : m.pace.tone === "ahead" ? "dashboard.paceAhead" : "dashboard.paceOver")}
          </p>
          <PaceBar
            name={t("dashboard.expense")}
            spent={m.expense}
            limit={m.usual.expense}
            currency={displayCurrency}
            today={d.today}
          />
        </div>
      ) : null}
      {lists ? (
        <>
          <MonthList title={t("dashboard.income")} items={items.income} kind="income" />
          <MonthList title={t("dashboard.expense")} items={items.expense} kind="expense" />
          <p className={muted}>{t("dashboard.cashBasis")}</p>
        </>
      ) : null}
    </div>
  );
}

/** One side of the month, line by line: what's done, then a fainter line for what's still to come. */
function MonthList({ title, items, kind }: { title: string; items: MonthItem[]; kind: "income" | "expense" }) {
  const { t, locale } = useI18n();
  // the day and the month: the year is this one
  const day = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString(locale === "tr" ? "tr-TR" : "en-GB", { day: "numeric", month: "short" });
  if (items.length === 0) return null;
  return (
    <div data-month-list={kind}>
      <p className="mb-0.5 text-[11px] font-semibold uppercase tracking-wide text-zinc-400">
        {title} <span className="tabular-nums">· {items.length}</span>
      </p>
      <ul className="max-h-64 divide-y divide-[var(--edge-soft)] overflow-y-auto">
        {items.map((i) => (
          <li key={i.key} className={`flex items-baseline gap-2 py-1 text-sm ${i.status === "done" ? "" : "text-zinc-500 dark:text-zinc-400"}`} data-month-item={i.status}>
            <span className="w-12 shrink-0 text-[11px] tabular-nums text-zinc-400">{day(i.date)}</span>
            <span className="min-w-0 flex-1 truncate">
              {i.label}
              {i.status !== "done" ? (
                <span className="ml-1.5 text-[11px] text-zinc-400">{t(i.status === "expected" ? "dashboard.monthExpected" : "dashboard.monthPlanned")}</span>
              ) : null}
            </span>
            <span className="shrink-0 font-medium">
              <Money amount={i.amount} currency={i.currency} sign={kind === "income" ? "in" : "out"} tone={kind === "income" && i.status === "done" ? "pos" : undefined} />
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* -------------------------------------------------------- month browsers */

/** The month a browser shows, as an offset from today's, and the bar that steps it. */
function useMonthStep(today: string) {
  const [offset, setOffset] = useState(0);
  const month = addMonthKey(today.slice(0, 7), offset);
  return { month, offset, setOffset };
}

function MonthStepper({ month, offset, setOffset }: ReturnType<typeof useMonthStep>) {
  const { t, locale } = useI18n();
  const label = new Date(`${month}-01T00:00:00`).toLocaleDateString(locale === "tr" ? "tr-TR" : "en-GB", {
    month: "long",
    year: "numeric",
  });
  const step = (delta: number) => (e: React.MouseEvent) => {
    stop(e);
    setOffset(delta === 0 ? 0 : offset + delta);
  };
  const arrow =
    "flex h-8 w-8 items-center justify-center rounded-full text-zinc-500 hover:bg-[var(--edge-soft)] hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-100";
  return (
    <div className="flex items-center justify-between gap-2" data-month-step={month}>
      <button type="button" onClick={step(-1)} aria-label={t("dashboard.prevMonth")} className={arrow}>
        ‹
      </button>
      <div className="flex min-w-0 items-baseline gap-2">
        <span className="truncate text-sm font-semibold capitalize" aria-live="polite">
          {label}
        </span>
        {offset !== 0 ? (
          <button type="button" onClick={step(0)} className={linkClass}>
            {t("dashboard.backToThisMonth")}
          </button>
        ) : null}
      </div>
      <button type="button" onClick={step(1)} aria-label={t("dashboard.nextMonth")} className={arrow}>
        ›
      </button>
    </div>
  );
}

/** How far ahead Month in & out takes the VICTVS forecast: as far as recurring items are laid out. */
const VICTVS_MONTHS = 13;

/**
 * Month in & out away from the dashboards (Plan → Forecast): the same body,
 * on the dashboards' own derivation, with the same month stepper and the
 * same synced VICTVS switch.
 */
export function MonthInOut() {
  const { displayCurrency } = useApp();
  const d = useDashboardData(displayCurrency);
  if (!d) return <Spinner />;
  return <MonthTopBody d={d} />;
}

/** Month in & out on its own: its month stepper, and its switches in the card. */
function MonthTopBody({ d }: { d: DashboardData }) {
  const nav = useMonthStep(d.today);
  return (
    <div className="space-y-3">
      <MonthStepper {...nav} />
      <InOut d={d} month={nav.month} rows={10} switches />
    </div>
  );
}

/**
 * A month's income and expenses: the totals, and each side's biggest lines
 * (`rows` of them, 0 for all). The VICTVS forecast and borrowed money count
 * as income as the layout says; `switches` puts those two choices in the
 * card itself (in the Month card they're among its options instead).
 */
function InOut({ d, month, rows, switches }: { d: DashboardData; month: string; rows: number; switches: boolean }) {
  const { t } = useI18n();
  const { displayCurrency } = useApp();
  // the VICTVS forecast as income: optional, synced with the layout, and
  // only offered while the VICTVS page is in the menus
  const { layout, navHrefs, update } = useDashboardLayout();
  const victvsOffered = navHrefs.includes("/victvs");
  const withVictvs = victvsOffered && (layout?.monthVictvs ?? false);
  // money borrowed that month as income: off by default, since borrowing
  // isn't earning and the repayment shows up as an expense later
  const withBorrowed = layout?.monthBorrowed ?? false;
  const forecast = useVictvsForecast(withVictvs ? VICTVS_MONTHS : 0);
  const payouts = useVictvsPayouts();
  const victvsLabel = t("dashboard.victvsForecast");
  const victvs = useMemo(
    () =>
      withVictvs && forecast
        ? { cash: forecast.cash, payoutDay: typicalPayoutDay((payouts.data ?? []).map((p) => p.paymentDate)), label: victvsLabel }
        : null,
    [withVictvs, forecast, payouts.data, victvsLabel]
  );
  const items = useMemo(
    () =>
      monthItems({
        transactions: d.transactions,
        accounts: d.accounts,
        book: d.book,
        today: d.today,
        usdPer: d.usdPer,
        display: displayCurrency,
        includeLegacy: d.includeLegacy,
        month,
        victvs,
        includeBorrowed: withBorrowed,
      }),
    [d.transactions, d.accounts, d.book, d.today, d.usdPer, d.includeLegacy, displayCurrency, month, victvs, withBorrowed]
  );
  const { incomeDone, incomeAhead, expenseDone, expenseAhead } = items.totals;
  const income = incomeDone + incomeAhead;
  const expense = expenseDone + expenseAhead;
  const net = income - expense;
  const empty = items.income.length === 0 && items.expense.length === 0;
  return (
    <div className="@container space-y-3">
      {empty ? (
        <p className={muted}>{t("dashboard.nothingInMonth")}</p>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-2 text-center" data-month-totals>
            <div>
              <div className={muted}>{t("dashboard.income")}</div>
              <Money amount={income} currency={displayCurrency} sign="in" tone={income > 0.005 ? "pos" : undefined} className="text-sm font-semibold" />
            </div>
            <div>
              <div className={muted}>{t("dashboard.expense")}</div>
              <Money amount={expense} currency={displayCurrency} sign="out" className="text-sm font-semibold" />
            </div>
            <div>
              <div className={muted}>{t("dashboard.monthNet")}</div>
              <Money amount={net} currency={displayCurrency} tone={net < 0 ? "neg" : "pos"} className="text-sm font-semibold" />
            </div>
          </div>
          {/* side by side once the card is wide enough for a label to read, else one under the other */}
          <div className="grid gap-3 @2xl:grid-cols-2 @2xl:gap-6">
            <TopList title={t("dashboard.income")} items={items.income} kind="income" limit={rows} />
            <TopList title={t("dashboard.expense")} items={items.expense} kind="expense" limit={rows} />
          </div>
          <p className={muted}>{t("dashboard.cashBasis")}</p>
        </>
      )}
      {layout && switches ? (
        // a click here is the card's own, not Classic's whole-card link
        <div className="flex flex-wrap gap-x-4 gap-y-1" onClick={stop}>
          {victvsOffered ? (
            <label className="flex w-fit items-center gap-2 text-xs text-zinc-600 dark:text-zinc-300">
              <input
                type="checkbox"
                role="switch"
                checked={withVictvs}
                onChange={(e) => update((l) => setMonthVictvs(l, e.target.checked))}
                className="h-4 w-4 accent-teal-600"
                data-month-victvs
              />
              {t("dashboard.includeVictvs")}
            </label>
          ) : null}
          <label
            className="flex w-fit items-center gap-2 text-xs text-zinc-600 dark:text-zinc-300"
            title={t("dashboard.includeBorrowedHint")}
          >
            <input
              type="checkbox"
              role="switch"
              checked={withBorrowed}
              onChange={(e) => update((l) => setMonthBorrowed(l, e.target.checked))}
              className="h-4 w-4 accent-teal-600"
              data-month-borrowed
            />
            {t("dashboard.includeBorrowed")}
          </label>
        </div>
      ) : null}
    </div>
  );
}

const ITEM_TAG = {
  planned: "dashboard.monthPlanned",
  expected: "dashboard.monthExpected",
  forecast: "dashboard.monthForecast",
} as const;

/** One side of the month: its `limit` biggest lines (all, with 0), and what the rest come to. */
function TopList({ title, items, kind, limit }: { title: string; items: MonthItem[]; kind: "income" | "expense"; limit: number }) {
  const { t, locale } = useI18n();
  const { displayCurrency } = useApp();
  const { top, rest } = useMemo(() => topItems(items, limit > 0 ? limit : items.length), [items, limit]);
  const day = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString(locale === "tr" ? "tr-TR" : "en-GB", { day: "numeric", month: "short" });
  return (
    <div data-top-list={kind} className="min-w-0">
      <p className="mb-0.5 text-[11px] font-semibold uppercase tracking-wide text-zinc-400">
        {title}
        {items.length > 0 ? (
          <span className="tabular-nums normal-case">
            {" "}
            · {rest.count > 0 ? t("dashboard.topOf", { shown: top.length, count: items.length }) : items.length}
          </span>
        ) : null}
      </p>
      {items.length === 0 ? <p className={muted}>—</p> : null}
      <ul className="divide-y divide-[var(--edge-soft)]">
        {top.map((i) => (
          <li key={i.key} className={`flex items-baseline gap-2 py-1 text-sm ${i.status === "done" ? "" : "text-zinc-500 dark:text-zinc-400"}`} data-month-item={i.status}>
            <span className="w-12 shrink-0 text-[11px] tabular-nums text-zinc-400">{day(i.date)}</span>
            <span className="min-w-0 flex-1 truncate" title={i.label}>
              {i.label}
              {i.status !== "done" ? (
                <span className="ml-1.5 text-[11px] text-zinc-400">{t(ITEM_TAG[i.status])}</span>
              ) : null}
              {/* borrowed money is in the list only because the switch asked:
                  say so, so the income figure isn't read as earnings */}
              {i.borrowed ? <span className="ml-1.5 text-[11px] text-zinc-400">{t("dashboard.monthBorrowed")}</span> : null}
            </span>
            <span className="shrink-0 font-medium">
              <Money amount={i.amount} currency={i.currency} sign={kind === "income" ? "in" : "out"} tone={kind === "income" && i.status === "done" ? "pos" : undefined} />
            </span>
          </li>
        ))}
      </ul>
      {rest.count > 0 ? (
        <p className={`${muted} mt-0.5 flex justify-between gap-2`}>
          <span>{t("dashboard.restN", { count: rest.count })}</span>
          <Money amount={rest.value} currency={displayCurrency} sign={kind === "income" ? "in" : "out"} />
        </p>
      ) : null}
    </div>
  );
}

/** Statements by month on its own, with its month stepper. */
function MonthStatementsBody({ d }: { d: DashboardData }) {
  const nav = useMonthStep(d.today);
  return (
    <div className="space-y-3">
      <MonthStepper {...nav} />
      <MonthStatementsList d={d} month={nav.month} />
    </div>
  );
}

/** Every card's statement for one month, paid, planned or expected, and their total. */
function MonthStatementsList({ d, month }: { d: DashboardData; month: string }) {
  const { t, locale } = useI18n();
  const { displayCurrency } = useApp();
  const { rows, totals } = useMemo(
    () => monthStatements({ accounts: d.accounts, book: d.book, today: d.today, month, usdPer: d.usdPer, display: displayCurrency }),
    [d.accounts, d.book, d.today, d.usdPer, displayCurrency, month]
  );
  const day = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString(locale === "tr" ? "tr-TR" : "en-GB", { day: "numeric", month: "short" });
  const tag = { paid: "dashboard.statementPaid", planned: "dashboard.monthPlanned", expected: "dashboard.monthExpected" } as const;
  return (
    <div className="space-y-3">
      {rows.length === 0 ? (
        <p className={muted}>{t("dashboard.noStatementsMonth")}</p>
      ) : (
        <>
          <div data-statements-total>
            <div className={muted}>{t("dashboard.statementsTotal")}</div>
            <Money amount={totals.all} currency={displayCurrency} sign="out" className="text-2xl font-bold" />
            {totals.paid > 0.005 && totals.toPay > 0.005 ? (
              <p className={`${muted} tabular-nums`}>
                {t("dashboard.statementsPaid")} <Money amount={totals.paid} currency={displayCurrency} sign="none" /> ·{" "}
                {t("dashboard.statementsToPay")} <Money amount={totals.toPay} currency={displayCurrency} sign="none" />
              </p>
            ) : null}
          </div>
          <ul className="divide-y divide-[var(--edge-soft)]">
            {rows.map((r) => (
              <li
                key={r.account.id}
                data-month-statement={r.status}
                className={`flex items-baseline gap-2 py-1 text-sm ${r.status === "paid" ? "" : "text-zinc-500 dark:text-zinc-400"}`}
              >
                <span className="w-12 shrink-0 text-[11px] tabular-nums text-zinc-400">{r.date ? day(r.date) : ""}</span>
                <span className="min-w-0 flex-1 truncate">
                  {r.account.name}
                  <span className="ml-1.5 text-[11px] text-zinc-400">{t(tag[r.status])}</span>
                </span>
                <span className="shrink-0 font-medium">
                  <Money amount={r.amount} currency={r.account.currency} sign="out" />
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

/* ------------------------------------------------------- card statements */

/** Each card's statement now: what's due and when, `limit` the share of its limit used, `ahead` its next statements. */
function StatementsBody({ d, limit = true, ahead = true }: { d: DashboardData; limit?: boolean; ahead?: boolean }) {
  const { t, locale } = useI18n();
  const [paying, setPaying] = useState<Account | null>(null);
  const rows = useMemo(
    () =>
      statementRows({
        standings: cardStandings(d.accounts, d.book, d.today),
        book: d.book,
        today: d.today,
        duePayments: d.duePayments,
      }),
    [d.accounts, d.book, d.today, d.duePayments]
  );
  const monthName = (m: string) =>
    new Date(`${m}-01T00:00:00`).toLocaleDateString(locale === "tr" ? "tr-TR" : "en-GB", { month: "short" });
  const covers = paying ? d.book.wouldCover(paying.id, d.today.slice(0, 7)) : [];

  const due = (days: number | null, paid: boolean) =>
    paid
      ? t("dashboard.paidThisMonth")
      : days == null
        ? t("dashboard.noPayDay")
        : days === 0
          ? t("dashboard.dueToday")
          : days < 0
            ? t("dashboard.dueLate", { count: -days })
            : t("dashboard.dueIn", { count: days });

  return (
    <div className="space-y-3">
      {rows.active.length === 0 ? <p className={muted}>{t("dashboard.noStatements")}</p> : null}
      {rows.active.map(({ account, standing, figure, next }) => {
        const used = limit && account.creditLimit ? Math.min(1, Math.max(0, standing.owed / account.creditLimit)) : null;
        return (
          <div key={account.id} data-statement={account.name} className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="truncate text-sm font-medium">{account.name}</div>
                <div className={muted}>{due(standing.daysToDue, standing.paidThisMonth)}</div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <Money amount={figure.amount} currency={account.currency} sign="out" className="text-sm font-semibold" />
                {figure.amount > 0.005 && !standing.paidThisMonth ? (
                  <button
                    type="button"
                    onClick={(e) => {
                      stop(e);
                      setPaying(account);
                    }}
                    aria-label={t("pocket.home.payCard", { name: account.name })}
                    className="flex h-11 min-w-11 items-center justify-center"
                  >
                    <span className="flex h-8 items-center rounded-full bg-teal-600 px-3 text-xs font-semibold text-white hover:bg-teal-700 dark:bg-teal-500 dark:text-zinc-950">
                      {t("pocket.home.pay")}
                    </span>
                  </button>
                ) : null}
              </div>
            </div>
            {used != null ? (
              <div
                role="meter"
                aria-label={t("dashboard.limitUsed", { pct: Math.round(used * 100) })}
                aria-valuenow={Math.round(used * 100)}
                aria-valuemin={0}
                aria-valuemax={100}
                className="h-1.5 overflow-hidden rounded-full bg-[var(--edge-soft)]"
              >
                <div className={`h-full rounded-full ${used > 0.9 ? "bg-red-500" : "bg-teal-600"}`} style={{ width: `${used * 100}%` }} />
              </div>
            ) : null}
            {ahead && next.length > 0 ? (
              <p className={`${muted} tabular-nums`}>
                {next.map((n, i) => (
                  <span key={n.month}>
                    {i > 0 ? " · " : null}
                    {monthName(n.month)} <Money amount={n.total} currency={account.currency} sign="none" />
                  </span>
                ))}
              </p>
            ) : null}
          </div>
        );
      })}
      {rows.idle.length > 0 ? <p className={muted}>{t("dashboard.idleCards", { count: rows.idle.length })}</p> : null}
      <div onClick={stop}>
        <CardPaymentModal
          card={paying}
          suggested={Math.max(0, covers.reduce((sum, c) => sum + chargeAmount(c), 0))}
          covers={covers}
          onClose={() => setPaying(null)}
        />
      </div>
    </div>
  );
}

/* ----------------------------------------------------------------- trend */

function TrendBody({ d }: { d: DashboardData }) {
  const { t, locale } = useI18n();
  const { displayCurrency } = useApp();
  const snapshots = useSnapshots();
  const rates = useRates();
  const usdPer = rates.data?.usdPer;
  const trend = useMemo(
    () =>
      snapshots.data && usdPer
        ? trendPoints({ snapshots: snapshots.data, now: d.netWorth.total, usdPer, display: displayCurrency, today: d.today })
        : null,
    [snapshots.data, usdPer, d.netWorth.total, displayCurrency, d.today]
  );
  if (!trend) return <Spinner />;

  const values = trend.points.map((p) => p.value);
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const span = hi - lo || 1;
  const W = 300;
  const H = 64;
  const x = (i: number) => (trend.points.length === 1 ? W / 2 : (i / (trend.points.length - 1)) * W);
  const y = (v: number) => H - 4 - ((v - lo) / span) * (H - 8);
  const monthName = (m: string) =>
    m === "now"
      ? t("dashboard.now")
      : new Date(`${m}-01T00:00:00`).toLocaleDateString(locale === "tr" ? "tr-TR" : "en-GB", { month: "short", year: "2-digit" });

  return (
    <div className="space-y-2">
      <div className="flex items-baseline justify-between gap-2">
        <Money amount={d.netWorth.total} currency={displayCurrency} className="text-xl font-bold" />
        {trend.change != null ? (
          <span className={`text-xs ${trend.change < 0 ? "text-red-600 dark:text-red-400" : "text-emerald-600 dark:text-emerald-400"}`}>
            <AmountPhrase
              text={t("dashboard.sinceSnapshot", { amount: AMOUNT_SLOT })}
              amount={formatSigned(trend.change, displayCurrency, locale, trend.change < 0 ? "auto" : "in")}
            />
          </span>
        ) : null}
      </div>
      {trend.points.length > 1 ? (
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="h-16 w-full"
          preserveAspectRatio="none"
          role="img"
          aria-label={trend.points.map((p) => monthName(p.month)).join(", ")}
        >
          <polyline
            fill="none"
            stroke="var(--viz-series-1)"
            strokeWidth={2}
            vectorEffect="non-scaling-stroke"
            points={trend.points.map((p, i) => `${x(i)},${y(p.value)}`).join(" ")}
          />
          <circle cx={x(trend.points.length - 1)} cy={y(trend.points.at(-1)!.value)} r={3} fill="var(--viz-series-1)" />
        </svg>
      ) : null}
      {trend.points.length > 1 ? (
        <div className={`flex justify-between ${muted}`}>
          <span>{monthName(trend.points[0].month)}</span>
          {trend.overPeriod != null ? (
            <span>
              <AmountPhrase
                text={t("dashboard.overPeriod", { amount: AMOUNT_SLOT })}
                amount={formatSigned(trend.overPeriod, displayCurrency, locale, trend.overPeriod < 0 ? "auto" : "in")}
              />
            </span>
          ) : null}
          <span>{t("dashboard.now")}</span>
        </div>
      ) : (
        <p className={muted}>{t("dashboard.firstPoint")}</p>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ debt */

function DebtBody({ d }: { d: DashboardData }) {
  const { t } = useI18n();
  const { displayCurrency } = useApp();
  const fmtDate = useFormatDate();
  const loans = useLoans();
  const purchases = usePurchases();
  const rates = useRates();
  const usdPer = rates.data?.usdPer;
  const debt = useMemo(
    () =>
      loans.data && usdPer
        ? computeDebtOverview({
            loans: loans.data,
            accounts: d.accounts,
            balances: d.balances,
            transactions: d.transactions,
            usdPer,
            display: displayCurrency,
            today: d.today,
            purchases: purchases.data,
          })
        : null,
    [loans.data, purchases.data, usdPer, d.accounts, d.balances, d.transactions, displayCurrency, d.today]
  );
  if (!debt) return <Spinner />;
  const owed = debt.items.some((i) => i.direction === "owe");
  if (!owed && debt.lentInDisplay <= 0) return <p className={muted}>{t("dashboard.noDebt")}</p>;
  const target = debt.avalancheTarget;
  return (
    <div className="space-y-1">
      {owed ? (
        <Line label={t("dashboard.debtTotal")}>
          <Money amount={debt.totalInDisplay} currency={displayCurrency} sign="out" />
        </Line>
      ) : (
        <p className={muted}>{t("dashboard.noDebt")}</p>
      )}
      {debt.lentInDisplay > 0 ? (
        <Line label={t("debts.owedToYou")}>
          <Money amount={debt.lentInDisplay} currency={displayCurrency} sign="in" />
        </Line>
      ) : null}
      {debt.debtFreeDate ? <p className={muted}>{t("dashboard.debtFree", { date: fmtDate(debt.debtFreeDate) })}</p> : null}
      {target ? (
        <Link href={target.kind === "loan" ? debtHref(target.id) : "/cards"} onClick={stop} className={`block ${linkClass}`}>
          {t("dashboard.payFirst", { name: target.name })} →
        </Link>
      ) : null}
    </div>
  );
}

/* ----------------------------------------------------------- commitments */

/** What the recurring items take and bring in a month, the next one, and any to confirm (Upcoming's fixed-costs line). */
export function FixedCostsBody({ d }: { d: DashboardData }) {
  const { t } = useI18n();
  const { displayCurrency } = useApp();
  const fmtDate = useFormatDate();
  const templates = useTemplates();
  const rates = useRates();
  const usdPer = rates.data?.usdPer;
  const result = useMemo(() => {
    if (!templates.data) return null;
    const progressById = new Map(templates.data.map((tpl) => [tpl.id, templateProgress(tpl, d.transactions, d.today)]));
    const accountsById = new Map(d.accounts.map((a) => [a.id, a]));
    return {
      totals: monthlyCommitments({ templates: templates.data, progressById, accountsById, usdPer, display: displayCurrency }),
      toConfirm: [...progressById.values()].filter((p) => p.status === "toConfirm").length,
    };
  }, [templates.data, d.transactions, d.today, d.accounts, usdPer, displayCurrency]);
  if (!result) return <Spinner />;
  const { totals, toConfirm } = result;
  return (
    <div className="space-y-1">
      <Line label={t("dashboard.perMonthOut")}>
        <Money amount={totals.out} currency={displayCurrency} sign="out" />
      </Line>
      <Line label={t("dashboard.perMonthIn")}>
        <Money amount={totals.in} currency={displayCurrency} sign="in" tone={totals.in > 0.005 ? "pos" : undefined} />
      </Line>
      {totals.next ? <p className={muted}>{t("dashboard.nextCommitment", { name: totals.next.name, date: fmtDate(totals.next.due) })}</p> : null}
      {toConfirm > 0 ? (
        <Link
          href={RECURRING_HREF.bills}
          onClick={stop}
          className="inline-flex rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800 hover:underline dark:bg-amber-950 dark:text-amber-200"
        >
          {t("dashboard.toConfirmN", { count: toConfirm })} →
        </Link>
      ) : null}
    </div>
  );
}

/* ---------------------------------------------------------------- recent */

/** The last five changes to anything (lib/data/activityLog.ts). */
function ChangesBody() {
  const { t } = useI18n();
  const activity = useActivity();
  const entries = (activity.data ?? []).slice(0, 5);
  if (entries.length === 0) return <p className="text-sm text-zinc-500">{t("history.empty")}</p>;
  return (
    <ul className="space-y-2">
      {entries.map((e) => (
        <li key={e.id}>
          <ChangeLine entry={e} />
        </li>
      ))}
    </ul>
  );
}

function RecentBody({ d, days = RECENT_DAYS }: { d: DashboardData; days?: number }) {
  const { t, locale } = useI18n();
  const fmtDate = useFormatDate();
  const accountsById = useMemo(() => new Map(d.accounts.map((a) => [a.id, a])), [d.accounts]);
  const rows = useMemo(() => recentRows(d.transactions, d.book, accountsById, d.today, { days }), [d.transactions, d.book, accountsById, d.today, days]);
  if (rows.length === 0) return <p className={muted}>{t("dashboard.nothingRecent", { count: days })}</p>;
  return (
    <ul className="divide-y divide-[var(--edge-soft)]">
      {rows.map((tx) => {
        const account = accountsById.get(tx.accountId)!;
        return (
          <li key={tx.id} className="flex items-center justify-between gap-3 py-1.5">
            <div className="min-w-0">
              <div className="truncate text-sm">{tx.description || account.name}</div>
              <div className={muted}>
                {account.name} · <span className="tabular-nums">{fmtDate(tx.dueDate)}</span>
              </div>
            </div>
            <span
              data-amount
              className={`shrink-0 text-sm font-semibold tabular-nums ${tx.direction === "income" ? "text-emerald-600 dark:text-emerald-400" : ""}`}
            >
              {formatRow(tx.direction, tx.amount, account.currency, locale)}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/* --------------------------------------------------------- VICTVS outlook */

function VictvsOutlookBody() {
  const { layout } = useDashboardLayout();
  const months = layout ? victvsOutlookMonths(layout) : 3;
  const forecast = useVictvsForecast(months);
  if (!forecast) return <Spinner />;
  return <VictvsForecastView forecast={forecast} rows={months} />;
}

/** Upcoming's fixed-costs line, under its list (what the Fixed costs card was). */
export function FixedCostsPart({ d }: { d: DashboardData }) {
  const { t } = useI18n();
  return (
    <section data-upcoming-fixed>
      <PartTitle>{t("dashboard.fixedCostsTitle")}</PartTitle>
      <FixedCostsBody d={d} />
    </section>
  );
}

/* --------------------------------------------------- the merged cards */

/** A small heading over one part of a merged card. */
function PartTitle({ children }: { children: ReactNode }) {
  return <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-zinc-400">{children}</p>;
}

/**
 * Month: one month, stepped back or ahead, in the parts its options keep
 * (lib/ui/cardOptions.ts monthOptions): its pace against a usual month (this
 * month only), its income and expenses, and its card statements.
 */
function MonthBody({ d }: { d: DashboardData }) {
  const { t } = useI18n();
  const { layout } = useDashboardLayout();
  const nav = useMonthStep(d.today);
  const options = layout ? monthOptions(layout) : null;
  if (!options) return <Spinner />;
  const on = (section: MonthSection) => options.sections.includes(section);
  // pace is against the month under way; another month has nothing to pace
  const pace = on("pace") && nav.offset === 0;
  return (
    <div className="space-y-4">
      <MonthStepper {...nav} />
      {pace ? (
        <section data-month-section="pace">
          <PartTitle>{t("dashboard.section_pace")}</PartTitle>
          <ThisMonthBody d={d} lists={false} />
        </section>
      ) : null}
      {on("inout") ? (
        <section data-month-section="inout">
          {pace ? <PartTitle>{t("dashboard.section_inout")}</PartTitle> : null}
          <InOut d={d} month={nav.month} rows={options.rows} switches={false} />
        </section>
      ) : null}
      {on("statements") ? (
        <section data-month-section="statements" className={on("inout") || pace ? "border-t border-[var(--edge-soft)] pt-3" : undefined}>
          <PartTitle>{t("dashboard.section_statements")}</PartTitle>
          <MonthStatementsList d={d} month={nav.month} />
        </section>
      ) : null}
    </div>
  );
}

/**
 * Cards & debt: each card's statement (with or without its limit and the
 * months ahead), and what's owed in all with the debt-free date, as its
 * options keep them (cardsDebtOptions). The debt part follows the Portfolio,
 * where debts live: out of the menus, it goes.
 */
function CardsDebtBody({ d }: { d: DashboardData }) {
  const { t } = useI18n();
  const { layout, navHrefs } = useDashboardLayout();
  const options = layout ? cardsDebtOptions(layout) : null;
  if (!options) return <Spinner />;
  const debt = options.sections.includes("debt") && navHrefs.includes("/accounts");
  // with only the debt part chosen and the Portfolio out of the menus, the statements stand in
  const statements = options.sections.includes("statements") || !debt;
  return (
    <div className="space-y-4">
      {statements ? (
        <section data-cards-section="statements">
          {debt ? <PartTitle>{t("dashboard.section_cardStatements")}</PartTitle> : null}
          <StatementsBody d={d} limit={options.limit} ahead={options.ahead} />
        </section>
      ) : null}
      {debt ? (
        <section data-cards-section="debt" className={statements ? "border-t border-[var(--edge-soft)] pt-3" : undefined}>
          <PartTitle>{t("dashboard.section_debt")}</PartTitle>
          <DebtBody d={d} />
        </section>
      ) : null}
    </div>
  );
}

/** Recent: money that moved in the last days and the last edits, as its options keep them (recentOptions). */
function RecentCardBody({ d }: { d: DashboardData }) {
  const { t } = useI18n();
  const { layout } = useDashboardLayout();
  const options = layout ? recentOptions(layout) : null;
  if (!options) return <Spinner />;
  const money = options.sections.includes("money");
  const edits = options.sections.includes("edits");
  return (
    <div className="space-y-4">
      {money ? (
        <section data-recent-section="money">
          {edits ? <PartTitle>{t("dashboard.section_money")}</PartTitle> : null}
          <RecentBody d={d} days={options.days} />
        </section>
      ) : null}
      {edits ? (
        <section data-recent-section="edits" className={money ? "border-t border-[var(--edge-soft)] pt-3" : undefined}>
          {money ? <PartTitle>{t("dashboard.section_edits")}</PartTitle> : null}
          <ChangesBody />
        </section>
      ) : null}
    </div>
  );
}
