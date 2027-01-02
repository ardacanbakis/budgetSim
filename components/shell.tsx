"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { RateTicker } from "@/components/rateTicker";
import { AttentionNotice } from "@/components/attention";
import { RateAlertBanner, RateAlertWatcher } from "@/components/rateAlertWatcher";
import { CommandPalette } from "@/components/commandPalette";
import { Logo } from "@/components/logo";
import { navTitleKey, visibleNav } from "@/components/shell.nav";
import { Select, Spinner } from "@/components/ui";
import { TransactionModal } from "@/components/transactionModal";
import { TransferModal } from "@/components/transferModal";
import { describeError, ErrorDescription } from "@/lib/data/errors";
import { useApp } from "@/lib/data/provider";
import { KEYS, useRates, useUserSettings } from "@/lib/data/queries";
import { netWorthNow } from "@/lib/domain/cards";
import { CURRENCIES, Currency } from "@/lib/domain/currencies";
import { snapshotFromTable } from "@/lib/domain/fx";
import { MATERIALIZE_MONTHS_AHEAD } from "@/lib/domain/materialize";
import { todayISO } from "@/lib/domain/recurrence";
import { isStaleTable } from "@/lib/rates/fallback";
import { useI18n } from "@/lib/i18n";
import { usePocket } from "@/lib/ui/usePocket";
import { brandHref, dashboardHidden, phoneNav, sidebarNav } from "@/lib/ui/brandNav";
import { useBrandNav } from "@/lib/ui/useBrandNav";

const SIDEBAR_KEY = "renovator-sidebar";

export { NAV, orderedNav } from "@/components/shell.nav";

/**
 * Runs once per page load, in two steps:
 *  1. As soon as the session is ready: seed the default categories and
 *     materialize recurring templates 12 months out. Neither needs rates.
 *  2. Once that's done and a live rate table is in: auto-complete due items
 *     and take this month's net-worth snapshot if there isn't one. Both freeze
 *     the rates they use into history, so a stale table (the static fallback,
 *     or any currency the server had to fill from it) holds them back. They
 *     run when fresh rates arrive: a refetch on focus, or every minute.
 * If either recurring step fails, a strip under the header says so and why,
 * with a retry; nothing else tells you the schedule has stopped moving. A
 * failed snapshot only logs: it's tried again on the next open this month.
 * Works identically in demo and Supabase modes.
 */
function Bootstrapper() {
  const { session } = useApp();
  const { t } = useI18n();
  const rates = useRates();
  const queryClient = useQueryClient();
  const scheduling = useRef(false);
  const [scheduled, setScheduled] = useState(false);
  const settling = useRef(false);
  const [failure, setFailure] = useState<ErrorDescription | null>(null);
  const [attempt, setAttempt] = useState(0);
  const table = rates.data;

  useEffect(() => {
    if (scheduling.current || session.status !== "ready") return;
    scheduling.current = true;
    const repo = session.repo;
    (async () => {
      try {
        await repo.seedDefaultCategories();
        const created = await repo.materializeTemplates(MATERIALIZE_MONTHS_AHEAD);
        if (created) {
          await queryClient.invalidateQueries({ queryKey: KEYS.transactions });
          await queryClient.invalidateQueries({ queryKey: KEYS.categories });
        }
      } catch (err) {
        console.warn("recurring sync failed", err);
        setFailure(describeError(err));
      }
      // what's already on the ledger can still settle
      setScheduled(true);
    })();
  }, [session, queryClient, attempt]);

  useEffect(() => {
    if (settling.current || !scheduled || session.status !== "ready" || !table || isStaleTable(table)) return;
    settling.current = true;
    const repo = session.repo;
    (async () => {
      try {
        const completed = await repo.autoCompleteDue(snapshotFromTable(table));
        if (completed) await queryClient.invalidateQueries({ queryKey: KEYS.transactions });
      } catch (err) {
        console.warn("auto-complete failed", err);
        setFailure(describeError(err));
      }
      try {
        const today = todayISO();
        const existing = await repo.listSnapshots();
        if (!existing.some((s) => s.snapshotDate.slice(0, 7) === today.slice(0, 7))) {
          const [accounts, transactions] = await Promise.all([repo.listAccounts(), repo.listTransactions()]);
          const { total, balances } = netWorthNow({ accounts, transactions, usdPer: table.usdPer, goldTry: table.goldTry, display: "USD", today });
          await repo.takeSnapshot({
            snapshotDate: today,
            balances: Object.fromEntries(balances),
            usdPer: table.usdPer,
            totalUsd: total,
          });
          await queryClient.invalidateQueries({ queryKey: KEYS.snapshots });
        }
      } catch (err) {
        console.warn("net-worth snapshot failed", err);
      }
    })();
  }, [scheduled, session, table, queryClient]);

  // both steps are safe to repeat: materialize only adds what's missing, and
  // auto-complete only touches rows still planned
  function retry() {
    scheduling.current = false;
    settling.current = false;
    setScheduled(false);
    setFailure(null);
    setAttempt((n) => n + 1);
  }

  if (!failure) return null;
  return (
    <div
      role="alert"
      className="no-print flex flex-wrap items-center justify-center gap-x-3 gap-y-1 border-b border-red-300 bg-red-50 px-4 py-1.5 text-xs text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200"
    >
      <span className="font-semibold">{t("errors.syncFailed")}</span>
      <span>{t(`errors.${failure.kind}`)}</span>
      {failure.kind === "unknown" ? <span className="opacity-75">{failure.detail}</span> : null}
      <button type="button" className="font-semibold underline" onClick={retry}>
        {t("errors.retry")}
      </button>
    </div>
  );
}

/**
 * Pocket's shell, loaded only on a device that has the phone layout switched
 * on: a Standard device never downloads it. Its loading state is the spinner
 * AppShell already shows, so switching never flashes the other shell.
 */
const PocketShell = dynamic(() => import("@/components/pocket/shell").then((m) => m.PocketShell), {
  ssr: false,
  loading: () => (
    <main className="flex min-h-screen items-center justify-center">
      <Spinner />
    </main>
  ),
});

export function AppShell({ children }: { children: React.ReactNode }) {
  const { session, phoneLayout } = useApp();
  const router = useRouter();
  const pocket = usePocket();

  useEffect(() => {
    if (session.status === "signedOut") router.replace("/welcome");
  }, [session.status, router]);

  // fetch Pocket's code while the session is still loading
  useEffect(() => {
    if (phoneLayout === "pocket") void import("@/components/pocket/shell");
  }, [phoneLayout]);

  // repo-backed hooks (useUserSettings etc.) live in ShellChrome, which only
  // mounts once the session is ready — also keeps prerender repo-free
  if (session.status !== "ready") {
    return (
      <main className="flex min-h-screen items-center justify-center">
        <Spinner />
      </main>
    );
  }
  if (pocket) {
    return (
      <PocketShell
        sync={
          <>
            <Bootstrapper />
            <RateAlertWatcher />
            <RateAlertBanner />
          </>
        }
      >
        {children}
      </PocketShell>
    );
  }
  return <ShellChrome>{children}</ShellChrome>;
}

function ShellChrome({ children }: { children: React.ReactNode }) {
  const { session, displayCurrency, setDisplayCurrency, signOut, uiVersion } = useApp();
  const v2 = uiVersion === "v2";
  const { t } = useI18n();
  const pathname = usePathname();
  const router = useRouter();
  const rates = useRates();
  const settings = useUserSettings();
  const visible = visibleNav(settings.data?.navOrder);
  // where the BudgetSim name goes, and whether the Dashboard entry is hidden
  // for it (lib/ui/brandNav.ts): a choice of this device's
  const brand = useBrandNav();
  const home = brandHref(brand);
  // the sidebar keeps Settings for its corner beside Log out
  const nav = sidebarNav(visible, brand);
  const barNav = phoneNav(visible, brand);
  const settingsShown = visible.some((item) => item.href === "/settings");
  // phone bar: the first four, plus More — except that the page you're on is
  // always one of the four, so you can see where you are without opening it
  const primaryNav = barNav.slice(0, 4);
  const overflowNav = barNav.slice(4);
  const activeOverflow = overflowNav.find((item) => item.href === pathname);
  const barItems = activeOverflow ? [...primaryNav.slice(0, 3), activeOverflow] : primaryNav;
  const [moreOpen, setMoreOpen] = useState(false);
  const [quickTx, setQuickTx] = useState(false);
  const [quickTransfer, setQuickTransfer] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const titleKey = navTitleKey(pathname);
  const headerRef = useRef<HTMLDivElement>(null);
  const stripRef = useRef<HTMLDivElement>(null);

  // Sticky table headers have to stop below this bar, and the bar's height
  // moves with the ticker, the demo banner and the due nudge — so measure it
  // rather than guessing a constant that goes stale.
  useEffect(() => {
    const el = headerRef.current;
    if (!el) return;
    const publish = () =>
      document.documentElement.style.setProperty("--app-header-h", `${el.offsetHeight}px`);
    publish();
    const observer = new ResizeObserver(publish);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  // What sits above the sidebar (the demo banner, a failed sync) pushes it down
  // by that much until the page is scrolled, and its last entries off the
  // screen with it; so it keeps that much clear at the bottom.
  useEffect(() => {
    const el = stripRef.current;
    if (!el) return;
    const publish = () => document.documentElement.style.setProperty("--app-strip-h", `${el.offsetHeight}px`);
    publish();
    const observer = new ResizeObserver(publish);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  // icons-only sidebar: a property of the screen you're at, so device-local
  const [railed, setRailed] = useState(false);

  useEffect(() => {
    queueMicrotask(() => setRailed(window.localStorage.getItem(SIDEBAR_KEY) === "rail"));
  }, []);

  function toggleRail() {
    setRailed((prev) => {
      window.localStorage.setItem(SIDEBAR_KEY, prev ? "full" : "rail");
      return !prev;
    });
  }

  // the shortcut handler is registered once, so it reads the current sidebar
  // order (which Settings can change) through a ref
  const navHrefs = useRef<string[]>([]);
  const paletteOpenRef = useRef(false);
  // the number keys follow the sidebar, then Settings in its corner
  const navKey = [...nav.map((item) => item.href), ...(settingsShown ? ["/settings"] : [])].join(" ");
  useEffect(() => {
    navHrefs.current = navKey.split(" ");
    paletteOpenRef.current = paletteOpen;
  }, [navKey, paletteOpen]);

  // desktop shortcuts: ⌘K/Ctrl-K opens the quick jump from anywhere (including
  // mid-field, which is the point of it); n = new transaction, t = transfer,
  // 1–9 = the sidebar's pages in its order, [ = collapse/expand the sidebar
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((o) => !o);
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable)) return;
      // not while a form or the quick jump is open over the page
      if (paletteOpenRef.current || document.querySelector("[data-modal]")) return;
      if (e.key === "n") {
        e.preventDefault();
        setQuickTx(true);
      } else if (e.key === "t") {
        e.preventDefault();
        setQuickTransfer(true);
      } else if (e.key === "[") {
        e.preventDefault();
        toggleRail();
      } else if (/^[1-9]$/.test(e.key)) {
        const href = navHrefs.current[Number(e.key) - 1];
        if (href) {
          e.preventDefault();
          router.push(href);
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [router]);

  const isDemo = session.status === "ready" && session.repo.mode === "demo";
  // floating quick-add is shown unless the user turned it off in Settings (null = shown)
  const showQuickAdd = settings.data?.showQuickAdd ?? true;
  // rate ticker is opt-in (null = hidden)
  const showRateTicker = settings.data?.showRateTicker ?? false;
  const ratesStale = rates.data != null && isStaleTable(rates.data);

  return (
    <div className="min-h-screen">
      <div ref={stripRef}>
      <Bootstrapper />
      <RateAlertWatcher />
      {isDemo ? (
        <div className="flex items-center justify-center gap-3 bg-amber-100 px-4 py-1.5 text-xs text-amber-800 dark:bg-amber-950 dark:text-amber-200">
          <span>{t("auth.demoBanner")}</span>
          <button className="font-semibold underline" onClick={() => signOut().then(() => router.replace("/login"))}>
            {t("auth.exitDemo")}
          </button>
        </div>
      ) : null}
      </div>

      <div className="flex w-full">
        {/* sidebar — desktop & ultrawide */}
        {/* a click on any empty part of the sidebar collapses or expands it */}
        <aside
          data-sidebar
          onClick={(e) => {
            if ((e.target as HTMLElement).closest("a, button")) return;
            toggleRail();
          }}
          className={`sticky top-0 z-30 hidden h-screen shrink-0 flex-col border-r border-[var(--edge)] pb-[calc(1rem+env(safe-area-inset-bottom)+var(--app-slack)+var(--app-strip-h,0px))] pt-[max(1rem,env(safe-area-inset-top))] supports-[height:100dvh]:h-dvh md:flex ${
            railed ? "w-16 px-2" : "w-56 px-3"
          }`}
        >
          {/* the collapse handle sits on the edge, halfway down, where the
              pointer already is whichever page you're on */}
          <button
            onClick={toggleRail}
            aria-label={railed ? t("nav.expandSidebar") : t("nav.collapseSidebar")}
            aria-expanded={!railed}
            title={`${railed ? t("nav.expandSidebar") : t("nav.collapseSidebar")} ([)`}
            className="absolute top-1/2 -right-3 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full border border-[var(--edge)] bg-[var(--surface)] text-xs text-zinc-500 shadow-sm hover:bg-zinc-100 hover:text-zinc-800 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
          >
            {railed ? "›" : "‹"}
          </button>
          <Link
            href={home}
            className={`mb-6 flex items-center gap-2 text-lg font-bold tracking-tight text-teal-700 dark:text-teal-400 ${
              railed ? "justify-center" : "px-2"
            }`}
            title="BudgetSim"
          >
            <Logo size={28} name={railed ? "BudgetSim" : ""} />
            {railed ? null : "BudgetSim"}
          </Link>
          {/* on a short screen the pages scroll, so Settings and Log out always stay in view */}
          <nav className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto overscroll-contain [scrollbar-width:thin]">
            {nav.map((item, i) => {
              const active = pathname === item.href;
              // the first nine have a number key, shown on hover
              const key = i < 9 ? String(i + 1) : null;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  title={railed ? (key ? `${t(item.key)} (${key})` : t(item.key)) : undefined}
                  className={`flex shrink-0 items-center rounded-lg text-sm font-medium transition-colors ${
                    // v2 pays the nav from the same density token as everything
                    // else, so Terminal's rows are tight and Calm's are roomy
                    v2 ? "py-[var(--ui-row-py)]" : "py-2"
                  } group ${railed ? "justify-center px-0" : "gap-2.5 px-2.5"} ${
                    active
                      ? v2
                        ? "bg-teal-50 text-teal-700 shadow-[inset_2px_0_0_0_var(--color-teal-600)] dark:bg-teal-950 dark:text-teal-300"
                        : "bg-teal-50 text-teal-700 dark:bg-teal-950 dark:text-teal-300"
                      : "text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800"
                  }`}
                >
                  <span className="w-4 text-center">{item.icon}</span>
                  {railed ? <span className="sr-only">{t(item.key)}</span> : t(item.key)}
                  {!railed && key ? (
                    <kbd
                      aria-hidden
                      className="ml-auto rounded border border-[var(--edge)] px-1 font-sans text-[10px] leading-4 text-zinc-400 opacity-0 transition-opacity group-hover:opacity-100"
                    >
                      {key}
                    </kbd>
                  ) : null}
                </Link>
              );
            })}
          </nav>
          {/* Settings and Log out share the corner: the two things you do to the app rather than in it */}
          <div data-sidebar-footer className={`flex shrink-0 gap-1 border-t border-[var(--edge-soft)] pt-2 ${railed ? "flex-col" : "items-center"}`}>
            {settingsShown ? (
              <Link
                href="/settings"
                aria-current={pathname === "/settings" ? "page" : undefined}
                title={railed ? t("nav.settings") : undefined}
                className={`flex items-center rounded-lg py-2 text-sm font-medium transition-colors ${
                  railed ? "justify-center px-0" : "min-w-0 flex-1 gap-2.5 px-2.5"
                } ${
                  pathname === "/settings"
                    ? "bg-teal-50 text-teal-700 dark:bg-teal-950 dark:text-teal-300"
                    : "text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800"
                }`}
              >
                <span className="w-4 text-center">⚙</span>
                {railed ? <span className="sr-only">{t("nav.settings")}</span> : <span className="truncate">{t("nav.settings")}</span>}
              </Link>
            ) : null}
            <button
              onClick={() => signOut().then(() => router.replace("/login"))}
              title={railed ? t("nav.logout") : undefined}
              className={`shrink-0 rounded-lg py-2 text-sm text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 ${
                railed ? "text-center" : "px-2.5 text-left"
              }`}
            >
              {railed ? "⏻" : t("nav.logout")}
            </button>
          </div>
        </aside>

        <div className="min-w-0 flex-1">
          {/* header (+ optional market ticker) stay pinned together */}
          <div ref={headerRef} className="sticky top-0 z-40">
          <header className="flex items-center justify-between gap-3 border-b border-[var(--edge)] bg-[var(--page)]/90 px-4 pb-2.5 pt-[max(0.625rem,env(safe-area-inset-top))] backdrop-blur md:px-6">
            {v2 ? (
              // wayfinding: the header used to say nothing at all, so on a
              // narrow screen with the sidebar gone there was no answer to
              // "where am I". The title is that answer.
              <h1
                className="truncate text-[length:var(--ui-head-size)] text-[color:var(--ui-head-color)]"
                style={{
                  fontWeight: "var(--ui-head-weight)" as unknown as number,
                  letterSpacing: "var(--ui-head-tracking)",
                  textTransform: "var(--ui-head-transform)" as React.CSSProperties["textTransform"],
                }}
              >
                {/* with the Dashboard out of the menu, the title is the way back to it on a phone */}
                {dashboardHidden(brand) ? (
                  <Link href={home}>{titleKey ? t(titleKey) : "BudgetSim"}</Link>
                ) : titleKey ? (
                  t(titleKey)
                ) : (
                  "BudgetSim"
                )}
              </h1>
            ) : (
              <Link href={home} className="flex items-center gap-2 text-base font-semibold md:hidden">
                <Logo size={26} />
                BudgetSim
              </Link>
            )}
            <div className="flex flex-1 items-center justify-end gap-3">
              {/* what's waiting on you, off the dashboard (where the card itself is) */}
              <AttentionNotice />
              {v2 ? (
                <button
                  onClick={() => setPaletteOpen(true)}
                  aria-label={t("palette.title")}
                  title={`${t("palette.title")} (⌘K)`}
                  className="hidden items-center gap-2 rounded-lg border border-[var(--edge)] px-2.5 py-1.5 text-xs text-zinc-400 transition-colors hover:text-zinc-600 sm:flex dark:hover:text-zinc-200"
                >
                  <span aria-hidden>⌕</span>
                  <span>{t("palette.title")}</span>
                  <kbd className="rounded border border-[var(--edge)] px-1 font-sans text-[10px]">⌘K</kbd>
                </button>
              ) : null}
              {rates.data ? (
                <span
                  className={`hidden text-xs sm:block ${ratesStale ? "text-amber-600" : "text-zinc-400"}`}
                  title={new Date(rates.data.fetchedAt).toLocaleString()}
                >
                  {t("common.ratesUpdated")}{" "}
                  {new Date(rates.data.fetchedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                  {ratesStale ? ` (${t("common.stale")})` : ""}
                </span>
              ) : null}
              <Select
                aria-label={t("settings.displayCurrency")}
                className="!w-auto"
                value={displayCurrency}
                onChange={(e) => setDisplayCurrency(e.target.value as Currency)}
              >
                {CURRENCIES.map((c) => (
                  <option key={c} value={c}>
                    {c === "XAU_G" ? "GOLD g" : c}
                  </option>
                ))}
              </Select>
            </div>
          </header>
          {showRateTicker ? <RateTicker /> : null}
          <RateAlertBanner />
          </div>

          <main className="px-4 py-4 pb-[calc(5.5rem+env(safe-area-inset-bottom))] md:px-6 md:pb-[calc(2rem+var(--app-slack))]">{children}</main>
        </div>
      </div>

      {showQuickAdd ? (
        <button
          onClick={() => setQuickTx(true)}
          aria-label={t("tx.newTransaction")}
          title={`${t("tx.newTransaction")} (n)`}
          className="no-print fixed right-4 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-40 flex h-13 w-13 items-center justify-center rounded-full bg-teal-600 text-2xl text-white shadow-lg transition-transform hover:scale-105 hover:bg-teal-700 md:bottom-[calc(1.5rem+var(--app-slack))] dark:bg-teal-500 dark:text-zinc-950"
        >
          +
        </button>
      ) : null}
      <TransactionModal open={quickTx} onClose={() => setQuickTx(false)} />
      <TransferModal open={quickTransfer} onClose={() => setQuickTransfer(false)} />
      {/* every style: ⌘K opens it, and Settings says hidden pages are a ⌘K away */}
      {paletteOpen ? (
        <CommandPalette
          onClose={() => setPaletteOpen(false)}
          onNewTransaction={() => setQuickTx(true)}
          onNewTransfer={() => setQuickTransfer(true)}
        />
      ) : null}

      {/* bottom nav — mobile. Four fixed destinations plus More: a row that
          scrolls sideways hides half its own targets, and a phone thumb wants
          buttons it can hit without aiming. */}
      <nav className="no-print fixed inset-x-0 bottom-0 z-40 flex border-t border-[var(--edge)] bg-[var(--surface)]/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden">
        {barItems.map((item) => {
          const active = pathname === item.href;
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={`flex min-h-11 flex-1 basis-0 flex-col items-center justify-center gap-0.5 px-1 py-2 text-[10px] font-medium ${
                active ? "text-teal-600 dark:text-teal-400" : "text-zinc-500 dark:text-zinc-400"
              }`}
            >
              <span className="text-base leading-none">{item.icon}</span>
              <span className="w-full truncate text-center">{t(item.key)}</span>
            </Link>
          );
        })}
        {overflowNav.length > 0 ? (
          <button
            onClick={() => setMoreOpen(true)}
            aria-expanded={moreOpen}
            className={`flex min-h-11 flex-1 basis-0 flex-col items-center justify-center gap-0.5 px-1 py-2 text-[10px] font-medium ${
              moreOpen ? "text-teal-600 dark:text-teal-400" : "text-zinc-500 dark:text-zinc-400"
            }`}
          >
            <span className="text-base leading-none">⋯</span>
            <span className="w-full truncate text-center">{t("nav.more")}</span>
          </button>
        ) : null}
      </nav>

      {/* the rest of the nav, as a sheet */}
      {moreOpen ? (
        <div className="no-print fixed inset-0 z-50 flex items-end bg-black/40 md:hidden" onClick={() => setMoreOpen(false)}>
          <div
            className="w-full rounded-t-2xl bg-[var(--surface)] p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-base font-semibold">{t("nav.more")}</h3>
              <button onClick={() => setMoreOpen(false)} aria-label={t("common.close")} className="rounded-md p-1 text-zinc-400">
                ✕
              </button>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {overflowNav.map((item) => {
                const active = pathname === item.href;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMoreOpen(false)}
                    aria-current={active ? "page" : undefined}
                    className={`flex min-h-20 flex-col items-center justify-center gap-1.5 rounded-xl border border-[var(--edge)] px-2 py-3 text-xs font-medium ${
                      active
                        ? "bg-teal-50 text-teal-700 dark:bg-teal-950 dark:text-teal-300"
                        : "text-zinc-600 dark:text-zinc-300"
                    }`}
                  >
                    <span className="text-lg leading-none">{item.icon}</span>
                    <span className="text-center">{t(item.key)}</span>
                  </Link>
                );
              })}
              <button
                onClick={() => signOut().then(() => router.replace("/login"))}
                className="flex min-h-20 flex-col items-center justify-center gap-1.5 rounded-xl border border-[var(--edge)] px-2 py-3 text-xs font-medium text-zinc-500"
              >
                <span className="text-lg leading-none">⏻</span>
                <span className="text-center">{t("nav.logout")}</span>
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
