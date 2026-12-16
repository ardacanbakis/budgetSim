"use client";

import { useAccounts, useCardEstimates, useRates, useTransactions, useVictvsSessions } from "@/lib/data/queries";
import { Account, Transaction } from "@/lib/data/types";
import { computeBalances, computeNetWorth } from "@/lib/domain/balances";
import { safeToSpend } from "@/lib/domain/budgets";
import { CardBook, CardPaymentReminder, cardPaymentReminders, totalOwed } from "@/lib/domain/cards";
import { buildPlanningBook } from "@/lib/domain/cardSpend";
import { useCardSpendSettings } from "@/lib/useCardSpend";
import { Currency } from "@/lib/domain/currencies";
import { UsdPerMap } from "@/lib/domain/fx";
import { findDueCardPayments } from "@/lib/domain/purchases";
import { BillReminder, billReminders } from "@/lib/domain/reminders";
import { goldRatiosOf } from "@/lib/domain/gold";
import { todayISO } from "@/lib/domain/recurrence";
import { ledgerMonths, monthCardLines, monthFlows, stepMonth } from "@/lib/ui/monthly";
import { unpaidSplit } from "@/lib/ui/pocket/victvsRanges";
import { REPORT_LEGACY_KEY, useLocalToggle } from "@/lib/prefs";

export interface DashboardData {
  balances: Map<string, number>;
  /** what you hold, less what every card is owed */
  netWorth: ReturnType<typeof computeNetWorth>;
  /** what every card is owed, display currency (see lib/domain/cards.ts) */
  cardsOwed: number;
  /**
   * this month's card statements, display currency: what the cards bill you
   * now, where cardsOwed is the whole tail. Paid is what's already gone,
   * toPay what's still to go (lib/ui/monthly.ts monthCardLines).
   */
  cardsThisMonth: { all: number; paid: number; toPay: number };
  book: CardBook;
  duePayments: ReturnType<typeof findDueCardPayments>;
  /** the day before a card's statement is due, the day itself, or past it unpaid (cardPaymentReminders) */
  paymentReminders: CardPaymentReminder[];
  /** loan installments and bills due tomorrow, today, or past due and not marked paid (billReminders) */
  bills: BillReminder[];
  safe: ReturnType<typeof safeToSpend>;
  /** the last six months' done income and spending, this one included (lib/ui/monthly.ts monthFlows) */
  flow: Array<{ month: string; income: number; expense: number }>;
  /** VICTVS sessions held and not yet paid, USD */
  unpaidVictvs: number;
  /** unpaid sessions booked ahead: not owed until they're held, USD */
  scheduledVictvs: { count: number; total: number };
  accounts: Account[];
  transactions: Transaction[];
  today: string;
  /** today's rates, for what's still to come */
  usdPer: UsdPerMap;
  /** Reports' legacy toggle: the month's figures count legacy rows unless it's off */
  includeLegacy: boolean;
}

/**
 * Everything both dashboards put on screen, derived once. The two layouts
 * disagree about arrangement, not about arithmetic — so the arithmetic lives
 * here and neither of them owns it.
 *
 * Recomputed every render: a few hundred rows, well under a frame at personal
 * scale. Memoize if the ledger ever grows past ~10k rows.
 */
export function useDashboardData(displayCurrency: Currency): DashboardData | null {
  const accounts = useAccounts();
  const transactions = useTransactions();
  const victvs = useVictvsSessions();
  const rates = useRates();
  const estimates = useCardEstimates();
  const includeLegacy = useLocalToggle(REPORT_LEGACY_KEY, true).value;
  const cardSpend = useCardSpendSettings();
  const today = todayISO();

  // owed now is what's been held; a session booked for next week isn't owed yet
  const victvsSplit = unpaidSplit(victvs.data ?? [], today);
  const unpaidVictvs = victvsSplit.now.total;

  if (!accounts.data || !transactions.data || !rates.data) return null;

  const balances = computeBalances(accounts.data, transactions.data, goldRatiosOf(rates.data));
  // forward-looking: the statements ahead carry each card's typical spend
  // when the setting asks for it (lib/domain/cardSpend.ts)
  const book = buildPlanningBook({
    accounts: accounts.data,
    transactions: transactions.data,
    estimates: estimates.data,
    settings: cardSpend,
    today,
  });
  const rawNetWorth = computeNetWorth(accounts.data, balances, rates.data.usdPer, displayCurrency);
  // what the cards are owed counts as debt now (current stat only — the
  // projector pays it out month by month, so it starts from what you hold)
  const cardsOwed = totalOwed(book, accounts.data, today, rates.data.usdPer, displayCurrency);
  const netWorth = { ...rawNetWorth, total: rawNetWorth.total - cardsOwed };

  // the last six months, this one included, from the one month engine
  // (lib/ui/monthly.ts), so the chart, the pace and this month's statements
  // read exactly what Reports → Monthly says about the same months
  const thisMonth = today.slice(0, 7);
  const months = ledgerMonths({
    transactions: transactions.data,
    accounts: accounts.data,
    book,
    usdPer: rates.data.usdPer,
    display: displayCurrency,
    today,
    from: stepMonth(thisMonth, -5),
    to: thisMonth,
    legacy: includeLegacy,
  });
  // what the cards bill this month, where cardsOwed is the whole tail
  const accountsById = new Map(accounts.data.map((a) => [a.id, a] as const));
  const cardsThisMonth = monthCardLines(months[months.length - 1], accountsById, displayCurrency).totals;

  const duePayments = findDueCardPayments(accounts.data, book, today);
  const paymentReminders = cardPaymentReminders(accounts.data, book, today);
  const bills = billReminders(transactions.data, accounts.data, book, today);
  const safe = safeToSpend({
    accounts: accounts.data,
    balances,
    transactions: transactions.data,
    usdPer: rates.data.usdPer,
    display: displayCurrency,
    today,
  });

  // income against spending, month by month, what's done (a card counts when it's paid)
  const flow = monthFlows(months);

  return {
    balances,
    netWorth,
    cardsOwed,
    cardsThisMonth,
    book,
    duePayments,
    paymentReminders,
    bills,
    safe,
    flow,
    unpaidVictvs,
    scheduledVictvs: victvsSplit.scheduled,
    usdPer: rates.data.usdPer,
    includeLegacy,
    accounts: accounts.data,
    transactions: transactions.data,
    today,
  };
}
