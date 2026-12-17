"use client";

import { useId, useState } from "react";
import { useApp } from "@/lib/data/provider";
import { useRates } from "@/lib/data/queries";
import { useI18n } from "@/lib/i18n";
import { dashboardAccountLines } from "@/lib/ui/dashboardAccounts";
import { isOnIn, moveIn, setOnIn } from "@/lib/ui/dashboardGrid";
import { CardId, cardSpec, navAllows, setAccountHidden, setHideEmpty } from "@/lib/ui/dashboardLayout";
import { isHeroFigure, POCKET_KEYS, usePocketPref } from "@/lib/ui/pocket/prefs";
import { useHomeLayout } from "@/lib/ui/pocket/useHomeLayout";
import { useDashboardLayout } from "@/lib/ui/useDashboardLayout";
import { useDashboardData } from "@/lib/useDashboardData";
import { Icon } from "./icons";
import { Money, SegmentRadios, SwitchTrack } from "./kit";

/**
 * What Pocket's Home shows, edited where you see it: the "Customise Home"
 * sheet over Home, and the same editor in Settings → Dashboard on a Pocket
 * phone.
 *
 * - Sections: the tablet & phone layout's cards (useHomeLayout), on or off
 *   and in order, shared with the iPad and saved on every device. Until that
 *   layout is first arranged it's this phone's own sections from before, and
 *   the first change here makes them the shared layout. Sizes are the
 *   dashboard's business; a phone draws one card under another.
 * - What Home leads with and how far Coming up looks: this phone only
 *   (device prefs, lib/ui/pocket/prefs.ts), as they always were.
 * - Accounts: "hide empty" and the accounts left off are the dashboards'
 *   synced choices (dashboardLayout.accounts), so they say "on every device".
 */

/** A card's name as its section heading on Home says it, where that differs from the dashboard's. */
const HOME_LABEL: Partial<Record<CardId, string>> = {
  upcoming: "pocket.home.comingUp",
  recent: "pocket.home.recent",
  "monthly-flow": "dashboard.monthlyFlow",
  budgets: "budgets.title",
  goals: "goals.title",
  "gold-lens": "gold.title",
};

const rowClass = "flex min-h-[var(--pocket-row,56px)] items-center gap-2 px-4";
const cardClass = "divide-y divide-[var(--edge-soft)] overflow-hidden rounded-[var(--ui-card-radius)] border border-[var(--edge)] bg-[var(--surface)]";
const headClass = "px-1 pb-1.5 text-xs font-medium uppercase tracking-wide text-zinc-500 dark:text-zinc-400";

export function HomeSectionsEditor() {
  const { t } = useI18n();
  const home = useHomeLayout();
  const [hero, setHero] = usePocketPref(POCKET_KEYS.hero, "net", isHeroFigure);
  const [range, setRange] = usePocketPref(POCKET_KEYS.upcomingRange, "7", (v) => v === "7" || v === "30");
  if (!home.p || !home.layout) return null;
  // every card Home can show, on or off, in the layout's order: not the
  // headline (the hero) nor its figures, nor a card whose page is hidden
  const listed = home.p.order.filter((id) => id !== "net-worth" && !cardSpec(id).grid.stat && navAllows(id, home.navHrefs));
  const arranged = home.layout.profiles.tablet != null;

  return (
    <div className="space-y-5 pb-2" data-home-editor>
      <div>
        <h3 className={headClass}>{t("pocket.home.sections")}</h3>
        <ul className={cardClass}>
          {listed.map((id, index) => {
            const label = t(HOME_LABEL[id] ?? cardSpec(id).labelKey);
            const on = isOnIn(home.p!, id, home.navHrefs);
            return (
              <li key={id} data-section-row={id} className="flex items-center">
                <button
                  type="button"
                  role="switch"
                  aria-checked={on}
                  onClick={() => home.change((q) => setOnIn(q, id, !on))}
                  className={`${rowClass} min-w-0 flex-1 justify-between pr-2 text-left active:bg-[var(--edge-soft)]`}
                >
                  <span className={`min-w-0 truncate text-[15px] ${on ? "" : "text-zinc-500 dark:text-zinc-400"}`}>{label}</span>
                  <SwitchTrack on={on} />
                </button>
                <button
                  type="button"
                  disabled={index === 0}
                  onClick={() => home.change((q) => moveIn(q, listed, id, -1))}
                  aria-label={t("pocket.home.moveUp", { section: label })}
                  className="flex h-11 w-11 shrink-0 items-center justify-center text-zinc-500 active:bg-[var(--edge-soft)] disabled:opacity-30"
                >
                  <span aria-hidden>↑</span>
                </button>
                <button
                  type="button"
                  disabled={index === listed.length - 1}
                  onClick={() => home.change((q) => moveIn(q, listed, id, 1))}
                  aria-label={t("pocket.home.moveDown", { section: label })}
                  className="mr-1 flex h-11 w-11 shrink-0 items-center justify-center text-zinc-500 active:bg-[var(--edge-soft)] disabled:opacity-30"
                >
                  <span aria-hidden>↓</span>
                </button>
              </li>
            );
          })}
        </ul>
        <p className="px-1 pt-1.5 text-xs text-zinc-500 dark:text-zinc-400" data-home-shared={arranged ? "shared" : "phone"}>
          {t(arranged ? "pocket.home.sectionsShared" : "pocket.home.sectionsFromPhone")}
        </p>
        <button
          type="button"
          onClick={home.reset}
          className="mt-1 flex min-h-[44px] items-center px-1 text-sm font-medium text-teal-700 active:bg-[var(--edge-soft)] dark:text-teal-300"
        >
          {t("pocket.home.resetSections")}
        </button>
      </div>

      <div className="space-y-3">
        <SegmentRadios
          label={t("pocket.homeLeads")}
          value={hero === "safe" ? "safe" : "net"}
          options={[
            { value: "net", label: t("pocket.leadNet") },
            { value: "safe", label: t("pocket.leadSafe") },
          ]}
          onChange={setHero}
        />
        <SegmentRadios
          label={t("pocket.upcomingRange")}
          value={range === "30" ? "30" : "7"}
          options={[
            { value: "7", label: t("pocket.days7") },
            { value: "30", label: t("pocket.days30") },
          ]}
          onChange={setRange}
        />
        <p className="px-1 text-xs text-zinc-500 dark:text-zinc-400">{t("pocket.home.thisPhone")}</p>
      </div>

      <HomeAccountsEditor />
    </div>
  );
}

/** The dashboards' account choices, synced: hide empty, and the accounts left off. */
function HomeAccountsEditor() {
  const { t } = useI18n();
  const { displayCurrency } = useApp();
  const rates = useRates();
  const derived = useDashboardData(displayCurrency);
  const { layout, update } = useDashboardLayout();
  const [choosing, setChoosing] = useState(false);
  const listId = useId();
  if (!layout || !derived) return null;
  const lines = dashboardAccountLines({ ...derived, usdPer: rates.data?.usdPer, display: displayCurrency });
  const empty = lines.filter((l) => l.empty).length;
  const { hidden, hideEmpty } = layout.accounts;

  return (
    <div>
      <h3 className={headClass}>{t("dashboard.accounts")}</h3>
      <div className={cardClass}>
        <button
          type="button"
          role="switch"
          aria-checked={hideEmpty}
          onClick={() => update((l) => setHideEmpty(l, !hideEmpty))}
          className={`${rowClass} w-full justify-between text-left active:bg-[var(--edge-soft)]`}
        >
          <span className="min-w-0 text-[15px]">{t("pocket.home.hideEmptyN", { count: empty })}</span>
          <SwitchTrack on={hideEmpty} />
        </button>
        <button
          type="button"
          aria-expanded={choosing}
          aria-controls={listId}
          onClick={() => setChoosing(!choosing)}
          className={`${rowClass} w-full justify-between text-left active:bg-[var(--edge-soft)]`}
        >
          <span className="min-w-0 text-[15px]">{t("pocket.home.chooseAccounts")}</span>
          <span className="flex items-center gap-1 text-sm text-zinc-500 dark:text-zinc-400">
            {hidden.length > 0 ? t("dashboard.accountsHidden", { count: hidden.length }) : null}
            <Icon name="chevron" size={18} className={`transition-transform ${choosing ? "rotate-90" : ""}`} />
          </span>
        </button>
        {choosing ? (
          <ul id={listId} className="divide-y divide-[var(--edge-soft)]">
            {lines.map((line) => {
              const shown = !hidden.includes(line.account.id);
              return (
                <li key={line.account.id}>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={shown}
                    aria-label={line.account.name}
                    onClick={() => update((l) => setAccountHidden(l, line.account.id, shown))}
                    className={`${rowClass} w-full gap-3 pl-6 text-left active:bg-[var(--edge-soft)]`}
                  >
                    <span className="min-w-0 flex-1">
                      <span className={`block truncate text-[15px] ${shown ? "" : "text-zinc-500 dark:text-zinc-400"}`}>{line.account.name}</span>
                      <Money amount={line.shown.amount} currency={line.shown.currency} className="block text-xs text-zinc-500 dark:text-zinc-400" />
                    </span>
                    <SwitchTrack on={shown} />
                  </button>
                </li>
              );
            })}
          </ul>
        ) : null}
      </div>
      <p className="px-1 pt-1.5 text-xs text-zinc-500 dark:text-zinc-400">{t("pocket.home.everyDevice")}</p>
    </div>
  );
}
