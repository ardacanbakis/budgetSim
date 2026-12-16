"use client";

import Link from "next/link";
import { ReactNode } from "react";
import { useI18n } from "@/lib/i18n";
import { ATTENTION_KINDS, attentionOptions, setAttentionKind, setAttentionOptions } from "@/lib/ui/cardOptions";
import { changeProfile, isOnIn, profileLayout, setOnIn } from "@/lib/ui/dashboardGrid";
import {
  CARD_IDS,
  CardId,
  cardSpec,
  GridProfile,
  navAllows,
  NormalizedLayout,
  setHideEmpty,
  setMonthBorrowed,
  setMonthVictvs,
  setUpcomingDays,
  UPCOMING_DAYS,
} from "@/lib/ui/dashboardLayout";
import { LayoutChange } from "@/lib/ui/useDashboardLayout";

/**
 * What a card on the grid dashboard shows, where it has a say: what Needs
 * attention lists, the headline's figures, how far Upcoming looks, what
 * Month in & out counts as income, and which accounts the Accounts card lists. The same controls on
 * the dashboard (a card's ⚙ in Edit layout) and in Settings → Dashboard.
 *
 * The headline's figures belong to the profile being edited (a phone can
 * show fewer); the rest are one setting for every screen, as they always
 * were (dashboardLayout's upcomingDays, monthVictvs, monthBorrowed, accounts).
 */

const OPTION_CARDS: ReadonlySet<CardId> = new Set<CardId>(["attention", "net-worth", "upcoming", "month-top", "accounts"]);

export function hasCardOptions(id: CardId): boolean {
  return OPTION_CARDS.has(id);
}

const STATS = CARD_IDS.filter((id) => cardSpec(id).grid.stat === true);

export function CardOptions({
  id,
  layout,
  profile,
  navHrefs,
  update,
}: {
  id: CardId;
  layout: NormalizedLayout;
  profile: GridProfile;
  navHrefs: readonly string[];
  update: (change: LayoutChange) => void;
}) {
  const { t } = useI18n();
  const p = profileLayout(layout, profile);

  switch (id) {
    case "attention": {
      const options = attentionOptions(layout);
      return (
        <OptionGroup title={t("attention.kinds")}>
          {ATTENTION_KINDS.map((kind) => (
            <Check
              key={kind}
              label={t(`attention.kind_${kind}`)}
              checked={!options.off.includes(kind)}
              onChange={(on) => update((l) => setAttentionKind(l, kind, on))}
            />
          ))}
          <Check
            label={t("attention.hideWhenClear")}
            checked={options.hideWhenClear}
            onChange={(on) => update((l) => setAttentionOptions(l, { hideWhenClear: on }))}
          />
        </OptionGroup>
      );
    }
    case "net-worth":
      return (
        <OptionGroup title={t("grid.headlineFigures")} hint={t("grid.headlineFiguresHint")}>
          {STATS.map((stat) => {
            const label = t(cardSpec(stat).labelKey);
            const allowed = navAllows(stat, navHrefs);
            return (
              <Check
                key={stat}
                label={label}
                note={allowed ? undefined : t("grid.figureNeedsPage")}
                checked={isOnIn(p, stat, navHrefs)}
                disabled={!allowed}
                onChange={(on) => update((l) => changeProfile(l, profile, (q) => setOnIn(q, stat, on)))}
              />
            );
          })}
        </OptionGroup>
      );
    case "upcoming":
      return (
        <OptionGroup title={t("dashboard.upcomingRange")}>
          <div role="group" aria-label={t("dashboard.upcomingRange")} className="flex w-fit gap-1 rounded-lg bg-[var(--edge-soft)] p-0.5">
            {UPCOMING_DAYS.map((d) => (
              <button
                key={d}
                type="button"
                aria-pressed={layout.upcomingDays === d}
                onClick={() => update((l) => setUpcomingDays(l, d))}
                className={`rounded-md px-2.5 py-1 text-xs font-medium ${
                  layout.upcomingDays === d ? "bg-teal-600 text-white dark:bg-teal-500 dark:text-zinc-950" : "text-zinc-600 dark:text-zinc-300"
                }`}
              >
                {t("dashboard.upcomingDaysN", { count: d })}
              </button>
            ))}
          </div>
        </OptionGroup>
      );
    case "month-top":
      return (
        <OptionGroup>
          {navAllows("victvs", navHrefs) ? (
            <Check
              label={t("dashboard.includeVictvs")}
              checked={layout.monthVictvs}
              onChange={(on) => update((l) => setMonthVictvs(l, on))}
            />
          ) : null}
          <Check
            label={t("dashboard.includeBorrowed")}
            note={t("dashboard.includeBorrowedHint")}
            checked={layout.monthBorrowed}
            onChange={(on) => update((l) => setMonthBorrowed(l, on))}
          />
        </OptionGroup>
      );
    case "accounts":
      return (
        <OptionGroup>
          <Check
            label={t("grid.accountsHideEmpty")}
            note={t("dashboard.accountsHint")}
            checked={layout.accounts.hideEmpty}
            onChange={(on) => update((l) => setHideEmpty(l, on))}
          />
          <Link href="/settings?tab=dashboard#accounts" className="text-xs text-teal-600 hover:underline dark:text-teal-400">
            {t("grid.accountsChoose")} →
          </Link>
        </OptionGroup>
      );
    default:
      return null;
  }
}

function OptionGroup({ title, hint, children }: { title?: string; hint?: string; children: ReactNode }) {
  return (
    <div className="space-y-2" data-card-options>
      {title ? (
        <div>
          <div className="text-sm font-medium">{title}</div>
          {hint ? <div className="text-xs text-zinc-500">{hint}</div> : null}
        </div>
      ) : null}
      <div className="space-y-2">{children}</div>
    </div>
  );
}

function Check({
  label,
  note,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  note?: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <label className={`flex items-start gap-2 ${disabled ? "opacity-50" : ""}`}>
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 h-4 w-4 shrink-0 accent-teal-600"
      />
      <span className="min-w-0">
        <span className="block text-sm">{label}</span>
        {note ? <span className="block text-xs text-zinc-500">{note}</span> : null}
      </span>
    </label>
  );
}
