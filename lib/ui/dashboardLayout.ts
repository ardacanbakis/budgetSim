import { DashboardAccounts, DashboardLayout, DashboardProfile } from "@/lib/data/types";

/**
 * The dashboard's card catalogue, and the layout the user keeps for it. Pure,
 * so the rules can be checked without a page; useDashboardLayout reads and
 * saves it.
 *
 * The catalogue, CARD_SPECS, in default order. Each card has:
 * - its label and one-line description, dashboard.card_<id> and
 *   dashboard.cardDesc_<id> (built from the id, so a test walks the list for
 *   both languages: t() would print a missing key as it is);
 * - defaultOn, whether it shows in each style before the user picks:
 *   Classic's card grid and the version-2 dashboard;
 * - nav, the page it belongs to: hidden from the menus, the card goes too
 *   (Pocket's rule for its VICTVS row);
 * - always, a style that shows it whatever the layout says;
 * - route, the page Classic's card opens when clicked; span, its width on
 *   Classic's grid.
 * - grid, how it sits on the version-2 grid (lib/ui/dashboardGrid.ts): the
 *   widths it reads well at (twelfths, WIDTHS), its width before anyone
 *   picks one, about how tall it is, and the topic Settings lists it under;
 *   or `stat`, a figure in the headline's strip rather than a card.
 *
 * The layout (user_settings.dashboard_layout, synced across devices):
 * - order lists every card. hidden holds the cards turned off, shown the
 *   cards turned on; a card in neither follows its default for the style on
 *   screen. So a layout saved before a card existed renders as it did, with
 *   the new card off, and GoldLens (on in version 2 since it shipped, never
 *   on Classic) keeps both of those without anything being written.
 * - accounts: which accounts the dashboards list (DEFAULT_ACCOUNTS).
 * - upcomingDays: how far Upcoming looks ahead (DEFAULT_UPCOMING_DAYS).
 * - monthVictvs: whether Month in & out counts the VICTVS forecast's
 *   payouts as income (off unless turned on; setMonthVictvs).
 * - monthBorrowed: whether Month in & out counts money borrowed that month
 *   as income (off unless turned on; setMonthBorrowed).
 * - profiles: the version-2 grid's own arrangements, one for a wide screen
 *   and one for a tablet or phone (order, cards on and off, and sizes); a
 *   profile not there yet follows order, hidden and shown. Normalised like
 *   the rest: unknown ids dropped, sizes snapped onto what each card takes
 *   in that profile (widthsFor, defaultSize).
 *
 * normalizeLayout(saved, accountIds?) reads a stored layout, or null, into
 * one with every field present and valid: unknown and repeated card ids
 * dropped, missing ones appended in catalogue order, `hidden` winning over
 * `shown`, a malformed field at its default, and hidden accounts that no
 * longer exist pruned. It spreads what was saved first, so a key a newer
 * build added survives this build's next save. It only reads: nothing goes
 * back to storage until the user changes something.
 *
 * isCardVisible / visibleCards / cardsOff, setCardVisible, moveCard and
 * resetCards work on a normalised layout; so do the account choices
 * (setAccountHidden, setHideEmpty, setAccountLimit, resetAccounts) and
 * setUpcomingDays. Each returns a new layout for useDashboardLayout's update.
 */

/** The two dashboards that arrange cards: Classic's grid and the version-2 one. */
export type DashboardStyle = "classic" | "v2";

/* ------------------------------------------------------------ the grid */

/**
 * The version-2 dashboard is a grid of COLUMNS columns (lib/ui/dashboardGrid.ts),
 * kept twice: once for a wide screen and once for a tablet or phone.
 */
export const GRID_PROFILES = ["desktop", "tablet"] as const;
export type GridProfile = (typeof GRID_PROFILES)[number];

export const COLUMNS = 12;

/** The widths a card can take, in twelfths: a quarter, a third, half, two thirds, three quarters, all. */
export const WIDTHS = [3, 4, 6, 8, 9, 12] as const;
export type Width = (typeof WIDTHS)[number];

/** A tablet's: half or all of it. A third of a tablet is too narrow to read a figure in. */
export const TABLET_WIDTHS: readonly Width[] = [6, 12];

/**
 * A card's height: as tall as what it shows ("fit"), or a fixed short,
 * medium or tall box whose content scrolls inside it.
 */
export const HEIGHTS = ["fit", "s", "m", "l"] as const;
export type Height = (typeof HEIGHTS)[number];
export const HEIGHT_PX: Readonly<Record<Exclude<Height, "fit">, number>> = { s: 240, m: 360, l: 520 };

export interface CardSize {
  w: Width;
  h: Height;
}

/** The headings the Settings list sorts the cards it can add under. */
export const CARD_GROUPS = ["overview", "month", "cards", "ahead", "activity"] as const;
export type CardGroup = (typeof CARD_GROUPS)[number];

/** How a card sits in the version-2 grid. */
export interface GridSpec {
  /**
   * A figure in the headline's strip rather than a card of its own: turning
   * it on or off is one of the headline's options.
   */
  stat?: true;
  /** the widths it reads well at, on a wide screen */
  widths: readonly Width[];
  /** its width on a wide screen before anyone picks one */
  desktop: Width;
  /** about how tall it is, in px: its place before it's measured, and in the Settings preview */
  estimate: number;
  group: CardGroup;
}

export interface CardSpec {
  id: string;
  labelKey: string;
  descKey: string;
  defaultOn: Readonly<Record<DashboardStyle, boolean>>;
  nav?: string;
  /** the style that always shows it, whatever the layout says (version 2's headline) */
  always?: DashboardStyle;
  route?: string;
  span: string;
  grid: GridSpec;
  /**
   * Leads the dashboard: in a layout saved before it existed it goes first,
   * where a new card would otherwise be appended last (Needs attention).
   */
  lead?: true;
}

function spec<Id extends string>(id: Id, rest: Omit<CardSpec, "id" | "labelKey" | "descKey">): CardSpec & { id: Id } {
  return { id, labelKey: `dashboard.card_${id}`, descKey: `dashboard.cardDesc_${id}`, ...rest };
}

const ON = { classic: true, v2: true } as const;
const OFF = { classic: false, v2: false } as const;

// the widths each kind of card reads well at
const SMALL: readonly Width[] = [3, 4, 6, 8];
const LIST: readonly Width[] = [4, 6, 8, 12];
const WIDE: readonly Width[] = [6, 8, 9, 12];
const STAT: GridSpec = { stat: true, widths: [12], desktop: 12, estimate: 0, group: "overview" };

export const CARD_SPECS = [
  // what needs doing now: the first thing version 2 shows; Classic keeps its
  // banners and offers this as a card to turn on
  spec("attention", {
    defaultOn: { classic: false, v2: true },
    lead: true,
    span: "sm:col-span-2 xl:col-span-4",
    grid: { widths: WIDE, desktop: 12, estimate: 120, group: "overview" },
  }),
  // version 2 is built around it as its headline, so there it can't go
  spec("net-worth", { defaultOn: ON, always: "v2", route: "/reports", span: "sm:col-span-1", grid: { widths: WIDE, desktop: 12, estimate: 190, group: "overview" } }),
  spec("safe-to-spend", { defaultOn: ON, route: "/reports?tab=timeline", span: "sm:col-span-1", grid: STAT }),
  spec("cc-debt", { defaultOn: ON, route: "/cards", span: "sm:col-span-1", grid: STAT }),
  spec("victvs", { defaultOn: ON, nav: "/victvs", route: "/victvs", span: "sm:col-span-1", grid: STAT }),
  spec("accounts", { defaultOn: ON, route: "/accounts", span: "sm:col-span-1", grid: { widths: LIST, desktop: 6, estimate: 330, group: "overview" } }),
  spec("upcoming", { defaultOn: ON, route: "/reports?tab=timeline", span: "sm:col-span-2", grid: { widths: LIST, desktop: 6, estimate: 340, group: "ahead" } }),
  spec("monthly-flow", { defaultOn: ON, route: "/reports", span: "sm:col-span-2", grid: { widths: WIDE, desktop: 12, estimate: 330, group: "month" } }),
  spec("budgets", { defaultOn: ON, route: "/reports", span: "sm:col-span-2 xl:col-span-1", grid: { widths: SMALL, desktop: 4, estimate: 260, group: "month" } }),
  // no route: a self-contained widget with its own modal (whose clicks would
  // bubble up into a whole-card link), and there is no goals page to open
  spec("goals", { defaultOn: ON, span: "sm:col-span-2 xl:col-span-1", grid: { widths: SMALL, desktop: 4, estimate: 260, group: "ahead" } }),
  spec("avg-spend", { defaultOn: ON, route: "/reports", span: "sm:col-span-2", grid: { widths: LIST, desktop: 4, estimate: 300, group: "month" } }),
  // on in version 2 since it shipped; Classic never had it, so there it
  // starts off and waits to be turned on
  spec("gold-lens", { defaultOn: { classic: false, v2: true }, span: "sm:col-span-1", grid: { widths: SMALL, desktop: 4, estimate: 220, group: "overview" } }),
  // the optional cards (components/dashboardCards.tsx): off everywhere until
  // turned on, so no layout saved before them changes
  spec("trend", { defaultOn: OFF, route: "/reports", span: "sm:col-span-2", grid: { widths: LIST, desktop: 4, estimate: 280, group: "overview" } }),
  // what happened lately and the last edits (it took in Recent changes)
  spec("recent", { defaultOn: OFF, route: "/transactions", span: "sm:col-span-2", grid: { widths: LIST, desktop: 4, estimate: 360, group: "activity" } }),
  spec("victvs-outlook", { defaultOn: OFF, nav: "/victvs", route: "/victvs", span: "sm:col-span-2 xl:col-span-1", grid: { widths: LIST, desktop: 4, estimate: 260, group: "ahead" } }),
  // each card's statement and limit, and what's owed in all (it took in Card
  // statements and Debts); off, as both were
  spec("cards-debt", { defaultOn: OFF, route: "/cards", span: "sm:col-span-2", grid: { widths: LIST, desktop: 4, estimate: 380, group: "cards" } }),
  // a month, stepped back or ahead: its biggest incomes and expenses, its card
  // statements and its pace (it took in Month in & out, Statements by month
  // and This month); the whole row on Classic's grid
  spec("month", { defaultOn: ON, route: "/reports", span: "sm:col-span-2 xl:col-span-4", grid: { widths: WIDE, desktop: 8, estimate: 560, group: "month" } }),
] as const;

export type CardId = (typeof CARD_SPECS)[number]["id"];

/**
 * Cards that became part of another. Layouts saved before the merge still
 * name them; normalizeLayout reads each as the card it joined:
 * - its place in the order is the new card's (the first place any of them had);
 * - the new card is on if any of them was, and off only if every one of them
 *   that showed by default was turned off (defaultOn, version 2's, which
 *   Classic shared for all of these);
 * - what was on becomes the new card's options (retiredOptions), so Month in
 *   & out on and Statements by month off is a Month card with only its In &
 *   out section;
 * - Fixed costs doesn't carry a card's visibility at all: it became a line
 *   Upcoming can show, so having it on turns that line on.
 */
interface Retired {
  into: CardId;
  defaultOn: boolean;
  /** false: on, it turns an option of the card it joined on, rather than the card */
  carriesVisibility: boolean;
}

export const RETIRED: Readonly<Record<string, Retired>> = {
  "this-month": { into: "month", defaultOn: false, carriesVisibility: true },
  "month-top": { into: "month", defaultOn: true, carriesVisibility: true },
  "month-statements": { into: "month", defaultOn: true, carriesVisibility: true },
  "card-statements": { into: "cards-debt", defaultOn: false, carriesVisibility: true },
  debt: { into: "cards-debt", defaultOn: false, carriesVisibility: true },
  changes: { into: "recent", defaultOn: false, carriesVisibility: true },
  commitments: { into: "upcoming", defaultOn: false, carriesVisibility: false },
};

export const CARD_IDS: readonly CardId[] = CARD_SPECS.map((s) => s.id);

const SPEC_BY_ID: ReadonlyMap<string, CardSpec> = new Map(CARD_SPECS.map((s) => [s.id, s]));

export const isCardId = (v: string): v is CardId => SPEC_BY_ID.has(v);

export function cardSpec(id: CardId): CardSpec {
  return SPEC_BY_ID.get(id)!;
}

export const UPCOMING_DAYS = [7, 14, 30] as const;
export type UpcomingDays = (typeof UPCOMING_DAYS)[number];
/** Upcoming's horizon before anyone picks one: the 30 days it always showed. */
export const DEFAULT_UPCOMING_DAYS: UpcomingDays = 30;

export const DEFAULT_ACCOUNTS: Readonly<DashboardAccounts> = { hidden: [], hideEmpty: false, limit: 5 };

/** One screen's arrangement of the grid after normalizeLayout: every card id known, every size allowed there. */
export interface ProfileLayout {
  order: CardId[];
  hidden: CardId[];
  shown: CardId[];
  /** by card id; a card without one has its default (defaultSize) */
  sizes: Record<string, CardSize>;
}

/** A layout after normalizeLayout: every field there, every card id known. */
export interface NormalizedLayout extends DashboardLayout {
  order: CardId[];
  hidden: CardId[];
  shown: CardId[];
  accounts: DashboardAccounts;
  upcomingDays: UpcomingDays;
  monthVictvs: boolean;
  monthBorrowed: boolean;
  /** only the profiles someone has changed; the rest follow order, hidden and shown */
  profiles: Partial<Record<GridProfile, ProfileLayout>>;
  cardOptions: Record<string, Record<string, unknown>>;
}

/** The widths a card can take in a profile: its own on a wide screen; half or all on a tablet, if it reads at half. */
export function widthsFor(id: CardId, profile: GridProfile): readonly Width[] {
  const widths = cardSpec(id).grid.widths;
  if (profile === "desktop") return widths;
  const narrowest = Math.min(...widths);
  return TABLET_WIDTHS.filter((w) => w >= narrowest);
}

/** The allowed width nearest `w`; a tie goes to the narrower, which can't crowd a neighbour out. */
export function snapWidth(w: number, allowed: readonly Width[]): Width {
  return allowed.reduce((best, c) => (Math.abs(c - w) < Math.abs(best - w) ? c : best), allowed[0]);
}

/**
 * A card's size before anyone picks one: its wide-screen width, or on a
 * tablet half for a card a third wide or less and all of it for the rest;
 * as tall as its content.
 */
export function defaultSize(id: CardId, profile: GridProfile): CardSize {
  const desktop = cardSpec(id).grid.desktop;
  const w = profile === "desktop" ? desktop : snapWidth(desktop <= 4 ? 6 : 12, widthsFor(id, profile));
  return { w, h: "fit" };
}

const isHeight = (v: unknown): v is Height => typeof v === "string" && (HEIGHTS as readonly string[]).includes(v);

function normalizeProfile(saved: unknown, profile: GridProfile): ProfileLayout | undefined {
  if (!saved || typeof saved !== "object") return undefined;
  const raw = saved as Partial<DashboardProfile>;
  const order = completeOrder(knownIds(raw.order));
  const { hidden, shown } = foldVisibility(raw.hidden, raw.shown);
  const sizes: Record<string, CardSize> = {};
  if (raw.sizes && typeof raw.sizes === "object") {
    // a card's own size first, then one a card it absorbed had
    const entries = Object.entries(raw.sizes).sort(([a], [b]) => Number(a in RETIRED) - Number(b in RETIRED));
    for (const [savedId, size] of entries) {
      const id = RETIRED[savedId]?.into ?? savedId;
      if (!isCardId(id) || sizes[id] || !size || typeof size !== "object") continue;
      const fallback = defaultSize(id, profile);
      // a width saved for a wide screen, or one a newer build allows, lands on the nearest this card takes here
      const w = typeof size.w === "number" && Number.isFinite(size.w) ? snapWidth(size.w, widthsFor(id, profile)) : fallback.w;
      sizes[id] = { w, h: isHeight(size.h) ? size.h : fallback.h };
    }
  }
  return { ...raw, order, hidden, shown, sizes };
}

function normalizeProfiles(saved: unknown): Partial<Record<GridProfile, ProfileLayout>> {
  const raw = (saved && typeof saved === "object" ? saved : {}) as Record<string, unknown>;
  const profiles: Partial<Record<GridProfile, ProfileLayout>> = {};
  for (const profile of GRID_PROFILES) {
    const p = normalizeProfile(raw[profile], profile);
    if (p) profiles[profile] = p;
  }
  return profiles;
}

/**
 * A saved order with every card in it: the ones it lacks (added to the
 * catalogue since it was saved) appended in catalogue order, except a card
 * that leads, which goes first.
 */
function completeOrder(saved: CardId[]): CardId[] {
  const missing = CARD_IDS.filter((id) => !saved.includes(id));
  return [...missing.filter((id) => cardSpec(id).lead), ...saved, ...missing.filter((id) => !cardSpec(id).lead)];
}

/** Known card ids from a stored list, each once, in the order given; a retired card reads as the one it joined. */
function knownIds(list: unknown): CardId[] {
  if (!Array.isArray(list)) return [];
  const ids = new Set<CardId>();
  for (const value of list) {
    if (typeof value !== "string") continue;
    const id = RETIRED[value]?.into ?? value;
    if (isCardId(id)) ids.add(id);
  }
  return [...ids];
}

const strings = (list: unknown): string[] => (Array.isArray(list) ? list.filter((v): v is string => typeof v === "string") : []);

/**
 * A saved hidden and shown, with retired cards read as the cards they joined
 * (see RETIRED). A card named itself keeps that choice: it was made since
 * the merge.
 */
function foldVisibility(rawHidden: unknown, rawShown: unknown): { hidden: CardId[]; shown: CardId[] } {
  const hiddenRaw = strings(rawHidden);
  const shownRaw = strings(rawShown);
  const own = (list: string[]) => list.filter((id): id is CardId => isCardId(id));
  const hidden = new Set(own(hiddenRaw));
  const shown = new Set(own(shownRaw).filter((id) => !hidden.has(id)));
  const targets = new Set(Object.values(RETIRED).filter((r) => r.carriesVisibility).map((r) => r.into));
  for (const target of targets) {
    if (hidden.has(target) || shown.has(target)) continue;
    const sources = Object.keys(RETIRED).filter((id) => RETIRED[id].into === target && RETIRED[id].carriesVisibility);
    if (!sources.some((id) => hiddenRaw.includes(id) || shownRaw.includes(id))) continue;
    if (sources.some((id) => shownRaw.includes(id))) {
      shown.add(target);
      continue;
    }
    const onByDefault = sources.filter((id) => RETIRED[id].defaultOn);
    const off = onByDefault.length > 0 ? onByDefault.every((id) => hiddenRaw.includes(id)) : sources.some((id) => hiddenRaw.includes(id));
    if (off) hidden.add(target);
  }
  return { hidden: [...hidden], shown: [...shown] };
}

/**
 * The options a merged card takes from the retired cards a saved layout
 * still names (lib/ui/cardOptions.ts reads them): which of its sections
 * were on, and Fixed costs as Upcoming's line. Nothing for a layout that
 * names none, nor for a card that already has options of its own.
 */
function retiredOptions(rawHidden: unknown, rawShown: unknown, saved: Record<string, unknown>): Record<string, Record<string, unknown>> {
  const hidden = strings(rawHidden);
  const shown = strings(rawShown);
  const named = (id: string) => hidden.includes(id) || shown.includes(id);
  const on = (id: string, defaultOn: boolean) => shown.includes(id) || (!hidden.includes(id) && defaultOn);
  const out: Record<string, Record<string, unknown>> = {};
  const sections = (target: string, parts: Array<[string, string, boolean]>) => {
    // only a layout naming a card that was retired; one naming the card itself is from since the merge
    if (saved[target] || !parts.some(([id]) => id in RETIRED && named(id))) return;
    const picked = parts.filter(([id, , defaultOn]) => on(id, defaultOn)).map(([, section]) => section);
    if (picked.length > 0) out[target] = { sections: picked };
  };
  sections("month", [
    ["month-top", "inout", true],
    ["month-statements", "statements", true],
    ["this-month", "pace", false],
  ]);
  sections("cards-debt", [
    ["card-statements", "statements", false],
    ["debt", "debt", false],
  ]);
  sections("recent", [
    ["recent", "money", false],
    ["changes", "edits", false],
  ]);
  if (!saved.upcoming && shown.includes("commitments")) out.upcoming = { fixedCosts: true };
  return out;
}

function normalizeAccounts(saved: unknown, accountIds?: Iterable<string>): DashboardAccounts {
  const raw = (saved && typeof saved === "object" ? saved : {}) as Partial<DashboardAccounts>;
  // there's no foreign key on a jsonb list: an account deleted since is
  // dropped here, and the shorter list is written with the next change
  const exists = accountIds ? new Set(accountIds) : null;
  const hidden = Array.isArray(raw.hidden)
    ? [...new Set(raw.hidden.filter((id): id is string => typeof id === "string" && (!exists || exists.has(id))))]
    : [];
  const limit =
    raw.limit === null || (typeof raw.limit === "number" && Number.isInteger(raw.limit) && raw.limit > 0)
      ? raw.limit
      : DEFAULT_ACCOUNTS.limit;
  return {
    ...raw,
    hidden,
    hideEmpty: typeof raw.hideEmpty === "boolean" ? raw.hideEmpty : DEFAULT_ACCOUNTS.hideEmpty,
    limit,
  };
}

/**
 * The cards' options: each card reads its own entry (lib/ui/cardOptions.ts),
 * so only the shape is checked here, and the options merged cards take from
 * the retired ones a saved layout still names are added.
 */
function normalizeCardOptions(raw: Partial<DashboardLayout>): Record<string, Record<string, unknown>> {
  const saved = raw.cardOptions && typeof raw.cardOptions === "object" && !Array.isArray(raw.cardOptions) ? raw.cardOptions : {};
  return { ...retiredOptions(raw.hidden, raw.shown, saved), ...saved };
}

export function normalizeLayout(saved: DashboardLayout | null | undefined, accountIds?: Iterable<string>): NormalizedLayout {
  const raw: Partial<DashboardLayout> = saved && typeof saved === "object" ? saved : {};
  const order = completeOrder(knownIds(raw.order));
  const { hidden, shown } = foldVisibility(raw.hidden, raw.shown);
  const upcomingDays = UPCOMING_DAYS.find((d) => d === raw.upcomingDays) ?? DEFAULT_UPCOMING_DAYS;
  const monthVictvs = raw.monthVictvs === true;
  const monthBorrowed = raw.monthBorrowed === true;
  return {
    ...raw,
    order,
    hidden,
    shown,
    accounts: normalizeAccounts(raw.accounts, accountIds),
    upcomingDays,
    monthVictvs,
    monthBorrowed,
    profiles: normalizeProfiles(raw.profiles),
    cardOptions: normalizeCardOptions(raw),
  };
}

/** Whether a card's page is in the menus (a card without one always is). */
export function navAllows(id: CardId, visibleHrefs: readonly string[]): boolean {
  const nav = cardSpec(id).nav;
  return !nav || visibleHrefs.includes(nav);
}

/** visibleHrefs: the pages the menus show (visibleNav in components/shell.nav.ts). */
export function isCardVisible(
  layout: NormalizedLayout,
  id: CardId,
  style: DashboardStyle,
  visibleHrefs: readonly string[]
): boolean {
  if (!navAllows(id, visibleHrefs)) return false;
  if (cardSpec(id).always === style) return true;
  if (layout.hidden.includes(id)) return false;
  return layout.shown.includes(id) || cardSpec(id).defaultOn[style];
}

/** The cards to draw, in order. */
export function visibleCards(layout: NormalizedLayout, style: DashboardStyle, visibleHrefs: readonly string[]): CardId[] {
  return layout.order.filter((id) => isCardVisible(layout, id, style, visibleHrefs));
}

/**
 * The cards not drawn that could be turned on here, in order: off by the
 * user or by default. A card whose page is hidden from the menus isn't one;
 * it comes back with its page.
 */
export function cardsOff(layout: NormalizedLayout, style: DashboardStyle, visibleHrefs: readonly string[]): CardId[] {
  return layout.order.filter((id) => navAllows(id, visibleHrefs) && !isCardVisible(layout, id, style, visibleHrefs));
}

/** An explicit choice, so it holds in every style whatever the card's defaults. */
export function setCardVisible(layout: NormalizedLayout, id: CardId, on: boolean): NormalizedLayout {
  const hidden = layout.hidden.filter((x) => x !== id);
  const shown = layout.shown.filter((x) => x !== id);
  return on ? { ...layout, hidden, shown: [...shown, id] } : { ...layout, hidden: [...hidden, id], shown };
}

/**
 * Moves `id` among the cards in `among` (those on screen, for the
 * dashboard's arrows and drag; every card, for a list of them all): one
 * place with −1 or +1, or onto another card's place, as a drop does. Cards
 * outside `among` keep their places in the order, so one turned off comes
 * back where it was. Past either end, or for a card not in `among`, the
 * layout comes back unchanged.
 */
export function moveCard(
  layout: NormalizedLayout,
  among: readonly CardId[],
  id: CardId,
  to: -1 | 1 | CardId
): NormalizedLayout {
  const list = layout.order.filter((x) => among.includes(x));
  const from = list.indexOf(id);
  const target = typeof to === "number" ? from + to : list.indexOf(to);
  if (from < 0 || target < 0 || target >= list.length || target === from) return layout;
  const moved = [...list];
  moved.splice(target, 0, ...moved.splice(from, 1));
  // the same slots in the order, filled in the new sequence
  let next = 0;
  const order = layout.order.map((x) => (among.includes(x) ? moved[next++] : x));
  return { ...layout, order };
}

/** Every card back to its default place and state; accounts and Upcoming's range stay. */
export function resetCards(layout: NormalizedLayout): NormalizedLayout {
  return { ...layout, order: [...CARD_IDS], hidden: [], shown: [] };
}

/* ------------------------------------------------------------- accounts */

/** One account on or off the dashboards' lists. */
export function setAccountHidden(layout: NormalizedLayout, accountId: string, hidden: boolean): NormalizedLayout {
  const rest = layout.accounts.hidden.filter((id) => id !== accountId);
  return { ...layout, accounts: { ...layout.accounts, hidden: hidden ? [...rest, accountId] : rest } };
}

export function setHideEmpty(layout: NormalizedLayout, hideEmpty: boolean): NormalizedLayout {
  return { ...layout, accounts: { ...layout.accounts, hideEmpty } };
}

/** Rows on Classic's Accounts card before "+N more"; null for all of them. */
export function setAccountLimit(layout: NormalizedLayout, limit: number | null): NormalizedLayout {
  return { ...layout, accounts: { ...layout.accounts, limit } };
}

/** Every account listed again, at the default limit; the cards stay as they are. */
export function resetAccounts(layout: NormalizedLayout): NormalizedLayout {
  return { ...layout, accounts: { ...layout.accounts, ...DEFAULT_ACCOUNTS, hidden: [] } };
}

export function setUpcomingDays(layout: NormalizedLayout, upcomingDays: UpcomingDays): NormalizedLayout {
  return { ...layout, upcomingDays };
}

/** Month in & out with or without the VICTVS forecast's payouts as income. */
export function setMonthVictvs(layout: NormalizedLayout, monthVictvs: boolean): NormalizedLayout {
  return { ...layout, monthVictvs };
}

/**
 * Month in & out with or without money borrowed that month as income.
 *
 * Off by default, and deliberately: borrowing isn't earning, so counting it
 * inflates the month's income and its savings rate, and the repayment shows
 * as an expense later — the same money twice. It's on offer because a month
 * paid for out of a loan reads as a hole in the month's cash otherwise.
 */
export function setMonthBorrowed(layout: NormalizedLayout, monthBorrowed: boolean): NormalizedLayout {
  return { ...layout, monthBorrowed };
}
