"use client";

import Link from "next/link";
import { ReactNode, useMemo, useRef, useState } from "react";
import { useDebtCalendar, useMilestoneLog } from "@/components/milestoneOffers";
import { PageCanvas, PageLayoutButton, usePageCanvas } from "@/components/pageCanvas";
import { FlagGlyph } from "@/components/timelineParts";
import { Badge, Button, Card, CardHeader, Spinner } from "@/components/ui";
import { useAccounts, useLoans, usePurchases, useTransactions } from "@/lib/data/queries";
import { Currency, formatAmount } from "@/lib/domain/currencies";
import { computeDebtOverview } from "@/lib/domain/debt";
import { DebtPayment, Milestone, monthCells, monthTotals } from "@/lib/domain/debtCalendar";
import { UsdPerMap } from "@/lib/domain/fx";
import { addMonthsClamped } from "@/lib/domain/recurrence";
import { useI18n } from "@/lib/i18n";
import { usePocketFlag } from "@/lib/ui/pocket/prefs";
import { monthLabel } from "@/lib/ui/pocket/dayGroups";
import { loanHref } from "@/lib/ui/portfolioUrl";
import { milestoneHref } from "@/lib/ui/timeline";
import { useFormatDate } from "@/lib/useFormatDate";

/** Recurring items among the milestones: on unless turned off; kept on the device. */
const RECURRING_KEY = "renovator-debtcal-recurring";

/** Payments named in a day's square before "+N more". */
const PER_DAY = 2;

/**
 * Plan → Debt calendar (/planner?tab=debts): what you owe, by the day.
 *
 * - The calendar: a month of payments (loan instalments and card statements,
 *   lib/domain/debtCalendar.ts), paid, to pay and late, with a flag on the
 *   day a debt finishes. It opens on this month with today ringed; Today
 *   leads back from any other. Under it the month's payments, or one day's
 *   when you pick it.
 * - The milestones: every loan, taksit and recurring item with an end, in
 *   the order they finish, with how far along each is and what it frees.
 *   Picking a date turns the calendar to it. A finished one can be written
 *   to the journal.
 */
export function DebtCalendarTab({ tabs, heading = true }: { tabs: ReactNode; heading?: boolean }) {
  const { t } = useI18n();
  const canvas = usePageCanvas("debt-calendar");
  const { payments, milestones, lookup, loading } = useDebtCalendar();
  const { today, display, usdPer } = lookup;
  const thisMonth = today.slice(0, 7);
  const [month, setMonth] = useState(thisMonth);
  const [day, setDay] = useState<string | null>(null);
  const calendarRef = useRef<HTMLDivElement | null>(null);

  const show = (date: string) => {
    setMonth(date.slice(0, 7));
    setDay(date);
    calendarRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  };

  const calendar = (
    <div ref={calendarRef} className="scroll-mt-28">
      <MonthCalendar
        payments={payments}
        milestones={milestones}
        month={month}
        day={day}
        today={today}
        display={display}
        usdPer={usdPer}
        onMonth={(m) => {
          setMonth(m);
          setDay(null);
        }}
        onDay={setDay}
      />
    </div>
  );
  const list = <MilestoneList milestones={milestones} today={today} onShow={show} />;

  return (
    <div className="mx-auto max-w-7xl space-y-4" data-debt-calendar>
      {heading ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-xl font-bold">{t("nav.planner")}</h1>
          <PageLayoutButton canvas={canvas} />
        </div>
      ) : null}
      {tabs}
      {loading ? (
        <Spinner />
      ) : (
        <PageCanvas
          canvas={canvas}
          sections={[
            { id: "calendar", label: t("debtCal.calendar"), w: 8, node: calendar },
            { id: "milestones", label: t("debtCal.milestones"), w: 4, node: list },
          ]}
        >
          <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
            {calendar}
            {list}
          </div>
        </PageCanvas>
      )}
    </div>
  );
}

const intlOf = (locale: string) => (locale === "tr" ? "tr-TR" : "en-GB");

const TONE: Record<DebtPayment["status"], string> = {
  paid: "bg-[var(--edge-soft)] text-zinc-500 dark:text-zinc-400",
  planned: "bg-teal-50 text-teal-800 dark:bg-teal-950 dark:text-teal-200",
  overdue: "bg-red-50 text-red-700 dark:bg-red-950 dark:text-red-200",
};
const DOT: Record<DebtPayment["status"], string> = {
  paid: "bg-zinc-400 dark:bg-zinc-500",
  planned: "bg-teal-600 dark:bg-teal-400",
  overdue: "bg-red-600 dark:bg-red-400",
};

function MonthCalendar({
  payments,
  milestones,
  month,
  day,
  today,
  display,
  usdPer,
  onMonth,
  onDay,
}: {
  payments: DebtPayment[];
  milestones: Milestone[];
  month: string;
  day: string | null;
  today: string;
  display: Currency;
  usdPer: UsdPerMap | undefined;
  onMonth: (month: string) => void;
  onDay: (day: string | null) => void;
}) {
  const { t, locale } = useI18n();
  const fmtDate = useFormatDate();
  const { byDay, endsOn } = useMemo(() => {
    const byDay = new Map<string, DebtPayment[]>();
    for (const p of payments) byDay.set(p.date, [...(byDay.get(p.date) ?? []), p]);
    const endsOn = new Map<string, Milestone[]>();
    // the debts only: a recurring item's end is on the list, but it isn't paid here
    for (const m of milestones) if (m.what !== "template") endsOn.set(m.date, [...(endsOn.get(m.date) ?? []), m]);
    return { byDay, endsOn };
  }, [payments, milestones]);

  const cells = monthCells(month);
  const thisMonth = today.slice(0, 7);
  const step = (by: number) => onMonth(addMonthsClamped(`${month}-01`, by).slice(0, 7));
  const totals = monthTotals(payments, month, display, usdPer);
  const money = (v: number) => formatAmount(v, display, locale);
  const compact = (p: DebtPayment) =>
    new Intl.NumberFormat(intlOf(locale), { style: "currency", currency: p.currency === "BTC" || p.currency === "XAU_G" ? "USD" : p.currency, currencyDisplay: "narrowSymbol", notation: "compact", maximumFractionDigits: 1 }).format(p.amount);
  const weekday = (date: string) =>
    new Intl.DateTimeFormat(intlOf(locale), { weekday: "short", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));
  const inView = (date: string) => (day ? date === day : date.slice(0, 7) === month);
  const listed = payments.filter((p) => inView(p.date));
  const ending = [...endsOn].filter(([date]) => inView(date)).flatMap(([, ms]) => ms);

  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--edge-soft)] px-[var(--ui-card-pad-x)] py-2">
        <div className="flex items-center gap-1">
          <Button variant="ghost" className="min-h-9 min-w-9" aria-label={t("debtCal.prevMonth")} onClick={() => step(-1)}>
            ‹
          </Button>
          <h2 className="min-w-36 text-center text-sm font-semibold" aria-live="polite" data-calendar-month={month}>
            {monthLabel(month, locale)}
          </h2>
          <Button variant="ghost" className="min-h-9 min-w-9" aria-label={t("debtCal.nextMonth")} onClick={() => step(1)}>
            ›
          </Button>
          {month !== thisMonth ? (
            <Button className="ml-1" onClick={() => onMonth(thisMonth)} data-calendar-today>
              {t("common.today")}
            </Button>
          ) : null}
        </div>
        <dl className="flex flex-wrap gap-x-4 text-xs text-zinc-500" data-calendar-totals>
          <div className="flex gap-1.5">
            <dt>{t("debtCal.toPay")}</dt>
            <dd className="font-semibold tabular-nums text-zinc-800 dark:text-zinc-100">{money(totals.due)}</dd>
          </div>
          <div className="flex gap-1.5">
            <dt>{t("debtCal.paid")}</dt>
            <dd className="font-semibold tabular-nums">{money(totals.paid)}</dd>
          </div>
          {totals.back > 0 ? (
            <div className="flex gap-1.5">
              <dt>{t("debtCal.back")}</dt>
              <dd className="font-semibold tabular-nums text-green-600">{money(totals.back)}</dd>
            </div>
          ) : null}
        </dl>
      </div>

      <div className="@container p-2">
        <div aria-hidden className="grid grid-cols-7 pb-1 text-center text-[11px] font-medium text-zinc-500">
          {cells.slice(0, 7).map((d) => (
            <span key={d}>{weekday(d)}</span>
          ))}
        </div>
        <div className="grid grid-cols-7 gap-1" role="group" aria-label={`${t("debtCal.calendar")}: ${monthLabel(month, locale)}`}>
          {cells.map((date) => {
            const own = byDay.get(date) ?? [];
            const ends = endsOn.get(date) ?? [];
            const outside = date.slice(0, 7) !== month;
            const label = ends.length
              ? t("debtCal.dayLabelFinish", { date: fmtDate(date), count: own.length, name: ends.map((m) => m.name).join(", ") })
              : t("debtCal.dayLabel", { date: fmtDate(date), count: own.length });
            return (
              <button
                key={date}
                type="button"
                data-day={date}
                aria-label={label}
                aria-pressed={day === date}
                aria-current={date === today ? "date" : undefined}
                onClick={() => {
                  if (outside) onMonth(date.slice(0, 7));
                  onDay(day === date ? null : date);
                }}
                className={`flex min-h-12 min-w-0 flex-col gap-0.5 rounded-md border p-1 text-left transition-colors hover:border-teal-500/60 @2xl:min-h-24 ${
                  day === date ? "border-teal-500 bg-teal-50/60 dark:bg-teal-950/40" : "border-[var(--edge-soft)]"
                } ${outside ? "opacity-40" : ""}`}
              >
                <span className="flex items-center justify-between gap-1">
                  <span
                    className={`flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-[11px] tabular-nums ${
                      date === today ? "bg-teal-600 font-semibold text-white dark:bg-teal-500 dark:text-zinc-950" : "text-zinc-500"
                    }`}
                  >
                    {Number(date.slice(8))}
                  </span>
                  {ends.length > 0 ? (
                    <span className="text-teal-700 dark:text-teal-300 [&_svg]:h-3.5 [&_svg]:w-3.5">
                      <FlagGlyph />
                    </span>
                  ) : null}
                </span>
                {/* names and amounts where there's room for them, dots where there isn't */}
                <span className="hidden min-w-0 flex-col gap-0.5 @2xl:flex">
                  {own.slice(0, PER_DAY).map((p) => (
                    <span key={p.key} className={`block truncate rounded px-1 text-[11px] leading-4 ${TONE[p.status]}`}>
                      <span className="font-semibold tabular-nums">{p.status === "paid" ? "✓ " : ""}{compact(p)}</span> {p.name}
                    </span>
                  ))}
                  {own.length > PER_DAY ? <span className="px-1 text-[11px] text-zinc-500">{t("debtCal.more", { count: own.length - PER_DAY })}</span> : null}
                </span>
                <span className="mt-auto flex flex-wrap gap-0.5 @2xl:hidden">
                  {own.slice(0, 4).map((p) => (
                    <span key={p.key} className={`h-1.5 w-1.5 rounded-full ${DOT[p.status]}`} />
                  ))}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="border-t border-[var(--edge-soft)]" data-calendar-list>
        <h3 className="px-4 pt-2.5 text-xs font-semibold text-zinc-500">{day ? fmtDate(day) : monthLabel(month, locale)}</h3>
        {listed.length === 0 && ending.length === 0 ? <p className="px-4 py-3 text-sm text-zinc-500">{t("debtCal.nothingOn")}</p> : null}
        <ul className="divide-y divide-[var(--edge-soft)]">
          {listed.map((p) => (
            <li key={p.key}>
              <Link href={p.kind === "card" ? "/cards" : loanHref(p.id)} className="flex items-center gap-3 px-4 py-2.5 hover:bg-[var(--edge-soft)]">
                <span aria-hidden className={`h-2 w-2 shrink-0 rounded-full ${DOT[p.status]}`} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{p.name}</span>
                  <span className="block text-xs text-zinc-500">
                    {fmtDate(p.date)} · {p.kind === "card" ? t("debtCal.statement") : t("debtCal.instalment")}
                    {p.status === "paid" ? ` · ${t("debtCal.paidMark")}` : null}
                    {p.status === "overdue" ? <span className="text-red-600 dark:text-red-400"> · {t("debtCal.lateMark")}</span> : null}
                  </span>
                </span>
                <span
                  className={`shrink-0 text-sm font-semibold tabular-nums ${
                    p.direction === "income" ? "text-green-600" : p.status === "paid" ? "text-zinc-500" : p.status === "overdue" ? "text-red-600 dark:text-red-400" : ""
                  }`}
                >
                  {formatAmount(p.amount, p.currency, locale)}
                </span>
              </Link>
            </li>
          ))}
          {ending.map((m) => (
            <li key={m.key}>
              <Link href={milestoneHref({ ...m, count: m.total })} className="flex items-center gap-3 px-4 py-2.5 text-teal-700 hover:bg-[var(--edge-soft)] dark:text-teal-300">
                <FlagGlyph />
                <span className="min-w-0 flex-1 truncate text-sm font-medium">{m.name}</span>
                <span className="text-xs">
                  {t("debtCal.finishes")} · {fmtDate(m.date)}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </Card>
  );
}

/** "in 12 days", "in 5 months", "in 2 y 3 mo" */
function useCountdown(today: string) {
  const { t } = useI18n();
  return (date: string): string | null => {
    const days = Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
    if (days < 0) return null;
    if (days === 0) return t("debtCal.onToday");
    if (days === 1) return t("debtCal.inOneDay");
    if (days < 60) return t("debtCal.inDays", { count: days });
    const [y1, m1, d1] = today.split("-").map(Number);
    const [y2, m2, d2] = date.split("-").map(Number);
    const months = (y2 - y1) * 12 + (m2 - m1) - (d2 < d1 ? 1 : 0);
    return months < 12
      ? t("debtCal.inMonths", { count: months })
      : t("debtCal.inYears", { years: Math.floor(months / 12), months: months % 12 });
  };
}

function MilestoneList({ milestones, today, onShow }: { milestones: Milestone[]; today: string; onShow: (date: string) => void }) {
  const { t } = useI18n();
  const fmtDate = useFormatDate();
  const [recurring, setRecurring] = usePocketFlag(RECURRING_KEY, true);
  const [past, setPast] = useState(false);
  const debtFree = useDebtFree(today);
  const shown = milestones.filter((m) => recurring || m.what !== "template");
  const ahead = shown.filter((m) => m.reachedOn == null);
  const reached = shown.filter((m) => m.reachedOn != null).sort((a, b) => b.reachedOn!.localeCompare(a.reachedOn!));
  const years = [...new Set(ahead.map((m) => m.date.slice(0, 4)))];

  return (
    <Card>
      <CardHeader title={t("debtCal.milestones")} />
      <div data-milestones>
        {debtFree !== undefined ? (
          <div className="border-b border-[var(--edge-soft)] px-4 py-3">
            <p className="text-sm font-semibold text-teal-700 dark:text-teal-300" data-debt-free>
              {debtFree ? t("debtCal.debtFree", { date: fmtDate(debtFree) }) : t("debtCal.nothingOwed")}
            </p>
            {debtFree ? <p className="text-xs text-zinc-500">{t("debtCal.debtFreeHint")}</p> : null}
          </div>
        ) : null}
        <div className="space-y-2 px-4 pt-3">
          <p className="text-xs text-zinc-500">{t("debtCal.milestonesHint")}</p>
          <label className="flex min-h-8 items-center gap-1.5 text-xs text-zinc-600 dark:text-zinc-300">
            <input type="checkbox" className="h-4 w-4 accent-teal-600" checked={recurring} onChange={(e) => setRecurring(e.target.checked)} />
            {t("debtCal.recurringToo")}
          </label>
        </div>
        {ahead.length === 0 ? (
          <p className="px-4 py-3 text-sm text-zinc-500">{t(reached.length ? "debtCal.noneAhead" : "debtCal.none")}</p>
        ) : (
          years.map((year) => (
            <section key={year}>
              <h3 className="px-4 pt-3 text-xs font-semibold tabular-nums text-zinc-500">{year}</h3>
              <ul className="divide-y divide-[var(--edge-soft)]">
                {ahead
                  .filter((m) => m.date.startsWith(year))
                  .map((m) => (
                    <MilestoneItem key={m.key} m={m} today={today} onShow={onShow} />
                  ))}
              </ul>
            </section>
          ))
        )}
        {reached.length > 0 ? (
          <div className="border-t border-[var(--edge-soft)]">
            <button type="button" aria-expanded={past} onClick={() => setPast(!past)} className="w-full px-4 py-2.5 text-left text-xs text-teal-600 hover:underline">
              {past ? t("debtCal.hideReached") : t("debtCal.showReached", { count: reached.length })}
            </button>
            {past ? (
              <ul className="divide-y divide-[var(--edge-soft)]" data-reached>
                {reached.map((m) => (
                  <MilestoneItem key={m.key} m={m} today={today} onShow={onShow} />
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}
      </div>
    </Card>
  );
}

function MilestoneItem({ m, today, onShow }: { m: Milestone; today: string; onShow: (date: string) => void }) {
  const { t, locale } = useI18n();
  const fmtDate = useFormatDate();
  const countdown = useCountdown(today);
  const { log, write } = useMilestoneLog();
  const done = m.reachedOn != null;
  const when = done ? m.reachedOn! : m.date;
  const left = done ? null : countdown(m.date);
  const per = m.frequency === "weekly" ? "freesWeekly" : m.frequency === "yearly" ? "freesYearly" : "freesMonthly";
  const frees =
    m.frees != null && m.currency
      ? t(m.direction === "income" ? "timeline.incomeEnds" : `timeline.${per}`, { amount: formatAmount(m.frees, m.currency, locale) })
      : null;
  return (
    <li className="space-y-1.5 px-4 py-2.5" data-milestone={m.key}>
      <div className="flex items-start justify-between gap-3">
        <Link href={milestoneHref({ ...m, count: m.total })} className="min-w-0 truncate text-sm font-medium hover:underline">
          {m.name}
        </Link>
        <button
          type="button"
          onClick={() => onShow(when)}
          aria-label={t("debtCal.showOnCalendar", { name: m.name })}
          className="shrink-0 text-right text-xs tabular-nums text-teal-700 hover:underline dark:text-teal-300"
        >
          {fmtDate(when)}
        </button>
      </div>
      {!done && m.total ? (
        <div className="h-1.5 overflow-hidden rounded-full bg-[var(--edge-soft)]">
          <div className="h-full rounded-full bg-teal-600 dark:bg-teal-500" style={{ width: `${m.pct}%` }} />
        </div>
      ) : null}
      <p className="flex flex-wrap items-center gap-x-2 text-xs text-zinc-500">
        {done ? null : left ? <span>{left}</span> : <span className="text-amber-700 dark:text-amber-400">{t("debtCal.overdueFinish")}</span>}
        {m.total && !done ? <span>{t("debtCal.progress", { paid: m.paid, total: m.total })}</span> : null}
        {frees ? <span>{frees}</span> : null}
      </p>
      {done && m.what !== "template" ? (
        log.logged.includes(m.key) ? (
          <Badge tone="green">{t("debtCal.inJournal")}</Badge>
        ) : (
          <Button variant="ghost" className="-ml-3" aria-label={t("debtCal.addNamed", { name: m.name })} disabled={write.isPending} onClick={() => write.mutate(m)}>
            + {t("debtCal.addToJournal")}
          </Button>
        )
      ) : null}
    </li>
  );
}

/** The day everything owed today is paid (computeDebtOverview); null when nothing is, undefined while loading. */
function useDebtFree(today: string): string | null | undefined {
  const accounts = useAccounts();
  const transactions = useTransactions();
  const loans = useLoans();
  const purchases = usePurchases();
  return useMemo(() => {
    if (!accounts.data || !transactions.data || !loans.data || !purchases.data) return undefined;
    const overview = computeDebtOverview({
      loans: loans.data,
      accounts: accounts.data,
      balances: new Map(),
      transactions: transactions.data,
      // only the dates are read here, so no rate is needed
      usdPer: {} as UsdPerMap,
      display: "USD",
      today,
      purchases: purchases.data,
    });
    // what has no end ("when I can") leaves no date to name
    if (overview.items.some((i) => i.direction === "owe" && i.kind === "loan" && i.endDate == null && !i.viaCardId)) return undefined;
    return overview.debtFreeDate;
  }, [accounts.data, transactions.data, loans.data, purchases.data, today]);
}
