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
