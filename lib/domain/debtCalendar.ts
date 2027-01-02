import { Account, Loan, Purchase, RecurringTemplate, Transaction } from "@/lib/data/types";
import { CardBook } from "./cards";
import { Currency } from "./currencies";
import { debtRows, loanProgress, repaymentDirection, repayingPurchase, scheduleOf } from "./debt";
import { convert, UsdPerMap } from "./fx";
import { purchaseProgress } from "./purchases";
import { addDays, addMonthsClamped } from "./recurrence";
import { templateProgress } from "./templateStatus";
import { debtMilestones, statementEvents, TimelineMilestone } from "./timeline";

/**
 * The debts on a calendar: every day something is paid, and the day each one
 * is finished with.
 *
 * - debtPayments: one entry per payment, made or to come. A tracked debt's
 *   are its own repayment rows; those are only created a year ahead, so past
 *   the last of them its schedule carries on to the end. A card's are the
 *   payments recorded, and the statements no payment covers yet
 *   (statementEvents, so a taksit shows inside the statement that pays it,
 *   never twice). A debt repaid through a card is that card's statements.
 * - debtFinishes: when each loan, taksit and recurring item with an end date
 *   is over (debtMilestones, the Timeline's own markers), how far along it
 *   is, and the day it was really finished, which the ledger says, not the
 *   schedule: a last instalment nobody has paid isn't a debt paid off.
 * - monthCells: a month as whole weeks, Monday first.
 * - monthTotals: what a month's payments come to, paid and still to pay.
 */

export interface DebtPayment {
  key: string;
  date: string;
  kind: "loan" | "card";
  /** the loan or the card */
  id: string;
  name: string;
  amount: number;
  currency: Currency;
  /** "income": being paid back what you lent */
  direction: "expense" | "income";
  status: "paid" | "planned" | "overdue";
  /** from the debt's schedule: further ahead than its rows are created */
  scheduled?: boolean;
}

export interface Milestone extends Omit<TimelineMilestone, "count"> {
  /** `end:${what}:${id}`, as the Timeline's marker */
  key: string;
  /** the last payment's day, as scheduled */
  date: string;
  /** the day it was really finished; null while anything is left */
  reachedOn: string | null;
  /** payments made, and in all; total null when they aren't counted */
  paid: number;
  total: number | null;
  /** 0–100 */
  pct: number;
  /** what the debt came to: repaid so far once it's finished, else the whole; null for a recurring item */
  amount: number | null;
}

export interface DebtCalendarInput {
  accounts: readonly Account[];
  transactions: Transaction[];
  loans: readonly Loan[];
  purchases: readonly Purchase[];
  templates: readonly RecurringTemplate[];
  book: CardBook;
  usdPer?: UsdPerMap | null;
  today: string;
}

const CENT = 0.005;
const byDate = (a: { date: string; key: string }, b: { date: string; key: string }) =>
  a.date.localeCompare(b.date) || a.key.localeCompare(b.key);

export function debtPayments(input: DebtCalendarInput): DebtPayment[] {
  const { accounts, transactions, loans, purchases, book, usdPer, today } = input;
  const out: DebtPayment[] = [];
  const open = (date: string) => (date < today ? "overdue" : "planned") as DebtPayment["status"];

  for (const loan of loans) {
    if (repayingPurchase(loan, purchases)) continue;
    const base = { kind: "loan" as const, id: loan.id, name: loan.name, currency: loan.currency, direction: repaymentDirection(loan) };
    const { repayments } = debtRows(loan, transactions);
    for (const r of repayments) {
      out.push({ ...base, key: r.id, date: r.dueDate, amount: r.amount, status: r.status === "completed" ? "paid" : open(r.dueDate) });
    }
    if (loanProgress(loan, transactions).remaining <= CENT) continue;
    const reach = repayments.reduce((last, r) => (r.dueDate > last ? r.dueDate : last), today);
    for (const row of scheduleOf(loan).rows) {
      if (row.date <= reach || (loan.payoffDate && row.date > loan.payoffDate)) continue;
      out.push({ ...base, key: `${loan.id}:${row.n}`, date: row.date, amount: row.payment, status: "planned", scheduled: true });
    }
  }

  const names = new Map(accounts.map((a) => [a.id, a]));
  let toMonth = addMonthsClamped(today, 12).slice(0, 7);
  for (const card of accounts) {
    if (card.kind !== "credit_card") continue;
    for (const p of book.payments(card.id)) {
      out.push({
        key: p.groupId,
        date: p.date,
        kind: "card",
        id: card.id,
        name: card.name,
        amount: p.amount,
        currency: card.currency,
        direction: "expense",
        status: p.made ? "paid" : open(p.date),
      });
    }
    // a long taksit is paid by statements further off than a year
    for (const c of book.uncovered(card.id)) if (book.paidInMonth(c) > toMonth) toMonth = book.paidInMonth(c);
  }
  for (const e of statementEvents(book, accounts, today, toMonth, usdPer)) {
    const card = names.get(e.cardId!)!;
    out.push({
      key: e.key,
      date: e.date,
      kind: "card",
      id: card.id,
      name: card.name,
      amount: e.amount,
      currency: card.currency,
      direction: "expense",
      status: open(e.date),
    });
  }
  return out.sort(byDate);
}

export function debtFinishes(input: DebtCalendarInput): Milestone[] {
  const { accounts, transactions, loans, purchases, templates, book, today } = input;
  const out: Milestone[] = [];
  const latest = (rows: readonly Transaction[], dayOf: (t: Transaction) => string = (t) => t.dueDate) =>
    rows.reduce<string | null>((last, t) => (last == null || dayOf(t) > last ? dayOf(t) : last), null);
  // finished means finished by now: a last payment ticked off early was made today at the latest
  const upToToday = (date: string) => (date > today ? today : date);

  for (const e of debtMilestones({ loans, purchases, templates, transactions, accounts, today })) {
    const m = e.milestone!;
    const base = { ...m, key: e.key, date: e.date };
    if (m.what === "loan") {
      const loan = loans.find((l) => l.id === m.id)!;
      const p = loanProgress(loan, transactions);
      const last = latest(debtRows(loan, transactions).repayments.filter((t) => t.status === "completed"));
      const done = p.remaining <= CENT && last != null;
      out.push({
        ...base,
        reachedOn: done ? upToToday(last) : null,
        paid: p.paid,
        total: p.term,
        pct: p.pct,
        amount: done ? p.paidAmount : p.total,
      });
    } else if (m.what === "purchase") {
      const purchase = purchases.find((p) => p.id === m.id)!;
      const linked = transactions.filter((t) => t.purchaseId === purchase.id);
      const currency = m.currency ?? "TRY";
      const p = purchaseProgress(purchase, book, linked, currency);
      const done = linked.length > 0 && p.remainingAmount <= CENT;
      // paid the day its card's payment was, not the day of the charge
      const last = latest(linked, (t) => (book.isCard(t.accountId) ? (book.coverOf(t)?.date ?? t.dueDate) : t.dueDate));
      out.push({
        ...base,
        reachedOn: done && last != null ? upToToday(last) : null,
        paid: p.paidCount,
        total: p.totalCount,
        pct: purchase.amount > 0 ? Math.round(Math.min(1, p.paidAmount / purchase.amount) * 100) : 0,
        amount: purchase.amount,
      });
    } else {
      const p = templateProgress(templates.find((t) => t.id === m.id)!, transactions, today);
      out.push({
        ...base,
        reachedOn: p.status === "completed" ? upToToday(e.date) : null,
        paid: p.done,
        total: p.total,
        pct: p.total ? Math.round(Math.min(1, p.done / p.total) * 100) : 0,
        amount: null,
      });
    }
  }

  // repaid "when I can" has no last payment to mark, until it's been made
  const marked = new Set(out.map((m) => m.key));
  for (const loan of loans) {
    if (loan.purchaseId || marked.has(`end:loan:${loan.id}`)) continue;
    const p = loanProgress(loan, transactions);
    const last = latest(debtRows(loan, transactions).repayments.filter((t) => t.status === "completed"));
    if (p.remaining > CENT || last == null) continue;
    const on = upToToday(last);
    out.push({
      key: `end:loan:${loan.id}`,
      what: "loan",
      id: loan.id,
      name: loan.name,
      frees: null,
      currency: loan.currency,
      direction: repaymentDirection(loan),
      frequency: "monthly",
      date: on,
      reachedOn: on,
      paid: 1,
      total: null,
      pct: 100,
      amount: p.paidAmount,
    });
  }
  return out.sort(byDate);
}

/** The days of a month's calendar: whole weeks from a Monday, so the first and last can be a neighbour month's. */
export function monthCells(month: string): string[] {
  const first = `${month}-01`;
  const last = addDays(addMonthsClamped(first, 1), -1);
  const weekday = (date: string) => (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;
  const end = addDays(last, 6 - weekday(last));
  const out: string[] = [];
  for (let d = addDays(first, -weekday(first)); d <= end; d = addDays(d, 1)) out.push(d);
  return out;
}

export interface MonthTotals {
  paid: number;
  /** planned and late */
  due: number;
  /** coming back to you from what you lent, received or not */
  back: number;
}

/** In `display`; what has no rate to convert at is left out. */
export function monthTotals(payments: readonly DebtPayment[], month: string, display: Currency, usdPer: UsdPerMap | null | undefined): MonthTotals {
  const totals: MonthTotals = { paid: 0, due: 0, back: 0 };
  for (const p of payments) {
    if (p.date.slice(0, 7) !== month) continue;
    const amount = p.currency === display ? p.amount : usdPer ? convert(p.amount, p.currency, display, usdPer) : null;
    if (amount == null) continue;
    if (p.direction === "income") totals.back += amount;
    else if (p.status === "paid") totals.paid += amount;
    else totals.due += amount;
  }
  return totals;
}
