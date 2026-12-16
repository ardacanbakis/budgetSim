import { NormalizedLayout } from "./dashboardLayout";

/**
 * What a dashboard card shows, where it has a say: one entry per card in
 * user_settings.dashboard_layout.cardOptions, synced, the same on every
 * screen. Each card reads its entry here, with every field checked and
 * defaulted, so a missing or malformed entry is simply the defaults; a
 * change writes the card's whole entry, keeping keys a newer build added.
 *
 * - Needs attention (attentionOptions): which kinds of thing it lists, and
 *   whether it leaves the dashboard while there's nothing to do.
 * - Month (monthOptions): its sections (In & out, Statements, Pace) and how
 *   many of a side's biggest lines In & out lists.
 * - Cards & debt (cardsDebtOptions): its sections (each card's statement,
 *   what's owed in all), and on a statement the limit used and the months ahead.
 * - Upcoming (upcomingOptions): the fixed-costs line, and whether it leaves
 *   out what Needs attention already lists.
 * - Recent (recentOptions): money that moved, edits, or both, and how many days back.
 * - VICTVS outlook (victvsOutlookOptions): how many months ahead.
 * - Monthly cashflow (monthlyFlowOptions): six months or twelve, and what's
 *   done or with what's planned.
 *
 * A layout saved before the merges has the sections its old cards stood
 * for written in by normalizeLayout (lib/ui/dashboardLayout.ts RETIRED).
 */

/** What Needs attention can list: card statements, loan instalments and bills, data-check problems, conversions to record. */
export const ATTENTION_KINDS = ["cards", "bills", "check", "conversions"] as const;
export type AttentionKind = (typeof ATTENTION_KINDS)[number];

export interface AttentionOptions {
  /** the kinds left out; every kind is listed until it's turned off */
  off: AttentionKind[];
  /** gone from the dashboard while there's nothing to do, rather than saying so */
  hideWhenClear: boolean;
}

const isKind = (v: unknown): v is AttentionKind => typeof v === "string" && (ATTENTION_KINDS as readonly string[]).includes(v);

const entry = (layout: NormalizedLayout, id: string): Record<string, unknown> => {
  const raw = layout.cardOptions[id];
  return raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
};

export function attentionOptions(layout: NormalizedLayout): AttentionOptions {
  const raw = entry(layout, "attention");
  return {
    off: Array.isArray(raw.off) ? [...new Set(raw.off.filter(isKind))] : [],
    hideWhenClear: raw.hideWhenClear === true,
  };
}

export function setAttentionOptions(layout: NormalizedLayout, patch: Partial<AttentionOptions>): NormalizedLayout {
  const next = { ...entry(layout, "attention"), ...attentionOptions(layout), ...patch };
  return { ...layout, cardOptions: { ...layout.cardOptions, attention: next } };
}

/** One kind on or off the list. */
export function setAttentionKind(layout: NormalizedLayout, kind: AttentionKind, on: boolean): NormalizedLayout {
  const off = attentionOptions(layout).off.filter((k) => k !== kind);
  return setAttentionOptions(layout, { off: on ? off : [...off, kind] });
}

/* ----------------------------------------------------------- the others */

/** One card's entry with `patch` laid over it, keys a newer build added kept. */
function setEntry(layout: NormalizedLayout, id: string, patch: Record<string, unknown>): NormalizedLayout {
  return { ...layout, cardOptions: { ...layout.cardOptions, [id]: { ...entry(layout, id), ...patch } } };
}

/** The sections a stored list names, in the card's own order; the defaults when it names none it knows. */
function sectionsOf<T extends string>(raw: unknown, all: readonly T[], defaults: readonly T[]): T[] {
  const picked = Array.isArray(raw) ? all.filter((s) => raw.includes(s)) : [];
  return picked.length > 0 ? picked : [...defaults];
}

/** One section on or off; the last one can't go, or the card would be empty. */
function toggled<T extends string>(current: readonly T[], all: readonly T[], section: T, on: boolean): T[] {
  const next = all.filter((s) => (s === section ? on : current.includes(s)));
  return next.length > 0 ? next : [...current];
}

const oneOf = <T>(value: unknown, allowed: readonly T[], fallback: T): T => (allowed.includes(value as T) ? (value as T) : fallback);

// Month

export const MONTH_SECTIONS = ["inout", "statements", "pace"] as const;
export type MonthSection = (typeof MONTH_SECTIONS)[number];
/** In & out's lines a side: five, ten, or every one (0) */
export const MONTH_ROWS = [5, 10, 0] as const;
export type MonthRows = (typeof MONTH_ROWS)[number];

export interface MonthOptions {
  sections: MonthSection[];
  rows: MonthRows;
}

export function monthOptions(layout: NormalizedLayout): MonthOptions {
  const raw = entry(layout, "month");
  return { sections: sectionsOf(raw.sections, MONTH_SECTIONS, ["inout", "statements"]), rows: oneOf(raw.rows, MONTH_ROWS, 10) };
}

export function setMonthSection(layout: NormalizedLayout, section: MonthSection, on: boolean): NormalizedLayout {
  return setEntry(layout, "month", { sections: toggled(monthOptions(layout).sections, MONTH_SECTIONS, section, on) });
}

export function setMonthRows(layout: NormalizedLayout, rows: MonthRows): NormalizedLayout {
  return setEntry(layout, "month", { rows });
}

// Cards & debt

export const CARDS_DEBT_SECTIONS = ["statements", "debt"] as const;
export type CardsDebtSection = (typeof CARDS_DEBT_SECTIONS)[number];

export interface CardsDebtOptions {
  sections: CardsDebtSection[];
  /** how much of each card's limit is used, as a bar */
  limit: boolean;
  /** each card's next few statements, on a line */
  ahead: boolean;
}

export function cardsDebtOptions(layout: NormalizedLayout): CardsDebtOptions {
  const raw = entry(layout, "cards-debt");
  return {
    sections: sectionsOf(raw.sections, CARDS_DEBT_SECTIONS, CARDS_DEBT_SECTIONS),
    limit: raw.limit !== false,
    ahead: raw.ahead !== false,
  };
}

export function setCardsDebtSection(layout: NormalizedLayout, section: CardsDebtSection, on: boolean): NormalizedLayout {
  return setEntry(layout, "cards-debt", { sections: toggled(cardsDebtOptions(layout).sections, CARDS_DEBT_SECTIONS, section, on) });
}

export function setCardsDebtOptions(layout: NormalizedLayout, patch: Partial<Omit<CardsDebtOptions, "sections">>): NormalizedLayout {
  return setEntry(layout, "cards-debt", patch);
}

// Upcoming

export interface UpcomingOptions {
  /** what the recurring items take and bring in a month, under the list (what Fixed costs was) */
  fixedCosts: boolean;
  /** leave out what the Needs attention card already lists, while that card is on */
  skipAttention: boolean;
}

export function upcomingOptions(layout: NormalizedLayout): UpcomingOptions {
  const raw = entry(layout, "upcoming");
  return { fixedCosts: raw.fixedCosts === true, skipAttention: raw.skipAttention !== false };
}

export function setUpcomingOptions(layout: NormalizedLayout, patch: Partial<UpcomingOptions>): NormalizedLayout {
  return setEntry(layout, "upcoming", patch);
}

// Recent

export const RECENT_SECTIONS = ["money", "edits"] as const;
export type RecentSection = (typeof RECENT_SECTIONS)[number];
export const RECENT_RANGES = [7, 14, 30] as const;
export type RecentRange = (typeof RECENT_RANGES)[number];

export interface RecentOptions {
  sections: RecentSection[];
  days: RecentRange;
}

export function recentOptions(layout: NormalizedLayout): RecentOptions {
  const raw = entry(layout, "recent");
  // the money, as Recent activity always was; the edits (what Recent changes was) when asked for
  return { sections: sectionsOf(raw.sections, RECENT_SECTIONS, ["money"]), days: oneOf(raw.days, RECENT_RANGES, 7) };
}

export function setRecentSection(layout: NormalizedLayout, section: RecentSection, on: boolean): NormalizedLayout {
  return setEntry(layout, "recent", { sections: toggled(recentOptions(layout).sections, RECENT_SECTIONS, section, on) });
}

export function setRecentDays(layout: NormalizedLayout, days: RecentRange): NormalizedLayout {
  return setEntry(layout, "recent", { days });
}

// VICTVS outlook

export const OUTLOOK_MONTHS = [3, 6, 12] as const;
export type OutlookMonths = (typeof OUTLOOK_MONTHS)[number];

export function victvsOutlookMonths(layout: NormalizedLayout): OutlookMonths {
  return oneOf(entry(layout, "victvs-outlook").months, OUTLOOK_MONTHS, 3);
}

export function setVictvsOutlookMonths(layout: NormalizedLayout, months: OutlookMonths): NormalizedLayout {
  return setEntry(layout, "victvs-outlook", { months });
}

// Monthly cashflow

/** How many months the chart runs back, this one included. */
export const FLOW_MONTHS = [6, 12] as const;
export type FlowMonths = (typeof FLOW_MONTHS)[number];

export interface MonthlyFlowOptions {
  months: FlowMonths;
  /** with what's planned: the rest of this month, and anything overdue; else what's done */
  planned: boolean;
}

export function monthlyFlowOptions(layout: NormalizedLayout): MonthlyFlowOptions {
  const raw = entry(layout, "monthly-flow");
  return { months: oneOf(raw.months, FLOW_MONTHS, 6), planned: raw.planned === true };
}

export function setMonthlyFlowOptions(layout: NormalizedLayout, patch: Partial<MonthlyFlowOptions>): NormalizedLayout {
  return setEntry(layout, "monthly-flow", patch);
}
