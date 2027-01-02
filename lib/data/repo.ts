import type { PaymentPlan } from "@/lib/domain/debt";
import { Currency } from "@/lib/domain/currencies";
import { FxSnapshot } from "@/lib/domain/fx";
import { BackfillMode } from "@/lib/domain/materialize";
import { RestoreSet } from "@/lib/domain/undo";
import {
  Account,
  ActivityEntry,
  AccountKind,
  Budget,
  CardEstimate,
  Category,
  DateTimer,
  JournalEntry,
  Todo,
  PinnedConversion,
  RateAlert,
  Frequency,
  Goal,
  Loan,
  LoanDirection,
  LoanKind,
  NetWorthSnapshot,
  PlanRecord,
  Purchase,
  RecurringTemplate,
  Transaction,
  TxDirection,
  TxStatus,
  UserSettings,
  VictvsSession,
  VictvsPayout,
} from "./types";

export interface NewAccount {
  name: string;
  currency: Currency;
  kind: AccountKind;
  openingBalance: number;
  paymentAccountId?: string | null;
  paymentDay?: number | null;
  creditLimit?: number | null;
  /** gold accounts: what's held (see lib/domain/gold.ts) */
  holdings?: import("@/lib/domain/gold").GoldHolding[] | null;
}

export interface NewPurchase {
  name: string;
  accountId: string | null;
  amount: number;
  purchaseDate: string;
  /** 1 = one-shot */
  installmentCount: number;
  firstDue: string;
  details: string;
  reflected: boolean;
  categoryId: string | null;
}

export interface NewTransaction {
  accountId: string;
  direction: TxDirection;
  categoryId: string | null;
  amount: number;
  status: TxStatus;
  dueDate: string;
  description: string;
  /** required when status is completed */
  fxSnapshot: FxSnapshot | null;
  recurringTemplateId?: string | null;
  loanId?: string | null;
  /** true = reference-only history; never touches balances or current stats */
  legacy?: boolean;
  /** true = a manual balance correction (see lib/domain/adjustments.ts) */
  adjustment?: boolean;
  /** true = the money of a debt itself, neither income nor spending (Transaction.loanPrincipal) */
  loanPrincipal?: boolean;
}

export interface NewTransfer {
  fromAccountId: string;
  toAccountId: string;
  fromAmount: number;
  toAmount: number;
  date: string;
  description: string;
  marketRate: number | null;
  fxSnapshot: FxSnapshot | null;
  /** the payday this transfer converts (Transaction.convertsId) */
  convertsId?: string | null;
}

export interface NewTemplate {
  name: string;
  accountId: string;
  direction: TxDirection;
  categoryId: string | null;
  amount: number;
  frequency: Frequency;
  startDate: string;
  endDate: string | null;
  autoComplete: boolean;
  loanId?: string | null;
  /** the income it continues (RecurringTemplate.series) */
  series?: string | null;
  /** converted into this account from convertFrom on (RecurringTemplate.convertToAccountId) */
  convertToAccountId?: string | null;
  convertFrom?: string | null;
}

/** How a new template treats the dates its schedule has already passed (see planBackfill). */
export interface TemplateBackfill {
  mode: BackfillMode;
  /** rates frozen onto the rows "paid" records as completed */
  fxSnapshot: FxSnapshot | null;
}

export interface NewVictvsSession {
  date: string;
  sessionType: string;
  sessionNo?: string;
  amount: number;
  notes?: string;
  source: "manual" | "paste";
  /** "paid" = legacy import: recorded as already settled, no payout/transaction */
  status?: "unpaid" | "paid";
}

/** The parts of a session that can be changed after it's created. */
export type VictvsSessionPatch = Partial<Pick<VictvsSession, "date" | "sessionType" | "sessionNo" | "amount" | "notes">>;

export interface MarkPaidInput {
  sessionIds: string[];
  accountId: string;
  paymentDate: string;
  /** amount that landed in the deposit account, in that account's currency */
  receivedAmount: number;
  /** sum of session amounts in USD */
  totalUsd: number;
  categoryId: string | null;
  fxSnapshot: FxSnapshot | null;
  /** true = the aggregated payout transaction is legacy — sessions paid, balances untouched */
  legacy?: boolean;
}

export interface NewLoan {
  name: string;
  kind: LoanKind;
  currency: Currency;
  principal: number;
  monthlyRatePct: number;
  termMonths: number;
  startDate: string;
  /** account the installments are paid from */
  accountId: string;
  categoryId: string | null;
  autoComplete: boolean;
  /** defaults to an untaxed annuity, which is what loans were before */
  scheduleKind?: import("@/lib/domain/loanSchedule").ScheduleKind;
  kkdfPct?: number;
  bsmvPct?: number;
  customInstalments?: number[] | null;
  /** the rates for the money's own row when it's already happened */
  fxSnapshot?: FxSnapshot | null;
  /** defaults to "owe"; a "lent" debt's repayments come in to `accountId` */
  direction?: LoanDirection;
  counterparty?: string | null;
  /**
   * where the money landed (owe) or left from (lent): a row for it is made
   * on `startDate`, completed when that's today or earlier, else planned.
   * Leave it out when the money is already on the ledger, or not wanted.
   */
  depositAccountId?: string | null;
  /** a row already on the ledger that is the money itself ("Move to Debts"): tagged, not duplicated */
  receivedTxId?: string | null;
  /** repaid through this big purchase's installments on a card: no payments of its own (Loan.purchaseId) */
  purchaseId?: string | null;
  /** a lumpSum debt's payment date; null = "when I can" */
  payoffDate?: string | null;
  /**
   * a recurring item already planning the repayments ("Move to Debts"): it
   * and its rows are linked to the debt as they are, and nothing new is planned
   */
  templateId?: string | null;
}

export type NewJournalEntry = Pick<JournalEntry, "entryDate" | "title" | "body" | "pinned">;

export type NewTimer = Pick<DateTimer, "name" | "kind" | "targetAt">;
export type NewRateAlert = Pick<RateAlert, "fromUnit" | "toUnit" | "direction" | "threshold">;

/** What can change on a debt once it exists. */
export interface LoanPatch {
  name?: string;
  kind?: LoanKind;
  counterparty?: string | null;
  depositAccountId?: string | null;
  payAccountId?: string | null;
  /**
   * present (even unchanged) = re-plan what's left: one payment on this date;
   * null = back to the schedule, or "when I can"
   */
  payoffDate?: string | null;
  /** present = re-plan: a purchase repays it (its own planned payments go), or null for its own payments again */
  purchaseId?: string | null;
  /**
   * the payments written by hand (lib/domain/debt.ts loanWithPlan): what was
   * borrowed and when, and each payment's day and amount. It becomes a
   * `custom` schedule; every planned repayment is replaced by the plan's
   * payments not yet made, a recurring item planning them goes, and the
   * money's own row follows a new amount or date.
   */
  plan?: PaymentPlan;
}

/**
 * All app data flows through this interface. SupabaseRepo talks to Postgres
 * (RLS-scoped, server-authoritative); DemoRepo is a localStorage sandbox for
 * trying the app without an account. UI code cannot tell them apart.
 */
export interface Repo {
  readonly mode: "supabase" | "demo";

  listAccounts(): Promise<Account[]>;
  createAccount(input: NewAccount): Promise<Account>;
  updateAccount(id: string, patch: Partial<NewAccount> & { archived?: boolean }): Promise<void>;
  deleteAccount(id: string): Promise<void>;
  /**
   * Puts back what an undo restores (lib/domain/undo.ts): accounts and rows
   * with their own ids, an account's expected statements, and the links other
   * cards and debts had to a restored account.
   */
  restoreRows(set: RestoreSet): Promise<void>;

  listCategories(): Promise<Category[]>;
  createCategory(input: { name: string; direction: TxDirection; color: string }): Promise<Category>;
  deleteCategory(id: string): Promise<void>;
  /** idempotent: creates the default category set if the user has none */
  seedDefaultCategories(): Promise<void>;

  /** saved planner scenarios, most recently touched first */
  listPlans(): Promise<PlanRecord[]>;
  createPlan(name: string, body: unknown): Promise<PlanRecord>;
  updatePlan(id: string, patch: { name?: string; body?: unknown }): Promise<void>;
  deletePlan(id: string): Promise<void>;

  /**
   * Saved tasarruf-finansman scenarios. Inputs only — the schedule is derived,
   * so it is recomputed rather than stored.
   */
  listSavingsPlans(): Promise<PlanRecord[]>;
  createSavingsPlan(name: string, body: unknown): Promise<PlanRecord>;
  updateSavingsPlan(id: string, patch: { name?: string; body?: unknown }): Promise<void>;
  deleteSavingsPlan(id: string): Promise<void>;

  listTransactions(): Promise<Transaction[]>;
  createTransaction(input: NewTransaction): Promise<Transaction>;
  /** insert many at once (bulk paste import); returns count */
  createTransactions(inputs: NewTransaction[]): Promise<number>;
  updateTransaction(
    id: string,
    patch: Partial<Pick<Transaction, "amount" | "dueDate" | "description" | "categoryId" | "accountId">>
  ): Promise<void>;
  /**
   * planned → completed, capturing the FX snapshot and optional final amount;
   * legacy = don't touch balances. Both legs of a transfer complete together;
   * the amount applies to the leg given.
   */
  completeTransaction(id: string, fxSnapshot: FxSnapshot, amount?: number, legacy?: boolean): Promise<void>;
  /** completed → planned (undo), both legs of a transfer together */
  reopenTransaction(id: string): Promise<void>;
  /** flip the legacy flag on any transaction (instantly in/excludes it from balances) */
  setTransactionLegacy(id: string, legacy: boolean): Promise<void>;
  /** complete each planned id as legacy with the given snapshot; returns count */
  bulkCompleteAsLegacy(ids: string[], fxSnapshot: FxSnapshot): Promise<number>;
  deleteTransaction(id: string): Promise<void>;
  createTransfer(input: NewTransfer): Promise<void>;

  listTemplates(): Promise<RecurringTemplate[]>;
  /**
   * Without `backfill` the past is left to materializeTemplates, which creates
   * it as planned items (how a loan's own template starts). With it, the past
   * is settled here as chosen, and "fromToday" moves the start date.
   */
  createTemplate(input: NewTemplate, backfill?: TemplateBackfill): Promise<RecurringTemplate>;
  /**
   * Updates the template, then redoes what it has scheduled: the rows
   * rowsReplacedByEdit picks are deleted and the schedule is materialized
   * again, so upcoming items follow the edit and none are doubled.
   */
  updateTemplate(id: string, patch: Partial<NewTemplate>): Promise<void>;
  deleteTemplate(id: string, deletePlanned: boolean): Promise<void>;
  /** create missing planned transactions for template occurrences in [template.startDate, today+monthsAhead] */
  materializeTemplates(monthsAhead: number): Promise<number>;
  /** complete due planned items whose template has autoComplete, with given snapshot */
  autoCompleteDue(fxSnapshot: FxSnapshot): Promise<number>;

  listVictvsSessions(): Promise<VictvsSession[]>;
  listVictvsPayouts(): Promise<VictvsPayout[]>;
  createVictvsSessions(inputs: NewVictvsSession[]): Promise<number>;
  updateVictvsSession(
    id: string,
    patch: VictvsSessionPatch
  ): Promise<void>;
  deleteVictvsSession(id: string): Promise<void>;
  /** mark sessions paid: creates a payout + one aggregated income transaction */
  markVictvsPaid(input: MarkPaidInput): Promise<void>;
  /** undo a payout: sessions back to unpaid, aggregated transaction removed */
  unmarkVictvsPayout(payoutId: string): Promise<void>;
  /** detach sessions from their payout and mark them unpaid (payout tx untouched) */
  markVictvsUnpaid(sessionIds: string[]): Promise<void>;

  listBudgets(): Promise<Budget[]>;
  /** upserts the category's budget; monthlyLimit null removes it */
  setBudget(categoryId: string, monthlyLimit: number | null, currency: Currency): Promise<void>;

  listGoals(): Promise<Goal[]>;
  createGoal(input: { name: string; accountId: string; targetAmount: number; targetDate: string | null }): Promise<Goal>;
  updateGoal(id: string, patch: Partial<{ name: string; targetAmount: number; targetDate: string | null }>): Promise<void>;
  deleteGoal(id: string): Promise<void>;

  getUserSettings(): Promise<UserSettings>;
  saveUserSettings(patch: Partial<UserSettings>): Promise<void>;

  listSnapshots(): Promise<NetWorthSnapshot[]>;
  /** upserts a snapshot for its date (auto-taken monthly; manual any time) */
  takeSnapshot(input: Omit<NetWorthSnapshot, "id">): Promise<void>;

  /** what you expect each card's statements to be (migration 0022; none without it) */
  listCardEstimates(): Promise<CardEstimate[]>;
  /** notes one; an earlier one for the same month stays, as history */
  addCardEstimate(input: Omit<CardEstimate, "id" | "createdAt">): Promise<CardEstimate>;
  deleteCardEstimate(id: string): Promise<void>;

  /** the Gadgets page's countdowns and counts since (migration 0024; none without it) */
  listTimers(): Promise<DateTimer[]>;
  createTimer(input: NewTimer): Promise<DateTimer>;
  updateTimer(id: string, patch: Partial<NewTimer>): Promise<void>;
  deleteTimer(id: string): Promise<void>;

  /** the journal (migration 0028; empty without it) */
  listJournal(): Promise<JournalEntry[]>;
  createJournalEntry(input: NewJournalEntry): Promise<JournalEntry>;
  updateJournalEntry(id: string, patch: Partial<NewJournalEntry>): Promise<void>;
  deleteJournalEntry(id: string): Promise<void>;

  /** the to-do list beside the journal (migration 0029; empty without it) */
  listTodos(): Promise<Todo[]>;
  createTodo(input: Pick<Todo, "text" | "dueDate">): Promise<Todo>;
  /** also how one is ticked off (doneAt) and put back (null) */
  updateTodo(id: string, patch: Partial<Omit<Todo, "id" | "createdAt">>): Promise<void>;
  deleteTodos(ids: string[]): Promise<void>;

  /** rate alerts and pinned conversions (migration 0025; none without it) */
  listRateAlerts(): Promise<RateAlert[]>;
  createRateAlert(input: NewRateAlert): Promise<RateAlert>;
  /** also how one fires (triggeredAt + triggeredRate), is dismissed (acknowledgedAt) and is re-armed (all three null) */
  updateRateAlert(id: string, patch: Partial<Omit<RateAlert, "id" | "createdAt">>): Promise<void>;
  deleteRateAlert(id: string): Promise<void>;
  listPinnedConversions(): Promise<PinnedConversion[]>;
  createPinnedConversion(input: Omit<PinnedConversion, "id" | "createdAt">): Promise<PinnedConversion>;
  deletePinnedConversion(id: string): Promise<void>;

  listPurchases(): Promise<Purchase[]>;
  /** creates the purchase; when reflected, generates its transactions (past rows completed with the snapshot) */
  createPurchase(input: NewPurchase, fxSnapshot: FxSnapshot | null): Promise<Purchase>;
  updatePurchase(id: string, patch: Partial<Pick<Purchase, "name" | "details" | "categoryId">>): Promise<void>;
  /** reflect ON recreates the purchase's transactions; OFF deletes them all */
  setPurchaseReflected(id: string, reflected: boolean, fxSnapshot: FxSnapshot | null): Promise<void>;
  deletePurchase(id: string, deleteTransactions: boolean): Promise<void>;

  listLoans(): Promise<Loan[]>;
  /** creates the loan + a linked auto recurring template for installments */
  createLoan(input: NewLoan): Promise<Loan>;
  /** edits a debt; a payoff date re-plans its future rows and a new paying account moves them; paid rows stay */
  updateLoan(id: string, patch: LoanPatch): Promise<void>;
  /**
   * removes a debt; its paid rows stay (no longer tagged). Its planned rows
   * and recurring item go too, unless `keepRows`: then they stay, unlinked.
   */
  deleteLoan(id: string, keepRows?: boolean): Promise<void>;

  /** what changed and when, newest first (see ActivityEntry) */
  listActivity(): Promise<ActivityEntry[]>;
  /** record changes; the logging layer (lib/data/activityLog.ts) calls this */
  appendActivity(entries: Omit<ActivityEntry, "id">[]): Promise<void>;

  /** wipe all data for this user/sandbox (demo reset & "delete my data") */
  deleteAllData(): Promise<void>;

  /** full backup of every table, camelCase, version-tagged */
  exportAll(): Promise<BackupFile>;
  /**
   * replaces ALL data with the backup's contents, except that a backup made
   * before the journal or the to-do list existed leaves that one as it is
   */
  importAll(backup: BackupFile): Promise<void>;
}

export interface BackupFile {
  app: "renovator";
  version: 1;
  exportedAt: string;
  accounts: Account[];
  categories: Category[];
  transactions: Transaction[];
  templates: RecurringTemplate[];
  victvsSessions: VictvsSession[];
  victvsPayouts: VictvsPayout[];
  loans: Loan[];
  purchases: Purchase[];
  budgets: Budget[];
  goals: Goal[];
  snapshots: NetWorthSnapshot[];
  /** the change history; absent in backups made before it existed */
  activity?: ActivityEntry[];
  /** expected card statements; absent in backups made before them */
  cardEstimates?: CardEstimate[];
  /** the Gadgets page's timers; absent in backups made before them */
  timers?: DateTimer[];
  /** rate alerts and pinned conversions; absent in backups made before them */
  rateAlerts?: RateAlert[];
  pinnedConversions?: PinnedConversion[];
  /** the journal; absent in backups made before it */
  journal?: JournalEntry[];
  /** the to-do list; absent in backups made before it */
  todos?: Todo[];
}

export function isBackupFile(data: unknown): data is BackupFile {
  const d = data as BackupFile;
  return (
    d != null &&
    d.app === "renovator" &&
    d.version === 1 &&
    Array.isArray(d.accounts) &&
    Array.isArray(d.transactions)
  );
}
