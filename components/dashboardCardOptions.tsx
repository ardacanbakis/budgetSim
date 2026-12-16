"use client";

import Link from "next/link";
import { ReactNode } from "react";
import { useI18n } from "@/lib/i18n";
import {
  ATTENTION_KINDS,
  attentionOptions,
  CARDS_DEBT_SECTIONS,
  cardsDebtOptions,
  FLOW_MONTHS,
  monthlyFlowOptions,
  setMonthlyFlowOptions,
  MONTH_ROWS,
  MONTH_SECTIONS,
  monthOptions,
  OUTLOOK_MONTHS,
  RECENT_RANGES,
  RECENT_SECTIONS,
  recentOptions,
  setAttentionKind,
  setAttentionOptions,
  setCardsDebtOptions,
  setCardsDebtSection,
  setMonthRows,
  setMonthSection,
  setRecentDays,
  setRecentSection,
  setUpcomingOptions,
  setVictvsOutlookMonths,
  upcomingOptions,
  victvsOutlookMonths,
} from "@/lib/ui/cardOptions";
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
 * attention lists, the headline's figures, how far Upcoming looks and its
 * fixed-costs line, the Month card's parts and what it counts as income,
 * Cards & debt's parts, Recent's parts and range, how far the VICTVS outlook
 * looks, and which accounts the Accounts card lists. The same controls on
 * the dashboard (a card's ⚙ in Edit layout) and in Settings → Dashboard.
 *
 * The headline's figures belong to the profile being edited (a phone can
 * show fewer); the rest are one setting for every screen, as they always
 * were (dashboardLayout's upcomingDays, monthVictvs, monthBorrowed, accounts).
 */

const OPTION_CARDS: ReadonlySet<CardId> = new Set<CardId>([
  "attention",
  "net-worth",
  "upcoming",
  "month",
  "cards-debt",
  "recent",
  "victvs-outlook",
  "monthly-flow",
  "accounts",
]);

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
    case "upcoming": {
      const options = upcomingOptions(layout);
      return (
        <OptionGroup title={t("dashboard.upcomingRange")}>
          <Chips
            label={t("dashboard.upcomingRange")}
            value={layout.upcomingDays}
            options={UPCOMING_DAYS.map((d) => ({ value: d, label: t("dashboard.upcomingDaysN", { count: d }) }))}
            onChange={(d) => update((l) => setUpcomingDays(l, d))}
          />
          <Check
            label={t("dashboard.opt_fixedCosts")}
            checked={options.fixedCosts}
            onChange={(on) => update((l) => setUpcomingOptions(l, { fixedCosts: on }))}
          />
          <Check
            label={t("dashboard.opt_skipAttention")}
            checked={options.skipAttention}
            onChange={(on) => update((l) => setUpcomingOptions(l, { skipAttention: on }))}
          />
        </OptionGroup>
      );
    }
    case "month": {
      const options = monthOptions(layout);
      return (
        <>
          <OptionGroup title={t("dashboard.opt_show")}>
            {MONTH_SECTIONS.map((section) => (
              <Check
                key={section}
                label={t(`dashboard.section_${section}`)}
                checked={options.sections.includes(section)}
                // the last one stays: a month card showing nothing is no card
                disabled={options.sections.length === 1 && options.sections.includes(section)}
                onChange={(on) => update((l) => setMonthSection(l, section, on))}
              />
            ))}
          </OptionGroup>
          <OptionGroup title={t("dashboard.opt_rows")}>
            <Chips
              label={t("dashboard.opt_rows")}
              value={options.rows}
              options={MONTH_ROWS.map((n) => ({ value: n, label: n === 0 ? t("dashboard.opt_rowsAll") : String(n) }))}
              onChange={(n) => update((l) => setMonthRows(l, n))}
            />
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
        </>
      );
    }
    case "cards-debt": {
      const options = cardsDebtOptions(layout);
      const debtOffered = navHrefs.includes("/accounts");
      return (
        <>
          <OptionGroup title={t("dashboard.opt_show")}>
            {CARDS_DEBT_SECTIONS.map((section) => (
              <Check
                key={section}
                label={t(section === "statements" ? "dashboard.section_cardStatements" : "dashboard.section_debt")}
                note={section === "debt" && !debtOffered ? t("grid.figureNeedsPage") : undefined}
                checked={options.sections.includes(section)}
                disabled={(options.sections.length === 1 && options.sections.includes(section)) || (section === "debt" && !debtOffered)}
                onChange={(on) => update((l) => setCardsDebtSection(l, section, on))}
              />
            ))}
          </OptionGroup>
          {options.sections.includes("statements") ? (
            <OptionGroup title={t("dashboard.section_cardStatements")}>
              <Check
                label={t("dashboard.opt_limit")}
                checked={options.limit}
                onChange={(on) => update((l) => setCardsDebtOptions(l, { limit: on }))}
              />
              <Check
                label={t("dashboard.opt_ahead")}
                checked={options.ahead}
                onChange={(on) => update((l) => setCardsDebtOptions(l, { ahead: on }))}
              />
            </OptionGroup>
          ) : null}
        </>
      );
    }
    case "recent": {
      const options = recentOptions(layout);
      return (
        <OptionGroup title={t("dashboard.opt_show")}>
          {RECENT_SECTIONS.map((section) => (
            <Check
              key={section}
              label={t(`dashboard.section_${section}`)}
              checked={options.sections.includes(section)}
              disabled={options.sections.length === 1 && options.sections.includes(section)}
              onChange={(on) => update((l) => setRecentSection(l, section, on))}
            />
          ))}
          {options.sections.includes("money") ? (
            <Chips
              label={t("dashboard.opt_days")}
              value={options.days}
              options={RECENT_RANGES.map((d) => ({ value: d, label: t("dashboard.upcomingDaysN", { count: d }) }))}
              onChange={(d) => update((l) => setRecentDays(l, d))}
            />
          ) : null}
        </OptionGroup>
      );
    }
    case "monthly-flow": {
      const options = monthlyFlowOptions(layout);
      return (
        <OptionGroup title={t("dashboard.opt_flowMonths")}>
          <Chips
            label={t("dashboard.opt_flowMonths")}
            value={options.months}
            options={FLOW_MONTHS.map((n) => ({ value: n, label: t("dashboard.monthsN", { count: n }) }))}
            onChange={(n) => update((l) => setMonthlyFlowOptions(l, { months: n }))}
          />
          <Check
            label={t("dashboard.opt_flowPlanned")}
            checked={options.planned}
            onChange={(on) => update((l) => setMonthlyFlowOptions(l, { planned: on }))}
          />
        </OptionGroup>
      );
    }
    case "victvs-outlook": {
      const months = victvsOutlookMonths(layout);
      return (
        <OptionGroup title={t("dashboard.opt_months")}>
          <Chips
            label={t("dashboard.opt_months")}
            value={months}
            options={OUTLOOK_MONTHS.map((n) => ({ value: n, label: t("dashboard.monthsN", { count: n }) }))}
            onChange={(n) => update((l) => setVictvsOutlookMonths(l, n))}
          />
        </OptionGroup>
      );
    }
    case "accounts":
      return (
        <OptionGroup>
          <Check
            label={t("grid.accountsHideEmpty")}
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

/** A choice of a few values, side by side. */
function Chips<T extends number>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <div role="group" aria-label={label} className="flex w-fit flex-wrap gap-1 rounded-lg bg-[var(--edge-soft)] p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
          className={`rounded-md px-2.5 py-1 text-xs font-medium ${
            value === o.value ? "bg-teal-600 text-white dark:bg-teal-500 dark:text-zinc-950" : "text-zinc-600 dark:text-zinc-300"
          }`}
        >
          {o.label}
        </button>
      ))}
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
