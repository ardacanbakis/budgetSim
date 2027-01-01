import { JournalEntry } from "@/lib/data/types";
import { foldSearch } from "@/lib/ui/pocket/activityFilter";

/** Newest day first; on the same day, the one written last comes first. */
export function sortEntries(entries: readonly JournalEntry[]): JournalEntry[] {
  return [...entries].sort((a, b) => b.entryDate.localeCompare(a.entryDate) || b.createdAt.localeCompare(a.createdAt));
}

/** Entries holding every word of the search, in the title or the text, whatever the case or accents. */
export function searchEntries(entries: readonly JournalEntry[], query: string, locale: string): JournalEntry[] {
  const words = foldSearch(query, locale).split(/\s+/).filter(Boolean);
  return entries.filter((e) => {
    const text = foldSearch(`${e.title}\n${e.body}`, locale);
    return words.every((w) => text.includes(w));
  });
}

export interface JournalGroup {
  /** "pinned", or the month as yyyy-mm */
  key: string;
  entries: JournalEntry[];
}

/** The list as shown: pinned entries first, then the rest month by month, newest first. */
export function groupEntries(entries: readonly JournalEntry[]): JournalGroup[] {
  const groups = new Map<string, JournalEntry[]>();
  const sorted = sortEntries(entries);
  for (const e of [...sorted.filter((x) => x.pinned), ...sorted.filter((x) => !x.pinned)]) {
    const key = e.pinned ? "pinned" : e.entryDate.slice(0, 7);
    groups.set(key, [...(groups.get(key) ?? []), e]);
  }
  return [...groups].map(([key, list]) => ({ key, entries: list }));
}

/** What's being written and not saved yet; `id` is null for a new entry. */
export interface JournalDraft {
  id: string | null;
  entryDate: string;
  title: string;
  body: string;
}

/**
 * The unsaved draft is kept in sessionStorage, so a reload or a look at
 * another page doesn't lose it. Not localStorage: it may be private, so it
 * goes when the tab closes, and signing out clears it (lib/data/provider.tsx).
 */
const DRAFT_KEY = "renovator-journal-draft";
type Mode = "demo" | "supabase";

export function loadDraft(mode: Mode): JournalDraft | null {
  try {
    const saved = JSON.parse(window.sessionStorage.getItem(`${DRAFT_KEY}-${mode}`) ?? "null");
    const valid =
      saved != null &&
      (saved.id === null || typeof saved.id === "string") &&
      [saved.entryDate, saved.title, saved.body].every((v) => typeof v === "string");
    return valid ? saved : null;
  } catch {
    return null;
  }
}

export function storeDraft(mode: Mode, draft: JournalDraft | null): void {
  try {
    if (draft) window.sessionStorage.setItem(`${DRAFT_KEY}-${mode}`, JSON.stringify(draft));
    else window.sessionStorage.removeItem(`${DRAFT_KEY}-${mode}`);
  } catch {
    // storage full or blocked: the draft still lives in the open editor
  }
}
