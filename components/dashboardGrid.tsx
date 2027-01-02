"use client";

import Link from "next/link";
import { ReactNode, useCallback, useLayoutEffect, useRef, useState } from "react";
import {
  CollisionDetection,
  DndContext,
  DragEndEvent,
  DragOverlay,
  DragStartEvent,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  closestCenter,
  pointerWithin,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { SortableContext, SortingStrategy, sortableKeyboardCoordinates, useSortable } from "@dnd-kit/sortable";
import { CardOptions, hasCardOptions } from "@/components/dashboardCardOptions";
import { Modal } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import {
  cardHeightPx,
  cardsOffIn,
  changeProfile,
  columnsFor,
  gridCards,
  GridBox,
  moveIn,
  packGrid,
  profileLayout,
  ROW_PX,
  rowsFor,
  setOnIn,
  setSizeIn,
  sizeOf,
} from "@/lib/ui/dashboardGrid";
import {
  CardId,
  CardSize,
  cardSpec,
  COLUMNS,
  GridProfile,
  Height,
  HEIGHT_PX,
  HEIGHTS,
  isCardId,
  NormalizedLayout,
  ProfileLayout,
  Width,
  widthsFor,
} from "@/lib/ui/dashboardLayout";
import { LayoutChange } from "@/lib/ui/useDashboardLayout";

/**
 * The version-2 dashboard's cards on the grid (lib/ui/dashboardGrid.ts): each
 * at its width and height, packed so a short card slides up into the gap a
 * tall one left. Cards as tall as their content are measured on screen
 * (before the first paint, and again whenever what they show changes), so
 * the packing follows them rather than a guess.
 *
 * Edit layout puts a bar on every card: drag it by the bar (a mouse after a
 * few pixels, a finger after a short hold, the keyboard from the grip) onto
 * another card's place, step it earlier or later, pick its width and height,
 * open its options (components/dashboardCardOptions.tsx) or hide it. The
 * cards that are off come back from the chips below. What the cards show
 * can't be clicked meanwhile (inert), so a drag never opens a page.
 *
 * Every change goes to the profile on screen and is saved at once
 * (useDashboardLayout), on every device.
 */

export interface GridCard {
  id: CardId;
  node: ReactNode;
}

// tiles stay where they are while one is dragged and the drop target lights
// up, as on Classic: cards sliding round each other read as a jumble
export const stayPut: SortingStrategy = () => null;

/** The card under the pointer, else the nearest to it: what a drop lands on. */
export const underPointer: CollisionDetection = (args) => {
  const within = pointerWithin(args);
  if (within.length > 0) return within;
  const p = args.pointerCoordinates;
  if (!p) return closestCenter(args);
  return closestCenter({ ...args, collisionRect: { top: p.y, left: p.x, bottom: p.y, right: p.x, width: 0, height: 0 } });
};

export function DashboardGrid({
  cards,
  layout,
  profile,
  navHrefs,
  update,
  editing,
}: {
  cards: GridCard[];
  layout: NormalizedLayout;
  profile: GridProfile;
  navHrefs: readonly string[];
  update: (change: LayoutChange) => void;
  editing: boolean;
}) {
  const { t } = useI18n();
  const p = profileLayout(layout, profile);
  const [dragging, setDragging] = useState<CardId | null>(null);
  const [optionsFor, setOptionsFor] = useState<CardId | null>(null);
  const { gridRef, measureRef, width, gap, heights } = useMeasuredGrid();

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  // a change to the profile on screen, worked out again on the layout as saved
  const change = (f: (q: ProfileLayout) => ProfileLayout) => update((l) => changeProfile(l, profile, f));

  // a phone-width grid is one column, whatever the widths say
  const columns = columnsFor(width);
  const sizes = new Map(cards.map(({ id }) => [id, sizeOf(p, id, profile)] as const));
  const boxes = packGrid(
    cards.map(({ id }) => {
      const size = sizes.get(id)!;
      return { id, w: columns === 1 ? COLUMNS : size.w, h: rowsFor(cardHeightPx(id, size, heights[id]), gap) };
    }),
    COLUMNS
  );
  const ids = cards.map((c) => c.id);
  const off = editing ? cardsOffIn(p, navHrefs) : [];

  const onDragStart = (event: DragStartEvent) => {
    const id = String(event.active.id);
    setDragging(isCardId(id) ? id : null);
  };
  const onDragEnd = (event: DragEndEvent) => {
    setDragging(null);
    const id = String(event.active.id);
    const target = event.over ? String(event.over.id) : null;
    if (!target || id === target || !isCardId(id) || !isCardId(target)) return;
    change((q) => moveIn(q, gridCards(q, navHrefs), id, target));
  };

  return (
    <>
      <DndContext
        sensors={sensors}
        collisionDetection={underPointer}
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
        onDragCancel={() => setDragging(null)}
      >
        <SortableContext items={ids} strategy={stayPut}>
          <div
            ref={gridRef}
            data-dashboard-grid={profile}
            data-columns={columns}
            className="grid"
            style={{
              gridTemplateColumns: `repeat(${COLUMNS}, minmax(0, 1fr))`,
              gridAutoRows: `${ROW_PX}px`,
              columnGap: "var(--ui-gap)",
              rowGap: 0,
            }}
          >
            {cards.map(({ id, node }, index) => (
              <GridCell
                key={id}
                id={id}
                box={boxes[id]}
                size={sizes.get(id)!}
                label={t(cardSpec(id).labelKey)}
                widths={widthsFor(id, profile)}
                canHide={cardSpec(id).always !== "v2"}
                editing={editing}
                first={index === 0}
                last={index === cards.length - 1}
                measureRef={measureRef(id)}
                onSize={(size) => change((q) => setSizeIn(q, id, size, profile))}
                onStep={(by) => change((q) => moveIn(q, gridCards(q, navHrefs), id, by))}
                onHide={() => change((q) => setOnIn(q, id, false))}
                onOptions={hasCardOptions(id) ? () => setOptionsFor(id) : undefined}
              >
                {node}
              </GridCell>
            ))}
          </div>
        </SortableContext>
        <DragOverlay>
          {dragging ? (
            <div className="rounded-[var(--ui-card-radius)] border-2 border-teal-500 bg-[var(--surface)] px-3 py-2 text-sm font-semibold shadow-xl ring-2 ring-teal-500/30">
              ⠿ {t(cardSpec(dragging).labelKey)}
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>

      {editing ? (
        <div data-cards-off className="flex flex-wrap items-center gap-2">
          {off.length > 0 ? <span className="text-xs text-zinc-500">{t("grid.addCards")}:</span> : null}
          {off.map((id) => (
            <button
              key={id}
              type="button"
              onClick={() => change((q) => setOnIn(q, id, true))}
              title={t(cardSpec(id).descKey)}
              className="rounded-full border border-dashed border-[var(--edge)] px-3 py-1 text-xs text-zinc-500 hover:border-teal-500 hover:text-teal-600"
            >
              + {t(cardSpec(id).labelKey)}
            </button>
          ))}
          <Link href="/settings?tab=dashboard" className="text-xs text-teal-600 hover:underline dark:text-teal-400">
            {t("grid.moreInSettings")} →
          </Link>
        </div>
      ) : null}

      <Modal
        open={optionsFor != null}
        onClose={() => setOptionsFor(null)}
        title={optionsFor ? t("grid.optionsFor", { card: t(cardSpec(optionsFor).labelKey) }) : ""}
      >
        {optionsFor ? <CardOptions id={optionsFor} layout={layout} profile={profile} navHrefs={navHrefs} update={update} /> : null}
      </Modal>
    </>
  );
}

/**
 * The grid's width and column gap, and every card's height, read off the
 * page: once before the first paint (so nothing jumps into place), then
 * whenever one of them resizes — a chart loading, a list growing, the
 * window or the density changing.
 */
export function useMeasuredGrid() {
  const gridRef = useRef<HTMLDivElement | null>(null);
  const nodes = useRef(new Map<string, HTMLElement>());
  const observer = useRef<ResizeObserver | null>(null);
  const [metrics, setMetrics] = useState<{ width: number; gap: number; heights: Record<string, number> }>({
    width: 0,
    gap: 16,
    heights: {},
  });

  const read = useCallback(() => {
    const grid = gridRef.current;
    if (!grid) return;
    const width = grid.clientWidth;
    const gap = Number.parseFloat(getComputedStyle(grid).columnGap) || 0;
    setMetrics((prev) => {
      let changed = prev.width !== width || prev.gap !== gap;
      const heights: Record<string, number> = {};
      for (const [id, el] of nodes.current) {
        heights[id] = Math.ceil(el.getBoundingClientRect().height);
        if (prev.heights[id] !== heights[id]) changed = true;
      }
      if (Object.keys(prev.heights).length !== Object.keys(heights).length) changed = true;
      return changed ? { width, gap, heights } : prev;
    });
  }, []);

  const watcher = useCallback(() => {
    observer.current ??= new ResizeObserver(() => read());
    return observer.current;
  }, [read]);

  // before every paint: a card that has just mounted, or changed what it
  // shows, is measured before it's seen at a guessed height. Only a change
  // sets state, so this settles after one more render.
  useLayoutEffect(() => {
    read();
  });

  useLayoutEffect(() => {
    const grid = gridRef.current;
    if (grid) watcher().observe(grid);
    return () => observer.current?.disconnect();
  }, [watcher]);

  // one ref callback per card, kept, so React doesn't detach and reattach it on every render
  const refs = useRef(new Map<string, (el: HTMLDivElement | null) => void>());
  const measureRef = useCallback(
    (id: string) => {
      let ref = refs.current.get(id);
      if (!ref) {
        ref = (el: HTMLDivElement | null) => {
          const previous = nodes.current.get(id);
          if (previous && previous !== el) {
            watcher().unobserve(previous);
            nodes.current.delete(id);
          }
          if (el) {
            nodes.current.set(id, el);
            watcher().observe(el);
          }
        };
        refs.current.set(id, ref);
      }
      return ref;
    },
    [watcher]
  );

  return { gridRef, measureRef, ...metrics };
}

/** One card on the grid, and the bar it's arranged by; the other pages' sections use it too (components/pageCanvas.tsx). */
export function GridCell({
  id,
  box,
  size,
  label,
  widths,
  canHide,
  editing,
  first,
  last,
  measureRef,
  onSize,
  onStep,
  onHide,
  onOptions,
  children,
}: {
  id: string;
  box: GridBox;
  size: CardSize;
  label: string;
  widths: readonly Width[];
  canHide: boolean;
  editing: boolean;
  first: boolean;
  last: boolean;
  measureRef: (el: HTMLDivElement | null) => void;
  onSize: (size: Partial<CardSize>) => void;
  onStep: (by: -1 | 1) => void;
  onHide: () => void;
  onOptions?: () => void;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const { attributes, listeners, setNodeRef, isDragging, isOver } = useSortable({ id, disabled: !editing });
  const fixed = size.h !== "fit";
  const target = editing && isOver && !isDragging;

  const iconBtn =
    "flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-zinc-500 hover:bg-[var(--surface)] hover:text-zinc-800 disabled:pointer-events-none disabled:opacity-30 dark:text-zinc-400 dark:hover:text-zinc-100";

  return (
    <div
      ref={setNodeRef}
      data-card={id}
      data-size={`${size.w}:${size.h}`}
      data-box={`${box.x},${box.y},${box.w},${box.h}`}
      data-drop-target={target ? "" : undefined}
      className={`min-w-0 ${isDragging ? "opacity-40" : ""}`}
      style={{ gridColumn: `${box.x + 1} / span ${box.w}`, gridRow: `${box.y + 1} / span ${box.h}` }}
    >
      <div
        ref={measureRef}
        className={
          editing
            ? `rounded-[var(--ui-card-radius)] p-1 outline-2 ${
                target ? "bg-teal-50 outline-solid outline-teal-500 dark:bg-teal-950/40" : "outline-dashed outline-[var(--edge)] hover:outline-teal-500"
              }`
            : undefined
        }
      >
        {editing ? (
          <div data-card-bar className="mb-1 flex flex-wrap items-center gap-1 rounded-md bg-[var(--edge-soft)] p-1">
            {/* the name keeps room to be read; on a narrow card the controls wrap below it */}
            <button
              type="button"
              {...attributes}
              {...listeners}
              aria-label={t("grid.dragCard", { card: label })}
              className="flex min-w-[7rem] flex-1 cursor-grab touch-none items-center gap-1.5 rounded px-1 py-0.5 text-left active:cursor-grabbing"
            >
              <span aria-hidden className="text-zinc-400">
                ⠿
              </span>
              <span className="min-w-0 truncate text-xs font-semibold">{label}</span>
            </button>
            <div className="ml-auto flex flex-wrap items-center justify-end gap-1">
              <div role="group" aria-label={t("grid.widthOf", { card: label })} className="flex rounded-md bg-[var(--surface)] p-0.5">
                {widths.map((w) => (
                  <button
                    key={w}
                    type="button"
                    aria-pressed={size.w === w}
                    aria-label={t(`grid.widthName_${w}`)}
                    title={t(`grid.widthName_${w}`)}
                    onClick={() => onSize({ w })}
                    className={`min-w-6 rounded px-1 py-0.5 text-[11px] tnum ${
                      size.w === w ? "bg-teal-600 text-white dark:bg-teal-500 dark:text-zinc-950" : "text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-100"
                    }`}
                  >
                    {t(`grid.width_${w}`)}
                  </button>
                ))}
              </div>
              <select
                aria-label={t("grid.heightOf", { card: label })}
                title={t("grid.heightHint")}
                value={size.h}
                onChange={(e) => onSize({ h: e.target.value as Height })}
                className="rounded-md border border-[var(--edge)] bg-[var(--surface)] px-1 py-0.5 text-[11px] text-zinc-600 dark:text-zinc-300"
              >
                {HEIGHTS.map((h) => (
                  <option key={h} value={h}>
                    {t(`grid.height_${h}`)}
                  </option>
                ))}
              </select>
              {onOptions ? (
                <button type="button" onClick={onOptions} className={iconBtn} aria-label={t("grid.optionsFor", { card: label })} title={t("grid.options")}>
                  ⚙
                </button>
              ) : null}
              <button type="button" onClick={() => onStep(-1)} disabled={first} className={iconBtn} aria-label={t("grid.moveEarlier", { card: label })}>
                ↑
              </button>
              <button type="button" onClick={() => onStep(1)} disabled={last} className={iconBtn} aria-label={t("grid.moveLater", { card: label })}>
                ↓
              </button>
              {canHide ? (
                <button type="button" onClick={onHide} className={`${iconBtn} hover:text-red-600`} aria-label={t("grid.hideCard", { card: label })}>
                  ✕
                </button>
              ) : null}
            </div>
          </div>
        ) : null}
        {/* a fixed height scrolls inside; while editing, the card can't be clicked into */}
        <div
          inert={editing}
          className={fixed ? "overflow-y-auto overscroll-contain" : undefined}
          style={fixed ? { height: HEIGHT_PX[size.h as Exclude<Height, "fit">] } : undefined}
        >
          {children}
        </div>
      </div>
    </div>
  );
}
