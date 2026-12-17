"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { Badge, Button, Card, CardHeader, EmptyState, Field, Fieldset, Input, Select, Spinner, Textarea } from "@/components/ui";
import { THEMES, Theme, useApp, useRepo } from "@/lib/data/provider";
import { KEYS, useAccounts, useAppMutation, useBudgets, useCategories, useRates, useTransactions, useUserSettings } from "@/lib/data/queries";
import { isBackupFile } from "@/lib/data/repo";
import { DEFAULT_VICTVS_AMOUNTS, TxDirection, UserSettings, VICTVS_TYPES, victvsTypeList } from "@/lib/data/types";
import { NAV } from "@/components/shell";
import { encodeNav, NavEntry, navEntries, navHost } from "@/components/shell.nav";
import { LegacyImportModal } from "@/components/legacyImportModal";
import { COLLAPSE_HISTORY_KEY, SHORT_THRESHOLD_KEY, useLocalNumber, useLocalToggle } from "@/lib/prefs";
import { CURRENCIES, Currency, formatAmount } from "@/lib/domain/currencies";
import { snapshotFromTable } from "@/lib/domain/fx";
import { todayISO } from "@/lib/domain/recurrence";
import { parseVictvsPaste } from "@/lib/domain/victvsParser";
import { DATE_FORMATS, DATE_FORMAT_SAMPLE, DateFormat, DEFAULT_DATE_FORMAT, formatDate } from "@/lib/domain/dates";
import { useFormatDate } from "@/lib/useFormatDate";
import { Locale, useI18n } from "@/lib/i18n";
import { BUILD, MAIN_BRANCH } from "@/lib/buildInfo";
import { PHONE_LAYOUT_ANCHOR, PHONE_LAYOUTS, SHOW_PHONE_LAYOUT_EVENT } from "@/lib/ui/phone";
import { UI_STYLES } from "@/lib/ui/style";
import { useBrandNav } from "@/lib/ui/useBrandNav";
import { useIsPhone, usePocket } from "@/lib/ui/usePocket";
import { DEFAULT_FOURTH, fourthTabChoices } from "@/lib/ui/pocket/bar";
import { isHeroFigure, POCKET_KEYS, usePocketFlag, usePocketPref } from "@/lib/ui/pocket/prefs";
import { RateSourcesCard } from "@/components/settingsRates";
import { ViewsCard } from "@/components/settingsViews";
import { DashboardAccountsCard, DashboardCardsCard, PocketHomeCard } from "@/components/settingsDashboard";
import { replaceQuery } from "@/lib/ui/shallowUrl";
import { DataCheckCard } from "@/components/dataCheck";
import { FixFileCard } from "@/components/fixFile";
import { PaymentRemindersCard } from "@/components/paymentReminders";
import { HistoryCard } from "@/components/history";
import { GuideCard } from "@/components/settingsGuide";

const SETTINGS_TABS = ["preferences", "dashboard", "categories", "victvs", "data", "check", "history", "account", "guide"] as const;
type SettingsTab = (typeof SETTINGS_TABS)[number];
const isSettingsTab = (v: string | null): v is SettingsTab => v != null && (SETTINGS_TABS as readonly string[]).includes(v);
/** the last tab open, for a visit to /settings without ?tab= */
const TAB_KEY = "renovator-settings-tab";
const TAB_ICON: Record<SettingsTab, string> = {
  preferences: "⚙",
  dashboard: "▦",
  categories: "🏷",
  victvs: "✓",
  data: "⇅",
  check: "🩺",
  history: "🕘",
  account: "👤",
  guide: "?",
};
/** the side nav's grouping of the tabs, in SETTINGS_TABS order */
const TAB_GROUPS: { key: string; tabs: SettingsTab[] }[] = [
  { key: "general", tabs: ["preferences", "dashboard"] },
  { key: "budgeting", tabs: ["categories", "victvs"] },
  { key: "data", tabs: ["data", "check", "history"] },
  { key: "account", tabs: ["account"] },
  { key: "help", tabs: ["guide"] },
];

export default function SettingsPage() {
  // useSearchParams needs a Suspense boundary on a prerendered page
  return (
    <Suspense fallback={<Spinner />}>
      <SettingsScreen />
    </Suspense>
  );
}

/**
 * The open tab lives in the URL (?tab=dashboard), so a link can open one;
 * without it, the page opens on the tab last used here (TAB_KEY), else
 * Preferences. Switching replaces the query rather than navigating, so Back
 * leaves Settings rather than stepping through its tabs.
 */
function SettingsScreen() {
  const { t } = useI18n();
  const { session, signOut, resetDemo } = useApp();
  const pocket = usePocket();
  const repo = useRepo();
  const categories = useCategories();
  const router = useRouter();
  const params = useSearchParams();
  const [confirmText, setConfirmText] = useState("");
  const [newCatName, setNewCatName] = useState("");
  const [newCatDirection, setNewCatDirection] = useState<TxDirection>("expense");
  const [lastTab, setLastTab] = useState<SettingsTab>("preferences");
  const fromUrl = params.get("tab");
  const tab: SettingsTab = isSettingsTab(fromUrl) ? fromUrl : lastTab;
  // how many times Pocket's More sheet asked for the Phone layout card here
  const [showPhone, setShowPhone] = useState(0);

  const switchTab = (v: SettingsTab) => {
    setLastTab(v);
    try {
      window.localStorage.setItem(TAB_KEY, v);
    } catch {
      // the URL still says which tab is open
    }
    replaceQuery(`/settings?tab=${v}`);
  };

  useEffect(() => {
    queueMicrotask(() => {
      const saved = window.localStorage.getItem(TAB_KEY);
      if (isSettingsTab(saved)) setLastTab(saved);
    });
    const show = () => {
      setLastTab("preferences");
      // keep the anchor the card scrolls to; drop a ?tab= naming another tab
      replaceQuery(`/settings${window.location.hash}`);
      setShowPhone((n) => n + 1);
    };
    window.addEventListener(SHOW_PHONE_LAYOUT_EVENT, show);
    return () => window.removeEventListener(SHOW_PHONE_LAYOUT_EVENT, show);
  }, []);
  // a tab opened by link is the one to come back to
  useEffect(() => {
    if (!isSettingsTab(fromUrl)) return;
    try {
      window.localStorage.setItem(TAB_KEY, fromUrl);
    } catch {
      // nothing to remember it in
    }
  }, [fromUrl]);
  // once Preferences is showing, the card is there to scroll to; a frame
  // later, so a menu sheet that asked for it has let go of the page's scroll
  useEffect(() => {
    if (!showPhone) return;
    const frame = requestAnimationFrame(() => document.getElementById(PHONE_LAYOUT_ANCHOR)?.scrollIntoView({ block: "start" }));
    return () => cancelAnimationFrame(frame);
  }, [showPhone]);

  const createCategory = useAppMutation(
    (input: { name: string; direction: TxDirection; color: string }) => repo.createCategory(input),
    [KEYS.categories]
  );
  const deleteCategory = useAppMutation((id: string) => repo.deleteCategory(id), [KEYS.categories, KEYS.transactions]);
  const deleteAll = useAppMutation(() => repo.deleteAllData(), Object.values(KEYS));

  if (categories.isLoading) return <Spinner />;

  const isDemo = session.status === "ready" && session.repo.mode === "demo";
  const tabLabel = (v: SettingsTab) => t(v === "dashboard" ? "dashboard.settingsTab" : `settings.tab_${v}`);

  return (
    // the dashboard's layout editor draws a wide screen's grid beside its panel, so that tab gets more room
    <div className={`mx-auto space-y-4 ${tab === "dashboard" ? "max-w-7xl" : "max-w-5xl"}`}>
      <div>
        <h1 className="text-xl font-bold">{t("settings.title")}</h1>
        <p className="text-sm text-zinc-500">{t("settings.subtitle")}</p>
      </div>

      {/* narrow screens: a scrollable tab bar; wide ones: a grouped side nav
          that stays in view while the panel scrolls */}
      <div className="-mx-1 overflow-x-auto px-1 py-1 lg:hidden">
        <div className="flex w-max min-w-full gap-1 rounded-xl bg-[var(--edge-soft)] p-1">
          {SETTINGS_TABS.map((v) => (
            <button
              key={v}
              type="button"
              aria-pressed={tab === v}
              onClick={() => switchTab(v)}
              className={`flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3.5 py-1.5 text-sm font-medium transition-colors ${
                tab === v ? "bg-[var(--surface)] shadow-sm" : "text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-300"
              }`}
            >
              <span className="text-xs">{TAB_ICON[v]}</span>
              {tabLabel(v)}
            </button>
          ))}
        </div>
      </div>

      <div className="lg:grid lg:grid-cols-[13rem_minmax(0,1fr)] lg:items-start lg:gap-6">
      <nav aria-label={t("settings.title")} className="sticky top-4 hidden space-y-4 lg:block">
        {TAB_GROUPS.map((g) => (
          <div key={g.key}>
            <p className="mb-1 px-3 text-[11px] font-semibold uppercase tracking-wide text-zinc-400">
              {t(`settings.group_${g.key}`)}
            </p>
            <ul className="space-y-0.5">
              {g.tabs.map((v) => (
                <li key={v}>
                  <button
                    type="button"
                    aria-current={tab === v ? "page" : undefined}
                    onClick={() => switchTab(v)}
                    className={`flex w-full items-center gap-2 rounded-lg px-3 py-1.5 text-left text-sm font-medium transition-colors ${
                      tab === v
                        ? "bg-[var(--surface)] shadow-sm ring-1 ring-[var(--edge-soft)]"
                        : "text-zinc-500 hover:bg-[var(--edge-soft)] hover:text-zinc-700 dark:hover:text-zinc-300"
                    }`}
                  >
                    <span className="w-4 text-center text-xs">{TAB_ICON[v]}</span>
                    {tabLabel(v)}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>

      <div className="min-w-0 space-y-4">
      {tab === "preferences" ? (
        <>
          {/* on a Pocket phone the way back to Standard comes first */}
          {pocket ? <PhoneLayoutCard /> : null}
          <PreferencesCard />
          <StyleCard />
          {pocket ? null : <PhoneLayoutCard />}
          <ViewsCard />
          <AppearanceCard />
          <RateSourcesCard />
          <SidebarOrderCard />
        </>
      ) : null}

      {tab === "guide" ? <GuideCard /> : null}

      {tab === "dashboard" ? (
        <>
          {pocket ? <PocketHomeCard /> : null}
          <DashboardCardsCard />
          <DashboardAccountsCard />
          {pocket ? null : <PocketHomeCard />}
        </>
      ) : null}

      {tab === "categories" ? (
        <>
        <Card>
          <CardHeader title={t("settings.categories")} />
          <div className="space-y-3 p-4">
            <div className="flex flex-wrap gap-1.5">
              {(categories.data ?? []).map((c) => (
                <span
                  key={c.id}
                  className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium text-white"
                  style={{ backgroundColor: c.color }}
                >
                  {c.name}
                  <button
                    aria-label={t("common.delete")}
                    onClick={() => window.confirm(t("common.confirmDelete")) && deleteCategory.mutate(c.id)}
                    className="opacity-70 hover:opacity-100"
                  >
                    ✕
                  </button>
                </span>
              ))}
            </div>
            <form
              className="flex flex-wrap items-end gap-2"
              onSubmit={async (e) => {
                e.preventDefault();
                if (!newCatName.trim()) return;
                const colors = ["#0ea5e9", "#8b5cf6", "#f59e0b", "#ef4444", "#16a34a", "#ec4899", "#64748b"];
                await createCategory.mutateAsync({
                  name: newCatName.trim(),
                  direction: newCatDirection,
                  color: colors[Math.floor(Math.random() * colors.length)],
                });
                setNewCatName("");
              }}
            >
              <div className="min-w-40 flex-1">
                <Field label={t("settings.newCategory")}>
                  <Input value={newCatName} onChange={(e) => setNewCatName(e.target.value)} />
                </Field>
              </div>
              <Select className="!w-auto" value={newCatDirection} onChange={(e) => setNewCatDirection(e.target.value as TxDirection)}>
                <option value="expense">{t("tx.expense")}</option>
                <option value="income">{t("tx.income")}</option>
              </Select>
              <Button type="submit">{t("common.add")}</Button>
            </form>
          </div>
        </Card>
        <BudgetsEditor />
        </>
      ) : null}

      {tab === "victvs" ? <VictvsSettingsCard /> : null}

      {tab === "data" ? (
        <>
          <PaymentRemindersCard />
          <ExportsCard />
          <LegacyCard />
        </>
      ) : null}

      {tab === "check" ? (
        <div className="space-y-4">
          <DataCheckCard />
          <FixFileCard />
        </div>
      ) : null}

      {tab === "history" ? <HistoryCard /> : null}

      {tab === "account" ? (
        <>
          <Card>
            <CardHeader title={t("settings.account")} />
            <div className="space-y-3 p-4 text-sm">
              {session.status === "ready" && session.email ? (
                <p>
                  {t("settings.signedInAs")}: <span className="font-medium">{session.email}</span>
                </p>
              ) : null}
              {isDemo ? (
                <div className="flex flex-wrap gap-2">
                  <Button onClick={() => resetDemo()}>{t("auth.resetDemo")}</Button>
                  <Button onClick={() => signOut().then(() => router.replace("/login"))}>{t("auth.exitDemo")}</Button>
                </div>
              ) : (
                <Button onClick={() => signOut().then(() => router.replace("/login"))}>{t("nav.logout")}</Button>
              )}
            </div>
          </Card>

          <Card className="border-red-200 dark:border-red-900">
            <CardHeader title={<span className="text-red-600">{t("settings.dangerZone")}</span>} />
            <div className="space-y-3 p-4">
              <p className="text-sm text-zinc-500">{t("settings.deleteAllConfirm")}</p>
              <div className="flex gap-2">
                <Input className="max-w-40" value={confirmText} onChange={(e) => setConfirmText(e.target.value)} placeholder="DELETE" />
                <Button
                  variant="danger"
                  disabled={confirmText !== "DELETE" || deleteAll.isPending}
                  onClick={async () => {
                    await deleteAll.mutateAsync(undefined as never);
                    setConfirmText("");
                  }}
                >
                  {t("settings.deleteAll")}
                </Button>
              </div>
            </div>
          </Card>
        </>
      ) : null}

      <AboutLine />
      </div>
      </div>
    </div>
  );
}

/**
 * Which build is running, at the foot of every tab: the PR it came from, the
 * commit and when it was built (lib/buildInfo.ts). On a preview deploy it
 * names the branch, so a preview is never mistaken for what's live.
 */
function AboutLine() {
  const { t, locale } = useI18n();
  const { commit, branch, pr, repo, builtAt } = BUILD;
  const short = commit.slice(0, 7);
  const when = builtAt
    ? new Date(builtAt).toLocaleString(locale === "tr" ? "tr-TR" : "en-GB", { dateStyle: "medium", timeStyle: "short" })
    : "";
  const link = (path: string, text: string) =>
    repo ? (
      <a href={`https://github.com/${repo}/${path}`} target="_blank" rel="noreferrer" className="underline decoration-dotted underline-offset-2 hover:text-zinc-600 dark:hover:text-zinc-300">
        {text}
      </a>
    ) : (
      text
    );
  const parts: React.ReactNode[] = [];
  if (pr) parts.push(link(`pull/${pr}`, t("settings.aboutPr", { n: pr })));
  if (short) parts.push(<span className="font-mono">{link(`commit/${commit}`, short)}</span>);
  if (branch && branch !== MAIN_BRANCH && branch !== "HEAD") parts.push(t("settings.aboutPreview", { branch }));
  if (when) parts.push(t("settings.aboutBuilt", { when }));
  return (
    <p data-build className="px-1 pt-2 text-center text-xs text-zinc-400">
      {t("settings.aboutVersion")}:{" "}
      {parts.length
        ? parts.map((part, i) => (
            <span key={i}>
              {i > 0 ? " · " : null}
              {part}
            </span>
          ))
        : t("settings.aboutDev")}
    </p>
  );
}

function BudgetsEditor() {
  const { t } = useI18n();
  const repo = useRepo();
  const categories = useCategories();
  const budgets = useBudgets();
  const [drafts, setDrafts] = useState<Record<string, string>>({});

  const setBudget = useAppMutation(
    (v: { categoryId: string; limit: number | null; currency: Currency }) =>
      repo.setBudget(v.categoryId, v.limit, v.currency),
    [KEYS.budgets]
  );

  const expense = (categories.data ?? []).filter((c) => c.direction === "expense");
  const budgetByCategory = new Map((budgets.data ?? []).map((b) => [b.categoryId, b]));

  return (
    <Card>
      <CardHeader title={t("budgets.title")} />
      <div className="space-y-2 p-4">
        {expense.map((c) => {
          const budget = budgetByCategory.get(c.id);
          const draft = drafts[c.id] ?? (budget ? String(budget.monthlyLimit) : "");
          return (
            <div key={c.id} className="flex items-center gap-2">
              <span className="flex min-w-0 flex-1 items-center gap-1.5 text-sm">
                <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: c.color }} />
                <span className="truncate">{c.name}</span>
              </span>
              <Input
                type="number"
                step="any"
                min="0"
                inputMode="decimal"
                placeholder={t("budgets.limit")}
                className="!w-32 text-right"
                value={draft}
                onChange={(e) => setDrafts((d) => ({ ...d, [c.id]: e.target.value }))}
                onBlur={() => {
                  const value = Number(draft);
                  const limit = draft.trim() === "" || !(value > 0) ? null : value;
                  const current = budget?.monthlyLimit ?? null;
                  if (limit !== current) {
                    setBudget.mutate({ categoryId: c.id, limit, currency: budget?.currency ?? "TRY" });
                  }
                }}
              />
              <span className="w-9 text-xs text-zinc-400">{budget?.currency ?? "TRY"}</span>
            </div>
          );
        })}
      </div>
    </Card>
  );
}

function PreferencesCard() {
  const { t, locale, setLocale } = useI18n();
  const { displayCurrency, setDisplayCurrency } = useApp();
  const pocket = usePocket();
  const repo = useRepo();
  const settings = useUserSettings();
  const save = useAppMutation(
    (patch: Parameters<typeof repo.saveUserSettings>[0]) => repo.saveUserSettings(patch),
    [KEYS.userSettings]
  );

  const dateFormat = settings.data?.dateFormat ?? DEFAULT_DATE_FORMAT;
  const showQuickAdd = settings.data?.showQuickAdd ?? true;
  const showRateTicker = settings.data?.showRateTicker ?? false;

  return (
    <Card>
      <CardHeader title={t("settings.preferences")} />
      <div className="grid gap-4 p-4 sm:grid-cols-2">
        <Field label={t("settings.displayCurrency")} hint={t("settings.displayHint")}>
          <Select value={displayCurrency} onChange={(e) => setDisplayCurrency(e.target.value as Currency)}>
            {CURRENCIES.map((c) => (
              <option key={c} value={c}>
                {t(`currency.${c}`)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t("settings.language")}>
          <Select value={locale} onChange={(e) => setLocale(e.target.value as Locale)}>
            <option value="en">English</option>
            <option value="tr">Türkçe</option>
          </Select>
        </Field>
        <Field label={t("settings.dateFormat")} hint={`${t("settings.dateFormatHint")}: ${formatDate(DATE_FORMAT_SAMPLE, dateFormat, locale)}`}>
          <Select value={dateFormat} onChange={(e) => save.mutate({ dateFormat: e.target.value as DateFormat })}>
            {DATE_FORMATS.map((f) => (
              <option key={f} value={f}>
                {formatDate(DATE_FORMAT_SAMPLE, f, locale)}
              </option>
            ))}
          </Select>
        </Field>
        <label className="flex items-start gap-2 self-end rounded-lg bg-[var(--edge-soft)] p-3">
          <input
            type="checkbox"
            className="mt-0.5 h-4 w-4 accent-teal-600"
            checked={showQuickAdd}
            onChange={(e) => save.mutate({ showQuickAdd: e.target.checked })}
          />
          <span>
            <span className="block text-sm font-medium">{t("settings.quickAdd")}</span>
            <span className="block text-xs text-zinc-500">{t("settings.quickAddHint")}</span>
            {pocket ? <span className="block text-xs text-amber-600 dark:text-amber-400">{t("pocket.notInPocket")}</span> : null}
          </span>
        </label>
        <label className="flex items-start gap-2 rounded-lg bg-[var(--edge-soft)] p-3 sm:col-span-2">
          <input
            type="checkbox"
            className="mt-0.5 h-4 w-4 accent-teal-600"
            checked={showRateTicker}
            onChange={(e) => save.mutate({ showRateTicker: e.target.checked })}
          />
          <span>
            <span className="block text-sm font-medium">{t("settings.rateTicker")}</span>
            <span className="block text-xs text-zinc-500">{t("settings.rateTickerHint")}</span>
            {pocket ? <span className="block text-xs text-amber-600 dark:text-amber-400">{t("pocket.notInPocket")}</span> : null}
          </span>
        </label>
      </div>
    </Card>
  );
}

/**
 * Style is a bigger decision than theme — it changes layout, not just colour —
 * so it gets its own card above the theme picker, with a swatch that actually
 * shows what each one does to a card's corners and accent.
 */
function StyleCard() {
  const { t } = useI18n();
  const { uiStyle, setUiStyle } = useApp();
  return (
    <Card>
      <CardHeader title={t("style.title")} />
      <div className="space-y-3 p-4">
        <p className="text-xs text-zinc-500">{t("style.hint")}</p>
        <div className="grid gap-2 sm:grid-cols-2">
          {UI_STYLES.map(({ id, version, key, preview }) => {
            const selected = uiStyle === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setUiStyle(id)}
                aria-pressed={selected}
                className={`flex items-start gap-3 rounded-lg border p-3 text-left transition-colors ${
                  selected ? "border-teal-500 ring-1 ring-teal-500/50" : "border-[var(--edge)] hover:border-teal-500/40"
                }`}
              >
                <span
                  aria-hidden
                  className="flex h-11 w-11 shrink-0 items-center justify-center border border-black/10"
                  style={{ backgroundColor: preview.bg, borderRadius: preview.radius }}
                >
                  <span
                    className="flex h-7 w-7 items-end justify-center border border-black/10 pb-1"
                    style={{ backgroundColor: preview.surface, borderRadius: Math.max(1, preview.radius - 2) }}
                  >
                    <span
                      className="h-1.5 w-4"
                      style={{ backgroundColor: preview.accent, borderRadius: Math.max(1, preview.radius - 4) }}
                    />
                  </span>
                </span>
                <span className="min-w-0">
                  <span className="flex items-center gap-2">
                    <span className="text-sm font-medium">{t(`style.${key}`)}</span>
                    <Badge tone={version === "v2" ? "sky" : "zinc"}>
                      {t("style.version", { n: version === "v2" ? 2 : 1 })}
                    </Badge>
                  </span>
                  <span className="mt-0.5 block text-xs text-zinc-500">{t(`style.${key}Desc`)}</span>
                </span>
              </button>
            );
          })}
        </div>
        <p className="text-xs text-zinc-400">{t("style.v2Note")}</p>
      </div>
    </Card>
  );
}

/**
 * The phone layout sits right under the interface style because it's the same
 * kind of choice, scoped to one kind of screen. It says plainly when the
 * screen you're on is too wide for the choice to show.
 */
function PhoneLayoutCard() {
  const { t } = useI18n();
  const { phoneLayout, setPhoneLayout } = useApp();
  const phone = useIsPhone();
  const settings = useUserSettings();
  const [fourth, setFourth] = usePocketPref(POCKET_KEYS.tab, DEFAULT_FOURTH);
  const [hero, setHero] = usePocketPref(POCKET_KEYS.hero, "net", isHeroFigure);
  const [hideAmounts, setHideAmounts] = usePocketFlag(POCKET_KEYS.hideAmounts);
  const [range, setRange] = usePocketPref(POCKET_KEYS.upcomingRange, "7", (v) => v === "7" || v === "30");
  const choices = fourthTabChoices(settings.data?.navOrder);
  // a choice of a page that moved into another reads as its host, as the bar has it
  const fourthHost = navHost(fourth);
  return (
    <Card>
      <span id={PHONE_LAYOUT_ANCHOR} className="block scroll-mt-20" />
      <CardHeader
        title={
          <span className="flex items-center gap-2">
            {t("phone.title")} <Badge tone="sky">{t("phone.newBadge")}</Badge>
          </span>
        }
      />
      <div className="space-y-3 p-4">
        <p className="text-xs text-zinc-500">{t("phone.hint")}</p>
        <div role="group" aria-label={t("phone.title")} className="grid gap-2 sm:grid-cols-2">
          {PHONE_LAYOUTS.map((id) => {
            const selected = phoneLayout === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setPhoneLayout(id)}
                aria-pressed={selected}
                className={`flex items-start gap-3 rounded-lg border p-3 text-left transition-colors ${
                  selected ? "border-teal-500 ring-1 ring-teal-500/50" : "border-[var(--edge)] hover:border-teal-500/40"
                }`}
              >
                <PhoneGlyph pocket={id === "pocket"} />
                <span className="min-w-0">
                  <span className="block text-sm font-medium">{t(`phone.${id}`)}</span>
                  <span className="mt-0.5 block text-xs text-zinc-500">{t(`phone.${id}Desc`)}</span>
                </span>
              </button>
            );
          })}
        </div>
        {phoneLayout === "pocket" && !phone ? <p className="text-xs text-zinc-400">{t("phone.wideNote")}</p> : null}
        {/* Pocket's own choices, kept on this device like the layout itself */}
        {phoneLayout === "pocket" ? (
          <div className="space-y-3 border-t border-[var(--edge-soft)] pt-3">
            {choices.length > 0 ? (
              <Field label={t("pocket.fourthTab")} hint={t("pocket.fourthTabHint")}>
                <Select value={choices.some((c) => c.href === fourthHost) ? fourthHost : choices[0].href} onChange={(e) => setFourth(e.target.value)}>
                  {choices.map((c) => (
                    <option key={c.href} value={c.href}>
                      {t(c.key)}
                    </option>
                  ))}
                </Select>
              </Field>
            ) : null}
            <Fieldset label={t("pocket.homeLeads")}>
              <div role="group" aria-label={t("pocket.homeLeads")} className="flex rounded-lg border border-[var(--edge)] p-0.5">
                {(["net", "safe"] as const).map((h) => (
                  <button
                    key={h}
                    type="button"
                    aria-pressed={hero === h}
                    onClick={() => setHero(h)}
                    className={`flex-1 rounded-md px-2 py-1.5 text-sm font-medium transition-colors ${
                      hero === h ? "bg-teal-600 text-white dark:bg-teal-500 dark:text-zinc-950" : "text-zinc-600 hover:bg-[var(--edge-soft)] dark:text-zinc-300"
                    }`}
                  >
                    {t(h === "net" ? "pocket.leadNet" : "pocket.leadSafe")}
                  </button>
                ))}
              </div>
            </Fieldset>
            <Fieldset label={t("pocket.upcomingRange")}>
              <div role="group" aria-label={t("pocket.upcomingRange")} className="flex rounded-lg border border-[var(--edge)] p-0.5">
                {(["7", "30"] as const).map((r) => (
                  <button
                    key={r}
                    type="button"
                    aria-pressed={range === r}
                    onClick={() => setRange(r)}
                    className={`flex-1 rounded-md px-2 py-1.5 text-sm font-medium transition-colors ${
                      range === r ? "bg-teal-600 text-white dark:bg-teal-500 dark:text-zinc-950" : "text-zinc-600 hover:bg-[var(--edge-soft)] dark:text-zinc-300"
                    }`}
                  >
                    {t(r === "7" ? "pocket.days7" : "pocket.days30")}
                  </button>
                ))}
              </div>
            </Fieldset>
            <label className="flex items-start gap-2">
              <input
                type="checkbox"
                role="switch"
                checked={hideAmounts}
                onChange={(e) => setHideAmounts(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-teal-600"
              />
              <span>
                <span className="block text-sm font-medium">{t("pocket.hideAmounts")}</span>
                <span className="block text-xs text-zinc-500">{t("pocket.hideAmountsHint")}</span>
              </span>
            </label>
          </div>
        ) : null}
      </div>
    </Card>
  );
}

/** A tiny phone outline: Standard has a plain tab bar, Pocket a raised + in the middle. */
function PhoneGlyph({ pocket }: { pocket: boolean }) {
  return (
    <span aria-hidden className="relative flex h-12 w-7 shrink-0 flex-col justify-end overflow-hidden rounded-md border-2 border-zinc-400 dark:border-zinc-500">
      <span className="flex h-2.5 items-center justify-around border-t border-zinc-400 px-0.5 dark:border-zinc-500">
        <span className="h-0.5 w-0.5 rounded-full bg-zinc-400" />
        {pocket ? <span className="-mt-1.5 h-2 w-2 rounded-full bg-teal-500" /> : <span className="h-0.5 w-0.5 rounded-full bg-zinc-400" />}
        <span className="h-0.5 w-0.5 rounded-full bg-zinc-400" />
      </span>
    </span>
  );
}

function AppearanceCard() {
  const { t } = useI18n();
  const { theme, setTheme } = useApp();
  const collapseHistory = useLocalToggle(COLLAPSE_HISTORY_KEY, true);
  const shortLira = useLocalNumber(SHORT_THRESHOLD_KEY, 1000);
  return (
    <Card>
      <CardHeader title={t("theme.title")} />
      <div className="space-y-3 p-4">
        <Fieldset label={t("theme.theme")}>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
            {THEMES.map(({ id, preview }) => (
              <button
                key={id}
                type="button"
                onClick={() => setTheme(id as Theme)}
                className={`flex flex-col items-center gap-1.5 rounded-lg border p-2 text-xs capitalize transition-colors ${
                  theme === id ? "border-teal-500 ring-1 ring-teal-500/50" : "border-[var(--edge)] hover:border-teal-500/40"
                }`}
              >
                <span
                  className="flex h-8 w-full items-center justify-center rounded-md border border-black/10"
                  style={{ backgroundColor: preview.bg }}
                >
                  <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: preview.accent }} />
                </span>
                {id === "system" || id === "light" || id === "dark" ? t(`theme.${id}`) : id}
              </button>
            ))}
          </div>
        </Fieldset>
        <label className="flex items-start gap-2">
          <input
            type="checkbox"
            className="mt-0.5 h-4 w-4 accent-teal-600"
            checked={collapseHistory.value}
            onChange={(e) => collapseHistory.setValue(e.target.checked)}
          />
          <span>
            <span className="block text-sm font-medium">{t("theme.collapseHistory")}</span>
            <span className="block text-xs text-zinc-500">{t("theme.collapseHistoryHint")}</span>
          </span>
        </label>
        <Field label={t("theme.shortThreshold")} hint={t("theme.shortThresholdHint")}>
          <Input
            type="number"
            min="0"
            step="100"
            inputMode="numeric"
            className="!w-40"
            value={String(shortLira.value)}
            onChange={(e) => shortLira.setValue(Math.max(0, Number(e.target.value) || 0))}
          />
        </Field>
      </div>
    </Card>
  );
}

function downloadFile(name: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

function toCsv(rows: Record<string, unknown>[]): string {
  if (!rows.length) return "";
  // every row's keys: an optional field (adjustment, holdings) may be missing
  // from the first row and present further down
  const headers = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  const escape = (v: unknown) => {
    const s = v == null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);
    return /[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
  };
  return [headers.join(","), ...rows.map((r) => headers.map((h) => escape(r[h])).join(","))].join("\n");
}

function ExportsCard() {
  const { t } = useI18n();
  const repo = useRepo();
  const queryClient = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);
  const [restoreConfirm, setRestoreConfirm] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const stamp = new Date().toISOString().slice(0, 10);

  // a backup that's missing rows is worse than none, so a failed read says so
  // here instead of downloading what it got
  async function exporting(run: () => Promise<void>) {
    setMessage(null);
    try {
      await run();
    } catch (err) {
      setMessage(t("exports.exportFailed", { reason: err instanceof Error ? err.message : String(err) }));
    }
  }

  const exportJson = () =>
    exporting(async () => {
      const backup = await repo.exportAll();
      downloadFile(`renovator-backup-${stamp}.json`, JSON.stringify(backup, null, 2), "application/json");
    });

  const exportCsv = (table: "transactions" | "accounts" | "purchases" | "victvsSessions") =>
    exporting(async () => {
      const backup = await repo.exportAll();
      downloadFile(`renovator-${table}-${stamp}.csv`, toCsv(backup[table] as unknown as Record<string, unknown>[]), "text/csv");
    });

  async function restore(file: File) {
    setMessage(null);
    try {
      const data = JSON.parse(await file.text());
      if (!isBackupFile(data)) {
        setMessage(t("exports.invalidFile"));
        return;
      }
      await repo.importAll(data);
      queryClient.clear();
      setMessage(t("exports.restored"));
      setRestoreConfirm("");
    } catch {
      setMessage(t("exports.invalidFile"));
    }
  }

  return (
    <Card>
      <CardHeader title={t("exports.title")} />
      <div className="space-y-4 p-4">
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" onClick={exportJson}>
            ⬇ {t("exports.downloadJson")}
          </Button>
        </div>
        <div>
          <p className="mb-2 text-xs font-medium text-zinc-500">{t("exports.csv")}</p>
          <div className="flex flex-wrap gap-2">
            {(["transactions", "accounts", "purchases", "victvsSessions"] as const).map((table) => (
              <Button key={table} onClick={() => exportCsv(table)}>
                {table}.csv
              </Button>
            ))}
          </div>
        </div>
        <div className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-3 dark:border-amber-800 dark:bg-amber-950">
          <p className="text-xs text-amber-800 dark:text-amber-200">{t("exports.restoreWarning")}</p>
          <div className="flex flex-wrap gap-2">
            <Input className="max-w-40" value={restoreConfirm} onChange={(e) => setRestoreConfirm(e.target.value)} placeholder="RESTORE" />
            <input
              ref={fileRef}
              type="file"
              accept="application/json"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) restore(file);
                e.target.value = "";
              }}
            />
            <Button disabled={restoreConfirm !== "RESTORE"} onClick={() => fileRef.current?.click()}>
              ⬆ {t("exports.restoreJson")}
            </Button>
          </div>
        </div>
        {message ? <p role="status" className="text-xs font-medium">{message}</p> : null}
      </div>
    </Card>
  );
}

function VictvsSettingsCard() {
  const { t } = useI18n();
  const repo = useRepo();
  const accounts = useAccounts();
  const settings = useUserSettings();
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [newType, setNewType] = useState("");
  const [newTypeAmount, setNewTypeAmount] = useState("");

  const save = useAppMutation(
    (patch: Parameters<typeof repo.saveUserSettings>[0]) => repo.saveUserSettings(patch),
    [KEYS.userSettings]
  );

  const active = (accounts.data ?? []).filter((a) => !a.archived && a.kind !== "credit_card");
  const defaults: Record<string, number> = { ...DEFAULT_VICTVS_AMOUNTS, ...(settings.data?.victvsDefaults ?? {}) };

  return (
    <Card>
      <CardHeader title={t("victvs.settingsTitle")} />
      <div className="space-y-4 p-4">
        <Field label={t("victvs.settingsAccount")} hint={t("victvs.settingsAccountHint")}>
          <Select
            value={settings.data?.victvsAccountId ?? ""}
            onChange={(e) => save.mutate({ victvsAccountId: e.target.value || null })}
          >
            <option value="">{t("common.none")}</option>
            {active.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} ({a.currency})
              </option>
            ))}
          </Select>
        </Field>
        <div>
          <p className="mb-2 text-xs font-medium text-zinc-500">{t("victvs.settingsDefaults")}</p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {victvsTypeList(defaults).map((type) => {
              const isCustom = !(VICTVS_TYPES as readonly string[]).includes(type);
              return (
                <label key={type} className="block space-y-1">
                  <span className="flex items-center gap-1 text-xs text-zinc-400">
                    {type}
                    {isCustom ? (
                      <button
                        type="button"
                        aria-label={t("common.delete")}
                        className="text-zinc-400 hover:text-red-600"
                        onClick={() => {
                          const next = { ...defaults };
                          delete next[type];
                          save.mutate({ victvsDefaults: next });
                        }}
                      >
                        ✕
                      </button>
                    ) : null}
                  </span>
                  <Input
                    type="number"
                    step="any"
                    min="0"
                    value={drafts[type] ?? String(defaults[type] ?? "")}
                    onChange={(e) => setDrafts((d) => ({ ...d, [type]: e.target.value }))}
                    onBlur={() => {
                      const value = Number(drafts[type]);
                      if (drafts[type] != null && value > 0 && value !== defaults[type]) {
                        save.mutate({ victvsDefaults: { ...defaults, [type]: value } });
                      }
                    }}
                  />
                </label>
              );
            })}
          </div>
          <form
            className="mt-3 flex flex-wrap items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              const name = newType.trim();
              const amount = Number(newTypeAmount);
              if (!name || !(amount > 0) || defaults[name] != null) return;
              save.mutate({ victvsDefaults: { ...defaults, [name]: amount } });
              setNewType("");
              setNewTypeAmount("");
            }}
          >
            <div className="min-w-32 flex-1">
              <Field label={t("victvs.newType")}>
                <Input value={newType} onChange={(e) => setNewType(e.target.value)} placeholder="IELTS" />
              </Field>
            </div>
            <div className="w-28">
              <Field label={`${t("common.amount")} ($)`}>
                <Input type="number" step="any" min="0" value={newTypeAmount} onChange={(e) => setNewTypeAmount(e.target.value)} />
              </Field>
            </div>
            <Button type="submit">{t("common.add")}</Button>
          </form>
        </div>
      </div>
    </Card>
  );
}

function SidebarOrderCard() {
  const { t } = useI18n();
  const brand = useBrandNav();
  const repo = useRepo();
  const queryClient = useQueryClient();
  const settings = useUserSettings();

  const save = useAppMutation(
    (navOrder: string[]) => repo.saveUserSettings({ navOrder }),
    [KEYS.userSettings]
  );

  // A change shows at once, here and in the sidebar, rather than after the
  // save and refetch; a failed save puts back what the server has.
  const [draft, setDraft] = useState<string[] | null>(null);
  const entries = navEntries(draft ?? settings.data?.navOrder);
  const saveEntries = (next: NavEntry[]) => {
    const navOrder = encodeNav(next);
    setDraft(navOrder);
    queryClient.setQueryData<UserSettings>(KEYS.userSettings, (current) => (current ? { ...current, navOrder } : current));
    save.mutate(navOrder, {
      onError: () => queryClient.invalidateQueries({ queryKey: KEYS.userSettings }),
      onSettled: () => setDraft(null),
    });
  };

  const move = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= entries.length) return;
    const next = [...entries];
    [next[index], next[target]] = [next[target], next[index]];
    saveEntries(next);
  };

  const toggle = (index: number) =>
    saveEntries(entries.map((e, i) => (i === index ? { ...e, hidden: !e.hidden } : e)));

  return (
    <Card>
      <CardHeader
        title={t("settings.sidebar")}
        action={
          settings.data?.navOrder ? (
            <Button variant="ghost" onClick={() => save.mutate(NAV.map((item) => item.href))}>
              {t("settings.sidebarReset")}
            </Button>
          ) : undefined
        }
      />
      <div data-brand-nav className="space-y-2 border-b border-[var(--edge-soft)] px-4 py-3">
        <Fieldset label={t("settings.brandTarget")} hint={t("settings.brandHint")}>
          <div role="group" aria-label={t("settings.brandTarget")} className="flex rounded-lg border border-[var(--edge)] p-0.5">
            {(["welcome", "dashboard"] as const).map((target) => (
              <button
                key={target}
                type="button"
                aria-pressed={brand.target === target}
                onClick={() => brand.setTarget(target)}
                className={`flex-1 rounded-md px-2 py-1.5 text-sm font-medium transition-colors ${
                  brand.target === target
                    ? "bg-teal-600 text-white dark:bg-teal-500 dark:text-zinc-950"
                    : "text-zinc-600 hover:bg-[var(--edge-soft)] dark:text-zinc-300"
                }`}
              >
                {t(target === "welcome" ? "settings.brandWelcome" : "settings.brandDashboard")}
              </button>
            ))}
          </div>
        </Fieldset>
        <label className={`flex items-center gap-2 text-sm ${brand.target === "dashboard" ? "" : "opacity-50"}`}>
          <input
            type="checkbox"
            checked={brand.target === "dashboard" && brand.hideDashboard}
            disabled={brand.target !== "dashboard"}
            onChange={(e) => brand.setHideDashboard(e.target.checked)}
            className="h-4 w-4 accent-teal-600"
          />
          {t("settings.brandHideDashboard")}
        </label>
      </div>
      <p className="px-4 pt-2 text-xs text-zinc-500">{t("settings.sidebarHint")}</p>
      <ul className="divide-y divide-[var(--edge-soft)]">
        {entries.map(({ item, hidden }, index) => (
          <li key={item.href} className="flex items-center gap-3 px-4 py-2">
            <input
              type="checkbox"
              checked={!hidden}
              disabled={item.href === "/settings"}
              onChange={() => toggle(index)}
              aria-label={t("settings.sidebarShow", { page: t(item.key) })}
              title={item.href === "/settings" ? t("settings.sidebarSettingsStays") : undefined}
              className="h-4 w-4 accent-teal-600 disabled:opacity-40"
            />
            <span className={`w-4 text-center text-zinc-400 ${hidden ? "opacity-40" : ""}`}>{item.icon}</span>
            <span className={`flex-1 text-sm ${hidden ? "text-zinc-400 line-through" : ""}`}>{t(item.key)}</span>
            <button
              onClick={() => move(index, -1)}
              disabled={index === 0}
              className="px-1.5 text-zinc-400 hover:text-zinc-700 disabled:opacity-30 dark:hover:text-zinc-200"
              aria-label={t("layout.moveUp")}
            >
              ↑
            </button>
            <button
              onClick={() => move(index, 1)}
              disabled={index === entries.length - 1}
              className="px-1.5 text-zinc-400 hover:text-zinc-700 disabled:opacity-30 dark:hover:text-zinc-200"
              aria-label={t("layout.moveDown")}
            >
              ↓
            </button>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function LegacyCard() {
  const { t, locale } = useI18n();
  const fmtDate = useFormatDate();
  const repo = useRepo();
  const accounts = useAccounts();
  const categories = useCategories();
  const transactions = useTransactions();
  const settings = useUserSettings();
  const rates = useRates();

  const [pasteText, setPasteText] = useState("");
  const [importOpen, setImportOpen] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [direction, setDirection] = useState<TxDirection>("income");
  const [accountId, setAccountId] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(todayISO());
  const [description, setDescription] = useState("");

  const importSessions = useAppMutation(
    (inputs: Parameters<typeof repo.createVictvsSessions>[0]) => repo.createVictvsSessions(inputs),
    [KEYS.victvsSessions]
  );
  const addLegacyTx = useAppMutation(
    (input: Parameters<typeof repo.createTransaction>[0]) => repo.createTransaction(input),
    [KEYS.transactions]
  );
  const importLegacyTxs = useAppMutation(
    (inputs: Parameters<typeof repo.createTransactions>[0]) => repo.createTransactions(inputs),
    [KEYS.transactions]
  );
  const deleteTx = useAppMutation((id: string) => repo.deleteTransaction(id), [KEYS.transactions]);

  const defaults: Record<string, number> = { ...DEFAULT_VICTVS_AMOUNTS, ...(settings.data?.victvsDefaults ?? {}) };
  const active = (accounts.data ?? []).filter((a) => !a.archived);
  const account = active.find((a) => a.id === accountId) ?? active[0];
  const dirCategories = (categories.data ?? []).filter((c) => c.direction === direction);
  const accountById = new Map(active.map((a) => [a.id, a]));
  const legacyTxs = (transactions.data ?? [])
    .filter((tx) => tx.legacy)
    .sort((a, b) => (a.dueDate < b.dueDate ? 1 : -1));

  async function importVictvs() {
    setMessage(null);
    const { sessions } = parseVictvsPaste(pasteText);
    if (!sessions.length) return;
    await importSessions.mutateAsync(
      sessions.map((s) => ({
        date: s.date,
        sessionType: s.sessionType,
        sessionNo: s.sessionNo,
        amount: s.amount ?? defaults[s.sessionType] ?? 0,
        source: "paste" as const,
        status: "paid" as const,
      }))
    );
    setPasteText("");
    setMessage(t("legacy.added", { count: sessions.length }));
  }

  return (
    <Card>
      <CardHeader title={t("legacy.title")} />
      <div className="space-y-5 p-4">
        <p className="text-xs text-zinc-500">{t("legacy.hint")}</p>

        <div className="space-y-2">
          <p className="text-xs font-medium text-zinc-500">{t("legacy.victvsTitle")}</p>
          <Textarea
            rows={4}
            placeholder={"21 Jan 26\tCIPS OR Exam \t32138\t37.5"}
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
          />
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-zinc-400">{t("legacy.victvsHint")}</span>
            <Button onClick={importVictvs} disabled={!pasteText.trim() || importSessions.isPending}>
              {t("common.add")}
            </Button>
          </div>
        </div>

        <div className="space-y-2 border-t border-[var(--edge-soft)] pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-medium text-zinc-500">{t("legacy.txTitle")}</p>
            <Button onClick={() => setImportOpen(true)} disabled={active.length === 0}>
              {t("legacy.importOpen")}
            </Button>
          </div>
          <form
            className="grid grid-cols-2 gap-2 sm:grid-cols-3"
            onSubmit={async (e) => {
              e.preventDefault();
              if (!account || !(Number(amount) > 0)) return;
              await addLegacyTx.mutateAsync({
                accountId: account.id,
                direction,
                categoryId: categoryId || null,
                amount: Number(amount),
                status: "completed",
                dueDate: date,
                description,
                fxSnapshot: rates.data ? snapshotFromTable(rates.data) : null,
                legacy: true,
              });
              setAmount("");
              setDescription("");
              setMessage(t("legacy.added", { count: 1 }));
            }}
          >
            <Field label={t("tx.filterDirection")}>
              <Select value={direction} onChange={(e) => { setDirection(e.target.value as TxDirection); setCategoryId(""); }}>
                <option value="income">{t("tx.income")}</option>
                <option value="expense">{t("tx.expense")}</option>
              </Select>
            </Field>
            <Field label={t("common.account")}>
              <Select value={account?.id ?? ""} onChange={(e) => setAccountId(e.target.value)}>
                {active.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({a.currency})
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t("common.category")}>
              <Select value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
                <option value="">{t("common.none")}</option>
                {dirCategories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={`${t("common.amount")} ${account ? `(${account.currency})` : ""}`}>
              <Input type="number" step="any" min="0" required inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
            </Field>
            <Field label={t("common.date")}>
              <Input type="date" required value={date} onChange={(e) => setDate(e.target.value)} />
            </Field>
            <Field label={`${t("common.description")} (${t("common.optional")})`}>
              <Input value={description} onChange={(e) => setDescription(e.target.value)} />
            </Field>
            <div className="col-span-2 flex items-end justify-between gap-2 sm:col-span-3">
              <span className="text-xs text-zinc-400">{t("legacy.txHint")}</span>
              <Button type="submit" variant="primary" disabled={addLegacyTx.isPending}>
                {t("legacy.add")}
              </Button>
            </div>
          </form>
          {message ? <p className="text-xs font-medium text-emerald-600">{message}</p> : null}
        </div>

        <div className="space-y-2 border-t border-[var(--edge-soft)] pt-4">
          <p className="text-xs font-medium text-zinc-500">{t("legacy.listTitle")}</p>
          {legacyTxs.length === 0 ? (
            <EmptyState>{t("legacy.empty")}</EmptyState>
          ) : (
            <ul className="max-h-72 divide-y divide-[var(--edge-soft)] overflow-y-auto">
              {legacyTxs.map((tx) => {
                const acc = accountById.get(tx.accountId);
                return (
                  <li key={tx.id} className="flex items-center gap-3 py-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate text-sm">{tx.description || "—"}</span>
                        <Badge tone="zinc">{t("legacy.badge")}</Badge>
                      </div>
                      <div className="text-[11px] text-zinc-400">
                        {acc?.name} · {fmtDate(tx.dueDate)}
                      </div>
                    </div>
                    <span className={`text-sm font-semibold tabular-nums ${tx.direction === "income" ? "text-green-600" : "text-red-600"}`}>
                      {tx.direction === "income" ? "+" : "−"}
                      {acc ? formatAmount(tx.amount, acc.currency, locale) : tx.amount}
                    </span>
                    <Button variant="ghost" aria-label={t("common.delete")} onClick={() => window.confirm(t("common.confirmDelete")) && deleteTx.mutate(tx.id)}>
                      ✕
                    </Button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>

      <LegacyImportModal
        open={importOpen}
        accounts={active}
        categories={categories.data ?? []}
        saving={importLegacyTxs.isPending}
        onClose={() => setImportOpen(false)}
        onSave={async (importAccountId, rows) => {
          const snapshot = rates.data ? snapshotFromTable(rates.data) : null;
          await importLegacyTxs.mutateAsync(
            rows.map((r) => ({
              accountId: importAccountId,
              direction: r.direction,
              categoryId: r.categoryId,
              amount: r.amount,
              status: "completed" as const,
              dueDate: r.date,
              description: r.description,
              fxSnapshot: snapshot,
              legacy: true,
            }))
          );
          setImportOpen(false);
          setMessage(t("legacy.added", { count: rows.length }));
        }}
      />
    </Card>
  );
}
