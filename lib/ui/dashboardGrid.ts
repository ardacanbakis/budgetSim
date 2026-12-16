import {
  CardId,
  CardSize,
  COLUMNS,
  defaultSize,
  GridProfile,
  HEIGHT_PX,
  isCardVisible,
  moveCard,
  navAllows,
  NormalizedLayout,
  ProfileLayout,
  setCardVisible,
  snapWidth,
  cardSpec,
  widthsFor,
} from "./dashboardLayout";

/**
 * The version-2 dashboard as a grid: which cards it shows, how big each is,
 * and where that puts them. Pure, so it can be checked without a screen;
 * components/dashboardGrid.tsx draws it and the Settings editor previews it.
 *
 * Two arrangements, one per kind of screen (GRID_PROFILES): "desktop" for a
 * wide screen, "tablet" for a tablet or a phone. Each keeps its own order,
 * its own cards on and off, and its own sizes, in
 * user_settings.dashboard_layout.profiles. A profile nobody has changed
 * follows the layout's order, hidden and shown (what Settings and Classic
 * have always kept) with every card at its default size, so the first
 * change copies that and changes the copy (changeProfile).
 *
 * - profileLayout / changeProfile, and the changes to one profile:
 *   setOnIn, moveIn, setSizeIn, resetProfile, copyProfile.
 * - isOnIn / gridCards / headlineStats / cardsOffIn: what a profile shows. A
 *   stat (safe to spend, owed on cards, unpaid VICTVS) is a figure in the
 *   headline's strip rather than a card of its own, so the grid leaves it out
 *   and the headline's options turn it on and off.
 * - sizeOf: a card's size in a profile, saved or default.
 * - packGrid: the auto-packing. Cards go in order, each at the highest
 *   place it fits and then the leftmost, so a short card slides up into a
 *   gap a tall neighbour left. Heights are in ROW_PX rows, fine enough that
 *   a card as tall as its content wastes almost nothing.
 * - rowsFor: the rows a height takes, gap below included.
 * - profileFor / columnsFor: which arrangement a screen uses, and whether
 *   it has the room for more than one column.
 */

/** One row of the grid, in px: a card's height is a number of these. */
export const ROW_PX = 4;

/** At this viewport width and up, a screen uses the wide arrangement unless told otherwise. */
export const DESKTOP_MIN_PX = 1280;

/**
 * Below this width of the grid itself, every card takes the whole row: a
 * phone. An iPad upright, beside the sidebar, still has the room for two
 * half-width cards side by side.
 */
export const ONE_COLUMN_BELOW_PX = 520;

/** Which arrangement this device uses: picked by its width, or always one of the two. Kept on the device. */
export const PROFILE_CHOICES = ["auto", "desktop", "tablet"] as const;
export type ProfileChoice = (typeof PROFILE_CHOICES)[number];
export const PROFILE_CHOICE_KEY = "renovator-dashboard-profile";

export function profileFor(viewportPx: number, choice: ProfileChoice): GridProfile {
  if (choice !== "auto") return choice;
  return viewportPx >= DESKTOP_MIN_PX ? "desktop" : "tablet";
}

/** One column on a phone-width grid; the grid's columns otherwise. */
export function columnsFor(gridPx: number): number {
  return gridPx > 0 && gridPx < ONE_COLUMN_BELOW_PX ? 1 : COLUMNS;
}

/* ------------------------------------------------------------ profiles */

/** A profile as it stands: saved, or the layout's order and choices at default sizes. */
export function profileLayout(layout: NormalizedLayout, profile: GridProfile): ProfileLayout {
  return layout.profiles[profile] ?? { order: layout.order, hidden: layout.hidden, shown: layout.shown, sizes: {} };
}

/** One profile changed, the other left exactly as it was. */
export function changeProfile(
  layout: NormalizedLayout,
  profile: GridProfile,
  change: (p: ProfileLayout) => ProfileLayout
): NormalizedLayout {
  return { ...layout, profiles: { ...layout.profiles, [profile]: change(profileLayout(layout, profile)) } };
}

// the visibility rules are the layout's own (isCardVisible, version 2's
// defaults), read against the profile's lists
const asLayout = (p: ProfileLayout) => p as unknown as NormalizedLayout;

export function isOnIn(p: ProfileLayout, id: CardId, navHrefs: readonly string[]): boolean {
  return isCardVisible(asLayout(p), id, "v2", navHrefs);
}

/** The cards the grid draws, in order: on, and cards of their own (not a headline stat). */
export function gridCards(p: ProfileLayout, navHrefs: readonly string[]): CardId[] {
  return p.order.filter((id) => !cardSpec(id).grid.stat && isOnIn(p, id, navHrefs));
}

/** The figures the headline's strip shows, in order. */
export function headlineStats(p: ProfileLayout, navHrefs: readonly string[]): CardId[] {
  return p.order.filter((id) => cardSpec(id).grid.stat === true && isOnIn(p, id, navHrefs));
}

/**
 * The cards that could be added to the grid, in order: off, with their page
 * in the menus, and not a headline stat (the headline's options have those).
 */
export function cardsOffIn(p: ProfileLayout, navHrefs: readonly string[]): CardId[] {
  return p.order.filter((id) => !cardSpec(id).grid.stat && navAllows(id, navHrefs) && !isOnIn(p, id, navHrefs));
}

export function setOnIn(p: ProfileLayout, id: CardId, on: boolean): ProfileLayout {
  const next = setCardVisible(asLayout(p), id, on);
  return { ...p, hidden: next.hidden, shown: next.shown };
}

/** moveCard's rules among `among` (the cards on the grid): a step, or onto another card's place. */
export function moveIn(p: ProfileLayout, among: readonly CardId[], id: CardId, to: -1 | 1 | CardId): ProfileLayout {
  return { ...p, order: moveCard(asLayout(p), among, id, to).order };
}

/** A card's size in a profile: the one saved, on the widths it takes there, or its default. */
export function sizeOf(p: ProfileLayout, id: CardId, profile: GridProfile): CardSize {
  const saved = p.sizes[id];
  if (!saved) return defaultSize(id, profile);
  return { w: snapWidth(saved.w, widthsFor(id, profile)), h: saved.h };
}

export function setSizeIn(p: ProfileLayout, id: CardId, size: Partial<CardSize>, profile: GridProfile): ProfileLayout {
  const current = sizeOf(p, id, profile);
  const w = size.w == null ? current.w : snapWidth(size.w, widthsFor(id, profile));
  return { ...p, sizes: { ...p.sizes, [id]: { w, h: size.h ?? current.h } } };
}

/** Back to following the layout's order and choices, every card at its default size. */
export function resetProfile(layout: NormalizedLayout, profile: GridProfile): NormalizedLayout {
  const profiles = { ...layout.profiles };
  delete profiles[profile];
  return { ...layout, profiles };
}

/**
 * One profile's order, cards and sizes given to the other, each width moved
 * to the nearest the card takes there (a third on a wide screen is half on
 * a tablet).
 */
export function copyProfile(layout: NormalizedLayout, from: GridProfile, to: GridProfile): NormalizedLayout {
  const source = profileLayout(layout, from);
  const sizes: Record<string, CardSize> = {};
  for (const id of source.order) {
    if (!source.sizes[id]) continue;
    const size = sizeOf(source, id, from);
    sizes[id] = { w: snapWidth(size.w, widthsFor(id, to)), h: size.h };
  }
  return {
    ...layout,
    profiles: { ...layout.profiles, [to]: { order: [...source.order], hidden: [...source.hidden], shown: [...source.shown], sizes } },
  };
}

/* ------------------------------------------------------------- packing */

export interface GridItem {
  id: string;
  /** columns */
  w: number;
  /** rows */
  h: number;
}

export interface GridBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

const overlaps = (a: GridBox, b: GridBox) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/**
 * Places the items in order, each at the highest row it fits in and then
 * the leftmost column. A free place's top is the grid's top or the bottom of
 * a card already placed, so those are the only rows worth trying.
 */
export function packGrid(items: readonly GridItem[], columns: number = COLUMNS): Record<string, GridBox> {
  const boxes: Record<string, GridBox> = {};
  const placed: GridBox[] = [];
  for (const item of items) {
    const w = Math.max(1, Math.min(columns, Math.round(item.w)));
    const h = Math.max(1, Math.round(item.h));
    const tops = [...new Set([0, ...placed.map((b) => b.y + b.h)])].sort((a, b) => a - b);
    let box: GridBox | null = null;
    for (const y of tops) {
      for (let x = 0; x + w <= columns; x++) {
        const candidate = { x, y, w, h };
        if (!placed.some((b) => overlaps(b, candidate))) {
          box = candidate;
          break;
        }
      }
      if (box) break;
    }
    // a place below everything always fits; the loop above always finds it
    box ??= { x: 0, y: tops[tops.length - 1], w, h };
    boxes[item.id] = box;
    placed.push(box);
  }
  return boxes;
}

/** The rows a card `px` tall takes, with the gap below it. */
export function rowsFor(px: number, gapPx: number): number {
  return Math.max(1, Math.ceil((Math.max(0, px) + Math.max(0, gapPx)) / ROW_PX));
}

/**
 * The height a card takes: what it measures on screen (a fixed height's
 * box, plus Edit layout's bar while that's open), else its fixed preset or,
 * for one as tall as its content, the catalogue's estimate.
 */
export function cardHeightPx(id: CardId, size: CardSize, measured: number | undefined): number {
  return measured ?? (size.h === "fit" ? cardSpec(id).grid.estimate : HEIGHT_PX[size.h]);
}
