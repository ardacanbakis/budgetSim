import { DashboardLayout } from "@/lib/data/types";
import { CardSize, GridProfile, Height, HEIGHTS, NormalizedLayout, snapWidth, TABLET_WIDTHS, Width, WIDTHS } from "./dashboardLayout";

/**
 * The arrangement of every page but the dashboard: which of its sections it
 * shows, in what order and how big, on the dashboard's own grid
 * (lib/ui/dashboardGrid.ts). Pure; components/pageCanvas.tsx draws it.
 *
 * A page nobody has arranged has nothing saved and keeps the layout it was
 * designed with. The first change saves one, per kind of screen like the
 * dashboard's (GRID_PROFILES), in user_settings.dashboard_layout.pages, so
 * it follows you to every device and needs no migration.
 *
 * A page's sections come and go with its data (no paid-off debts, no
 * section), so nothing saved is dropped for not being on screen now:
 * orderSections sorts what's there by what was saved, and a section the
 * layout has never seen goes after the one it follows on the page.
 */

export interface PageSection {
  id: string;
  /** its width on a wide screen before anyone picks one */
  w: Width;
}

export interface PageLayout {
  order: string[];
  hidden: string[];
  sizes: Record<string, CardSize>;
}

export const EMPTY_PAGE: Readonly<PageLayout> = { order: [], hidden: [], sizes: {} };

const strings = (v: unknown): string[] => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string"))] : []);

/** The widths a section can take: any on a wide screen, half or all of a tablet. */
export function pageWidths(profile: GridProfile): readonly Width[] {
  return profile === "desktop" ? WIDTHS : TABLET_WIDTHS;
}

/** A page's saved arrangement for this kind of screen, or null when it has none. */
export function readPage(layout: Pick<DashboardLayout, "pages"> | null | undefined, page: string, profile: GridProfile): PageLayout | null {
  const raw = layout?.pages?.[page]?.[profile] as Partial<PageLayout> | undefined;
  if (!raw || typeof raw !== "object") return null;
  const sizes: Record<string, CardSize> = {};
  for (const [id, size] of Object.entries(raw.sizes ?? {})) {
    if (!size || typeof size.w !== "number" || !Number.isFinite(size.w)) continue;
    const h: Height = (HEIGHTS as readonly string[]).includes(size.h) ? size.h : "fit";
    sizes[id] = { w: snapWidth(size.w, pageWidths(profile)), h };
  }
  return { order: strings(raw.order), hidden: strings(raw.hidden), sizes };
}

/** One page's arrangement changed; every other page, and the dashboard, as they were. */
export function changePage(
  layout: NormalizedLayout,
  page: string,
  profile: GridProfile,
  change: (p: PageLayout) => PageLayout
): NormalizedLayout {
  const next = change(readPage(layout, page, profile) ?? { order: [], hidden: [], sizes: {} });
  return { ...layout, pages: { ...layout.pages, [page]: { ...layout.pages?.[page], [profile]: next } } };
}

/** Back to the layout the page was designed with, on this kind of screen. */
export function resetPage(layout: NormalizedLayout, page: string, profile: GridProfile): NormalizedLayout {
  const own = { ...layout.pages?.[page] };
  delete own[profile];
  const pages = { ...layout.pages };
  if (Object.keys(own).length > 0) pages[page] = own;
  else delete pages[page];
  return { ...layout, pages };
}

/** The ids on the page, in the saved order; one never saved goes after the section it follows on the page. */
export function orderSections(p: PageLayout, ids: readonly string[]): string[] {
  const out = p.order.filter((id) => ids.includes(id));
  ids.forEach((id, i) => {
    if (out.includes(id)) return;
    const before = ids.slice(0, i).reverse().find((x) => out.includes(x));
    out.splice(before ? out.indexOf(before) + 1 : 0, 0, id);
  });
  return out;
}

export function sectionSize(p: PageLayout, section: PageSection, profile: GridProfile): CardSize {
  const saved = p.sizes[section.id];
  if (saved) return saved;
  return { w: profile === "desktop" ? section.w : section.w <= 4 ? 6 : 12, h: "fit" };
}

/**
 * Moves a section among the ones shown: a place earlier or later, or onto
 * another's place. Sections saved but not on the page now keep their place
 * beside the one they followed.
 */
export function moveSection(p: PageLayout, ids: readonly string[], id: string, to: -1 | 1 | string): PageLayout {
  // everything known, in order: what's here now, and what's away at the moment
  const all = [...p.order];
  const here = orderSections(p, ids);
  here.forEach((x, i) => {
    if (!all.includes(x)) all.splice(i > 0 ? all.indexOf(here[i - 1]) + 1 : 0, 0, x);
  });
  const shown = here.filter((x) => !p.hidden.includes(x));
  const from = shown.indexOf(id);
  const target = typeof to === "number" ? from + to : shown.indexOf(to);
  if (from < 0 || target < 0 || target >= shown.length || target === from) return p;
  const moved = [...shown];
  moved.splice(target, 0, ...moved.splice(from, 1));
  let next = 0;
  return { ...p, order: all.map((x) => (shown.includes(x) ? moved[next++] : x)) };
}

export function setSectionHidden(p: PageLayout, id: string, hidden: boolean): PageLayout {
  const rest = p.hidden.filter((x) => x !== id);
  return { ...p, hidden: hidden ? [...rest, id] : rest };
}

export function setSectionSize(p: PageLayout, section: PageSection, size: Partial<CardSize>, profile: GridProfile): PageLayout {
  return { ...p, sizes: { ...p.sizes, [section.id]: { ...sectionSize(p, section, profile), ...size } } };
}
