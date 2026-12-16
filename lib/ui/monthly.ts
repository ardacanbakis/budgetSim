import { Account, Transaction } from "@/lib/data/types";
import { CardBook, chargeAmount, isDebtPrincipal } from "@/lib/domain/cards";
import { Currency } from "@/lib/domain/currencies";
import { convert, UsdPerMap } from "@/lib/domain/fx";
import { addMonthsClamped } from "@/lib/domain/recurrence";
import { AccountSeries, balanceAt, ledgerEvents, statementEvents, TimelineEvent } from "@/lib/domain/timeline";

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
 *
 * The one way a month is worked out, everywhere a month is shown: this
 * report, the dashboards' cashflow chart and the Month card, the pace
 * against a usual month, and Reports → Spending all read it, so the same
 * month never shows two figures.
 * - ledgerMonths(…): monthlyReport over the ledger and the cards'
 *   statements alone, for a screen that has no Timeline to hand: the same
 *   months the Timeline's events give, less expected VICTVS (which a month
 *   counts only when asked) and the milestones (which aren't money).
 * - monthFlows(months, planned): a chart's points: what's done, or with
 *   what's still to come and overdue too.
 * - monthLines(month, …): a month's income and expense lines, as the Month
 *   card lists them, and their done and still-to-come totals; with
 *   borrowedLines, money borrowed that month as income when asked.
 * - monthCardLines(month, …): each card's statement for the month, paid,
 *   planned or expected, and what they come to.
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

/* ---------------------------------------------------- the one month engine */

/** A month's income and expenses, as a chart draws them. */
export interface FlowMonth {
  month: string;
  income: number;
  expense: number;
}

const cents = (n: number) => Math.round(n * 100) / 100;

/**
 * monthlyReport over what the ledger and the cards' statements say, from
 * `from` to `to`. Everything the Timeline would put in those months but the
 * VICTVS forecast's expected payouts (listed apart unless counted) and the
 * milestones (no money), so a month here is the month on Reports → Monthly.
 */
export function ledgerMonths(params: {
  transactions: readonly Transaction[];
  accounts: readonly Account[];
  book: CardBook;
  usdPer: UsdPerMap | null | undefined;
  display: Currency;
  today: string;
  from: string;
  to: string;
  legacy?: boolean;
}): MonthlyMonth[] {
  const { transactions, accounts, book, usdPer, display, today, from, to } = params;
  const accountsById = new Map(accounts.map((a) => [a.id, a] as const));
  const events = [...ledgerEvents(transactions, book, accountsById, today), ...statementEvents(book, accounts, today, to, usdPer)];
  return monthlyReport(events, { book, accountsById, usdPer, display, today, from, to, legacy: params.legacy });
}

/** A chart's points: each month's done income and expenses, or with `planned` everything in it, overdue and still to come included. */
export function monthFlows(months: readonly MonthlyMonth[], planned = false): FlowMonth[] {
  return months.map((m) => ({
    month: m.month,
    income: cents(planned ? m.income : m.done.income),
    expense: cents(planned ? m.expense : m.done.expense),
  }));
}

/** One line of a month, as the Month card lists it. */
export interface MonthLine {
  key: string;
  date: string;
  label: string;
  direction: "income" | "expense";
  /** in its own currency */
  amount: number;
  currency: Currency | null;
  /** in the display currency */
  value: number;
  /**
   * done: completed · planned: still to come, or overdue · expected: a card
   * statement no payment says anything about yet · forecast: the VICTVS
   * forecast's payout, counted as income only when asked
   */
  status: "done" | "planned" | "expected" | "forecast";
  /** money borrowed, in the income only because it was asked for */
  borrowed?: true;
}

export interface MonthLines {
  income: MonthLine[];
  expense: MonthLine[];
  /** display currency */
  totals: { incomeDone: number; incomeAhead: number; expenseDone: number; expenseAhead: number };
}

function lineOf(item: MonthlyItem, direction: MonthLine["direction"], accountsById: ReadonlyMap<string, Account>, victvsLabel: string): MonthLine {
  const e = item.event;
  const account = item.accountId ? accountsById.get(item.accountId) : undefined;
  const label = item.description ?? (e.kind === "expected" ? victvsLabel : (account?.name ?? "—"));
  const status: MonthLine["status"] =
    item.status === "done" ? "done" : e.kind === "expected" ? "forecast" : e.kind === "statement" ? "expected" : "planned";
  return { key: item.key, date: item.date, label, direction, amount: item.native, currency: item.currency, value: item.amount, status };
}

/**
 * A month's lines: its income, and its spending and card payments (or the
 * statement a card expects) as expenses, each by date; and what's done and
 * still to come of each side, which are the month's own figures. `borrowed`
 * (borrowedLines) adds money borrowed as income, which the month itself never counts.
 */
export function monthLines(
  month: MonthlyMonth,
  ctx: { accountsById: ReadonlyMap<string, Account>; victvsLabel: string; borrowed?: readonly MonthLine[] }
): MonthLines {
  const income = month.incomeGroups.flatMap((g) => g.items.map((i) => lineOf(i, "income", ctx.accountsById, ctx.victvsLabel)));
  const expense = [
    ...month.spendingGroups.flatMap((g) => g.items),
    ...month.cardGroups.flatMap((c) => c.items),
  ].map((i) => lineOf(i, "expense", ctx.accountsById, ctx.victvsLabel));
  const totals = { incomeDone: month.done.income, incomeAhead: month.toCome.income, expenseDone: month.done.expense, expenseAhead: month.toCome.expense };
  for (const line of ctx.borrowed ?? []) {
    income.push(line);
    if (line.status === "done") totals.incomeDone += line.value;
    else totals.incomeAhead += line.value;
  }
  const byDate = (a: MonthLine, b: MonthLine) => a.date.localeCompare(b.date) || a.label.localeCompare(b.label);
  income.sort(byDate);
  expense.sort(byDate);
  for (const k of Object.keys(totals) as (keyof MonthLines["totals"])[]) totals[k] = cents(totals[k]);
  return { income, expense, totals };
}

/**
 * Money borrowed in a month (lib/domain/cards.ts isDebtPrincipal: drawn on a
 * loan or a cash advance, or coming back on something lent), as income
 * lines. A month never counts it, since borrowing isn't earning and the
 * repayment is an expense later; the Month card adds it when asked, because a
 * month paid for out of a loan reads as a hole without it.
 */
export function borrowedLines(params: {
  transactions: readonly Transaction[];
  accounts: readonly Account[];
  book: CardBook;
  month: string;
  usdPer: UsdPerMap | null | undefined;
  display: Currency;
  legacy?: boolean;
}): MonthLine[] {
  const { transactions, book, month, usdPer, display } = params;
  const byId = new Map(params.accounts.map((a) => [a.id, a] as const));
  const out: MonthLine[] = [];
  for (const t of transactions) {
    if (t.dueDate.slice(0, 7) !== month || (t.legacy && params.legacy === false)) continue;
    if (t.direction !== "income" || book.roleOf(t) !== "regular" || !isDebtPrincipal(t)) continue;
    const account = byId.get(t.accountId);
    if (!account) continue;
    const done = t.status === "completed";
    const rates = done ? (t.fxSnapshot?.usdPer ?? usdPer) : usdPer;
    const value = rates ? convert(t.amount, account.currency, display, rates) : null;
    if (value == null) continue;
    out.push({
      key: t.id,
      date: t.dueDate,
      label: t.description || account.name,
      direction: "income",
      amount: t.amount,
      currency: account.currency,
      value,
      status: done ? "done" : "planned",
      borrowed: true,
    });
  }
  return out;
}

/** One card's statement in a month. */
export interface MonthCardLine {
  account: Account;
  /** the first payment or the statement's day */
  date: string | null;
  /** in `currency`: the card's own when every line is in it, else the display currency */
  amount: number;
  currency: Currency;
  /** display currency */
  value: number;
  /** paid: every payment made · planned: a payment set down, not made · expected: no payment says anything yet */
  status: "paid" | "planned" | "expected";
}

/** Each card's statement for one month (the month's card groups), biggest first, and what they come to, paid and still to pay. */
export function monthCardLines(
  month: MonthlyMonth,
  accountsById: ReadonlyMap<string, Account>,
  display: Currency
): { rows: MonthCardLine[]; totals: { all: number; paid: number; toPay: number } } {
  const rows: MonthCardLine[] = [];
  const totals = { all: 0, paid: 0, toPay: 0 };
  for (const card of month.cardGroups) {
    const account = accountsById.get(card.cardId);
    if (!account) continue;
    const items = card.items;
    const paid = items.filter((i) => i.status === "done").reduce((sum, i) => sum + i.amount, 0);
    const statement = items.some((i) => i.event.kind === "statement");
    const status: MonthCardLine["status"] = items.every((i) => i.status === "done") ? "paid" : statement ? "expected" : "planned";
    const own = items.every((i) => i.currency === account.currency);
    rows.push({
      account,
      date: items[0]?.date ?? null,
      amount: own ? cents(items.reduce((sum, i) => sum + i.native, 0)) : cents(card.total),
      currency: own ? account.currency : display,
      value: cents(card.total),
      status,
    });
    totals.all += card.total;
    totals.paid += paid;
    totals.toPay += card.total - paid;
  }
  return { rows, totals: { all: cents(totals.all), paid: cents(totals.paid), toPay: cents(totals.toPay) } };
}
