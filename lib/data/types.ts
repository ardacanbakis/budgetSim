import { Currency, CurrencyKind } from "@/lib/domain/currencies";
import { FxSnapshot } from "@/lib/domain/fx";
import { GoldHolding } from "@/lib/domain/gold";

export type TxDirection = "income" | "expense";
export type TxStatus = "planned" | "completed";

/** Currency-derived kinds plus credit cards (fiat-currency debt accounts). */
export type AccountKind = CurrencyKind | "credit_card";

export interface Account {
  id: string;
  name: string;
  currency: Currency;
  kind: AccountKind;
  openingBalance: number;
  archived: boolean;
  /** credit cards: default account the bill is paid from */
  paymentAccountId: string | null;
  /** credit cards: day of month the statement bill is due (1–31), or null.
   * This is the last day you can pay without penalty, so it's what reminders
   * count down to. */
  paymentDay: number | null;
  /** credit cards: the agreed limit, in the account's currency. Null = unset. */
  creditLimit?: number | null;
  /**
   * gold accounts: a mix of coins and gram gold (2 tam, 50 g has, ...), on top
   * of whatever the ledger holds in grams. See lib/domain/gold.ts.
   */
  holdings?: GoldHolding[] | null;
  createdAt: string;
}

/**
 * A saved planner scenario. The body is the plan itself, kept opaque here so
 * the planner can evolve its shape without a migration every time.
 */
export interface PlanRecord {
  id: string;
  name: string;
  body: unknown;
  createdAt: string;
  updatedAt: string;
}

export interface Category {
  id: string;
  name: string;
  direction: TxDirection;
  color: string;
}

export interface Transaction {
  id: string;
  accountId: string;
  direction: TxDirection;
  categoryId: string | null;
  /** amount in the account's currency, always positive */
  amount: number;
  status: TxStatus;
  /** date the item is due / happened (yyyy-mm-dd) */
  dueDate: string;
  completedAt: string | null;
  description: string;
  fxSnapshot: FxSnapshot | null;
  /** links the two legs of a transfer */
  transferGroupId: string | null;
  /** market rate (dst per src) at transfer time, for spread display */
  transferMarketRate: number | null;
  recurringTemplateId: string | null;
  loanId: string | null;
  victvsPayoutId: string | null;
  purchaseId: string | null;
  /** settled history imported for reference — excluded from balances and current stats */
  legacy: boolean;
  /**
   * a manual balance correction (fees, small leaks, interest) entered to bring
   * the account in line with the bank; an ordinary income or expense in every
   * sum, flagged only so the screens can label it. See lib/domain/adjustments.ts.
   */
  adjustment?: boolean;
  /**
   * the money borrowed or lent itself, or money you lent coming back
   * (loanId says which debt): it moves the balance like any row, but it is
   * neither income nor spending (lib/domain/cards.ts isIncome / isSpending)
   */
  loanPrincipal?: boolean;
  /** on both legs of a transfer that converted a payday (RecurringTemplate.convertToAccountId): that payday's row */
  convertsId?: string | null;
  createdAt: string;
}

/** Big-purchase log entry; installmentCount 1 = one-shot. */
export interface Purchase {
  id: string;
  name: string;
  accountId: string | null;
  amount: number;
  purchaseDate: string;
  installmentCount: number;
  firstDue: string;
  details: string;
  reflected: boolean;
  categoryId: string | null;
  createdAt: string;
}

export type Frequency = "weekly" | "monthly" | "yearly";

export interface RecurringTemplate {
  id: string;
  name: string;
  accountId: string;
  direction: TxDirection;
  categoryId: string | null;
  amount: number;
  frequency: Frequency;
  /** anchor date; monthly recurs on its day-of-month (clamped), weekly on its weekday */
  startDate: string;
  endDate: string | null;
  autoComplete: boolean;
  loanId: string | null;
  /**
   * the periods of one income share a series (the first period's id): a
   * salary with raises is one template per amount (lib/domain/incomeSeries.ts);
   * absent or null on a template that's its own
   */
  series?: string | null;
  /**
   * an income paid in one currency and converted into another (a dollar
   * salary a middleman turns into lira): the account it's converted into
   * (lib/domain/convertedIncome.ts); absent or null when it isn't
   */
  convertToAccountId?: string | null;
  /** the first payday that's converted; earlier ones stay as they were */
  convertFrom?: string | null;
  createdAt: string;
}

export type VictvsStatus = "unpaid" | "paid";

/** The built-in session kinds; custom types can be added in Settings. */
export const VICTVS_TYPES = ["IWCF", "CIPS OR", "CIPS CR", "CIPS Webinar", "FIFA"] as const;
export type VictvsType = (typeof VICTVS_TYPES)[number];

export const DEFAULT_VICTVS_AMOUNTS: Record<VictvsType, number> = {
  IWCF: 60,
  "CIPS OR": 37.5,
  "CIPS CR": 60,
  "CIPS Webinar": 15,
  FIFA: 30,
};

/** Built-ins first, then any custom types defined via victvsDefaults keys. */
export function victvsTypeList(defaults: Record<string, number> | null | undefined): string[] {
  const custom = Object.keys(defaults ?? {}).filter((k) => !(VICTVS_TYPES as readonly string[]).includes(k));
  return [...VICTVS_TYPES, ...custom.sort()];
}

export interface VictvsSession {
  id: string;
  date: string;
  sessionType: string;
  /** exam/session number, e.g. "37324" */
  sessionNo: string;
  amount: number; // USD
  status: VictvsStatus;
  payoutId: string | null;
  notes: string;
  source: "manual" | "paste";
  createdAt: string;
}

export interface VictvsPayout {
  id: string;
  paymentDate: string;
  accountId: string;
  total: number;
  transactionId: string;
  sessionCount: number;
  createdAt: string;
}

export type LoanKind = "house" | "car" | "other" | "personal";
/** "owe": you borrowed it; "lent": someone owes you */
export type LoanDirection = "owe" | "lent";

export interface Loan {
  id: string;
  name: string;
  kind: LoanKind;
  currency: Currency;
  principal: number;
  /** monthly interest rate in percent (Turkish bank convention) */
  monthlyRatePct: number;
  termMonths: number;
  startDate: string;
  /** the first payment; the only payment, when the schedule is level */
  installment: number;
  /** how the loan repays — annuity, equal principal, interest-only, … */
  scheduleKind: import("@/lib/domain/loanSchedule").ScheduleKind;
  /** levies on the interest portion; Turkish consumer credit pays both */
  kkdfPct: number;
  bsmvPct: number;
  /** for a `custom` schedule: the payments as written on the paperwork */
  customInstalments: number[] | null;
  /**
   * for a `custom` schedule: the day each payment falls (migration 0027),
   * when they don't fall monthly from a month after `startDate`; null = monthly
   */
  customDates?: string[] | null;
  /** set only for a level schedule, which one template can represent */
  recurringTemplateId: string | null;
  /** loans before migration 0019 are all "owe" */
  direction: LoanDirection;
  /** the bank or the person */
  counterparty: string | null;
  /** where the money landed (owe) or left from (lent) */
  depositAccountId: string | null;
  /** where repayments leave from (owe) or land in (lent) */
  payAccountId: string | null;
  /**
   * the day what's left is repaid in one payment: a lumpSum debt's only
   * payment, or an early payoff of an installment loan; null on a lumpSum
   * debt = "when I can"
   */
  payoffDate: string | null;
  /**
   * repaid through a card's installments (migration 0023): the big purchase
   * that repays it, as a cash advance on a card is. It plans no payments of
   * its own; what's left follows the installments the card's statements pay.
   */
  purchaseId?: string | null;
  createdAt: string;
}

export interface Budget {
  id: string;
  categoryId: string;
  monthlyLimit: number;
  currency: Currency;
}

export interface Goal {
  id: string;
  name: string;
  accountId: string;
  targetAmount: number; // in the account's currency
  targetDate: string | null;
  createdAt: string;
}

export type ActivityEntity = "account" | "transaction" | "template" | "purchase" | "loan" | "victvs" | "backup";

export type ActivityAction =
  | "created"
  | "edited"
  | "deleted"
  | "completed"
  | "autoCompleted"
  | "reopened"
  | "legacy"
  | "unlegacy"
  | "archived"
  | "restored"
  | "adjusted"
  /** brought back by an undo (lib/domain/undo.ts) */
  | "undone"
  | "paid"
  | "unpaid"
  | "reflected"
  | "unreflected";

/**
 * One change to your data: what it was about, what was done, and the fields
 * it changed as [before, after]. Money movements tell their own story; this
 * is everything else (an edit, a delete, holdings changed, a payment done).
 */
export interface ActivityEntry {
  id: string;
  /** ISO timestamp */
  at: string;
  entityType: ActivityEntity;
  entityId: string;
  /** the account it touched, so an account's history can show it */
  accountId: string | null;
  action: ActivityAction;
  /** the item's name or description at the time */
  summary: string;
  changes: Record<string, [unknown, unknown]>;
}

/**
 * What you expect one of a card's statements to be (migration 0022): the
 * bank shows the months ahead before the app knows what's in them. Noting a
 * month again adds another; the latest noted is the one that counts.
 */
export interface CardEstimate {
  id: string;
  /** the card */
  accountId: string;
  /** yyyy-mm of the statement */
  month: string;
  /** the statement's expected total, in the card's currency */
  amount: number;
  /** yyyy-mm-dd: the day it was noted */
  notedOn: string;
  createdAt: string;
}

/**
 * A countdown to a moment, or a count of the time since one, on the Gadgets
 * page (migration 0024; lib/domain/countdown.ts works out what it shows).
 */
export interface DateTimer {
  id: string;
  name: string;
  kind: import("@/lib/domain/countdown").TimerKind;
  /** the moment itself, an ISO timestamp */
  targetAt: string;
  createdAt: string;
}

/** Something to do, on the list beside the journal (migration 0029). */
export interface Todo {
  id: string;
  text: string;
  /** yyyy-mm-dd, or null when it has no day */
  dueDate: string | null;
  /** when it was ticked off; null while it's still to do */
  doneAt: string | null;
  createdAt: string;
}

/** A note in the journal, a tab of the Gadgets page (migration 0028). */
export interface JournalEntry {
  id: string;
  /** yyyy-mm-dd: the day it's about, not always the day it was written */
  entryDate: string;
  /** may be empty, as may the body, but not both */
  title: string;
  /** plain text, line breaks kept */
  body: string;
  pinned: boolean;
  createdAt: string;
  updatedAt: string;
}

/**
 * A rate alert on the Gadgets page (migration 0025; lib/domain/rateAlerts.ts):
 * fires once, the first time a live rate meets it.
 */
export interface RateAlert {
  id: string;
  /** a converter unit: a currency code, or "gold:<type>" */
  fromUnit: string;
  toUnit: string;
  direction: import("@/lib/domain/rateAlerts").AlertDirection;
  /** how many `toUnit` one `fromUnit` buys */
  threshold: number;
  /** when a live rate first met it; null while armed */
  triggeredAt: string | null;
  triggeredRate: number | null;
  /** when its notice was dismissed */
  acknowledgedAt: string | null;
  createdAt: string;
}

/** A conversion kept at hand over the Gadgets page's converter (migration 0025). */
export interface PinnedConversion {
  id: string;
  fromUnit: string;
  toUnit: string;
  amount: number;
  createdAt: string;
}

export interface NetWorthSnapshot {
  id: string;
  /** yyyy-mm-dd; unique per month per user */
  snapshotDate: string;
  balances: Record<string, number>;
  usdPer: import("@/lib/domain/fx").UsdPerMap;
  totalUsd: number;
}

/**
 * The dashboard's cards and accounts, synced across devices (a jsonb column:
 * a new field needs no migration). Read it through normalizeLayout in
 * lib/ui/dashboardLayout.ts, which fills in what an older row lacks.
 */
export interface DashboardLayout {
  /** every card id, in order */
  order: string[];
  /** cards turned off */
  hidden: string[];
  /** cards turned on; a card in neither list follows its default for the style */
  shown?: string[];
  accounts?: DashboardAccounts;
  /** how far Upcoming looks ahead, in days */
  upcomingDays?: 7 | 14 | 30;
  /** Month in & out counts the VICTVS forecast's payouts as income; off unless turned on */
  monthVictvs?: boolean;
  /** Month in & out counts money borrowed that month as income; off unless turned on */
  monthBorrowed?: boolean;
  /**
   * The grid dashboard's arrangements (the version-2 styles), one for a wide
   * screen and one for a tablet or phone; a profile that's absent follows
   * order, hidden and shown above until it's first changed.
   */
  profiles?: Partial<Record<"desktop" | "tablet", DashboardProfile>>;
  /** what a card shows, by card id, where it has a say (lib/ui/cardOptions.ts); absent, its defaults */
  cardOptions?: Record<string, Record<string, unknown>>;
  /** every other page's own arrangement, by page (lib/ui/pageLayout.ts); a page not here keeps its usual layout */
  pages?: Record<string, Partial<Record<"desktop" | "tablet", { order: string[]; hidden: string[]; sizes: Record<string, { w: number; h: string }> }>>>;
  /** which finished debts were written to the journal, or waved away (lib/ui/milestoneLog.ts) */
  milestoneLog?: { logged: string[]; dismissed: string[]; amounts: boolean };
}

/** One screen's arrangement of the grid dashboard (lib/ui/dashboardGrid.ts). */
export interface DashboardProfile {
  /** every card id, in order */
  order: string[];
  hidden: string[];
  shown: string[];
  /** a card's width in twelfths and its height preset; absent, its default */
  sizes: Record<string, { w: number; h: string }>;
}

/** Which accounts the dashboards list. Hiding one tidies the lists; every total still counts it. */
export interface DashboardAccounts {
  /** account ids left off the lists, so an account added later shows up on its own */
  hidden: string[];
  /** leave out accounts with nothing in them (and cards that owe nothing) */
  hideEmpty: boolean;
  /** rows on Classic's Accounts card before "+N more"; null = all of them */
  limit: number | null;
}

export interface UserSettings {
  dashboardLayout: DashboardLayout | null;
  theme: "system" | "light" | "dark" | "slate" | "ocean" | "forest" | "mocha";
  compact: boolean;
  /** default deposit account for VICTVS payouts */
  victvsAccountId: string | null;
  /** per-type default session amounts (USD); extra keys define custom types */
  victvsDefaults: Record<string, number> | null;
  /** user-defined sidebar order (nav hrefs) */
  navOrder: string[] | null;
  /** how yyyy-mm-dd dates are displayed across the app; null = ISO default */
  dateFormat: import("@/lib/domain/dates").DateFormat | null;
  /** show the floating quick-add (+) shortcut button; null = shown */
  showQuickAdd: boolean | null;
  /** show the scrolling market-rate ticker in the header; null = hidden */
  showRateTicker: boolean | null;
  /** the VICTVS forecast's figures you set yourself (migration 0017); null = none */
  victvsForecast: VictvsForecastSettings | null;
  /**
   * carrying each card's typical spend into the months ahead (migration
   * 0026); null = not carried, which is also what an unset setting means
   * (lib/domain/cardSpend.ts normalizeCardSpend)
   */
  cardSpend: import("@/lib/domain/cardSpend").CardSpendSettings | null;
}

/** user_settings.victvs_forecast: read through cleanVictvsOverrides (lib/domain/victvsForecast.ts) */
export interface VictvsForecastSettings {
  /** USD a month's work should earn, by yyyy-MM */
  overrides: Record<string, number>;
}
