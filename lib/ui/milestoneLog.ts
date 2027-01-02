import { Milestone } from "@/lib/domain/debtCalendar";
import { NormalizedLayout } from "./dashboardLayout";

/**
 * Finished debts in the journal: which ones were written there, which were
 * waved away, and whether an entry includes the amounts. Optional by design:
 * nothing is written until you press Add. Kept with the page layouts in
 * user_settings.dashboard_layout (no migration), so a milestone handled on
 * one device isn't offered again on another.
 */
export interface MilestoneLog {
  logged: string[];
  dismissed: string[];
  /** write the amounts into the entry */
  amounts: boolean;
}

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

export function readMilestoneLog(layout: Pick<NormalizedLayout, "milestoneLog"> | null | undefined): MilestoneLog {
  const raw = layout?.milestoneLog;
  return { logged: strings(raw?.logged), dismissed: strings(raw?.dismissed), amounts: raw?.amounts !== false };
}

const withLog = (layout: NormalizedLayout, change: (log: MilestoneLog) => MilestoneLog): NormalizedLayout => ({
  ...layout,
  milestoneLog: change(readMilestoneLog(layout)),
});

const add = (list: string[], keys: readonly string[]) => [...new Set([...list, ...keys])];

export const markLogged = (layout: NormalizedLayout, key: string) => withLog(layout, (l) => ({ ...l, logged: add(l.logged, [key]) }));
export const markDismissed = (layout: NormalizedLayout, keys: readonly string[]) =>
  withLog(layout, (l) => ({ ...l, dismissed: add(l.dismissed, keys) }));
export const setLogAmounts = (layout: NormalizedLayout, amounts: boolean) => withLog(layout, (l) => ({ ...l, amounts }));

/** The finished ones the journal still offers: not written, not waved away; the latest first. */
export function offeredMilestones(milestones: readonly Milestone[], log: MilestoneLog): Milestone[] {
  const handled = new Set([...log.logged, ...log.dismissed]);
  return milestones
    .filter((m) => m.reachedOn != null && m.what !== "template" && !handled.has(m.key))
    .sort((a, b) => b.reachedOn!.localeCompare(a.reachedOn!));
}
