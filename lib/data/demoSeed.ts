import { addMonthsClamped, todayISO } from "@/lib/domain/recurrence";
import { amortizationSchedule } from "@/lib/domain/loan";
import { buildPurchaseTransactionSpecs } from "@/lib/domain/purchases";
import { FALLBACK_USD_PER } from "@/lib/rates/fallback";
import { UsdPerMap } from "@/lib/domain/fx";
import {
  Account,
  ActivityEntry,
  Budget,
  CardEstimate,
  Category,
  DateTimer,
  JournalEntry,
  Todo,
  PinnedConversion,
  RateAlert,
  Goal,
  Loan,
  NetWorthSnapshot,
  PlanRecord,
  Purchase,
  RecurringTemplate,
  Transaction,
  UserSettings,
  VictvsPayout,
  VictvsSession,
} from "./types";

export interface DemoStore {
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
  settings: UserSettings;
  snapshots: NetWorthSnapshot[];
  /** saved planner scenarios (absent in older sandboxes) */
  plans?: PlanRecord[];
  savingsPlans?: PlanRecord[];
  /** the change history, newest last (absent in older sandboxes) */
  activity?: ActivityEntry[];
  /** expected card statements (absent in older sandboxes) */
  cardEstimates?: CardEstimate[];
  /** the Gadgets page's timers (absent in older sandboxes) */
  timers?: DateTimer[];
  /** rate alerts and pinned conversions (absent in older sandboxes) */
  rateAlerts?: RateAlert[];
  pinnedConversions?: PinnedConversion[];
  /** the journal (absent in older sandboxes) */
  journal?: JournalEntry[];
  /** the to-do list (absent in older sandboxes) */
  todos?: Todo[];
}

const uuid = () =>
  typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;

/**
 * Realistic sandbox: accounts in all five currencies, a month of activity,
 * VICTVS sessions in both states, a recurring salary + rent, and a tracked
 * car loan — so every screen has something to show before signing up.
 */
export function buildDemoSeed(): DemoStore {
  const today = todayISO();
  const lastMonth = addMonthsClamped(today, -1);
  const nowIso = new Date().toISOString();
  // the demo's templates have "always" existed, so auto-complete treats their
  // dates as ones that arrived under them (see findAutoCompletable)
  const since = (date: string) => new Date(`${date}T00:00:00`).toISOString();
  const snapshot = { usdPer: FALLBACK_USD_PER, at: nowIso };

  const base = { archived: false, paymentAccountId: null, paymentDay: null, createdAt: nowIso };
  const accounts: Account[] = [
    { ...base, id: uuid(), name: "Ziraat TRY", currency: "TRY", kind: "fiat", openingBalance: 260000 },
    { ...base, id: uuid(), name: "Wise USD", currency: "USD", kind: "fiat", openingBalance: 6400 },
    { ...base, id: uuid(), name: "EUR Savings", currency: "EUR", kind: "fiat", openingBalance: 2150 },
    { ...base, id: uuid(), name: "Cold Wallet", currency: "BTC", kind: "crypto", openingBalance: 0.0412 },
    { ...base, id: uuid(), name: "Gram Gold", currency: "XAU_G", kind: "gold", openingBalance: 36 },
  ];
  const [tryAcc, usdAcc, , ,] = accounts;
  const cardAcc: Account = {
    ...base,
    id: uuid(),
    name: "Bonus Card",
    currency: "TRY",
    kind: "credit_card",
    openingBalance: 0,
    paymentAccountId: tryAcc.id,
    paymentDay: 15,
  };
  accounts.push(cardAcc);

  const mkCat = (name: string, direction: Category["direction"], color: string): Category => ({
    id: uuid(),
    name,
    direction,
    color,
  });
  const categories: Category[] = [
    mkCat("Salary", "income", "#16a34a"),
    mkCat("VICTVS", "income", "#0ea5e9"),
    mkCat("Freelance", "income", "#8b5cf6"),
    mkCat("Other income", "income", "#64748b"),
    mkCat("Rent & housing", "expense", "#ef4444"),
    mkCat("Groceries", "expense", "#f59e0b"),
    mkCat("Utilities & bills", "expense", "#06b6d4"),
    mkCat("Transport", "expense", "#84cc16"),
    mkCat("Loan payment", "expense", "#dc2626"),
    mkCat("Health", "expense", "#ec4899"),
    mkCat("Entertainment", "expense", "#a855f7"),
    mkCat("Other expense", "expense", "#64748b"),
  ];
  const cat = (name: string) => categories.find((c) => c.name === name)!.id;

  const baseTx = {
    fxSnapshot: snapshot,
    transferGroupId: null,
    transferMarketRate: null,
    recurringTemplateId: null,
    loanId: null,
    victvsPayoutId: null,
    purchaseId: null,
    legacy: false,
    createdAt: nowIso,
  };

  // what's already done this month; on the 1st and 2nd, nothing done can be dated later than today
  const earlierThisMonth = (day: string) => {
    const date = `${today.slice(0, 7)}-${day}`;
    return date < today ? date : today;
  };
  const transactions: Transaction[] = [
    { ...baseTx, id: uuid(), accountId: usdAcc.id, direction: "income", categoryId: cat("Freelance"), amount: 1800, status: "completed", dueDate: `${lastMonth.slice(0, 7)}-25`, completedAt: nowIso, description: "Contract work — invoice #14" },
    { ...baseTx, id: uuid(), accountId: tryAcc.id, direction: "expense", categoryId: cat("Groceries"), amount: 4350.75, status: "completed", dueDate: earlierThisMonth("02"), completedAt: nowIso, description: "Weekly market" },
    { ...baseTx, id: uuid(), accountId: tryAcc.id, direction: "expense", categoryId: cat("Utilities & bills"), amount: 1620.4, status: "completed", dueDate: earlierThisMonth("01"), completedAt: nowIso, description: "Electricity + internet" },
    // A cross-currency transfer: $500 → TRY at an effective rate slightly under market
    (() => {
      const g = uuid();
      return { ...baseTx, id: uuid(), accountId: usdAcc.id, direction: "expense" as const, categoryId: null, amount: 500, status: "completed" as const, dueDate: earlierThisMonth("03"), completedAt: nowIso, description: "To Ziraat TRY", transferGroupId: g, transferMarketRate: 1 / FALLBACK_USD_PER.TRY! };
    })(),
    // planned upcoming items
    { ...baseTx, id: uuid(), accountId: tryAcc.id, direction: "expense", categoryId: cat("Health"), amount: 2800, status: "planned", dueDate: addMonthsClamped(today, 0) < today ? today : `${today.slice(0, 7)}-28`, completedAt: null, description: "Dentist follow-up", fxSnapshot: null },
    { ...baseTx, id: uuid(), accountId: usdAcc.id, direction: "income", categoryId: cat("Freelance"), amount: 1200, status: "planned", dueDate: addMonthsClamped(today, 1), completedAt: null, description: "Contract work — invoice #15", fxSnapshot: null },
  ];
  // second leg of the transfer
  const transferOut = transactions[3];
  transactions.push({
    ...baseTx,
    id: uuid(),
    accountId: tryAcc.id,
    direction: "income",
    categoryId: null,
    amount: 20350,
    status: "completed",
    dueDate: transferOut.dueDate,
    completedAt: nowIso,
    description: "From Wise USD",
    transferGroupId: transferOut.transferGroupId,
    transferMarketRate: transferOut.transferMarketRate,
  });

  const templates: RecurringTemplate[] = [
    { id: uuid(), name: "VICTVS retainer", accountId: usdAcc.id, direction: "income", categoryId: cat("VICTVS"), amount: 900, frequency: "monthly", startDate: `${today.slice(0, 7)}-05`, endDate: null, autoComplete: false, loanId: null, createdAt: since(`${today.slice(0, 7)}-05`) },
    { id: uuid(), name: "Rent", accountId: tryAcc.id, direction: "expense", categoryId: cat("Rent & housing"), amount: 27500, frequency: "monthly", startDate: `${today.slice(0, 7)}-10`, endDate: null, autoComplete: true, loanId: null, createdAt: since(`${today.slice(0, 7)}-10`) },
  ];

  // Tracked car loan: 800k TRY, 2.79%/mo, 36 months, started 3 months ago.
  const loanStart = addMonthsClamped(today, -3);
  const schedule = amortizationSchedule(800000, 2.79, 36, loanStart, "TRY");
  const loanId = uuid();
  const loanTemplate: RecurringTemplate = {
    id: uuid(),
    name: "Car loan installment",
    accountId: tryAcc.id,
    direction: "expense",
    categoryId: cat("Loan payment"),
    amount: schedule.installment,
    frequency: "monthly",
    startDate: schedule.rows[0].date,
    endDate: schedule.rows[schedule.rows.length - 1].date,
    autoComplete: false,
    loanId,
    createdAt: since(schedule.rows[0].date),
  };
  templates.push(loanTemplate);
  const loans: Loan[] = [
    { id: loanId, name: "Car loan — Garanti", kind: "car", currency: "TRY", principal: 800000, monthlyRatePct: 2.79, termMonths: 36, startDate: loanStart, installment: schedule.installment, scheduleKind: "annuity", kkdfPct: 0, bsmvPct: 0, customInstalments: null, recurringTemplateId: loanTemplate.id, direction: "owe", counterparty: "Garanti", depositAccountId: null, payAccountId: loanTemplate.accountId, payoffDate: null, createdAt: nowIso },
  ];
  // first three installments already paid
  for (const row of schedule.rows.slice(0, 3)) {
    transactions.push({
      ...baseTx,
      id: uuid(),
      accountId: tryAcc.id,
      direction: "expense",
      categoryId: cat("Loan payment"),
      amount: row.payment,
      status: "completed",
      dueDate: row.date,
      completedAt: nowIso,
      description: `Car loan installment ${row.n}/36`,
      recurringTemplateId: loanTemplate.id,
      loanId,
    });
  }

  // Big purchases: a reflected 6-installment phone on the card (2 posted) +
  // an unreflected one-shot log entry. Groceries/bills also hit the card so
  // the averages card has data.
  const phonePurchaseDate = addMonthsClamped(today, -2);
  const phoneFirstDue = addMonthsClamped(phonePurchaseDate, 1);
  const phonePurchase: Purchase = {
    id: uuid(),
    name: "iPhone 17",
    accountId: cardAcc.id,
    amount: 84000,
    purchaseDate: phonePurchaseDate,
    installmentCount: 6,
    firstDue: phoneFirstDue,
    details: "Apple Store, 2yr warranty",
    reflected: true,
    categoryId: cat("Other expense"),
    createdAt: nowIso,
  };
  const oneShotPurchase: Purchase = {
    id: uuid(),
    name: "Washing machine",
    accountId: tryAcc.id,
    amount: 32500,
    purchaseDate: addMonthsClamped(today, -1),
    installmentCount: 1,
    firstDue: addMonthsClamped(today, -1),
    details: "Not reflected — paid before I started tracking",
    reflected: false,
    categoryId: cat("Other expense"),
    createdAt: nowIso,
  };
  const purchases = [phonePurchase, oneShotPurchase];
  for (const spec of buildPurchaseTransactionSpecs(phonePurchase, "TRY", today)) {
    transactions.push({
      ...baseTx,
      id: uuid(),
      accountId: cardAcc.id,
      direction: "expense",
      categoryId: phonePurchase.categoryId,
      amount: spec.amount,
      status: spec.status,
      dueDate: spec.dueDate,
      completedAt: spec.status === "completed" ? nowIso : null,
      description: spec.description,
      fxSnapshot: spec.status === "completed" ? snapshot : null,
      purchaseId: phonePurchase.id,
    });
  }
  // groceries on the card this month + last month (feeds averages, card debt)
  transactions.push(
    { ...baseTx, id: uuid(), accountId: cardAcc.id, direction: "expense", categoryId: cat("Groceries"), amount: 5240.3, status: "completed", dueDate: `${lastMonth.slice(0, 7)}-18`, completedAt: nowIso, description: "Migros + market" },
    { ...baseTx, id: uuid(), accountId: cardAcc.id, direction: "expense", categoryId: cat("Utilities & bills"), amount: 980, status: "completed", dueDate: `${lastMonth.slice(0, 7)}-21`, completedAt: nowIso, description: "Phone + internet" }
  );

  const victvsSessions: VictvsSession[] = [
    { id: uuid(), date: `${lastMonth.slice(0, 7)}-08`, sessionType: "CIPS OR", sessionNo: "32138", amount: 37.5, status: "unpaid", payoutId: null, notes: "", source: "paste", createdAt: nowIso },
    { id: uuid(), date: `${lastMonth.slice(0, 7)}-15`, sessionType: "IWCF", sessionNo: "79668", amount: 60, status: "unpaid", payoutId: null, notes: "", source: "paste", createdAt: nowIso },
    { id: uuid(), date: `${lastMonth.slice(0, 7)}-22`, sessionType: "CIPS CR", sessionNo: "36951", amount: 60, status: "unpaid", payoutId: null, notes: "", source: "manual", createdAt: nowIso },
    { id: uuid(), date: `${today.slice(0, 7)}-04`, sessionType: "FIFA", sessionNo: "41002", amount: 30, status: "unpaid", payoutId: null, notes: "", source: "manual", createdAt: nowIso },
    { id: uuid(), date: addMonthsClamped(`${lastMonth.slice(0, 7)}-28`, -1), sessionType: "IWCF", sessionNo: "71455", amount: 60, status: "paid", payoutId: null, notes: "", source: "manual", createdAt: nowIso },
  ];

  const budgets: Budget[] = [
    { id: uuid(), categoryId: cat("Groceries"), monthlyLimit: 15000, currency: "TRY" },
    { id: uuid(), categoryId: cat("Entertainment"), monthlyLimit: 5000, currency: "TRY" },
  ];
  const goals: Goal[] = [
    { id: uuid(), name: "Emergency fund", accountId: usdAcc.id, targetAmount: 10000, targetDate: addMonthsClamped(today, 6), createdAt: nowIso },
  ];

  // A year of net-worth history, so the reports charts have a line to draw —
  // and rates that moved, since a flat year would make Reports → Assets say
  // nothing. Walking back from today's fallback table: the lira a little
  // stronger each month back, gold and bitcoin a little cheaper, the euro
  // roughly where it is. The demo's own transactions all completed today
  // (completedAt), so these snapshots are the only past rates it has.
  const pastUsdPer = (monthsAgo: number): UsdPerMap => ({
    USD: 1,
    TRY: FALLBACK_USD_PER.TRY! * 1.022 ** monthsAgo,
    EUR: FALLBACK_USD_PER.EUR! * (1 - 0.002 * monthsAgo),
    BTC: FALLBACK_USD_PER.BTC! / 1.021 ** monthsAgo,
    XAU_G: FALLBACK_USD_PER.XAU_G! / 1.018 ** monthsAgo,
  });
  const snapshots: NetWorthSnapshot[] = Array.from({ length: 12 }, (_, idx) => {
    const monthsAgo = 12 - idx;
    return {
      id: uuid(),
      snapshotDate: addMonthsClamped(today, -monthsAgo),
      balances: {},
      usdPer: pastUsdPer(monthsAgo),
      totalUsd: Math.round(14100 + idx * 310 + (idx % 2 === 0 ? -240 : 310)),
    };
  });

  // the Gadgets page: one countdown and one count since, so both kinds show
  const year = Number(today.slice(0, 4));
  const timers: DateTimer[] = [
    { id: uuid(), name: "New Year", kind: "until", targetAt: new Date(year + 1, 0, 1).toISOString(), createdAt: nowIso },
    {
      id: uuid(),
      name: "Moved to Istanbul",
      kind: "since",
      targetAt: new Date(`${addMonthsClamped(today, -14)}T09:30:00`).toISOString(),
      createdAt: nowIso,
    },
  ];

  const todos: Todo[] = [
    { id: uuid(), text: "Renew the car insurance", dueDate: addMonthsClamped(today, 1), doneAt: null, createdAt: nowIso },
    { id: uuid(), text: "Ask the bank about the card fee", dueDate: null, doneAt: null, createdAt: nowIso },
    { id: uuid(), text: "Cancel the old subscription", dueDate: null, doneAt: nowIso, createdAt: nowIso },
  ];
  const journal: JournalEntry[] = [
    {
      id: uuid(),
      entryDate: today,
      title: "A quiet day",
      body: "Coffee by the water, then an hour on the budget.\nCancelled a subscription I'd forgotten about.",
      pinned: false,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  return {
    accounts,
    categories,
    transactions,
    templates,
    victvsSessions,
    victvsPayouts: [] as VictvsPayout[],
    loans,
    purchases,
    budgets,
    goals,
    settings: {
      dashboardLayout: null,
      theme: "system",
      compact: false,
      victvsAccountId: usdAcc.id,
      victvsDefaults: null,
      navOrder: null,
      dateFormat: null,
      showQuickAdd: null,
      showRateTicker: true,
      victvsForecast: null,
      cardSpend: null,
    },
    snapshots,
    timers,
    journal,
    todos,
    // one alert still waiting, one pinned conversion, so the Gadgets page shows both
    rateAlerts: [
      {
        id: uuid(),
        fromUnit: "USD",
        toUnit: "TRY",
        direction: "above",
        threshold: 45,
        triggeredAt: null,
        triggeredRate: null,
        acknowledgedAt: null,
        createdAt: nowIso,
      },
    ],
    pinnedConversions: [{ id: uuid(), fromUnit: "EUR", toUnit: "TRY", amount: 100, createdAt: nowIso }],
  };
}
