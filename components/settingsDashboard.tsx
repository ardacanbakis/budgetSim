"use client";

import Link from "next/link";
import { ReactNode, useEffect, useState } from "react";
import { CardOptions, hasCardOptions } from "@/components/dashboardCardOptions";
import { LayoutEditor } from "@/components/dashboardLayoutEditor";
import { HomeSectionsEditor } from "@/components/pocket/homeEditor";
import { Button, Card, CardHeader, Select } from "@/components/ui";
import { useApp } from "@/lib/data/provider";
import { useRates } from "@/lib/data/queries";
import { useI18n } from "@/lib/i18n";
import { dashboardAccountLines } from "@/lib/ui/dashboardAccounts";
import { copyProfile, PROFILE_CHOICES, ProfileChoice, resetProfile } from "@/lib/ui/dashboardGrid";
import {
  CARD_IDS,
  cardSpec,
  CardId,
  DashboardStyle,
  GRID_PROFILES,
  GridProfile,
  isCardVisible,
  moveCard,
  navAllows,
  NormalizedLayout,
  resetAccounts,
  resetCards,
  setAccountHidden,
  setAccountLimit,
  setCardVisible,
  setHideEmpty,
} from "@/lib/ui/dashboardLayout";
import { AccountLine } from "@/lib/ui/pocket/portfolioSections";
import { formatSigned } from "@/lib/ui/pocket/format";
import { useDashboardLayout } from "@/lib/ui/useDashboardLayout";
import { useDashboardProfile } from "@/lib/ui/useDashboardProfile";
import { useDashboardData } from "@/lib/useDashboardData";

/**
 * Settings → Dashboard: which cards the dashboards show and in what order,
 * and which accounts they list. Both are synced (user_settings.dashboard_
 * layout, through useDashboardLayout), so they say "on every device"; Pocket's
 * Home keeps its own sections on the phone and has its own card below these
 * (PocketHomeCard), shown only on a device that has chosen Pocket.
 */

/** Rows Classic's Accounts card can be set to list; null = all of them. */
const LIMITS = [5, 8, null] as const;

/** The anchor the dashboards' "2 hidden · 1 empty" links to. */
export const ACCOUNTS_ANCHOR = "accounts";

export function DashboardCardsCard() {
  const { uiVersion } = useApp();
  // the version-2 styles arrange a grid of their own; Classic keeps its list
  return uiVersion === "v2" ? <DashboardGridCard /> : <ClassicCardsCard />;
}

function ClassicCardsCard() {
  const { t } = useI18n();
  const { uiStyle } = useApp();
  const { layout, navHrefs, update } = useDashboardLayout();
  if (!layout) return null;
  const style: DashboardStyle = "classic";
  const customised = layout.hidden.length > 0 || layout.shown.length > 0 || layout.order.some((id, i) => id !== CARD_IDS[i]);

  return (
    <Card>
      <CardHeader
        title={t("dashboard.cardsTitle")}
        action={
          customised ? (
            <Button variant="ghost" onClick={() => update(resetCards)}>
              {t("dashboard.cardsReset")}
            </Button>
          ) : undefined
        }
      />
      <p className="px-4 pt-2 text-xs text-zinc-500">{t("dashboard.cardsHint", { style: t(`style.${uiStyle}`) })}</p>
      <ul data-dashboard-cards className="divide-y divide-[var(--edge-soft)]">
        {layout.order.map((id, index) => (
          <CardRow
            key={id}
            id={id}
            layout={layout}
            style={style}
            navHrefs={navHrefs}
            first={index === 0}
            last={index === layout.order.length - 1}
            onToggle={(on) => update((l) => setCardVisible(l, id, on))}
            onMove={(delta) => update((l) => moveCard(l, l.order, id, delta))}
          >
            {/* what an on card shows, under its row: Classic's dashboard has no ⚙ of its own */}
            {id !== "net-worth" && hasCardOptions(id) && isCardVisible(layout, id, style, navHrefs) ? (
              <div className="mt-2 pl-7">
                <CardOptions id={id} layout={layout} profile="desktop" navHrefs={navHrefs} update={update} />
              </div>
            ) : null}
          </CardRow>
        ))}
      </ul>
    </Card>
  );
}

function CardRow({
  id,
  layout,
  style,
  navHrefs,
  first,
  last,
  onToggle,
  onMove,
  children,
}: {
  id: CardId;
  layout: NormalizedLayout;
  style: DashboardStyle;
  navHrefs: readonly string[];
  first: boolean;
  last: boolean;
  onToggle: (on: boolean) => void;
  onMove: (delta: -1 | 1) => void;
  children?: ReactNode;
}) {
  const { t } = useI18n();
  const spec = cardSpec(id);
  const label = t(spec.labelKey);
  const allowed = navAllows(id, navHrefs);
  const fixed = spec.always === style;
  const on = isCardVisible(layout, id, style, navHrefs);
  return (
    <li data-card-row={id} className="px-4 py-2">
      <div className="flex items-center gap-3">
        <input
          type="checkbox"
          checked={on}
          disabled={!allowed || fixed}
          onChange={(e) => onToggle(e.target.checked)}
          aria-label={t("dashboard.cardShow", { card: label })}
          title={!allowed ? t("dashboard.cardNeedsPage") : fixed ? t("dashboard.cardAlways") : undefined}
          className="h-4 w-4 shrink-0 accent-teal-600 disabled:opacity-40"
        />
        <span className="min-w-0 flex-1">
          <span className={`block text-sm ${on ? "" : "text-zinc-400"}`}>{label}</span>
          <span className="block text-xs text-zinc-500">{allowed ? t(spec.descKey) : t("dashboard.cardNeedsPage")}</span>
        </span>
        <button
          type="button"
          onClick={() => onMove(-1)}
          disabled={first}
          className="px-1.5 text-zinc-400 hover:text-zinc-700 disabled:opacity-30 dark:hover:text-zinc-200"
          aria-label={`${t("layout.moveUp")}: ${label}`}
        >
          ↑
        </button>
        <button
          type="button"
          onClick={() => onMove(1)}
          disabled={last}
          className="px-1.5 text-zinc-400 hover:text-zinc-700 disabled:opacity-30 dark:hover:text-zinc-200"
          aria-label={`${t("layout.moveDown")}: ${label}`}
        >
          ↓
        </button>
      </div>
      {children}
    </li>
  );
}

/* ---------------------------------------------------- the version-2 grid */

/**
 * Settings → Dashboard in a version-2 style: the grid's two layouts, the
 * wide screen's and the tablet's and phone's (lib/ui/dashboardGrid.ts).
 *
 * - Which layout this device uses: the one for its width, or always one.
 * - The layout being edited, drawn and worked on in place
 *   (components/dashboardLayoutEditor.tsx): drag to move, drag an edge to
 *   resize, click for a card's width, height, place and options.
 * - Copy the other layout here, or reset this one to follow Classic's choices.
 */
function DashboardGridCard() {
  const { t } = useI18n();
  const { layout, navHrefs, update } = useDashboardLayout();
  const device = useDashboardProfile();
  const [picked, setPicked] = useState<GridProfile | null>(null);
  const [selected, setSelected] = useState<CardId | null>(null);
  if (!layout || !device.loaded) return null;

  const profile = picked ?? device.profile;
  const other: GridProfile = profile === "desktop" ? "tablet" : "desktop";

  return (
    <Card>
      <CardHeader
        title={t("grid.editorTitle")}
        action={
          <div className="flex items-center gap-1">
            <Link href="/settings?tab=guide#dashboard" className="px-2 text-xs text-teal-600 hover:underline dark:text-teal-400">
              {t("grid.howTo")}
            </Link>
            {layout.profiles[profile] ? (
              <Button variant="ghost" onClick={() => update((l) => resetProfile(l, profile))}>
                {t("grid.reset")}
              </Button>
            ) : null}
          </div>
        }
      />
      <div className="space-y-4 p-4">
        <p className="text-xs text-zinc-500">{t("grid.editorHint")}</p>

        <div className="flex flex-wrap items-end justify-between gap-3">
          <div role="tablist" aria-label={t("grid.editorTitle")} className="flex gap-1 rounded-lg bg-[var(--edge-soft)] p-0.5">
            {GRID_PROFILES.map((id) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={profile === id}
                data-profile-tab={id}
                onClick={() => {
                  setPicked(id);
                  setSelected(null);
                }}
                className={`rounded-md px-3 py-1.5 text-left text-sm ${
                  profile === id ? "bg-[var(--surface)] font-medium shadow-sm" : "text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-300"
                }`}
              >
                <span className="block">{t(`grid.profileTab_${id}`)}</span>
                <span className="block text-[11px] text-zinc-500">{t(`grid.profileDesc_${id}`)}</span>
              </button>
            ))}
          </div>
          <label className="flex items-center gap-2">
            <span className="text-sm">{t("grid.thisDevice")}</span>
            <Select value={device.choice} onChange={(e) => device.setChoice(e.target.value as ProfileChoice)} className="w-auto">
              {PROFILE_CHOICES.map((c) => (
                <option key={c} value={c}>
                  {t(`grid.choice_${c}`, { profile: t(`grid.profile_${device.byWidth}`) })}
                </option>
              ))}
            </Select>
          </label>
        </div>

        {layout.profiles[profile] ? null : <p className="text-xs text-zinc-500">{t("grid.following")}</p>}

        <LayoutEditor layout={layout} profile={profile} navHrefs={navHrefs} update={update} selected={selected} onSelect={setSelected} />

        <div className="flex flex-wrap gap-2 border-t border-[var(--edge-soft)] pt-3">
          <Button variant="ghost" onClick={() => update((l) => copyProfile(l, other, profile))}>
            {t("grid.copyFrom", { profile: t(`grid.profile_${other}`) })}
          </Button>
        </div>
      </div>
    </Card>
  );
}

const GROUPS = [
  { key: "groupCash", kinds: ["fiat"] },
  { key: "groupCryptoGold", kinds: ["crypto", "gold"] },
  { key: "groupCards", kinds: ["credit_card"] },
] as const;

export function DashboardAccountsCard() {
  const { t, locale } = useI18n();
  const { displayCurrency } = useApp();
  const rates = useRates();
  const derived = useDashboardData(displayCurrency);
  const { layout, update } = useDashboardLayout();

  // the dashboards' "2 hidden · 1 empty" links here; the card renders after
  // the page has loaded, too late for the browser's own jump to the anchor
  const ready = layout != null && derived != null;
  useEffect(() => {
    if (ready && window.location.hash === `#${ACCOUNTS_ANCHOR}`) {
      document.getElementById(ACCOUNTS_ANCHOR)?.scrollIntoView({ block: "start" });
    }
  }, [ready]);

  if (!layout || !derived) return null;
  const lines = dashboardAccountLines({ ...derived, usdPer: rates.data?.usdPer, display: displayCurrency });
  const emptyCount = lines.filter((l) => l.empty).length;
  const prefs = layout.accounts;
  const customised = prefs.hidden.length > 0 || prefs.hideEmpty || prefs.limit !== 5;

  const row = (line: AccountLine) => {
    const listed = !prefs.hidden.includes(line.account.id);
    return (
      <li key={line.account.id} className="flex items-center gap-3 px-4 py-2">
        <input
          type="checkbox"
          checked={listed}
          onChange={(e) => update((l) => setAccountHidden(l, line.account.id, !e.target.checked))}
          aria-label={t("dashboard.accountShow", { name: line.account.name })}
          className="h-4 w-4 shrink-0 accent-teal-600"
        />
        <span className={`min-w-0 flex-1 truncate text-sm ${listed ? "" : "text-zinc-400 line-through"}`}>{line.account.name}</span>
        {line.empty ? (
          <span className="rounded-full bg-[var(--edge-soft)] px-2 py-0.5 text-[11px] text-zinc-500">{t("dashboard.emptyTag")}</span>
        ) : null}
        <span data-amount className="shrink-0 text-sm tabular-nums text-zinc-600 dark:text-zinc-300">
          {formatSigned(line.shown.amount, line.shown.currency, locale)}
        </span>
      </li>
    );
  };

  return (
    <Card>
      <span id={ACCOUNTS_ANCHOR} className="block scroll-mt-20" />
      <CardHeader
        title={t("dashboard.accountsTitle")}
        action={
          customised ? (
            <Button variant="ghost" onClick={() => update(resetAccounts)}>
              {t("dashboard.accountsReset")}
            </Button>
          ) : undefined
        }
      />
      <div className="space-y-3 px-4 pt-3">
        <p className="text-xs text-zinc-500">{t("dashboard.accountsHint")}</p>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            role="switch"
            checked={prefs.hideEmpty}
            onChange={(e) => update((l) => setHideEmpty(l, e.target.checked))}
            className="h-4 w-4 accent-teal-600"
          />
          <span className="text-sm">{t("dashboard.hideEmptyN", { count: emptyCount })}</span>
        </label>
        <label className="flex items-center gap-2">
          <span className="text-sm">{t("dashboard.classicLimit")}</span>
          <Select
            value={prefs.limit == null ? "all" : String(prefs.limit)}
            onChange={(e) => update((l) => setAccountLimit(l, e.target.value === "all" ? null : Number(e.target.value)))}
            className="w-auto"
          >
            {/* a limit someone saved elsewhere stays selectable */}
            {[...new Set<number | null>([...LIMITS, prefs.limit])].map((n) => (
              <option key={n ?? "all"} value={n ?? "all"}>
                {n == null ? t("dashboard.limitAll") : n}
              </option>
            ))}
          </Select>
        </label>
      </div>
      {GROUPS.map((group) => {
        const rows = lines.filter((l) => (group.kinds as readonly string[]).includes(l.account.kind));
        if (rows.length === 0) return null;
        return (
          <div key={group.key} className="mt-3">
            <h3 className="px-4 text-xs font-medium uppercase tracking-wide text-zinc-400">{t(`dashboard.${group.key}`)}</h3>
            <ul className="divide-y divide-[var(--edge-soft)]">{rows.map(row)}</ul>
          </div>
        );
      })}
    </Card>
  );
}

/**
 * Pocket's Home editor, on a device that has chosen Pocket: the same one the
 * Customise Home sheet holds. Its sections are this phone's alone.
 */
export function PocketHomeCard() {
  const { t } = useI18n();
  const { phoneLayout } = useApp();
  if (phoneLayout !== "pocket") return null;
  return (
    <Card>
      <CardHeader title={t("pocket.home.editorTitle")} />
      <div className="p-4">
        <HomeSectionsEditor />
      </div>
    </Card>
  );
}
