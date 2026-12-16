"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useMemo } from "react";
import { CardPaymentReminders, useUnsnoozed } from "@/components/cardPaymentReminder";
import { PendingConversions, useConversions } from "@/components/convertedIncome";
import { useDataIssues } from "@/components/dataCheck";
import { Section } from "@/components/pocket/kit";
import { Badge, Card, CardHeader } from "@/components/ui";
import { useAccounts, useCardEstimates, useTransactions } from "@/lib/data/queries";
import { buildCardBook, CardPaymentReminder, cardPaymentReminders } from "@/lib/domain/cards";
import { todayISO } from "@/lib/domain/recurrence";
import { BillReminder, billReminders } from "@/lib/domain/reminders";
import { useI18n } from "@/lib/i18n";
import { attentionOptions, AttentionKind } from "@/lib/ui/cardOptions";
import { NormalizedLayout } from "@/lib/ui/dashboardLayout";
import { useDashboardLayout } from "@/lib/ui/useDashboardLayout";

/**
 * Needs attention: everything that's waiting on you, in one place.
 *
 * - useAttention: what's waiting, from the same rules the reminders have
 *   always used: card statements the day before they're due, on the day and
 *   while they're late (cardPaymentReminders); loan instalments and bills the
 *   same way (billReminders); what makes the numbers wrong (Data check's
 *   "fix" issues); converted income still to record. Less what was put off
 *   until tomorrow ("Not now"), and less the kinds the card's options leave
 *   out (lib/ui/cardOptions.ts), so the card and the notice always agree.
 * - AttentionCard: the dashboard card. Each line keeps its own button (Record
 *   payment, Mark paid, Review, Record what arrived); with nothing waiting it
 *   says so, since "did I pay it?" answered "yes" is worth seeing.
 * - AttentionNotice: a small pill in the header of every other page, counting
 *   the same things and leading to the dashboard; red when something is late.
 */

const NONE: never[] = [];

export interface Attention {
  reminders: CardPaymentReminder[];
  bills: BillReminder[];
  /** Data check's problems that make the numbers wrong */
  issues: number;
  conversions: number;
  /** what "Not now" put off until tomorrow */
  snoozed: number;
  count: number;
  overdue: boolean;
}

export function useAttention(layout: NormalizedLayout | null): Attention | null {
  const accounts = useAccounts();
  const transactions = useTransactions();
  const estimates = useCardEstimates();
  const issues = useDataIssues();
  const { pending } = useConversions();
  const today = todayISO();

  const due = useMemo(() => {
    if (!accounts.data || !transactions.data) return null;
    const book = buildCardBook(accounts.data, transactions.data, estimates.data);
    return {
      reminders: cardPaymentReminders(accounts.data, book, today),
      bills: billReminders(transactions.data, accounts.data, book, today),
    };
  }, [accounts.data, transactions.data, estimates.data, today]);
  const open = useUnsnoozed(due?.reminders ?? NONE, due?.bills ?? NONE);

  if (!due || !layout) return null;
  const off = new Set<AttentionKind>(attentionOptions(layout).off);
  const reminders = off.has("cards") ? NONE : open.reminders;
  const bills = off.has("bills") ? NONE : open.bills;
  const fix = off.has("check") ? 0 : (issues ?? []).filter((i) => i.severity === "fix").length;
  const conversions = off.has("conversions") ? 0 : pending.length;
  const snoozed =
    (off.has("cards") ? 0 : due.reminders.length - open.reminders.length) + (off.has("bills") ? 0 : due.bills.length - open.bills.length);
  return {
    reminders,
    bills,
    issues: fix,
    conversions,
    snoozed,
    count: reminders.length + bills.length + fix + conversions,
    overdue: reminders.some((r) => r.when === "overdue") || bills.some((b) => b.when === "overdue"),
  };
}

export function AttentionCard({
  attention,
  className,
  frame = "card",
}: {
  attention: Attention | null;
  className?: string;
  /** card: on the dashboards; section: one of Pocket Home's sections */
  frame?: "card" | "section";
}) {
  const { t } = useI18n();
  const a = attention;
  const badge = a && a.count > 0 ? <Badge tone={a.overdue ? "red" : "amber"}>{t("attention.countN", { count: a.count })}</Badge> : undefined;
  const body = (
    <div data-attention={a ? a.count : "loading"}>
      {a == null ? null : a.count === 0 ? (
        <p className="flex items-center gap-2 px-[var(--ui-card-pad-x)] py-[var(--ui-card-pad-y)] text-sm text-emerald-700 dark:text-emerald-400">
          <span aria-hidden>✓</span>
          {t("attention.allClear")}
        </p>
      ) : (
        <div className="divide-y divide-[var(--edge-soft)]">
          {a.reminders.length + a.bills.length > 0 ? (
            <CardPaymentReminders reminders={a.reminders} bills={a.bills} variant="rows" />
          ) : null}
          {a.issues > 0 ? (
            <Link
              href="/settings?tab=check"
              data-datacheck-nudge
              className="flex items-center justify-between gap-3 px-[var(--ui-card-pad-x)] py-[var(--ui-row-py)] text-sm hover:bg-[var(--edge-soft)]"
            >
              <span className="flex items-center gap-2">
                <span aria-hidden className="h-2 w-2 shrink-0 rounded-full bg-amber-500" />
                {t("datacheck.nudge", { count: a.issues })}
              </span>
              <span className="shrink-0 font-medium text-teal-600 dark:text-teal-400">{t("datacheck.review")} →</span>
            </Link>
          ) : null}
          {a.conversions > 0 ? <PendingConversions bare className="px-[var(--ui-card-pad-x)] py-[var(--ui-card-pad-y)]" /> : null}
        </div>
      )}
      {a && a.snoozed > 0 ? (
        <p className="border-t border-[var(--edge-soft)] px-[var(--ui-card-pad-x)] py-1.5 text-xs text-zinc-500">
          {t("attention.snoozedN", { count: a.snoozed })}
        </p>
      ) : null}
    </div>
  );
  if (frame === "section") {
    return (
      <Section title={t("dashboard.card_attention")} action={badge} flush>
        {body}
      </Section>
    );
  }
  return (
    <Card className={className}>
      <CardHeader title={t("dashboard.card_attention")} action={badge} />
      {body}
    </Card>
  );
}

/** The header's pill on every page but the dashboard, where the card itself is. */
export function AttentionNotice() {
  const { t } = useI18n();
  const pathname = usePathname();
  const { layout } = useDashboardLayout();
  const a = useAttention(layout);
  if (pathname === "/" || !a || a.count === 0) return null;
  return (
    <Link
      href="/"
      data-attention-notice={a.overdue ? "overdue" : "due"}
      title={t("attention.noticeTitle")}
      className={`no-print flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium ${
        a.overdue
          ? "border-red-300 bg-red-50 text-red-800 hover:bg-red-100 dark:border-red-800 dark:bg-red-950 dark:text-red-200"
          : "border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200"
      }`}
    >
      <span aria-hidden className={`h-1.5 w-1.5 rounded-full ${a.overdue ? "bg-red-500" : "bg-amber-500"}`} />
      {t("attention.notice", { count: a.count })}
    </Link>
  );
}
