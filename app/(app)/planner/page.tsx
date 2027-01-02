"use client";

import dynamic from "next/dynamic";
import { CSSProperties, Fragment, ReactNode, Suspense, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { HorizonSlider, horizonLabel } from "@/components/horizonSlider";
import { Badge, Button, Card, EmptyState, Field, Input, Modal, Select, Spinner } from "@/components/ui";
import { useApp } from "@/lib/data/provider";
import { useAccounts, useCardEstimates, useCategories, useRates, useSavingsPlans, useTemplates, useTransactions, useUserSettings } from "@/lib/data/queries";
import { useVictvsForecast, VictvsForecastView } from "@/components/victvsForecast";
import { conversionCut } from "@/lib/domain/convertedIncome";
import { victvsForecastFlows } from "@/lib/domain/victvsForecast";
import { TxDirection } from "@/lib/data/types";
import { CURRENCIES, Currency, formatAmount } from "@/lib/domain/currencies";
import {
  addMonthKey,
  averageMonthlyNet,
  buildRatePath,
  CategoryBudget,
  itemHorizonTotal,
  PlanFrequency,
  Plan,
  PlanItem,
  planExtraFlows,
  planIsEmpty,
  planMilestones,
  monthsBetween,
  planDroppedIncome,
  planReplacedCategories,
  planFundingOrder,
  normalizePlan,
  firstUncoveredMonth,
  isShort,
  shortThreshold,
  SHORT_THRESHOLD_TRY,
  soldFromReserve,
  totalDrawn,
  retentionFactor,
  Devaluation,
  NO_DEVALUATION,
} from "@/lib/domain/planner";
import { planRate, windowAverages } from "@/lib/domain/liraDevaluation";
import { useLiraHistory } from "@/lib/ui/useLiraHistory";
import { usePlanScenarios } from "@/lib/usePlanScenarios";
import { REPORT_LEGACY_KEY, SHORT_THRESHOLD_KEY, useLocalNumber, useLocalToggle } from "@/lib/prefs";
import { ScenarioBar } from "@/components/scenarioBar";
import { FundingList } from "@/components/fundingList";
import { SavingsOverlayCard, savingsOverlayFlows } from "@/components/savingsOverlayCard";
import { buildSavingsPlan, normalizeSavingsBody } from "@/lib/domain/savingsFinance";
import { PlanLoansCard } from "@/components/planLoansCard";
import { GridBlock, PlannerGrid, usePlannerGrid } from "@/components/plannerGrid";
import { PlanCard } from "@/components/plannerCard";
import { MonthInOut } from "@/components/dashboardCards";
import { RealTermsCard } from "@/components/realTermsCard";
import { PocketPlan } from "@/components/pocket/plan";
import { pocketable } from "@/components/pocket/pocketable";
import { NoteCard, PocketPage, Segmented } from "@/components/pocket/kit";
import { TimelineTab } from "@/components/timelineTab";
import { DebtCalendarTab } from "@/components/debtCalendar";
import { POCKET_KEYS, usePocketFlag } from "@/lib/ui/pocket/prefs";
import { useCardSpendSettings } from "@/lib/useCardSpend";
import { buildPlanningBook } from "@/lib/domain/cardSpend";
import { ledgerMonths, stepMonth } from "@/lib/ui/monthly";
import { CardSize, readingRows, rowHeightPx } from "@/lib/ui/plannerCards";
import { projectCashflow } from "@/lib/domain/projector";
import { computeBalances } from "@/lib/domain/balances";
import { goldRatiosOf } from "@/lib/domain/gold";
import { buildPlanExport } from "@/lib/domain/planExport";
import { todayISO } from "@/lib/domain/recurrence";
import { averageMonthlySpend } from "@/lib/domain/stats";
import { useI18n } from "@/lib/i18n";
import { EvimTab } from "@/components/evimTab";
import { LoanSimulator } from "@/components/loanSimulator";
import { replaceQuery } from "@/lib/ui/shallowUrl";
import { parseTab } from "@/lib/ui/urlTab";

const tooltipStyle = {
  backgroundColor: "var(--viz-tooltip-bg)",
  border: "1px solid var(--viz-grid)",
  borderRadius: 8,
  fontSize: 12,
};

// device-local: how this screen is set up. The plan itself lives server-side.
const HORIZON_KEY = "renovator-plan-horizon";
const COMPARE_KEY = "renovator-plan-compare";
const VIEW_KEY = "renovator-plan-view";
const TILES_KEY = "renovator-plan-tiles";
// what-if list: grouped by direction, and optionally as two cards
const GROUP_ITEMS_KEY = "renovator-plan-group-items";
const SPLIT_ITEMS_KEY = "renovator-plan-split-items";

const TILE_IDS = ["start", "end", "delta", "sold", "avg", "runway", "lowest", "income", "expense"] as const;
type TileId = (typeof TILE_IDS)[number];
const DEFAULT_TILES: TileId[] = ["start", "end", "delta", "sold"];

type PlannerView = "single" | "two" | "custom";
const LAYOUT_KEY = "renovator-plan-layout";

/**
 * Every Forecast card's size preset (lib/ui/plannerCards.ts), in reading
 * order: the picture first, then the levers that change it. The two-column
 * layout pairs cards of the same height from this order, and a fresh custom
 * canvas packs it.
 */
const CARD_ORDER: Array<[string, CardSize]> = [
  ["tiles", "strip"],
  ["chart", "L"],
  ["projections", "L"],
  ["milestones", "S"],
  ["dev", "S"],
  ["lost", "S"],
  ["savings", "S"],
  ["victvs", "M"],
  ["funding", "M"],
  ["items", "M"],
  ["itemsIncome", "M"],
  ["itemsExpense", "M"],
  ["debt", "M"],
  ["sales", "L"],
  ["budgets", "L"],
  // last, so the rows of two above keep their partners
  ["month", "L"],
  ["real", "L"],
];
const SIZE = Object.fromEntries(CARD_ORDER) as Record<string, CardSize>;

const uid = () => Math.random().toString(36).slice(2, 10);

/** "2028-03" → "Mar 2028" */
function monthLabelOf(month: string, locale: string): string {
  return new Date(`${month}-01T00:00:00`).toLocaleDateString(locale === "tr" ? "tr-TR" : "en-US", {
    month: "short",
    year: "numeric",
  });
}

const PocketTimeline = dynamic(() => import("@/components/pocket/timeline").then((m) => m.PocketTimeline), {
  ssr: false,
  loading: () => <Spinner />,
});

// the Timeline first: what's really coming, from the ledger; then the what-ifs
const PLAN_TABS = ["timeline", "debts", "forecast", "evim", "loan"] as const;
type PlanTab = (typeof PLAN_TABS)[number];

function PlanPage() {
  // useSearchParams needs a Suspense boundary on a prerendered page
  return (
    <Suspense fallback={<Spinner />}>
      <PlanScreen />
    </Suspense>
  );
}

/**
 * On a phone with the Pocket layout on, the forecast becomes the three cards
 * you read away from a desk (components/pocket/plan.tsx); the canvas of
 * scenarios stays where it belongs.
 *
 * Only the forecast, though. Evim sistemi and the loan simulator are the desk
 * pages they always were, shown on a phone with Classic's markup and Pocket's
 * marker classes, as the desk-pages e2e spec checks — and they are where the Pocket
 * forecast's own "the rest is easier on a larger screen" links point, so
 * swapping the whole route would send those links back to the page they came
 * from.
 */
function PocketPlanPage() {
  return (
    <Suspense fallback={<Spinner />}>
      <PocketPlanScreen />
    </Suspense>
  );
}

function PocketPlanScreen() {
  const { t } = useI18n();
  const params = useSearchParams();
  const [noteDismissed, dismissNote] = usePocketFlag(`${POCKET_KEYS.note}/planner`);
  const tab: PlanTab = parseTab(params.get("tab"), PLAN_TABS, "timeline");
  const entered = useEntered(tab === "timeline");
  // the phone's three: what's coming, the debts by day, and the forecast's cards; the other two are desk pages
  const picker = (
    <Segmented<PlanTab>
      label={t("nav.planner")}
      value={tab}
      options={(["timeline", "debts", "forecast"] as const).map((id) => ({ value: id, label: planTabLabel(id, t) }))}
      onChange={(id) => replaceQuery(id === "timeline" ? "/planner" : `/planner?tab=${id}`)}
      fit
    />
  );
  if (tab === "timeline") {
    const account = params.get("account");
    return (
      <PocketPage title={t("nav.planner")}>
        {picker}
        <PocketTimeline key={account ?? ""} accountParam={account} entered={entered} />
      </PocketPage>
    );
  }
  if (tab === "debts") {
    return (
      <PocketPage title={t("nav.planner")}>
        <DebtCalendarTab tabs={picker} heading={false} />
      </PocketPage>
    );
  }
  if (tab === "forecast") return <PocketPlan picker={picker} />;
  // the desk page on a phone, and it says so — once, until it's dismissed
  return (
    <>
      {noteDismissed ? null : (
        <div className="mb-3">
          <NoteCard onDismiss={() => dismissNote(true)}>{t("pocket.bestOnLarger")}</NoteCard>
        </div>
      )}
      <PlanScreen />
    </>
  );
}

export default pocketable(PlanPage, PocketPlanPage);

/** Whether the Timeline has been centred on today since its tab was opened (useTodayJump); leaving the tab forgets it. */
function useEntered(open: boolean) {
  const entered = useRef(false);
  useEffect(() => {
    if (!open) entered.current = false;
  }, [open]);
  return entered;
}

/** A Plan tab's name. */
function planTabLabel(id: PlanTab, t: (key: string) => string): string {
  return id === "timeline" ? t("pages.next12") : id === "debts" ? t("debtCal.tab") : id === "forecast" ? t("pages.forecast") : id === "evim" ? t("nav.savings") : t("pages.loanSimulator");
}

/**
 * Plan: what's coming, then the what-ifs, as tabs. Next 12 months first (the
 * Timeline, components/timelineTab.tsx: the ledger, the cards' statements
 * and the recurring items laid out, day by day, with each cash account's
 * balance; ?account= picks one) and the Debt calendar (?tab=debts,
 * components/debtCalendar.tsx), then the Forecast (years ahead, scenarios),
 * Evim sistemi and the loan simulator. The open tab lives in the URL
 * (/planner is the Timeline; ?tab=forecast, ?tab=evim, ?tab=loan), so /savings
 * and the Timeline's old address in Reports can redirect here and a link
 * opens the right one; switching replaces the history entry (replaceQuery),
 * as the Transactions tabs do. Each tab mounts only while it's open, so the
 * forecast's arithmetic doesn't run behind the others.
 */
function PlanScreen() {
  const { t } = useI18n();
  const params = useSearchParams();
  const tab: PlanTab = parseTab(params.get("tab"), PLAN_TABS, "timeline");
  const entered = useEntered(tab === "timeline");

  const tabs = (
    <div role="tablist" aria-label={t("nav.planner")} className="pocket-scroll-x flex gap-1 overflow-x-auto border-b border-[var(--edge)]">
      {PLAN_TABS.map((id) => (
        <button
          key={id}
          role="tab"
          type="button"
          aria-selected={tab === id}
          onClick={() => replaceQuery(id === "timeline" ? "/planner" : `/planner?tab=${id}`)}
          className={`-mb-px shrink-0 whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium ${
            tab === id
              ? "border-teal-600 text-teal-700 dark:text-teal-300"
              : "border-transparent text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-300"
          }`}
        >
          {planTabLabel(id, t)}
        </button>
      ))}
    </div>
  );

  if (tab === "evim") return <EvimTab tabs={tabs} />;
  if (tab === "loan") return <LoanSimulator tabs={tabs} />;
  if (tab === "debts") return <DebtCalendarTab tabs={tabs} />;
  if (tab === "forecast") return <ForecastTab tabs={tabs} />;
  const account = params.get("account");
  return <TimelineTab key={account ?? ""} tabs={tabs} accountParam={account} entered={entered} />;
}

/** The forecast: today's ledger, recurring items and a scenario's what-ifs, run forward. */
function ForecastTab({ tabs }: { tabs: ReactNode }) {
  const { t, locale } = useI18n();
  const { displayCurrency } = useApp();
  const accounts = useAccounts();
  const transactions = useTransactions();
  const templates = useTemplates();
  const categories = useCategories();
  const rates = useRates();
  const cardEstimates = useCardEstimates();

  const scenarios = usePlanScenarios();
  const plan = scenarios.plan;
  const [months, setMonths] = useState(60);
  const [compareId, setCompareId] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [editing, setEditing] = useState<PlanItem | null>(null);
  const [adding, setAdding] = useState(false);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  // two columns by default: inputs beside the picture they change. Once a
  // custom arrangement exists it becomes the default instead.
  const [view, setView] = useState<PlannerView>("two");
  const [editingLayout, setEditingLayout] = useState(false);
  const groupItems = useLocalToggle(GROUP_ITEMS_KEY, true);
  const splitItems = useLocalToggle(SPLIT_ITEMS_KEY, false);
  const savingsPlans = useSavingsPlans();
  // not persisted: an overlay is a question you're asking right now
  const [overlaidSavings, setOverlaidSavings] = useState<string[]>([]);
  const [pickingTiles, setPickingTiles] = useState(false);
  const [shownTiles, setShownTiles] = useState<TileId[]>(DEFAULT_TILES);
  const grid = usePlannerGrid();
  const userSettings = useUserSettings();
  const victvsForecast = useVictvsForecast(Math.max(months, 12));
  // what you put on the cards beyond their taksit, when the plan carries it
  const cardSpend = useCardSpendSettings();
  const shortLira = useLocalNumber(SHORT_THRESHOLD_KEY, SHORT_THRESHOLD_TRY);
  const includeLegacy = useLocalToggle(REPORT_LEGACY_KEY, true).value;

  const toggleMonth = (month: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(month)) next.delete(month);
      else next.add(month);
      return next;
    });

  // deferred: restore how this screen was left
  useEffect(() => {
    queueMicrotask(() => {
      const savedHorizon = Number(window.localStorage.getItem(HORIZON_KEY));
      if (savedHorizon >= 1 && savedHorizon <= 120) setMonths(savedHorizon);
      const savedView = window.localStorage.getItem(VIEW_KEY);
      if (savedView === "single" || savedView === "two" || savedView === "custom") setView(savedView);
      else if (window.localStorage.getItem(LAYOUT_KEY) === "single") setView("single");
      setCompareId(window.localStorage.getItem(COMPARE_KEY));
      const savedTiles = window.localStorage.getItem(TILES_KEY);
      if (savedTiles) {
        const picked = savedTiles.split(",").filter((x): x is TileId => TILE_IDS.includes(x as TileId));
        if (picked.length > 0) setShownTiles(picked);
      }
      setLoaded(true);
    });
  }, []);

  const persist = scenarios.update;
  // the lira's real yearly loss over the last 1, 3 and 5 years, offered as the devaluation assumption
  const liraHistory = useLiraHistory();
  const liraAverages = liraHistory.data ? windowAverages(liraHistory.data) : [];
  const setDevaluation = (devaluation: Devaluation) => persist({ ...plan, devaluation });
  const setCompare = (id: string | null) => {
    setCompareId(id);
    if (id) window.localStorage.setItem(COMPARE_KEY, id);
    else window.localStorage.removeItem(COMPARE_KEY);
  };
  const setHorizon = (m: number) => {
    setMonths(m);
    window.localStorage.setItem(HORIZON_KEY, String(m));
  };
  const setTiles = (next: TileId[]) => {
    setShownTiles(next);
    window.localStorage.setItem(TILES_KEY, next.join(","));
  };
  const chooseView = (next: PlannerView) => {
    setView(next);
    if (next !== "custom") setEditingLayout(false);
    window.localStorage.setItem(VIEW_KEY, next);
  };

  if (
    !accounts.data ||
    !transactions.data ||
    !templates.data ||
    !categories.data ||
    !rates.data ||
    !loaded ||
    !scenarios.ready
  ) {
    return <Spinner />;
  }

  const firstMonth = todayISO().slice(0, 7);

  // with the switch on, VICTVS income comes from the seasonal forecast instead
  // of the ledger's planned VICTVS income (the category payouts are filed
  // under, found the way Mark paid finds it); marking VICTVS as lost wins
  const victvsCategory = categories.data.find((c) => c.direction === "income" && c.name.toLowerCase().includes("victvs"));
  const forecastOn = (p: Plan) => p.victvsForecast === true && victvsForecast != null && !(victvsCategory && p.lostIncome.includes(victvsCategory.id));
  const victvsFlows = (p: Plan) =>
    forecastOn(p)
      ? victvsForecastFlows(victvsForecast!, firstMonth, {
          accountId: userSettings.data?.victvsAccountId ?? null,
          categoryId: victvsCategory?.id ?? "",
          label: t("victvs.forecastTitle"),
        })
      : [];
  const droppedIncome = (p: Plan) => {
    const dropped = planDroppedIncome(p);
    if (forecastOn(p) && victvsCategory) dropped.add(victvsCategory.id);
    return dropped;
  };
  // anything that isn't a credit card can be sold to get through a bad month
  const drawable = accounts.data.filter((a) => !a.archived && a.kind !== "credit_card");
  const fundingOrder = planFundingOrder(plan, drawable.map((a) => a.id));
  const fundingArg = {
    order: fundingOrder,
    overrides: plan.funding?.overrides ?? {},
    routine: plan.funding?.routine ?? [],
  };

  // a converted income lands where it's converted into, less the middleman's usual cut
  const cut = conversionCut(transactions.data, accounts.data, rates.data.usdPer);
  const base = projectCashflow({
    accounts: accounts.data,
    transactions: transactions.data,
    templates: templates.data,
    usdPer: rates.data.usdPer,
    goldRatios: goldRatiosOf(rates.data),
    display: displayCurrency,
    fromDate: todayISO(),
    months,
    conversionCut: cut,
    cardEstimates: cardEstimates.data,
    cardSpend,
  });
  // the plan re-runs the same engine with its own rate path and flows, so the
  // two lines differ only by the assumptions themselves
  // Savings-finance overlay: pure, ephemeral, one-directional. Toggling a plan
  // on adds its cash-out schedule to this render and nothing else — no
  // transactions, no templates, nothing written anywhere.
  const savingsFlows = (savingsPlans.data ?? [])
    .filter((record) => overlaidSavings.includes(record.id))
    .flatMap((record) =>
      savingsOverlayFlows(
        buildSavingsPlan(normalizeSavingsBody(record.body, todayISO()).input),
        months,
        firstMonth
      )
    );

  const planned = projectCashflow({
    accounts: accounts.data,
    transactions: transactions.data,
    templates: templates.data,
    usdPer: rates.data.usdPer,
    goldRatios: goldRatiosOf(rates.data),
    display: displayCurrency,
    fromDate: todayISO(),
    months,
    conversionCut: cut,
    cardEstimates: cardEstimates.data,
    cardSpend,
    ratePath: buildRatePath(rates.data.usdPer, plan.devaluation),
    extraFlows: [...planExtraFlows(plan, months, firstMonth), ...victvsFlows(plan), ...savingsFlows],
    replaceCategories: planReplacedCategories(plan),
    dropIncomeCategories: droppedIncome(plan),
    funding: fundingArg,
  });

  // an optional second scenario, drawn alongside so two futures can be read
  // against each other rather than remembered
  const comparePlan =
    compareId && compareId !== scenarios.selectedId
      ? scenarios.scenarios.find((p) => p.id === compareId)
      : undefined;
  const compareNormalized = comparePlan
    ? normalizePlan(comparePlan.body, firstMonth)
    : null;
  const compared = compareNormalized
    ? projectCashflow({
        accounts: accounts.data,
        transactions: transactions.data,
        templates: templates.data,
        usdPer: rates.data.usdPer,
        goldRatios: goldRatiosOf(rates.data),
        display: displayCurrency,
        fromDate: todayISO(),
        months,
        conversionCut: cut,
        cardEstimates: cardEstimates.data,
        cardSpend,
        ratePath: buildRatePath(rates.data.usdPer, compareNormalized.devaluation),
        extraFlows: [...planExtraFlows(compareNormalized, months, firstMonth), ...victvsFlows(compareNormalized)],
        replaceCategories: planReplacedCategories(compareNormalized),
        dropIncomeCategories: droppedIncome(compareNormalized),
        funding: {
          order: planFundingOrder(compareNormalized, drawable.map((a) => a.id)),
          overrides: compareNormalized.funding?.overrides ?? {},
          routine: compareNormalized.funding?.routine ?? [],
        },
      })
    : null;

  // pre-fill suggestions from what the user actually spends
  const spend = averageMonthlySpend({
    transactions: transactions.data,
    accounts: accounts.data,
    categories: categories.data,
    usdPer: rates.data.usdPer,
    display: displayCurrency,
    windowMonths: 3,
    today: todayISO(),
  });
  const averageByCategory = new Map(spend.categories.map((c) => [c.categoryId ?? "", c.monthlyAverage]));

  const fmt = (v: number) => formatAmount(v, displayCurrency, locale);

  // the seam with the Next 12 months tab: what the Timeline still has coming
  // in its next twelve months (the one month engine, lib/ui/monthly.ts)
  // against the baseline's net for the same months. They're built
  // differently (the forecast adds recurring items not laid out yet and
  // skips what's overdue), so a gap is shown and explained, not hidden.
  const seamMonths = Math.min(12, base.months.length);
  const forecastNet = base.months.slice(0, seamMonths).reduce((sum, m) => sum + m.net, 0);
  const timelineNet = ledgerMonths({
    transactions: transactions.data,
    accounts: accounts.data,
    book: buildPlanningBook({
      accounts: accounts.data,
      transactions: transactions.data,
      estimates: cardEstimates.data,
      settings: cardSpend,
      today: todayISO(),
    }),
    usdPer: rates.data.usdPer,
    display: displayCurrency,
    today: todayISO(),
    from: firstMonth,
    to: stepMonth(firstMonth, seamMonths - 1),
    legacy: includeLegacy,
  }).reduce((sum, m) => sum + m.toCome.income - m.toCome.expense, 0);
  const seamApart = Math.abs(forecastNet - timelineNet) > Math.max(1, Math.abs(timelineNet) * 0.01);
  const categoryName = (id: string) => categories.data?.find((c) => c.id === id)?.name ?? "";
  const expenseCategories = categories.data.filter((c) => c.direction === "expense");
  const incomeCategories = categories.data.filter((c) => c.direction === "income");
  const budgetByCategory = new Map(plan.budgets.map((b) => [b.categoryId, b]));

  const baseEnd = base.months[base.months.length - 1]?.endNetWorth ?? base.startNetWorth;
  const planEnd = planned.months[planned.months.length - 1]?.endNetWorth ?? planned.startNetWorth;
  const delta = planEnd - baseEnd;
  const hasPlan = !planIsEmpty(plan);

  const chartData = planned.months.map((m, i) => ({
    month: m.month,
    plan: Math.round(m.endNetWorth * 100) / 100,
    base: Math.round(base.months[i].endNetWorth * 100) / 100,
    ...(compared ? { compare: Math.round((compared.months[i]?.endNetWorth ?? 0) * 100) / 100 } : {}),
  }));

  // your ranking first, then anything you haven't ranked — including accounts
  // you've switched off, which stay listed so you can switch them back on
  const rankedIds = [
    ...(plan.funding?.order ?? []).filter((id) => drawable.some((a) => a.id === id)),
    ...drawable.map((a) => a.id).filter((id) => !(plan.funding?.order ?? []).includes(id)),
  ];
  const fundingRows = rankedIds.map((id) => drawable.find((a) => a.id === id)!);
  // what each account holds today, so the card can show start → sold → left
  const startBalances = computeBalances(accounts.data, transactions.data, goldRatiosOf(rates.data));

  // what-if items read best in the order they'll happen; grouping by
  // direction is a switch because sometimes you want all the outgoings together
  const byStart = (a: PlanItem, b: PlanItem) =>
    a.startMonth < b.startMonth ? -1 : a.startMonth > b.startMonth ? 1 : 0;
  const itemGroups = groupItems.value || splitItems.value
    ? (["income", "expense"] as const)
        .map((direction) => ({
          direction,
          items: plan.items.filter((i) => i.direction === direction).sort(byStart),
        }))
        .filter((g) => g.items.length > 0)
    : [{ direction: "all" as const, items: [...plan.items].sort(byStart) }];

  const accountName = (id: string) => accounts.data?.find((a) => a.id === id)?.name ?? id;
  const accountCurrency = (id: string) => accounts.data?.find((a) => a.id === id)?.currency ?? "USD";
  // a month is only called short once it's short by real money, not by dust
  const shortFloor = shortThreshold(displayCurrency, rates.data.usdPer, shortLira.value);
  const brokeMonth = firstUncoveredMonth(planned, shortFloor);
  // everything sold across the horizon: once per asset, and month by month
  const salesByMonth = planned.months
    .filter((m) => m.draws.length > 0 || isShort(m, shortFloor))
    .map((m) => ({ month: m.month, draws: m.draws, uncovered: m.uncovered, shortfall: m.shortfall }));
  const salesByAsset = (() => {
    const acc = new Map<string, { amount: number; value: number; months: number; lastMonth: string }>();
    for (const m of planned.months) {
      for (const d of m.draws) {
        const row = acc.get(d.accountId) ?? { amount: 0, value: 0, months: 0, lastMonth: m.month };
        row.amount += d.amount;
        row.value += d.value;
        row.months += 1;
        row.lastMonth = m.month;
        acc.set(d.accountId, row);
      }
    }
    return acc;
  })();
  const drawnTotal = totalDrawn(planned);

  const milestones = planMilestones(planned);
  const baseMilestones = new Map(planMilestones(base).map((m) => [m.months, m.netWorth]));

  // every number the headline can show; you pick which ones earn a tile
  const good = "text-emerald-600";
  const bad = "text-red-600";
  const horizonIncome = planned.months.reduce((n, m) => n + m.income, 0);
  const horizonExpense = planned.months.reduce((n, m) => n + m.expense, 0);
  const lowest = planned.months.reduce(
    (low, m) => (m.endNetWorth < low.endNetWorth ? m : low),
    planned.months[0] ?? { month: firstMonth, endNetWorth: base.startNetWorth }
  );
  const safeMonths = planned.months.findIndex((m) => isShort(m, shortFloor));

  const tileFor = (id: TileId): { label: string; value: string; hint?: string; tone?: string } => {
    switch (id) {
      case "start":
        return { label: t("projections.startNetWorth"), value: fmt(base.startNetWorth) };
      case "end":
        return {
          label: `${t("planner.endWithPlan")} · ${horizonLabel(months, t)}`,
          value: fmt(planEnd),
          tone: planEnd >= base.startNetWorth ? good : bad,
        };
      case "delta":
        return {
          label: t("planner.vsToday"),
          value: hasPlan ? `${delta >= 0 ? "+" : "−"}${fmt(Math.abs(delta))}` : "—",
          hint: t("planner.vsBaseHint"),
          tone: delta >= 0 ? good : bad,
        };
      case "sold":
        return {
          label: t("planner.soldToGetBy"),
          value: fmt(drawnTotal),
          hint: brokeMonth
            ? t("planner.runsOutIn", { month: monthLabelOf(brokeMonth, locale) })
            : t("planner.coveredThroughout"),
          tone: brokeMonth ? bad : "text-amber-600",
        };
      case "avg":
        return {
          label: t("planner.avgMonthly"),
          value: fmt(averageMonthlyNet(planned)),
          tone: averageMonthlyNet(planned) >= 0 ? good : bad,
        };
      case "runway":
        return {
          label: t("planner.runway"),
          value: safeMonths < 0 ? t("planner.runwayClear") : t("planner.runwayMonths", { count: safeMonths }),
          hint: brokeMonth ? monthLabelOf(brokeMonth, locale) : undefined,
          tone: safeMonths < 0 ? good : bad,
        };
      case "lowest":
        return {
          label: t("planner.lowestPoint"),
          value: fmt(lowest.endNetWorth),
          hint: monthLabelOf(lowest.month, locale),
          tone: lowest.endNetWorth >= 0 ? good : bad,
        };
      case "income":
        return { label: t("planner.horizonIncome"), value: fmt(horizonIncome), tone: good };
      case "expense":
        return { label: t("planner.horizonExpense"), value: fmt(horizonExpense), tone: bad };
    }
  };

  const setBudget = (categoryId: string, patch: Partial<CategoryBudget>) => {
    const existing = budgetByCategory.get(categoryId);
    const name = categories.data?.find((c) => c.id === categoryId)?.name ?? "";
    const next = existing
      ? plan.budgets.map((b) => (b.categoryId === categoryId ? { ...b, ...patch } : b))
      : [...plan.budgets, { categoryId, label: name, monthlyAmount: 0, currency: displayCurrency, enabled: true, ...patch }];
    persist({ ...plan, budgets: next });
  };

  const saveItem = (item: PlanItem) => {
    const exists = plan.items.some((i) => i.id === item.id);
    persist({
      ...plan,
      items: exists ? plan.items.map((i) => (i.id === item.id ? item : i)) : [...plan.items, item],
    });
    setEditing(null);
    setAdding(false);
  };

  /**
   * The what-if list, for one direction or both. Split out so the combined
   * card and the two separate ones are the same code — a bug fixed in one
   * can't survive in the other.
   */
  const itemsCard = (only: "all" | TxDirection) => {
    const groups = only === "all" ? itemGroups : itemGroups.filter((g) => g.direction === only);
    const count = groups.reduce((n, g) => n + g.items.length, 0);
    const title =
      only === "income"
        ? t("planner.itemsIncomeTitle")
        : only === "expense"
          ? t("planner.itemsExpenseTitle")
          : t("planner.itemsTitle");
    const id = only === "all" ? "items" : only === "income" ? "itemsIncome" : "itemsExpense";
    return (
      <PlanCard
        id={id}
        size={SIZE[id]}
        title={title}
        actions={
          <Button variant="primary" onClick={() => setAdding(true)}>
            + {t("planner.addItem")}
          </Button>
        }
        // how the list is arranged is a setting, not the card's action
        footer={
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            {only === "all" ? (
              <label className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  className="h-4 w-4 accent-teal-600"
                  checked={groupItems.value}
                  onChange={(e) => groupItems.setValue(e.target.checked)}
                />
                {t("planner.groupByType")}
              </label>
            ) : null}
            <label className="flex items-center gap-1.5">
              <input
                type="checkbox"
                className="h-4 w-4 accent-teal-600"
                checked={splitItems.value}
                onChange={(e) => splitItems.setValue(e.target.checked)}
              />
              {t("planner.splitItems")}
            </label>
          </div>
        }
      >
        {count === 0 ? (
          <EmptyState>{t("planner.itemsEmpty")}</EmptyState>
        ) : (
          <ul className="-my-3 divide-y divide-[var(--edge-soft)]">
            {groups.map(({ direction, items }) => (
              <Fragment key={direction}>
                {/* the heading is noise on a card that only holds one kind */}
                {groupItems.value && only === "all" && direction !== "all" ? (
                  <li className="bg-[var(--edge-soft)]/60 px-2 py-1 text-[10px] font-medium uppercase tracking-wide text-zinc-500">
                    {direction === "income" ? t("tx.income") : t("tx.expense")}
                  </li>
                ) : null}
                {items.map((item) => (
                  <li key={item.id} className={`flex items-center gap-3 py-3 ${item.enabled ? "" : "opacity-50"}`}>
                    <input
                      type="checkbox"
                      className="h-4 w-4 accent-teal-600"
                      checked={item.enabled}
                      onChange={(e) =>
                        persist({
                          ...plan,
                          items: plan.items.map((i) => (i.id === item.id ? { ...i, enabled: e.target.checked } : i)),
                        })
                      }
                      aria-label={item.label}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate text-sm font-medium">{item.label}</span>
                        <Badge tone={item.direction === "income" ? "green" : "red"}>
                          {t(`tx.${item.direction}`)}
                        </Badge>
                        <Badge tone="zinc">{t(`planner.freq_${item.frequency}`)}</Badge>
                      </div>
                      <div className="mt-0.5 text-xs text-zinc-500">
                        {t("planner.startsOn", { month: monthLabelOf(item.startMonth, locale) })}
                        {item.frequency !== "once"
                          ? ` · ${
                              item.durationMonths != null
                                ? t("planner.untilMonth", {
                                    month: monthLabelOf(addMonthKey(item.startMonth, item.durationMonths - 1), locale),
                                  })
                                : t("planner.ongoing")
                            }`
                          : ""}
                        {" · "}
                        {t("planner.horizonTotal", {
                          amount: formatAmount(
                            itemHorizonTotal(item, months, plan.devaluation, firstMonth),
                            item.currency,
                            locale
                          ),
                        })}
                      </div>
                    </div>
                    <span
                      className={`text-sm font-semibold tabular-nums ${
                        item.direction === "income" ? "text-green-600" : "text-red-600"
                      }`}
                    >
                      {item.direction === "income" ? "+" : "−"}
                      {formatAmount(item.amount, item.currency, locale)}
                    </span>
                    <Button variant="ghost" aria-label={t("common.edit")} onClick={() => setEditing(item)}>
                      ✎
                    </Button>
                    <Button
                      variant="ghost"
                      aria-label={t("common.delete")}
                      onClick={() => persist({ ...plan, items: plan.items.filter((i) => i.id !== item.id) })}
                    >
                      ✕
                    </Button>
                  </li>
                ))}
              </Fragment>
            ))}
          </ul>
        )}
      </PlanCard>
    );
  };

  // every placeable card, so the classic columns and the custom grid
  // render exactly the same content
  const blocks: GridBlock[] = [
    {
      id: "tiles",
      title: t("planner.blockHeadline"),
      size: SIZE.tiles,
      node: (
        <>
      {/* headline: pick which numbers matter to you; the four-across grid
          keeps every tile the size it was */}
      <div className="space-y-2">
        <div className="flex justify-end">
          <button
            onClick={() => setPickingTiles((v) => !v)}
            aria-expanded={pickingTiles}
            className="rounded-md px-2 py-0.5 text-[11px] font-medium text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-300"
          >
            {pickingTiles ? t("common.close") : t("planner.chooseTiles")}
          </button>
        </div>
        {pickingTiles ? (
          <div className="flex flex-wrap gap-x-4 gap-y-1 rounded-lg border border-dashed border-[var(--edge)] p-2">
            {TILE_IDS.map((id) => (
              <label key={id} className="flex items-center gap-1.5 text-xs text-zinc-500">
                <input
                  type="checkbox"
                  className="h-3.5 w-3.5 accent-teal-600"
                  checked={shownTiles.includes(id)}
                  onChange={() =>
                    setTiles(
                      shownTiles.includes(id)
                        ? shownTiles.filter((x) => x !== id)
                        : [...TILE_IDS.filter((x) => shownTiles.includes(x) || x === id)]
                    )
                  }
                />
                {tileFor(id).label}
              </label>
            ))}
          </div>
        ) : null}
        {/* every tile the same size: rows of equal height, the label and the
            hint each held to one line */}
        <div className="grid auto-rows-fr gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {shownTiles.map((id) => {
            const tile = tileFor(id);
            return (
              <Card key={id} className="min-w-0 px-4 py-3">
                <div data-plan-tile={id} className="flex h-full flex-col">
                  <div className="truncate text-xs text-zinc-500" title={tile.label}>{tile.label}</div>
                  <div className={`mt-1 truncate text-2xl font-bold tabular-nums ${tile.tone ?? ""}`}>{tile.value}</div>
                  {tile.hint ? (
                    <div className="mt-0.5 truncate text-xs text-zinc-400" title={tile.hint}>{tile.hint}</div>
                  ) : null}
                </div>
              </Card>
            );
          })}
        </div>
        {seamMonths > 0 ? (
          <p
            className="text-xs text-zinc-500"
            data-seam
            data-seam-forecast={Math.round(forecastNet)}
            data-seam-timeline={Math.round(timelineNet)}
          >
            {seamApart
              ? t("planCards.seam", { forecast: fmt(forecastNet), timeline: fmt(timelineNet) })
              : t("planCards.seamAgrees", { forecast: fmt(forecastNet) })}
            {seamApart ? <span className="text-zinc-400"> {t("planCards.seamWhy")}</span> : null}
          </p>
        ) : null}
      </div>
        </>
      ),
    },
    {
      id: "chart",
      title: t("planner.chartTitle"),
      size: SIZE.chart,
      node: (
        <>
        {/* the picture: it fills its card rather than scrolling in it */}
        <PlanCard id="chart" size={SIZE.chart} fill title={`${t("planner.chartTitle")} (${displayCurrency})`}>
          <div className="h-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={chartData} margin={{ top: 8, right: 12, bottom: 0, left: 8 }}>
                <CartesianGrid stroke="var(--viz-grid)" strokeWidth={1} vertical={false} />
                <XAxis
                  dataKey="month"
                  tick={{ fontSize: 11, fill: "var(--viz-muted)" }}
                  tickLine={false}
                  axisLine={{ stroke: "var(--viz-axis)" }}
                  interval="preserveStartEnd"
                  minTickGap={28}
                />
                <YAxis
                  tick={{ fontSize: 11, fill: "var(--viz-muted)" }}
                  tickLine={false}
                  axisLine={false}
                  width={70}
                  tickFormatter={(v: number) => Intl.NumberFormat(locale, { notation: "compact" }).format(v)}
                />
                <Tooltip contentStyle={tooltipStyle} formatter={(v) => fmt(Number(v))} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Line
                  type="monotone"
                  dataKey="base"
                  name={t("planner.baseLine")}
                  stroke="var(--viz-series-2)"
                  strokeWidth={2}
                  strokeDasharray="6 4"
                  dot={false}
                  isAnimationActive={false}
                />
                <Line
                  type="monotone"
                  dataKey="plan"
                  name={t("planner.planLine")}
                  stroke="var(--viz-series-1)"
                  strokeWidth={2}
                  dot={false}
                  isAnimationActive={false}
                  activeDot={{ r: 4 }}
                />
                {compared ? (
                  <Line
                    type="monotone"
                    dataKey="compare"
                    name={comparePlan?.name ?? t("planner.compareLine")}
                    stroke="var(--viz-series-3)"
                    strokeWidth={2}
                    strokeDasharray="2 3"
                    dot={false}
                    isAnimationActive={false}
                  />
                ) : null}
              </LineChart>
            </ResponsiveContainer>
          </div>
        </PlanCard>
        </>
      ),
    },
    {
      id: "projections",
      title: t("projections.title"),
      size: SIZE.projections,
      node: (
        <>
        {/* the same numbers, readable — with the control that shapes them,
            which stays put while the months scroll under it */}
        <PlanCard
          id="projections"
          size={SIZE.projections}
          title={t("projections.title")}
          toolbar={<HorizonSlider months={months} onChange={setHorizon} />}
        >
          <div className="-mx-2 -my-3">
            <table className="stack-sm w-full text-sm tabular-nums pocket:max-sm:[&_tr]:grid! pocket:max-sm:[&_tr]:grid-cols-2 pocket:max-sm:[&_tr]:gap-x-5 pocket:max-sm:[&_td]:flex-wrap pocket:max-sm:[&_td]:gap-y-0! pocket:max-sm:[&_td]:border-0! pocket:max-sm:[&_td]:py-1! pocket:max-sm:[&_td:not(:first-child)]:justify-end! pocket:max-sm:[&_td:not(:first-child)::before]:mr-auto pocket:max-sm:[&_td:first-child]:col-span-2 pocket:max-sm:[&_td:first-child]:justify-start! pocket:max-sm:[&_td:first-child]:font-semibold">
              <thead className="sticky top-0 bg-[var(--surface)]">
                <tr className="text-left text-xs text-zinc-400">
                  <th className="px-2 py-1 font-medium">{t("projections.month")}</th>
                  <th className="px-2 py-1 text-right font-medium">{t("dashboard.income")}</th>
                  <th className="px-2 py-1 text-right font-medium">{t("dashboard.expense")}</th>
                  <th className="px-2 py-1 text-right font-medium">{t("dashboard.net")}</th>
                  <th className="px-2 py-1 text-right font-medium">{t("projections.endOfMonth")}</th>
                </tr>
              </thead>
              <tbody>
                {planned.months.map((m) => {
                  const open = expanded.has(m.month);
                  return (
                    <Fragment key={m.month}>
                      <tr
                        className="cursor-pointer border-t border-zinc-100 hover:bg-[var(--edge-soft)] dark:border-zinc-800"
                        onClick={() => toggleMonth(m.month)}
                      >
                        <td className="px-2 py-1.5">
                          <button
                            className="flex items-center gap-1.5 whitespace-nowrap text-left"
                            aria-expanded={open}
                            aria-label={monthLabelOf(m.month, locale)}
                          >
                            <span className="w-2 text-zinc-400">{open ? "▾" : "▸"}</span>
                            {monthLabelOf(m.month, locale)}
                          </button>
                        </td>
                        <td className="px-2 py-1.5 text-right text-emerald-600" data-label={t("dashboard.income")}>{fmt(m.income)}</td>
                        <td className="px-2 py-1.5 text-right" data-label={t("dashboard.expense")}>{fmt(m.expense)}</td>
                        {/* a minus month paid out of routine accounts — what earlier
                            months left behind — is a warning; one that goes unpaid or
                            dips into savings you didn't mark routine is trouble */}
                        <td
                          className={`px-2 py-1.5 text-right font-medium ${
                            m.net >= 0
                              ? "text-emerald-600"
                              : isShort(m, shortFloor) || soldFromReserve(m)
                                ? "text-red-600"
                                : "text-amber-600"
                          }`}
                          title={
                            m.net >= 0
                              ? undefined
                              : isShort(m, shortFloor)
                                ? t("planner.shortTip")
                                : soldFromReserve(m)
                                  ? t("planner.netReserveTip")
                                  : t("planner.netCoveredTip")
                          }
                          data-label={t("dashboard.net")}
                        >
                          {m.net >= 0 ? "+" : ""}
                          {fmt(m.net)}
                        </td>
                        <td className="px-2 py-1.5 text-right font-semibold" data-label={t("projections.endOfMonth")}>
                          <span className="inline-flex items-center gap-1.5">
                            {isShort(m, shortFloor) ? (
                              <span title={t("planner.shortTip")}>
                                <Badge tone="red">{t("planner.short")}</Badge>
                              </span>
                            ) : soldFromReserve(m) ? (
                              <span title={t("planner.soldTip")}>
                                <Badge tone="amber">{t("planner.sold")}</Badge>
                              </span>
                            ) : null}
                            {fmt(m.endNetWorth)}
                          </span>
                        </td>
                      </tr>
                      {open ? (
                        <tr className="stack-attach border-t border-zinc-100 bg-[var(--edge-soft)]/60 dark:border-zinc-800">
                          <td colSpan={5} className="px-2 py-2">
                            {m.shortfall > 0.005 ? (
                              <div className="mb-2 space-y-1 rounded-lg border border-[var(--edge)] px-4 py-2">
                                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                  <span className="font-medium">
                                    {t("planner.monthShort", { amount: fmt(m.shortfall) })}
                                  </span>
                                  <label
                                    className="flex items-center gap-1.5 text-zinc-500"
                                    onClick={(e) => e.stopPropagation()}
                                  >
                                    {t("planner.payFrom")}
                                    <Select
                                      aria-label={t("planner.payFrom")}
                                      className="!w-auto"
                                      value={plan.funding?.overrides?.[m.month] ?? ""}
                                      onChange={(e) => {
                                        const overrides = { ...(plan.funding?.overrides ?? {}) };
                                        if (e.target.value) overrides[m.month] = e.target.value;
                                        else delete overrides[m.month];
                                        persist({ ...plan, funding: { ...plan.funding, overrides } });
                                      }}
                                    >
                                      <option value="">{t("planner.inOrder")}</option>
                                      {fundingRows
                                        .filter((a) => !(plan.funding?.disabled ?? []).includes(a.id))
                                        .map((a) => (
                                          <option key={a.id} value={a.id}>
                                            {a.name}
                                          </option>
                                        ))}
                                    </Select>
                                  </label>
                                </div>
                                {m.draws.map((d, i) => (
                                  <div key={i} className="mx-auto flex w-full max-w-md items-center gap-2 text-xs">
                                    <span className="min-w-0 flex-1 truncate text-right text-zinc-600 dark:text-zinc-300">
                                      {accountName(d.accountId)}
                                      <span className="ml-1.5 text-[10px] text-zinc-400">
                                        −{formatAmount(d.amount, accountCurrency(d.accountId), locale)}
                                      </span>
                                    </span>
                                    <span aria-hidden className="h-3.5 w-px shrink-0 bg-[var(--edge)]" />
                                    <span className="w-28 shrink-0 tabular-nums text-amber-600">−{fmt(d.value)}</span>
                                  </div>
                                ))}
                                {isShort(m, shortFloor) ? (
                                  <p className="text-xs font-medium text-red-600">
                                    {t("planner.uncovered", { amount: fmt(m.uncovered) })}
                                  </p>
                                ) : null}
                              </div>
                            ) : null}
                            {m.lines.length === 0 ? (
                              <p className="px-4 text-xs text-zinc-400">{t("planner.monthEmpty")}</p>
                            ) : (
                              // what came in and what went out, kept apart —
                              // a mixed list of both is hard to read down
                              <div className="space-y-2">
                                {(["income", "expense"] as const).map((direction) => {
                                  const group = m.lines.filter((l) => l.direction === direction);
                                  if (group.length === 0) return null;
                                  const total = group.reduce((sum, l) => sum + l.amount, 0);
                                  return (
                                    <div key={direction}>
                                      <div
                                        data-line-group={direction}
                                        className="mx-auto flex w-full max-w-md items-center gap-2 text-[10px] font-medium uppercase tracking-wide text-zinc-400"
                                      >
                                        <span className="flex-1 text-right">
                                          {direction === "income" ? t("dashboard.income") : t("dashboard.expense")}
                                        </span>
                                        <span aria-hidden className="h-3.5 w-px shrink-0 bg-transparent" />
                                        <span className="w-28 shrink-0 tabular-nums">
                                          {direction === "income" ? "+" : "−"}
                                          {fmt(total)}
                                        </span>
                                      </div>
                                      <ul className="space-y-0.5">
                                        {group.map((line, i) => (
                                          <li
                                            key={i}
                                            className="mx-auto flex w-full max-w-md items-center gap-2 text-xs"
                                          >
                                            <span className="min-w-0 flex-1 truncate text-right text-zinc-600 dark:text-zinc-300">
                                              {line.label || categoryName(line.categoryId) || t("common.none")}
                                              {line.categoryId && categoryName(line.categoryId) && line.label ? (
                                                <span className="ml-1.5 text-[10px] text-zinc-400">
                                                  {categoryName(line.categoryId)}
                                                </span>
                                              ) : null}
                                            </span>
                                            <span aria-hidden className="h-3.5 w-px shrink-0 bg-[var(--edge)]" />
                                            <span
                                              className={`w-28 shrink-0 tabular-nums ${
                                                direction === "income" ? "text-emerald-600" : "text-red-600"
                                              }`}
                                            >
                                              {direction === "income" ? "+" : "−"}
                                              {fmt(line.amount)}
                                            </span>
                                          </li>
                                        ))}
                                      </ul>
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </td>
                        </tr>
                      ) : null}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </PlanCard>
        </>
      ),
    },
    {
      id: "sales",
      title: t("planner.salesTitle"),
      size: SIZE.sales,
      node: (
        <>
        {/* everything sold, month by month — its own card so it can be given
            the room it needs, or hidden entirely */}
        <PlanCard id="sales" size={SIZE.sales} title={t("planner.salesTitle")}>
          <div>
            {salesByMonth.length === 0 ? (
              <EmptyState>{t("planner.salesEmpty")}</EmptyState>
            ) : (
              <div>
                {salesByMonth.map((m) => (
                  <div key={m.month} className="border-t border-[var(--edge-soft)] py-2 first:border-t-0">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-medium">{monthLabelOf(m.month, locale)}</span>
                      <span className="text-zinc-400">{t("planner.monthShort", { amount: fmt(m.shortfall) })}</span>
                    </div>
                    {m.draws.map((d, i) => (
                      <div key={i} className="mx-auto flex w-full max-w-md items-center gap-2 text-xs">
                        <span className="min-w-0 flex-1 truncate text-right text-zinc-600 dark:text-zinc-300">
                          {accountName(d.accountId)}
                          <span className="ml-1.5 text-[10px] text-zinc-400">
                            −{formatAmount(d.amount, accountCurrency(d.accountId), locale)}
                          </span>
                        </span>
                        <span aria-hidden className="h-3.5 w-px shrink-0 bg-[var(--edge)]" />
                        <span className={`w-28 shrink-0 tabular-nums ${d.routine ? "text-zinc-500" : "text-amber-600"}`}>
                          −{fmt(d.value)}
                        </span>
                      </div>
                    ))}
                    {isShort(m, shortFloor) ? (
                      <p className="text-xs font-medium text-red-600">
                        {t("planner.uncovered", { amount: fmt(m.uncovered) })}
                      </p>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </div>
        </PlanCard>
        </>
      ),
    },
    {
      id: "dev",
      title: t("planner.devaluationTitle"),
      size: SIZE.dev,
      node: (
        <>
        {/* the assumption that dominates a 10-year view from Turkey */}
        <PlanCard id="dev" size={SIZE.dev} title={t("planner.devalTitle")}>
          <div className="space-y-3">
            <label className="flex items-start gap-2">
              <input
                type="checkbox"
                className="mt-0.5 h-4 w-4 accent-teal-600"
                checked={plan.devaluation.enabled}
                onChange={(e) => {
                  const next = { ...plan.devaluation, enabled: e.target.checked };
                  // turned on for the first time, at the default rate: start from the lira's
                  // real three-year average (or the longest there is) instead of a guess
                  const untouched = next.basisYears == null && next.pctPerYear === NO_DEVALUATION.pctPerYear;
                  const real = liraAverages.find((a) => a.years === 3) ?? liraAverages.at(-1);
                  setDevaluation(next.enabled && untouched && real ? { ...next, pctPerYear: planRate(real.pct), basisYears: real.years } : next);
                }}
              />
              <span>
                <span className="block text-sm font-medium">{t("planner.devalEnable")}</span>
                <span className="block text-xs text-zinc-500">{t("planner.devalHint")}</span>
              </span>
            </label>
            {plan.devaluation.enabled ? (
              <>
                <div className="flex items-center gap-3">
                  <input
                    type="range"
                    min="1"
                    max="60"
                    step="1"
                    value={plan.devaluation.pctPerYear}
                    onChange={(e) => setDevaluation({ ...plan.devaluation, pctPerYear: Number(e.target.value), basisYears: null })}
                    className="flex-1 accent-teal-600"
                    aria-label={t("planner.devalRate")}
                  />
                  <span className="w-28 text-right text-sm font-semibold tabular-nums">
                    −{plan.devaluation.pctPerYear}% {t("planner.perYear")}
                  </span>
                </div>
                <p className="text-xs text-zinc-500">
                  {t("planner.devalExplain", {
                    years: Math.max(1, Math.round(months / 12)),
                    pct: Math.round((1 - retentionFactor(plan.devaluation, months)) * 100),
                  })}
                </p>
                <div data-deval-real className="space-y-1.5">
                  {liraHistory.isLoading ? (
                    <p className="text-xs text-zinc-400">{t("planner.devalRealLoading")}</p>
                  ) : liraAverages.length === 0 ? (
                    <p className="text-xs text-zinc-400">{t("planner.devalRealMissing")}</p>
                  ) : (
                    <>
                      <div role="group" aria-label={t("planner.devalReal")} className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs text-zinc-500">{t("planner.devalReal")}:</span>
                        {liraAverages.map((a) => {
                          const pct = planRate(a.pct);
                          const on = plan.devaluation.basisYears === a.years && plan.devaluation.pctPerYear === pct;
                          return (
                            <button
                              key={a.years}
                              type="button"
                              aria-pressed={on}
                              aria-label={t("planner.devalRealPick", { n: a.years, pct })}
                              onClick={() => setDevaluation({ ...plan.devaluation, pctPerYear: pct, basisYears: a.years })}
                              className={`rounded-full border px-2.5 py-0.5 text-xs font-medium tabular-nums transition-colors ${
                                on
                                  ? "border-teal-600 bg-teal-600 text-white dark:border-teal-500 dark:bg-teal-500 dark:text-zinc-950"
                                  : "border-[var(--edge)] text-zinc-600 hover:bg-[var(--edge-soft)] dark:text-zinc-300"
                              }`}
                            >
                              {t("planner.devalRealWindow", { n: a.years, pct })}
                            </button>
                          );
                        })}
                      </div>
                      {(() => {
                        const basis = liraAverages.find(
                          (a) => a.years === plan.devaluation.basisYears && planRate(a.pct) === plan.devaluation.pctPerYear
                        );
                        if (!basis) return null;
                        const params = {
                          n: basis.years,
                          from: basis.from.tryPerUsd.toFixed(2),
                          to: basis.to.tryPerUsd.toFixed(2),
                        };
                        return (
                          <p data-deval-basis className="text-xs text-zinc-500">
                            {basis.years === 1 ? t("planner.devalRealBasisOne", params) : t("planner.devalRealBasis", params)}
                          </p>
                        );
                      })()}
                    </>
                  )}
                </div>
              </>
            ) : null}
          </div>
        </PlanCard>
        </>
      ),
    },
    {
      id: "lost",
      title: t("planner.lostIncomeTitle"),
      size: SIZE.lost,
      node: (
        <>
        {/* what if an income source stops */}
        <PlanCard id="lost" size={SIZE.lost} title={t("planner.lostIncomeTitle")}>
          <div className="space-y-2">
            <p className="text-xs text-zinc-500">{t("planner.lostIncomeHint")}</p>
            <div className="flex flex-wrap gap-1.5">
              {incomeCategories.map((c) => {
                const lost = plan.lostIncome.includes(c.id);
                return (
                  <button
                    key={c.id}
                    onClick={() =>
                      persist({
                        ...plan,
                        lostIncome: lost
                          ? plan.lostIncome.filter((id) => id !== c.id)
                          : [...plan.lostIncome, c.id],
                      })
                    }
                    className={`rounded-full border px-3 py-1 text-xs font-medium transition-all ${
                      lost ? "border-red-500 bg-red-500 text-white line-through" : "text-zinc-500 hover:opacity-80"
                    }`}
                    style={lost ? undefined : { borderColor: c.color }}
                  >
                    {c.name}
                  </button>
                );
              })}
            </div>
          </div>
        </PlanCard>
        </>
      ),
    },
    {
      id: "month",
      title: t("dashboard.card_month-top"),
      size: SIZE.month,
      node: (
        <>
          {/* the dashboard's Month in & out: a month's biggest incomes and expenses, a month back or ahead at a time */}
          <PlanCard id="month" size={SIZE.month} title={t("dashboard.card_month-top")}>
            <MonthInOut />
          </PlanCard>
        </>
      ),
    },
    {
      id: "real",
      title: t("realTerms.title"),
      size: SIZE.real,
      node: (
        <>
          {/* what the tail costs in today's money: a 0% taksit in a sliding
              currency is cheaper than its nominal total says
              (components/realTermsCard.tsx) */}
          <PlanCard id="real" size={SIZE.real} title={t("realTerms.title")}>
            <RealTermsCard />
          </PlanCard>
        </>
      ),
    },
    {
      id: "victvs",
      title: t("victvs.forecastInPlanner"),
      size: SIZE.victvs,
      node: (
        <>
        {/* VICTVS income from the same months in earlier years */}
        <PlanCard id="victvs" size={SIZE.victvs} title={`VICTVS · ${t("victvs.forecastTitle")}`}>
          <div className="space-y-3">
            <label className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                className="mt-0.5"
                checked={plan.victvsForecast === true}
                onChange={(e) => persist({ ...plan, victvsForecast: e.target.checked })}
              />
              <span>
                <span className="font-medium">{t("victvs.forecastInPlanner")}</span>
                <span className="block text-xs text-zinc-500">{t("victvs.forecastInPlannerHint")}</span>
              </span>
            </label>
            {victvsForecast ? <VictvsForecastView forecast={victvsForecast} rows={plan.victvsForecast ? 12 : 6} editable /> : null}
          </div>
        </PlanCard>
        </>
      ),
    },
    {
      id: "funding",
      title: t("planner.fundingTitle"),
      size: SIZE.funding,
      node: (
        <>
        {/* which assets pay for a month that doesn't pay for itself */}
        <PlanCard
          id="funding"
          size={SIZE.funding}
          title={t("planner.fundingTitle")}
          actions={
            <label className="flex items-center gap-1.5 text-xs text-zinc-500">
              <input
                type="checkbox"
                className="h-4 w-4 accent-teal-600"
                checked={plan.funding?.enabled ?? true}
                onChange={(e) =>
                  persist({ ...plan, funding: { ...plan.funding, enabled: e.target.checked } })
                }
              />
              {t("planner.fundingEnabled")}
            </label>
          }
        >
          <div className="space-y-2">
            <p className="text-xs text-zinc-500">{t("planner.fundingHint")}</p>
            {drawable.length === 0 ? (
              <EmptyState>{t("planner.fundingEmpty")}</EmptyState>
            ) : (
              <FundingList
                accounts={fundingRows}
                disabled={plan.funding?.disabled ?? []}
                routine={plan.funding?.routine ?? []}
                startByAccount={startBalances}
                soldByAccount={salesByAsset}
                leftByAccount={planned.months[planned.months.length - 1]?.sourceBalances ?? {}}
                locale={locale}
                onReorder={(ids) => persist({ ...plan, funding: { ...plan.funding, order: ids } })}
                onToggle={(id, key) => {
                  const list = (plan.funding?.[key] ?? []) as string[];
                  persist({
                    ...plan,
                    funding: {
                      ...plan.funding,
                      [key]: list.includes(id) ? list.filter((x) => x !== id) : [...list, id],
                    },
                  });
                }}
              />
            )}

          </div>
        </PlanCard>
        </>
      ),
    },
    // one card or two: sometimes you want the outgoings on their own, and on
    // the custom canvas two cards can sit in two different places
    ...(splitItems.value
      ? ([
          {
            id: "itemsIncome",
            title: t("planner.itemsIncomeTitle"),
            size: SIZE.itemsIncome,
            node: itemsCard("income"),
          },
          {
            id: "itemsExpense",
            title: t("planner.itemsExpenseTitle"),
            size: SIZE.itemsExpense,
            node: itemsCard("expense"),
          },
        ] as GridBlock[])
      : ([
          {
            id: "items",
            title: t("planner.itemsTitle"),
            size: SIZE.items,
            node: itemsCard("all"),
          },
        ] as GridBlock[])),
    {
      id: "savings",
      title: t("savings.overlayTitle"),
      size: SIZE.savings,
      node: (
        <SavingsOverlayCard
          size={SIZE.savings}
          plans={savingsPlans.data ?? []}
          enabled={overlaidSavings}
          today={todayISO()}
          onToggle={(id) =>
            setOverlaidSavings((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
          }
        />
      ),
    },
    {
      id: "debt",
      title: t("planner.loansTitle"),
      size: SIZE.debt,
      node: (
        <PlanLoansCard
          size={SIZE.debt}
          loans={plan.loans ?? []}
          accounts={drawable}
          displayCurrency={displayCurrency}
          firstMonth={firstMonth}
          onChange={(loans) => persist({ ...plan, loans })}
        />
      ),
    },
    {
      id: "budgets",
      title: t("planner.budgetsTitle"),
      size: SIZE.budgets,
      node: (
        <>
        {/* monthly budgets for everyday spending */}
        <PlanCard id="budgets" size={SIZE.budgets} title={t("planner.budgetsTitle")}>
          <div className="space-y-3">
            <p className="text-xs text-zinc-500">{t("planner.budgetsHint")}</p>
            <div className="space-y-2">
              {expenseCategories.map((c) => {
                const budget = budgetByCategory.get(c.id);
                const average = averageByCategory.get(c.id) ?? 0;
                return (
                  // the category (with its 3-month average under it) on the
                  // left, the amount on the right, so a row holds together in
                  // a narrow card
                  <div key={c.id} className="flex flex-wrap items-center gap-2">
                    <div className="min-w-0 flex-1 basis-36 pocket:basis-full">
                      <label className="flex items-center gap-2 text-sm">
                        <input
                          type="checkbox"
                          className="h-4 w-4 accent-teal-600"
                          checked={budget?.enabled ?? false}
                          onChange={(e) =>
                            setBudget(c.id, {
                              enabled: e.target.checked,
                              // first tick seeds from the real 3-month average
                              monthlyAmount: budget?.monthlyAmount || Math.round(average),
                            })
                          }
                        />
                        <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: c.color }} />
                        <span className="truncate">{c.name}</span>
                      </label>
                      {average > 0 ? (
                        <button
                          onClick={() =>
                            // the average is computed in the display currency, so
                            // adopt that currency along with the number
                            setBudget(c.id, {
                              enabled: true,
                              monthlyAmount: Math.round(average),
                              currency: displayCurrency,
                            })
                          }
                          className="ml-6 text-[11px] text-teal-600 hover:underline"
                          title={t("planner.useAverageHint")}
                        >
                          {t("planner.useAverage", { amount: fmt(average) })}
                        </button>
                      ) : null}
                    </div>
                    <Input
                      type="number"
                      step="any"
                      min="0"
                      inputMode="decimal"
                      className="!w-28 text-right pocket:w-auto! pocket:min-w-0 pocket:flex-1"
                      placeholder="0"
                      value={budget ? String(budget.monthlyAmount) : ""}
                      onChange={(e) => setBudget(c.id, { monthlyAmount: Number(e.target.value) || 0, enabled: true })}
                    />
                    <Select
                      className="!w-24"
                      aria-label={`${c.name} ${t("common.currency")}`}
                      value={budget?.currency ?? displayCurrency}
                      onChange={(e) => setBudget(c.id, { currency: e.target.value as Currency })}
                    >
                      {CURRENCIES.map((cur) => (
                        <option key={cur} value={cur}>
                          {cur === "XAU_G" ? "GOLD" : cur}
                        </option>
                      ))}
                    </Select>
                  </div>
                );
              })}
            </div>
          </div>
        </PlanCard>
        </>
      ),
    },
    {
      id: "milestones",
      title: t("planner.milestones"),
      size: SIZE.milestones,
      node: (
        <>
          {/* a short list, a year to a line, so it reads at any card width */}
          <PlanCard id="milestones" size={SIZE.milestones} title={t("planner.milestones")}>
            <ul className="-my-1.5 divide-y divide-[var(--edge-soft)]">
              {milestones.map((m) => {
                const baseline = baseMilestones.get(m.months);
                const diff = baseline != null ? m.netWorth - baseline : null;
                return (
                  <li key={m.months} className="flex items-baseline justify-between gap-3 py-1.5">
                    <span className="text-xs font-medium text-zinc-500">{m.label}</span>
                    <span className="text-right">
                      <span className="block font-bold tabular-nums">{fmt(m.netWorth)}</span>
                      {diff != null && hasPlan && Math.abs(diff) > 0.5 ? (
                        <span className={`block text-[11px] tabular-nums ${diff >= 0 ? "text-emerald-600" : "text-red-600"}`}>
                          {diff >= 0 ? "+" : "−"}
                          {fmt(Math.abs(diff))}
                        </span>
                      ) : null}
                    </span>
                  </li>
                );
              })}
            </ul>
          </PlanCard>
        </>
      ),
    },
  ];
  // in reading order (CARD_ORDER), which is also how a fresh canvas packs
  blocks.sort((a, b) => CARD_ORDER.findIndex(([id]) => id === a.id) - CARD_ORDER.findIndex(([id]) => id === b.id));
  const blockById = new Map(blocks.map((b) => [b.id, b.node] as const));
  const block = (id: string) => blockById.get(id);
  // the reading layouts leave out milestones until there's a year to show
  const reading = blocks.filter((b) => b.id !== "milestones" || milestones.length > 0);


  return (
    // the custom canvas earns the whole screen; the reading layouts don't
    <div
      className={
        view === "custom"
          ? "mx-[5%] w-[90%] space-y-4 pocket:mx-0 pocket:w-full"
          : "mx-auto max-w-6xl space-y-4 3xl:max-w-[1600px]"
      }
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h1 className="text-xl font-bold">{t("nav.planner")}</h1>
        <div className="no-print hidden items-center gap-2 xl:flex">
          {view === "custom" ? (
            <>
              <Button onClick={() => setEditingLayout((v) => !v)}>
                {editingLayout ? t("layout.done") : t("layout.edit")}
              </Button>
              {editingLayout ? (
                <Button
                  variant="ghost"
                  onClick={() => {
                    if (window.confirm(t("plannerGrid.resetConfirm"))) {
                      grid.reset();
                      chooseView("two");
                    }
                  }}
                >
                  {t("plannerGrid.reset")}
                </Button>
              ) : null}
            </>
          ) : null}
          <div className="flex gap-1 rounded-lg bg-[var(--edge-soft)] p-1">
            {(["two", "single", "custom"] as const).map((v) => (
              <button
                key={v}
                onClick={() => {
                  if (v === "custom" && !grid.layout) grid.start(blocks);
                  chooseView(v);
                }}
                className={`rounded-md px-3 py-1 text-xs font-medium ${
                  view === v ? "bg-[var(--surface)] shadow-sm" : "text-zinc-500"
                }`}
              >
                {v === "two"
                  ? t("planner.layoutTwo")
                  : v === "single"
                    ? t("planner.layoutSingle")
                    : t("planner.layoutCustom")}
              </button>
            ))}
          </div>
        </div>
      </div>

      {tabs}
      <p className="text-sm text-zinc-500">{t("planner.hint")}</p>

      <ScenarioBar
        scenarios={scenarios.scenarios}
        selectedId={scenarios.selectedId}
        compareId={compareId}
        saving={scenarios.saving}
        onSelect={scenarios.select}
        onCompare={setCompare}
        onCreate={(name) => scenarios.create(name)}
        onDuplicate={(name) => scenarios.create(name, plan)}
        onRename={scenarios.rename}
        onDelete={scenarios.remove}
        onExport={() => {
          const name =
            scenarios.scenarios.find((sc) => sc.id === scenarios.selectedId)?.name ?? "scenario";
          const data = buildPlanExport({
            name,
            plan,
            result: planned,
            accounts: accounts.data!,
            startBalances,
            usdPer: rates.data!.usdPer,
            display: displayCurrency,
            months,
            fundingOrder,
          });
          const url = URL.createObjectURL(
            new Blob([JSON.stringify(data, null, 2)], { type: "application/json" })
          );
          const a = document.createElement("a");
          a.href = url;
          a.download = `budgetsim-${name.replace(/[^\w-]+/g, "-").toLowerCase()}-${todayISO()}.json`;
          a.click();
          URL.revokeObjectURL(url);
        }}
      />

      {view === "custom" && grid.layout ? (
        <PlannerGrid
          blocks={blocks}
          layout={grid.layout}
          editing={editingLayout}
          onChange={grid.save}
        />
      ) : (
        // rows of cards: two to a row of the same height (from xl up), or one
        // to a row; a card's size comes from its preset either way
        <div data-plan-rows>
          {(view === "two" ? readingRows(reading) : reading.map((b) => [b.id])).map((ids) => (
            <div
              key={ids.join(" ")}
              data-plan-row
              data-cols={view === "two" && SIZE[ids[0]] !== "strip" ? "2" : "1"}
              style={{ "--row-h": `${rowHeightPx(ids.map((id) => SIZE[id]))}px` } as CSSProperties}
            >
              {ids.map((id) => (
                <Fragment key={id}>{block(id)}</Fragment>
              ))}
            </div>
          ))}
        </div>
      )}

      <PlanItemModal
        open={adding || editing != null}
        initial={editing}
        currency={displayCurrency}
        firstMonth={firstMonth}
        accounts={drawable}
        onClose={() => {
          setAdding(false);
          setEditing(null);
        }}
        onSave={saveItem}
      />
    </div>
  );
}

function PlanItemModal({
  open,
  initial,
  currency,
  firstMonth,
  accounts,
  onClose,
  onSave,
}: {
  open: boolean;
  initial: PlanItem | null;
  currency: Currency;
  firstMonth: string;
  accounts: { id: string; name: string; currency: Currency }[];
  onClose: () => void;
  onSave: (item: PlanItem) => void;
}) {
  const { t, locale } = useI18n();
  const [label, setLabel] = useState("");
  const [direction, setDirection] = useState<TxDirection>("income");
  const [amount, setAmount] = useState("");
  const [itemCurrency, setItemCurrency] = useState<Currency>(currency);
  const [inflates, setInflates] = useState(true);
  const [frequency, setFrequency] = useState<PlanFrequency>("monthly");
  const [startMonth, setStartMonth] = useState(firstMonth);
  const [endMode, setEndMode] = useState<"ongoing" | "for" | "until">("ongoing");
  const [duration, setDuration] = useState("");
  const [endMonth, setEndMonth] = useState("");
  const [accountId, setAccountId] = useState("");
  const [key, setKey] = useState<string | null>(null);

  // Re-keys on close too ("closed"), so the next "Add item" starts blank
  // instead of inheriting the item that was just created.
  const target = initial?.id ?? (open ? "new" : "closed");
  if (key !== target) {
    setKey(target);
    setLabel(initial?.label ?? "");
    setDirection(initial?.direction ?? "income");
    setAmount(initial ? String(initial.amount) : "");
    setItemCurrency(initial?.currency ?? currency);
    setInflates(initial?.inflates ?? true);
    setAccountId(initial?.accountId ?? "");
    setFrequency(initial?.frequency ?? "monthly");
    const start = initial?.startMonth ?? firstMonth;
    setStartMonth(start);
    setEndMode(initial?.durationMonths != null ? "for" : "ongoing");
    setDuration(initial?.durationMonths != null ? String(initial.durationMonths) : "");
    setEndMonth(
      initial?.durationMonths != null ? addMonthKey(start, initial.durationMonths - 1) : ""
    );
  }

  // the three ways of saying "when does it stop" all reduce to a month count
  const resolvedDuration = (): number | null => {
    if (frequency === "once" || endMode === "ongoing") return null;
    if (endMode === "for") return duration.trim() === "" ? null : Math.max(1, Math.floor(Number(duration)));
    if (!endMonth) return null;
    return Math.max(1, monthsBetween(startMonth, endMonth) + 1);
  };
  const derivedEnd = (() => {
    const d = resolvedDuration();
    return d != null ? addMonthKey(startMonth, d - 1) : null;
  })();

  return (
    <Modal open={open} onClose={onClose} title={initial ? t("common.edit") : t("planner.addItem")}>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          const value = Number(amount);
          if (!(value > 0)) return;
          onSave({
            id: initial?.id ?? uid(),
            label: label.trim() || t("planner.untitled"),
            direction,
            amount: value,
            currency: itemCurrency,
            inflates,
            frequency,
            startMonth,
            durationMonths: resolvedDuration(),
            accountId: accountId || null,
            enabled: initial?.enabled ?? true,
          });
        }}
      >
        <Field label={t("common.name")}>
          <Input required value={label} onChange={(e) => setLabel(e.target.value)} placeholder={t("planner.namePlaceholder")} />
        </Field>
        <div className="grid grid-cols-2 gap-2">
          <Button type="button" variant={direction === "income" ? "primary" : "secondary"} onClick={() => setDirection("income")}>
            {t("tx.income")}
          </Button>
          <Button type="button" variant={direction === "expense" ? "primary" : "secondary"} onClick={() => setDirection("expense")}>
            {t("tx.expense")}
          </Button>
        </div>
        <div className="grid grid-cols-3 gap-3">
          <Field label={t("common.amount")}>
            <Input type="number" step="any" min="0" required inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </Field>
          <Field label={t("common.currency")}>
            <Select value={itemCurrency} onChange={(e) => setItemCurrency(e.target.value as Currency)}>
              {CURRENCIES.map((c) => (
                <option key={c} value={c}>
                  {c === "XAU_G" ? "GOLD g" : c}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t("recurring.frequency")}>
            <Select value={frequency} onChange={(e) => setFrequency(e.target.value as PlanFrequency)}>
              <option value="monthly">{t("planner.freq_monthly")}</option>
              <option value="yearly">{t("planner.freq_yearly")}</option>
              <option value="once">{t("planner.freq_once")}</option>
            </Select>
          </Field>
        </div>
        <Field label={t("planner.landsIn")} hint={t("planner.landsInHint")}>
          <Select value={accountId} onChange={(e) => setAccountId(e.target.value)}>
            <option value="">{t("planner.landsInAuto")}</option>
            {accounts
              .filter((a) => a.currency === itemCurrency)
              .map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
          </Select>
        </Field>
        {itemCurrency === "TRY" ? (
          <label className="flex items-start gap-2 rounded-lg bg-[var(--edge-soft)] p-3">
            <input
              type="checkbox"
              className="mt-0.5 h-4 w-4 accent-teal-600"
              checked={inflates}
              onChange={(e) => setInflates(e.target.checked)}
            />
            <span>
              <span className="block text-sm font-medium">{t("planner.inflates")}</span>
              <span className="block text-xs text-zinc-500">{t("planner.inflatesHint")}</span>
            </span>
          </label>
        ) : null}
        <div className="grid grid-cols-2 gap-3">
          {/* a real month, not a count of months from today — and not capped
              to the horizon, since something starting in 2030 is a valid plan
              even while you're looking at one year */}
          <Field label={t("planner.startMonth")} hint={t("planner.startMonthHint")}>
            <Input type="month" required value={startMonth} onChange={(e) => setStartMonth(e.target.value)} />
          </Field>
          {frequency !== "once" ? (
            <Field label={t("planner.ends")}>
              <Select value={endMode} onChange={(e) => setEndMode(e.target.value as typeof endMode)}>
                <option value="ongoing">{t("planner.endOngoing")}</option>
                <option value="for">{t("planner.endAfter")}</option>
                <option value="until">{t("planner.endOn")}</option>
              </Select>
            </Field>
          ) : null}
        </div>
        {frequency !== "once" && endMode !== "ongoing" ? (
          <div className="grid grid-cols-2 gap-3">
            {endMode === "for" ? (
              <Field label={t("planner.duration")} hint={t("planner.durationMonthsHint")}>
                <Input
                  type="number"
                  step="1"
                  min="1"
                  max="600"
                  value={duration}
                  onChange={(e) => setDuration(e.target.value)}
                  placeholder="120"
                />
              </Field>
            ) : (
              <Field label={t("planner.endMonth")}>
                <Input type="month" min={startMonth} value={endMonth} onChange={(e) => setEndMonth(e.target.value)} />
              </Field>
            )}
            {derivedEnd ? (
              <div className="self-end pb-2 text-xs text-zinc-500">
                {endMode === "for"
                  ? t("planner.endsOn", { month: monthLabelOf(derivedEnd, locale) })
                  : t("planner.lastsMonths", { count: resolvedDuration() ?? 0 })}
              </div>
            ) : null}
          </div>
        ) : null}
        <div className="flex justify-end gap-2 pt-1">
          <Button type="button" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" variant="primary">
            {t("common.save")}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
