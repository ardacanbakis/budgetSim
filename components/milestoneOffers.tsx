"use client";

import { useMemo, useState } from "react";
import { FlagGlyph } from "@/components/timelineParts";
import { useTxLookup } from "@/components/pocket/dayList";
import { Button, Card, CardHeader } from "@/components/ui";
import { useRepo } from "@/lib/data/provider";
import { KEYS, useAccounts, useAppMutation, useLoans, usePurchases, useTemplates, useTransactions } from "@/lib/data/queries";
import { formatAmount } from "@/lib/domain/currencies";
import { debtFinishes, debtPayments, DebtPayment, Milestone } from "@/lib/domain/debtCalendar";
import { useI18n } from "@/lib/i18n";
import { markDismissed, markLogged, offeredMilestones, readMilestoneLog, setLogAmounts } from "@/lib/ui/milestoneLog";
import { useDashboardLayout } from "@/lib/ui/useDashboardLayout";
import { useFormatDate } from "@/lib/useFormatDate";

/** The debts' payments and finish dates (lib/domain/debtCalendar.ts) from the cached queries. */
export function useDebtCalendar(): { payments: DebtPayment[]; milestones: Milestone[]; lookup: ReturnType<typeof useTxLookup>; loading: boolean } {
  const lookup = useTxLookup();
  const accounts = useAccounts();
  const transactions = useTransactions();
  const loans = useLoans();
  const purchases = usePurchases();
  const templates = useTemplates();
  const loading = lookup.loading || loans.isLoading || purchases.isLoading || templates.isLoading;
  const { book, usdPer, today } = lookup;
  const data = useMemo(() => {
    const input = {
      accounts: accounts.data ?? [],
      transactions: transactions.data ?? [],
      loans: loans.data ?? [],
      purchases: purchases.data ?? [],
      templates: templates.data ?? [],
      book,
      usdPer,
      today,
    };
    return loading ? { payments: [], milestones: [] } : { payments: debtPayments(input), milestones: debtFinishes(input) };
  }, [accounts.data, transactions.data, loans.data, purchases.data, templates.data, book, usdPer, today, loading]);
  return { ...data, lookup, loading };
}

/** Writing a finished debt to the journal: dated the day it was finished, the amounts in it only if wanted. */
export function useMilestoneLog() {
  const { t, locale } = useI18n();
  const repo = useRepo();
  const { layout, update } = useDashboardLayout();
  const log = readMilestoneLog(layout);

  const compose = (m: Milestone) => {
    const lent = m.direction === "income";
    const amount = log.amounts && m.amount != null && m.currency ? formatAmount(m.amount, m.currency, locale) : null;
    const key = lent ? "bodyLent" : "bodyDebt";
    const lines = [amount ? t(`debtCal.${key}Amount`, { name: m.name, amount }) : t(`debtCal.${key}`, { name: m.name })];
    if (log.amounts && !lent && m.frees != null && m.currency && m.frequency === "monthly") {
      lines.push(t("debtCal.bodyFrees", { amount: formatAmount(m.frees, m.currency, locale) }));
    }
    const title = lent ? "entryRepaid" : m.what === "purchase" ? "entryTaksit" : "entryDebtFree";
    return { title: t(`debtCal.${title}`, { name: m.name }), body: lines.join(" ") };
  };

  const write = useAppMutation(
    async (m: Milestone) => {
      await repo.createJournalEntry({ entryDate: m.reachedOn ?? m.date, pinned: false, ...compose(m) });
      // after the entry, so a failed save is offered again
      update((l) => markLogged(l, m.key));
    },
    [KEYS.journal]
  );

  return {
    log,
    ready: layout != null,
    write,
    dismiss: (keys: string[]) => update((l) => markDismissed(l, keys)),
    setAmounts: (on: boolean) => update((l) => setLogAmounts(l, on)),
  };
}

const FIRST = 3;

/**
 * Over the journal: the debts you've finished paying, each a press away from
 * an entry. Entirely optional — nothing is written by itself, one waved away
 * doesn't come back, and with nothing to offer the card isn't there.
 */
export function MilestoneOffers() {
  const { t } = useI18n();
  const fmtDate = useFormatDate();
  const { milestones } = useDebtCalendar();
  const { log, ready, write, dismiss, setAmounts } = useMilestoneLog();
  const [all, setAll] = useState(false);
  const offered = ready ? offeredMilestones(milestones, log) : [];
  if (offered.length === 0) return null;
  return (
    <Card>
      <CardHeader
        title={t("debtCal.offersTitle")}
        action={
          <Button variant="ghost" onClick={() => dismiss(offered.map((m) => m.key))}>
            {t("debtCal.dismissAll")}
          </Button>
        }
      />
      <div data-milestone-offers>
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 pt-3 text-xs text-zinc-500">
          <p>{t("debtCal.offersHint")}</p>
          <label className="flex min-h-8 items-center gap-1.5">
            <input type="checkbox" className="h-4 w-4 accent-teal-600" checked={log.amounts} onChange={(e) => setAmounts(e.target.checked)} />
            {t("debtCal.includeAmounts")}
          </label>
        </div>
        <ul className="divide-y divide-[var(--edge-soft)]">
          {(all ? offered : offered.slice(0, FIRST)).map((m) => (
            <li key={m.key} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5">
              <span className="text-teal-700 dark:text-teal-300">
                <FlagGlyph />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{m.name}</span>
                <span className="block text-xs text-zinc-500">{fmtDate(m.reachedOn)}</span>
              </span>
              <span className="ml-auto flex shrink-0 gap-1">
                <Button aria-label={t("debtCal.addNamed", { name: m.name })} disabled={write.isPending} onClick={() => write.mutate(m)}>
                  + {t("debtCal.addToJournal")}
                </Button>
                <Button variant="ghost" aria-label={t("debtCal.dismiss", { name: m.name })} onClick={() => dismiss([m.key])}>
                  ✕
                </Button>
              </span>
            </li>
          ))}
        </ul>
        {!all && offered.length > FIRST ? (
          <button type="button" onClick={() => setAll(true)} className="w-full border-t border-[var(--edge-soft)] px-4 py-2.5 text-xs text-teal-600 hover:underline">
            {t("debtCal.showAll", { count: offered.length })}
          </button>
        ) : null}
      </div>
    </Card>
  );
}
