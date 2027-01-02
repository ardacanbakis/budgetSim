"use client";

import { ReactNode, useMemo, useRef, useState } from "react";
import { Bar as ChartBar, BarChart, CartesianGrid, Cell, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Badge, Card, CardHeader, EmptyState, Spinner } from "@/components/ui";
import { Money } from "@/components/pocket/kit";
import { useTxLookup } from "@/components/pocket/dayList";
import { Currency, formatAmount } from "@/lib/domain/currencies";
import { PageCanvas, PageCanvasState } from "@/components/pageCanvas";
import { useI18n } from "@/lib/i18n";
import { REPORT_LEGACY_KEY, useLocalToggle } from "@/lib/prefs";
import { monthLabel } from "@/lib/ui/pocket/dayGroups";
import { usePocketFlag } from "@/lib/ui/pocket/prefs";
import {
  DEBT,
  GroupKey,
  MonthlyCard,
  MonthlyGroup,
  MonthlyItem,
  MonthlyMonth,
  monthlyReport,
  monthlyTotals,
  monthRange,
  stepMonth,
  UNCATEGORISED,
} from "@/lib/ui/monthly";
import { shortDay, TIMELINE_KEYS } from "@/lib/ui/timeline";
import { useTimeline } from "@/lib/useTimeline";

/** Months after this one the report shows. */
const AHEAD = 6;
/** Months before this one it starts with, and how many more "Show earlier" adds. */
const PAST = 12;

const muted = "text-xs text-zinc-500";

/**
 * Reports' first tab: every month's income and expenses (lib/ui/monthly.ts).
 *
 * - The table: one row per month, the past twelve and the next six, with what
 *   came in, what went out (spending, and card payments apart), the net and
 *   the bank accounts at the month's end. Later months are planned rows and
 *   the card statements you expect. Below it, the average of the past months
 *   and the next months' sums. A row opens its month.
 * - The month: its figures, what's done and what's still to come, then
 *   income and spending by category, and each card's payment with what it
 *   covers by category. Every group opens to its rows. ‹ › step a month.
 *
 * Imported history ("Include imported history", shared with the other
 * reports) and expected VICTVS ("Count expected VICTVS", shared with the
 * Timeline) are switches kept on the device.
 */
export function MonthlyTab({
  tabs,
  heading = true,
  canvas,
  actions,
}: {
  tabs: ReactNode;
  heading?: boolean;
  canvas: PageCanvasState;
  /** beside the page's title: Edit layout */
  actions?: ReactNode;
}) {
  const { t, locale } = useI18n();
  const lookup = useTxLookup();
  const [countExpected, setCountExpected] = usePocketFlag(TIMELINE_KEYS.expected);
  const { value: legacy, setValue: setLegacy } = useLocalToggle(REPORT_LEGACY_KEY, true);
  const timeline = useTimeline(lookup.book, countExpected);
  const [past, setPast] = useState(PAST);
  const [picked, setPicked] = useState<string | null>(null);
  const detailRef = useRef<HTMLDivElement | null>(null);

  const { today, events, series } = timeline;
  const { book, accountsById, usdPer, display } = lookup;
  const thisMonth = today.slice(0, 7);
  const range = monthRange(today, past, AHEAD);

  const months = useMemo(
    () =>
      monthlyReport(events, {
        book,
        accountsById,
        usdPer,
        display,
        today,
        from: range.from,
        to: range.to,
        countExpected,
        legacy,
        series,
      }),
    [events, book, accountsById, usdPer, display, today, range.from, range.to, countExpected, legacy, series]
  );

  if (lookup.loading || timeline.loading) return <Spinner />;

  const selected = picked ?? thisMonth;
  const month = months.find((m) => m.month === selected) ?? months.find((m) => m.month === thisMonth)!;
  // the average starts at the first month with anything in it, so months
  // from before you started tracking don't pull it towards zero
  const firstActive = months.findIndex((m) => m.income !== 0 || m.expense !== 0);
  const pastMonths = firstActive < 0 ? [] : months.slice(firstActive).filter((m) => m.when === "past").slice(-PAST);
  const aheadMonths = months.filter((m) => m.when === "future");
  const pastTotals = monthlyTotals(pastMonths).average;
  const aheadTotals = monthlyTotals(aheadMonths).sum;

  const open = (m: string, scroll: boolean) => {
    if (m < range.from) setPast((p) => p + PAST);
    setPicked(m);
    if (scroll) requestAnimationFrame(() => detailRef.current?.scrollIntoView({ block: "start", behavior: "smooth" }));
  };

  // the page's sections, each drawn once: in its usual place below, or where Edit layout put it
  const table = (
    <Card>
      <CardHeader
        title={t("monthly.tableTitle")}
        action={
          <button type="button" className="text-xs text-teal-600 hover:underline" onClick={() => setPast((p) => p + PAST)}>
            ↑ {t("monthly.showEarlier")}
          </button>
        }
      />
      <p className={`${muted} px-[var(--ui-card-pad-x)] pt-2`}>{t("monthly.tableHint")}</p>
      {/* the same months as a chart: a bar opens its month, later months are planned */}
      <MonthlyChart months={months} display={display} onOpen={(m) => open(m, true)} />
      <div className="overflow-x-auto">
        <table className="w-full text-sm tabular-nums" data-monthly-table>
          <thead>
            <tr className="border-b border-[var(--edge-soft)] text-right text-xs text-zinc-500">
              <th scope="col" className="px-2 py-2 sm:px-3 text-left font-medium">
                {t("monthly.month")}
              </th>
              <th scope="col" className="px-2 py-2 sm:px-3 font-medium">
                {t("monthly.income")}
              </th>
              <th scope="col" className="hidden px-2 py-2 sm:px-3 font-medium sm:table-cell">
                {t("monthly.spending")}
              </th>
              <th scope="col" className="hidden px-2 py-2 sm:px-3 font-medium sm:table-cell">
                {t("monthly.cards")}
              </th>
              <th scope="col" className="px-2 py-2 sm:px-3 font-medium">
                {t("monthly.expense")}
              </th>
              <th scope="col" className="px-2 py-2 sm:px-3 font-medium">
                {t("monthly.net")}
              </th>
              <th scope="col" className="hidden px-2 py-2 sm:px-3 font-medium md:table-cell" title={t("monthly.cashEndHint")}>
                {t("monthly.cashEnd")}
              </th>
            </tr>
          </thead>
          <tbody>
            {months.map((m) => {
              const on = m.month === month.month;
              return (
                <tr
                  key={m.month}
                  data-month={m.month}
                  data-month-figures={`${m.income.toFixed(2)}|${m.expense.toFixed(2)}`}
                  aria-selected={on}
                  onClick={() => open(m.month, true)}
                  className={`cursor-pointer border-b border-[var(--edge-soft)] text-right last:border-0 hover:bg-[var(--edge-soft)] ${
                    on ? "bg-teal-50 dark:bg-teal-950/40" : ""
                  } ${m.when === "future" ? "text-zinc-500 dark:text-zinc-400" : ""}`}
                >
                  <th scope="row" className="px-2 py-2 sm:px-3 text-left font-medium">
                    <button
                      type="button"
                      className="text-left hover:underline"
                      aria-label={t("monthly.open", { month: monthLabel(m.month, locale) })}
                      onClick={(e) => {
                        e.stopPropagation();
                        open(m.month, true);
                      }}
                    >
                      <span className="sm:hidden">{shortMonth(m.month, locale)}</span>
                      <span className="hidden sm:inline">{monthLabel(m.month, locale)}</span>
                    </button>
                    {m.when === "current" ? (
                      <span className="ml-1 text-xs text-teal-600 sm:ml-2" title={t("monthly.thisMonth")}>
                        <span className="sm:hidden">•</span>
                        <span className="hidden sm:inline">{t("monthly.thisMonth")}</span>
                      </span>
                    ) : null}
                    {m.when === "future" ? <span className="ml-2 hidden text-xs italic sm:inline">{t("monthly.planned")}</span> : null}
                  </th>
                  <td className="px-2 py-2 sm:px-3">
                    <Amount value={m.income} currency={display} tone="pos" />
                  </td>
                  <td className="hidden px-2 py-2 sm:px-3 sm:table-cell">
                    <Amount value={m.spending} currency={display} />
                  </td>
                  <td className="hidden px-2 py-2 sm:px-3 sm:table-cell">
                    <Amount value={m.cards} currency={display} />
                  </td>
                  <td className="px-2 py-2 sm:px-3">
                    <Amount value={m.expense} currency={display} tone="neg" />
                  </td>
                  <td className="px-2 py-2 sm:px-3 font-semibold">
                    {m.income === 0 && m.expense === 0 ? <Amount value={0} currency={display} /> : <Money amount={m.net} currency={display} tone="auto" />}
                  </td>
                  <td className="hidden px-2 py-2 sm:px-3 md:table-cell">
                    {m.cashEnd == null ? "—" : <Money amount={m.cashEnd} currency={display} tone={m.cashEnd < 0 ? "neg" : undefined} />}
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot className="border-t-2 border-[var(--edge)] text-right text-xs">
            {pastMonths.length > 0 ? (
              <TotalsRow label={t("monthly.averagePast", { count: pastMonths.length })} totals={pastTotals} currency={display} />
            ) : null}
            {aheadMonths.length > 0 ? (
              <TotalsRow label={t("monthly.totalAhead", { count: aheadMonths.length })} totals={aheadTotals} currency={display} />
            ) : null}
          </tfoot>
        </table>
      </div>
    </Card>
  );
  const detail = (
    <div ref={detailRef} className="scroll-mt-4">
      <MonthDetail
        month={month}
        display={display}
        lookup={lookup}
        canPrev
        canNext={month.month < range.to}
        onStep={(by) => open(stepMonth(month.month, by), false)}
      />
    </div>
  );

  return (
    <div className="mx-auto max-w-7xl space-y-4" data-monthly>
      {heading ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-xl font-bold">{t("reports.title")}</h1>
          {actions}
        </div>
      ) : null}
      {tabs}

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <label className="flex items-center gap-1.5 text-sm text-zinc-600 dark:text-zinc-300" title={t("reports.includeLegacyHint")}>
          <input type="checkbox" className="h-4 w-4 accent-teal-600" checked={legacy} onChange={(e) => setLegacy(e.target.checked)} />
          {t("reports.includeLegacy")}
        </label>
        <label className="flex items-center gap-1.5 text-sm text-zinc-600 dark:text-zinc-300">
          <input
            type="checkbox"
            className="h-4 w-4 accent-teal-600"
            checked={countExpected}
            onChange={(e) => setCountExpected(e.target.checked)}
          />
          {t("timeline.countExpected")}
        </label>
      </div>

      <PageCanvas
        canvas={canvas}
        sections={[
          { id: "table", label: t("monthly.tableTitle"), w: 12, node: table },
          { id: "month", label: t("pageLayout.month"), w: 12, node: detail },
        ]}
      >
        {table}
        {detail}
      </PageCanvas>
    </div>
  );
}

/** "Dec 25": the table's month on a phone */
function shortMonth(month: string, locale: string): string {
  const [y, m] = month.split("-").map(Number);
  return new Intl.DateTimeFormat(locale === "tr" ? "tr-TR" : "en-GB", { month: "short", year: "2-digit", timeZone: "UTC" }).format(
    new Date(Date.UTC(y, m - 1, 1))
  );
}

function Amount({ value, currency, tone }: { value: number; currency: Currency; tone?: "pos" | "neg" }) {
  if (Math.abs(value) < 0.005) return <span className="text-zinc-400">—</span>;
  return <Money amount={value} currency={currency} sign="none" tone={tone} />;
}

function TotalsRow({
  label,
  totals,
  currency,
}: {
  label: string;
  totals: { income: number; spending: number; cards: number; expense: number; net: number };
  currency: Currency;
}) {
  return (
    <tr className="text-zinc-500">
      <th scope="row" className="px-2 py-2 sm:px-3 text-left font-medium">
        {label}
      </th>
      <td className="px-2 py-2 sm:px-3">
        <Amount value={totals.income} currency={currency} />
      </td>
      <td className="hidden px-2 py-2 sm:px-3 sm:table-cell">
        <Amount value={totals.spending} currency={currency} />
      </td>
      <td className="hidden px-2 py-2 sm:px-3 sm:table-cell">
        <Amount value={totals.cards} currency={currency} />
      </td>
      <td className="px-2 py-2 sm:px-3">
        <Amount value={totals.expense} currency={currency} />
      </td>
      <td className="px-2 py-2 sm:px-3 font-semibold">
        <Money amount={totals.net} currency={currency} tone="auto" />
      </td>
      <td className="hidden md:table-cell" />
    </tr>
  );
}

/* ----------------------------------------------------------- one month */

type Lookup = ReturnType<typeof useTxLookup>;

function MonthDetail({
  month,
  display,
  lookup,
  canPrev,
  canNext,
  onStep,
}: {
  month: MonthlyMonth;
  display: Currency;
  lookup: Lookup;
  canPrev: boolean;
  canNext: boolean;
  onStep: (by: number) => void;
}) {
  const { t, locale } = useI18n();
  const tone = month.when === "past" ? "green" : month.when === "current" ? "teal" : "zinc";
  const empty = month.incomeGroups.length + month.spendingGroups.length + month.cardGroups.length === 0;

  return (
    <Card>
      <div data-month-detail={month.month} className="space-y-4 p-[var(--ui-card-pad-x)]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <StepButton label={t("monthly.prev")} disabled={!canPrev} onClick={() => onStep(-1)}>
              ‹
            </StepButton>
            <h2 className="min-w-40 text-center text-lg font-semibold">{monthLabel(month.month, locale)}</h2>
            <StepButton label={t("monthly.next")} disabled={!canNext} onClick={() => onStep(1)}>
              ›
            </StepButton>
          </div>
          <Badge tone={tone}>{t(`monthly.${month.when}`)}</Badge>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Stat label={t("monthly.income")}>
            <Money amount={month.income} currency={display} sign="none" tone="pos" />
          </Stat>
          <Stat
            label={t("monthly.expense")}
            hint={
              <>
                {t("monthly.spending")} <Money amount={month.spending} currency={display} sign="none" /> · {t("monthly.cards")}{" "}
                <Money amount={month.cards} currency={display} sign="none" />
              </>
            }
          >
            <Money amount={month.expense} currency={display} sign="none" tone="neg" />
          </Stat>
          <Stat label={t("monthly.net")}>
            <Money amount={month.net} currency={display} tone="auto" />
          </Stat>
          <Stat label={t("monthly.cashEnd")} hint={t("monthly.cashEndHint")}>
            {month.cashEnd == null ? "—" : <Money amount={month.cashEnd} currency={display} tone={month.cashEnd < 0 ? "neg" : undefined} />}
          </Stat>
        </div>

        {month.when === "current" ? (
          <div className="flex flex-wrap gap-x-6 gap-y-1 text-sm" data-month-progress>
            <FlowLine label={t("monthly.doneSoFar")} flow={month.done} currency={display} />
            <FlowLine label={t("monthly.toCome")} flow={month.toCome} currency={display} />
          </div>
        ) : null}

        {month.expectedTotal > 0.005 ? (
          <p className={muted}>
            {t("monthly.expectedNotCounted", { amount: formatAmount(month.expectedTotal, display, locale) })}
          </p>
        ) : null}

        {empty ? (
          <EmptyState>{t("monthly.nothing")}</EmptyState>
        ) : (
          <div className="grid gap-4 lg:grid-cols-3">
            <Section title={t("monthly.income")} total={month.income} currency={display} tone="pos">
              {month.incomeGroups.length === 0 ? (
                <p className={muted}>{t("monthly.noIncome")}</p>
              ) : (
                month.incomeGroups.map((g) => (
                  <GroupRow key={g.key} group={g} of={month.income} display={display} lookup={lookup} side="income" />
                ))
              )}
            </Section>
            <Section title={t("monthly.spending")} total={month.spending} currency={display} tone="neg">
              {month.spendingGroups.length === 0 ? (
                <p className={muted}>{t("monthly.noSpending")}</p>
              ) : (
                month.spendingGroups.map((g) => (
                  <GroupRow key={g.key} group={g} of={month.spending} display={display} lookup={lookup} side="spending" />
                ))
              )}
            </Section>
            <Section title={t("monthly.cards")} total={month.cards} currency={display} tone="neg">
              {month.cardGroups.length === 0 ? (
                <p className={muted}>{t("monthly.noCards")}</p>
              ) : (
                month.cardGroups.map((c) => <CardRow key={c.cardId} card={c} display={display} lookup={lookup} />)
              )}
            </Section>
          </div>
        )}
      </div>
    </Card>
  );
}

function StepButton({ label, disabled, onClick, children }: { label: string; disabled: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="flex h-9 w-9 items-center justify-center rounded-full border border-[var(--edge)] text-lg hover:bg-[var(--edge-soft)] disabled:opacity-40"
    >
      {children}
    </button>
  );
}

function Stat({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="rounded-lg border border-[var(--edge-soft)] p-3">
      <div className={muted}>{label}</div>
      <div className="mt-1 text-lg font-semibold">{children}</div>
      {hint ? <div className={`${muted} mt-1`}>{hint}</div> : null}
    </div>
  );
}

function FlowLine({ label, flow, currency }: { label: string; flow: { income: number; expense: number }; currency: Currency }) {
  return (
    <div>
      <span className="font-medium">{label}:</span>{" "}
      <span className="text-zinc-500">
        ↓ <Money amount={flow.income} currency={currency} sign="none" tone="pos" /> · ↑{" "}
        <Money amount={flow.expense} currency={currency} sign="none" tone="neg" />
      </span>
    </div>
  );
}

function Section({
  title,
  total,
  currency,
  tone,
  children,
}: {
  title: string;
  total: number;
  currency: Currency;
  tone: "pos" | "neg";
  children: ReactNode;
}) {
  return (
    <section className="space-y-2">
      <div className="flex items-baseline justify-between border-b border-[var(--edge-soft)] pb-1">
        <h3 className="text-sm font-semibold">{title}</h3>
        <Money amount={total} currency={currency} sign="none" tone={tone} className="text-sm font-semibold" />
      </div>
      <div className="space-y-1">{children}</div>
    </section>
  );
}

function useGroupName() {
  const { t } = useI18n();
  return (key: GroupKey, lookup: Lookup) =>
    key === UNCATEGORISED ? t("monthly.uncategorised") : key === DEBT ? t("monthly.debt") : (lookup.categoriesById.get(key)?.name ?? t("monthly.uncategorised"));
}

function Bar({ share }: { share: number }) {
  return (
    <div aria-hidden className="mt-1 h-1 overflow-hidden rounded-full bg-[var(--edge-soft)]">
      <div className="h-full rounded-full bg-teal-600/70" style={{ width: `${Math.min(100, Math.max(0, share * 100))}%` }} />
    </div>
  );
}

function GroupRow({
  group,
  of,
  display,
  lookup,
  side,
}: {
  group: MonthlyGroup;
  of: number;
  display: Currency;
  lookup: Lookup;
  side: "income" | "spending";
}) {
  const { t } = useI18n();
  const name = useGroupName()(group.key, lookup);
  const share = of > 0 ? group.total / of : 0;
  return (
    <details className="group rounded-md px-1 py-1 open:bg-[var(--edge-soft)]/40" data-group={name}>
      <summary className="cursor-pointer list-none">
        <div className="flex items-center justify-between gap-2 text-sm">
          <span className="min-w-0 truncate">
            <span className="mr-1 inline-block text-zinc-400 transition-transform group-open:rotate-90">▸</span>
            {name}
            <span className={`${muted} ml-2`}>
              {group.items.length === 1 ? t("monthly.item") : t("monthly.items", { count: group.items.length })}
            </span>
          </span>
          <Money amount={group.total} currency={display} sign="none" tone={side === "income" ? "pos" : undefined} />
        </div>
        <Bar share={share} />
      </summary>
      <ul className="mt-1 space-y-1 pl-4">
        {group.items.map((item) => (
          <ItemRow key={item.key} item={item} display={display} lookup={lookup} fallback={name} />
        ))}
      </ul>
    </details>
  );
}

function StatusBadge({ item }: { item: MonthlyItem }) {
  const { t } = useI18n();
  const tone = item.status === "done" ? "green" : item.status === "overdue" ? "red" : item.status === "expected" ? "violet" : "zinc";
  return (
    <>
      <Badge tone={tone}>{t(`monthly.status_${item.status}`)}</Badge>
      {item.legacy ? <Badge tone="yellow">{t("monthly.imported")}</Badge> : null}
    </>
  );
}

function ItemRow({ item, display, lookup, fallback }: { item: MonthlyItem; display: Currency; lookup: Lookup; fallback: string }) {
  const { locale } = useI18n();
  const account = item.accountId ? lookup.accountsById.get(item.accountId) : undefined;
  return (
    <li className="flex items-start justify-between gap-2 text-xs" data-item={item.key}>
      <div className="min-w-0">
        <div className="truncate text-sm">{item.description ?? fallback}</div>
        <div className="flex flex-wrap items-center gap-1 text-zinc-500">
          <span>{shortDay(item.date, locale)}</span>
          {account ? <span>· {account.name}</span> : null}
          <StatusBadge item={item} />
        </div>
      </div>
      <Native item={item} display={display} />
    </li>
  );
}

/** The amount in the display currency, with its own beneath when it's another currency. */
function Native({ item, display }: { item: MonthlyItem; display: Currency }) {
  const { t } = useI18n();
  return (
    <div className="shrink-0 text-right">
      <Money amount={item.amount} currency={display} sign="none" className="text-sm" />
      {item.currency && item.currency !== display ? (
        <div className="text-[11px] text-zinc-400" title={item.approx ? t("monthly.approx") : undefined}>
          <Money amount={item.native} currency={item.currency} sign="none" />
          {item.approx ? " ≈" : ""}
        </div>
      ) : null}
    </div>
  );
}

function CardRow({ card, display, lookup }: { card: MonthlyCard; display: Currency; lookup: Lookup }) {
  const { t, locale } = useI18n();
  const groupName = useGroupName();
  const account = lookup.accountsById.get(card.cardId);
  const statement = card.items.some((i) => i.event.kind === "statement");
  return (
    <details className="group rounded-md px-1 py-1 open:bg-[var(--edge-soft)]/40" data-card={account?.name}>
      <summary className="cursor-pointer list-none">
        <div className="flex items-center justify-between gap-2 text-sm">
          <span className="min-w-0 truncate">
            <span className="mr-1 inline-block text-zinc-400 transition-transform group-open:rotate-90">▸</span>
            {account?.name ?? "—"}
            <span className={`${muted} ml-2`}>{statement ? t("monthly.statement") : t("monthly.payment")}</span>
          </span>
          <Money amount={card.total} currency={display} sign="none" />
        </div>
      </summary>
      <div className="mt-1 space-y-2 pl-4">
        <ul className="space-y-1">
          {card.items.map((item) => (
            <ItemRow key={item.key} item={item} display={display} lookup={lookup} fallback={t("tx.cardPayment")} />
          ))}
        </ul>
        <div>
          <div className={`${muted} font-medium uppercase tracking-wide`}>{t("monthly.covers")}</div>
          {card.breakdown.length === 0 ? <p className={muted}>{t("monthly.coversNone")}</p> : null}
          <div className="space-y-1">
            {card.breakdown.map((b) => (
              <details key={b.key} className="group/inner">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-xs">
                  <span className="min-w-0 truncate">
                    <span className="mr-1 inline-block text-zinc-400 transition-transform group-open/inner:rotate-90">▸</span>
                    {groupName(b.key, lookup)}
                    <span className="ml-2 text-zinc-500">{b.charges.length === 1 ? t("monthly.chargeOne") : t("monthly.charges", { count: b.charges.length })}</span>
                  </span>
                  <Money amount={b.total} currency={display} sign="none" />
                </summary>
                <ul className="mt-1 space-y-0.5 pl-4">
                  {b.charges.map((c) => (
                    <li key={c.tx.id} className="flex items-center justify-between gap-2 text-xs text-zinc-500">
                      <span className="min-w-0 truncate">
                        {shortDay(c.tx.dueDate, locale)} · {c.tx.description?.trim() || groupName(b.key, lookup)}
                      </span>
                      <Money amount={c.amount} currency={display} sign={c.amount < 0 ? "in" : "none"} />
                    </li>
                  ))}
                </ul>
              </details>
            ))}
            {card.untracked > 0.005 ? (
              <div className="flex items-center justify-between gap-2 text-xs italic text-zinc-500">
                <span>{statement ? t("monthly.untrackedExpected") : t("monthly.untrackedPaid")}</span>
                <Money amount={card.untracked} currency={display} sign="none" />
              </div>
            ) : null}
            {card.untracked < -0.005 ? (
              <p className="text-xs italic text-zinc-500">
                {t("monthly.overCharged", { amount: formatAmount(-card.untracked, display, locale) })}
              </p>
            ) : null}
          </div>
        </div>
      </div>
    </details>
  );
}

const tooltipStyle = {
  backgroundColor: "var(--viz-tooltip-bg)",
  border: "1px solid var(--viz-grid)",
  borderRadius: 8,
  fontSize: 12,
};

/**
 * The table's months as bars, income against everything that goes out (card
 * payments included): what Cash flow drew, from the same months. A month
 * still ahead is fainter, being what's planned and the statements expected;
 * a bar opens its month below.
 */
function MonthlyChart({ months, display, onOpen }: { months: MonthlyMonth[]; display: Currency; onOpen: (month: string) => void }) {
  const { t, locale } = useI18n();
  const data = months.map((m) => ({ month: m.month, label: shortMonth(m.month, locale), income: m.income, expense: m.expense, ahead: m.when === "future" }));
  const fade = (ahead: boolean) => (ahead ? 0.4 : 1);
  return (
    <div className="h-56 px-2 pt-3" data-monthly-chart={months.length}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart
          data={data}
          margin={{ top: 4, right: 8, bottom: 0, left: 0 }}
          barGap={1}
          onClick={(e) => {
            const month = (e as { activePayload?: { payload?: { month?: string } }[] } | null)?.activePayload?.[0]?.payload?.month;
            if (month) onOpen(month);
          }}
        >
          <CartesianGrid stroke="var(--viz-grid)" strokeWidth={1} vertical={false} />
          <XAxis dataKey="label" tick={{ fontSize: 10, fill: "var(--viz-muted)" }} tickLine={false} axisLine={{ stroke: "var(--viz-axis)" }} interval="preserveStartEnd" />
          <YAxis
            tick={{ fontSize: 10, fill: "var(--viz-muted)" }}
            tickLine={false}
            axisLine={false}
            width={56}
            tickFormatter={(v: number) => Intl.NumberFormat(locale, { notation: "compact" }).format(v)}
          />
          <Tooltip contentStyle={tooltipStyle} formatter={(v) => formatAmount(Number(v), display, locale)} cursor={{ fill: "var(--viz-grid)", opacity: 0.4 }} />
          <Legend wrapperStyle={{ fontSize: 12 }} />
          <ChartBar dataKey="income" name={t("monthly.income")} fill="var(--viz-series-1)" radius={[3, 3, 0, 0]} maxBarSize={14} className="cursor-pointer">
            {data.map((d) => (
              <Cell key={d.month} fillOpacity={fade(d.ahead)} />
            ))}
          </ChartBar>
          <ChartBar dataKey="expense" name={t("monthly.expense")} fill="var(--viz-series-2)" radius={[3, 3, 0, 0]} maxBarSize={14} className="cursor-pointer">
            {data.map((d) => (
              <Cell key={d.month} fillOpacity={fade(d.ahead)} />
            ))}
          </ChartBar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
