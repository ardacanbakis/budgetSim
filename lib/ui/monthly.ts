import { Account, Transaction } from "@/lib/data/types";
import { CardBook, chargeAmount } from "@/lib/domain/cards";
import { Currency } from "@/lib/domain/currencies";
import { convert, UsdPerMap } from "@/lib/domain/fx";
import { addMonthsClamped } from "@/lib/domain/recurrence";
import { AccountSeries, balanceAt, TimelineEvent } from "@/lib/domain/timeline";

/**
 * The Monthly report (Reports' first tab): every month's income and expenses
 * side by side, read off the same events as the Timeline
 * (lib/domain/timeline.ts), so a month's figures agree with it.
 *
 * - monthlyReport(events, options) → MonthlyMonth[], oldest first, one per
 *   month from `from` to `to` (yyyy-mm), empty months included:
 *   - income: rows coming in, by category.
 *   - spending: rows going out that aren't a card payment, by category. A
 *     debt's own money (what you borrow or lend) and transfers between your
 *     own accounts are neither, as on the ledger.
 *   - cards: what you pay each card that month, the way the app counts a
 *     card (lib/domain/cards.ts): the payment is the expense. A recorded
 *     payment lists the charges it covers; a month with no payment recorded
 *     has the card's statement (statementEvents): the charges it will pay,
 *     and what you expect beyond them. Each card's charges are summed by
 *     category, and what the charges don't explain is `untracked` (negative
 *     when the charges come to more, as with a partial payment).
 *   - expected: expected VICTVS payouts. They count in income only with
 *     `countExpected` (the Timeline's "Count expected VICTVS" switch);
 *     otherwise they're listed apart, as a hint.
 *   - done / toCome: what has happened and what is still planned (overdue
 *     included), so the month in progress reads as both.
 *   - cashEnd: what the bank accounts (fiat, open) hold at the month's end,
 *     at today's rates, from the Timeline's balance series; null without it.
 *   Amounts are in `display`, at the rates captured on a completed row, else
 *   today's. Imported history (legacy rows) counts with `legacy`; it moves
 *   no balance, so it never changes cashEnd. Markers aren't money.
 * - monthlyTotals(months): the sums and the monthly average of a run of
 *   months, for the table's footer.
 * - monthRange(today, past, ahead): the months the report shows, `past`
 *   before this one and `ahead` after it.
 * - stepMonth(month, by): a month (yyyy-mm) moved by `by` months.
 */

export type MonthlyStatus = "done" | "planned" | "overdue" | "expected";

export interface MonthlyItem {
  key: string;
  date: string;
  /** what the row says, else null (the screen names it from its category or kind) */
  description: string | null;
  /** the account it's on (a statement: its card) */
  accountId: string | null;
  /** in the display currency, positive */
  amount: number;
  /** what it is in its own currency, positive */
  native: number;
  currency: Currency | null;
  status: MonthlyStatus;
  /** converted at today's rates rather than the row's own */
  approx: boolean;
  legacy: boolean;
  tx?: Transaction;
  event: TimelineEvent;
}

/** a category id; UNCATEGORISED with none set, DEBT for a debt payment with none set */
export type GroupKey = string;
export const UNCATEGORISED = "__none__";
export const DEBT = "__debt__";

export interface MonthlyGroup {
  /** a category id, UNCATEGORISED or DEBT */
  key: GroupKey;
  total: number;
  items: MonthlyItem[];
}

export interface CardCharge {
  tx: Transaction;
  /** in the display currency, signed (a refund is negative) */
  amount: number;
}

export interface MonthlyCard {
  cardId: string;
  /** what's paid or due this month, in the display currency */
  total: number;
  /** the payments recorded, or the statement */
  items: MonthlyItem[];
  /** the charges those cover, by category, largest first */
  breakdown: { key: GroupKey; total: number; charges: CardCharge[] }[];
  /** the charges' total */
  tracked: number;
  /** total − tracked: expected beyond the charges, or what the charges don't explain */
  untracked: number;
}

export interface Flow {
  income: number;
  /** spending + cards */
  expense: number;
}

export interface MonthlyMonth {
  /** yyyy-mm */
  month: string;
  /** before this month, this month, or later */
  when: "past" | "current" | "future";
  income: number;
  /** spending that isn't a card payment */
  spending: number;
  /** card payments and statements */
  cards: number;
  /** spending + cards */
  expense: number;
  net: number;
  done: Flow;
  toCome: Flow;
  incomeGroups: MonthlyGroup[];
  spendingGroups: MonthlyGroup[];
  cardGroups: MonthlyCard[];
  /** expected payouts not counted in income (countExpected off) */
  expected: MonthlyItem[];
  expectedTotal: number;
  cashEnd: number | null;
  /** some figure was converted at today's rates */
  approx: boolean;
}

export interface MonthlyOptions {
  book: CardBook;
  accountsById: ReadonlyMap<string, Account>;
  usdPer: UsdPerMap | null | undefined;
  display: Currency;
  today: string;
  /** yyyy-mm, inclusive */
  from: string;
  to: string;
  countExpected?: boolean;
  /** count imported history (legacy rows) */
  legacy?: boolean;
  /** the Timeline's balance series, for cashEnd */
  series?: ReadonlyMap<string, AccountSeries> | null;
}

export function stepMonth(month: string, by: number): string {
  return addMonthsClamped(`${month}-01`, by).slice(0, 7);
}

export function monthRange(today: string, past: number, ahead: number): { from: string; to: string } {
  const thisMonth = today.slice(0, 7);
  return { from: stepMonth(thisMonth, -past), to: stepMonth(thisMonth, ahead) };
}

function lastDay(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return `${month}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0")}`;
}

function statusOf(e: TimelineEvent): MonthlyStatus {
  if (e.kind === "expected") return "expected";
  if (e.status === "completed") return "done";
  return e.status === "overdue" ? "overdue" : "planned";
}

function groupKeyOf(tx: Transaction | undefined): GroupKey {
  if (tx?.categoryId) return tx.categoryId;
  return tx?.loanId ? DEBT : UNCATEGORISED;
}

function emptyMonth(month: string, thisMonth: string): MonthlyMonth {
  return {
    month,
    when: month < thisMonth ? "past" : month === thisMonth ? "current" : "future",
    income: 0,
    spending: 0,
    cards: 0,
    expense: 0,
    net: 0,
    done: { income: 0, expense: 0 },
    toCome: { income: 0, expense: 0 },
    incomeGroups: [],
    spendingGroups: [],
    cardGroups: [],
    expected: [],
    expectedTotal: 0,
    cashEnd: null,
    approx: false,
  };
}

const byTotal = <T extends { total: number }>(a: T, b: T) => b.total - a.total;
const byDate = (a: MonthlyItem, b: MonthlyItem) => a.date.localeCompare(b.date) || a.key.localeCompare(b.key);

export function monthlyReport(events: readonly TimelineEvent[], options: MonthlyOptions): MonthlyMonth[] {
  const { book, accountsById, usdPer, display, today, from, to } = options;
  const thisMonth = today.slice(0, 7);

  // in the display currency: a completed row at the rates captured on it, else today's
  const toDisplay = (amount: number, currency: Currency | null, tx?: Transaction): { value: number; approx: boolean } | null => {
    if (currency == null) return null;
    if (currency === display) return { value: amount, approx: false };
    const own = tx?.fxSnapshot?.usdPer;
    const rates = own ?? usdPer;
    if (!rates) return null;
    const value = convert(amount, currency, display, rates);
    return value == null ? null : { value, approx: own == null };
  };

  // which charges each recorded payment covers
  const coveredBy = new Map<string, Transaction[]>();
  for (const account of accountsById.values()) {
    if (account.kind !== "credit_card") continue;
    for (const charge of book.charges(account.id)) {
      const cover = book.coverOf(charge);
      if (!cover) continue;
      const list = coveredBy.get(cover.groupId);
      if (list) list.push(charge);
      else coveredBy.set(cover.groupId, [charge]);
    }
  }

  const months = new Map<string, MonthlyMonth>();
  for (let m = from; m <= to; m = stepMonth(m, 1)) months.set(m, emptyMonth(m, thisMonth));

  const groups = new Map<string, Map<GroupKey, MonthlyGroup>>();
  const cards = new Map<string, Map<string, MonthlyCard & { charges: Transaction[] }>>();
  const groupIn = (month: string, side: "income" | "spending", key: GroupKey) => {
    const id = `${month}|${side}`;
    let bySide = groups.get(id);
    if (!bySide) groups.set(id, (bySide = new Map()));
    let group = bySide.get(key);
    if (!group) bySide.set(key, (group = { key, total: 0, items: [] }));
    return group;
  };
  const cardIn = (month: string, cardId: string) => {
    let byCard = cards.get(month);
    if (!byCard) cards.set(month, (byCard = new Map()));
    let card = byCard.get(cardId);
    if (!card) byCard.set(cardId, (card = { cardId, total: 0, items: [], breakdown: [], tracked: 0, untracked: 0, charges: [] }));
    return card;
  };

  for (const e of events) {
    if (e.kind === "milestone" || e.direction === "none") continue;
    if (e.legacy && !options.legacy) continue;
    const month = months.get(e.date.slice(0, 7));
    if (!month) continue;
    const shown = toDisplay(e.amount, e.currency, e.tx);
    if (!shown) continue;
    const status = statusOf(e);
    const item: MonthlyItem = {
      key: e.key,
      date: e.date,
      description: e.tx?.description?.trim() || null,
      accountId: e.accountId,
      amount: shown.value,
      native: e.amount,
      currency: e.currency,
      status,
      approx: shown.approx || e.kind === "statement",
      legacy: e.legacy === true,
      tx: e.tx,
      event: e,
    };

    if (e.kind === "expected" && !options.countExpected) {
      month.expected.push(item);
      month.expectedTotal += item.amount;
      continue;
    }
    if (item.approx) month.approx = true;
    const flow = status === "done" ? month.done : month.toCome;

    if (e.direction === "income") {
      month.income += item.amount;
      flow.income += item.amount;
      const group = groupIn(month.month, "income", e.kind === "expected" ? UNCATEGORISED : groupKeyOf(e.tx));
      group.total += item.amount;
      group.items.push(item);
      continue;
    }

    flow.expense += item.amount;
    const payment = e.tx ? book.paymentOf(e.tx) : null;
    const cardId = e.kind === "statement" ? (e.cardId ?? null) : payment && book.roleOf(e.tx!) === "payment" ? payment.cardId : null;
    if (cardId) {
      month.cards += item.amount;
      const card = cardIn(month.month, cardId);
      card.total += item.amount;
      card.items.push(item);
      card.charges.push(...(e.kind === "statement" ? (e.charges ?? []) : (coveredBy.get(payment!.groupId) ?? [])));
      continue;
    }
    month.spending += item.amount;
    const group = groupIn(month.month, "spending", groupKeyOf(e.tx));
    group.total += item.amount;
    group.items.push(item);
  }

  const cardCurrency = (cardId: string): Currency | null => accountsById.get(cardId)?.currency ?? null;
  const cash = options.series
    ? [...options.series.values()].filter((s) => s.account.kind === "fiat" && !s.account.archived)
    : [];

  for (const month of months.values()) {
    month.expense = month.spending + month.cards;
    month.net = month.income - month.expense;
    month.incomeGroups = [...(groups.get(`${month.month}|income`)?.values() ?? [])].sort(byTotal);
    month.spendingGroups = [...(groups.get(`${month.month}|spending`)?.values() ?? [])].sort(byTotal);
    for (const g of [...month.incomeGroups, ...month.spendingGroups]) g.items.sort(byDate);
    month.expected.sort(byDate);

    month.cardGroups = [...(cards.get(month.month)?.values() ?? [])]
      .map(({ charges, ...card }) => {
        const breakdown = new Map<GroupKey, { key: GroupKey; total: number; charges: CardCharge[] }>();
        let tracked = 0;
        for (const tx of charges) {
          const shown = toDisplay(chargeAmount(tx), cardCurrency(tx.accountId), tx);
          if (!shown) continue;
          if (shown.approx) month.approx = true;
          const key = groupKeyOf(tx);
          let entry = breakdown.get(key);
          if (!entry) breakdown.set(key, (entry = { key, total: 0, charges: [] }));
          entry.total += shown.value;
          entry.charges.push({ tx, amount: shown.value });
          tracked += shown.value;
        }
        for (const entry of breakdown.values()) entry.charges.sort((a, b) => a.tx.dueDate.localeCompare(b.tx.dueDate));
        card.items.sort(byDate);
        return { ...card, breakdown: [...breakdown.values()].sort(byTotal), tracked, untracked: card.total - tracked };
      })
      .sort(byTotal);

    if (cash.length > 0 && usdPer) {
      const end = lastDay(month.month);
      let total = 0;
      for (const s of cash) {
        const balance = balanceAt(s.points, end) ?? s.points[0]?.balance ?? s.now;
        const converted = convert(balance, s.account.currency, display, usdPer);
        if (converted != null) total += converted;
      }
      month.cashEnd = total;
    }
  }

  return [...months.values()];
}

export interface MonthlyTotals {
  income: number;
  spending: number;
  cards: number;
  expense: number;
  net: number;
  /** how many months went in */
  count: number;
}

export function monthlyTotals(months: readonly MonthlyMonth[]): { sum: MonthlyTotals; average: MonthlyTotals } {
  const sum: MonthlyTotals = { income: 0, spending: 0, cards: 0, expense: 0, net: 0, count: months.length };
  for (const m of months) {
    sum.income += m.income;
    sum.spending += m.spending;
    sum.cards += m.cards;
    sum.expense += m.expense;
    sum.net += m.net;
  }
  const n = Math.max(1, months.length);
  return {
    sum,
    average: {
      income: sum.income / n,
      spending: sum.spending / n,
      cards: sum.cards / n,
      expense: sum.expense / n,
      net: sum.net / n,
      count: months.length,
    },
  };
}
