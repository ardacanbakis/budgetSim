"use client";

import Link from "next/link";
import { PointerEvent as ReactPointerEvent, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  DndContext,
  DragEndEvent,
  DragOverlay,
  DragStartEvent,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { SortableContext, sortableKeyboardCoordinates, useSortable } from "@dnd-kit/sortable";
import { CardOptions, hasCardOptions } from "@/components/dashboardCardOptions";
import { stayPut, underPointer } from "@/components/dashboardGrid";
import { useI18n } from "@/lib/i18n";
import {
  cardHeightPx,
  cardsOffIn,
  changeProfile,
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
  CARD_GROUPS,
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
  snapWidth,
  widthsFor,
} from "@/lib/ui/dashboardLayout";
import { LayoutChange } from "@/lib/ui/useDashboardLayout";

/**
 * Settings → Dashboard's editor for the version-2 grid: the layout drawn
 * small, and worked on where it's drawn.
 *
 * - Drag a card (a mouse after a few pixels, a finger after a short hold, or
 *   the keyboard from its ⠿) onto another card's place to move it there.
 * - Drag its right edge for another width (snapping to a quarter, a third,
 *   half, two thirds, three quarters or the whole row, as the card and the
 *   layout allow) or its bottom edge for a fixed height (short, medium,
 *   tall); the card shows where it would land as you drag.
 * - Click it to pick it: the panel beside the drawing then has its width,
 *   height, place, what it shows (its options) and Remove.
 * - × takes it off; the tray under the drawing puts cards back.
 *
 * The drawing packs the cards the way the dashboard does (lib/ui/dashboardGrid.ts
 * packGrid), at each card's fixed height or, for one as tall as its content,
 * the catalogue's estimate. Every change is saved at once (useDashboardLayout).
 */

/** The width each layout is drawn as, px: a wide screen's grid and an iPad's. */
const DRAWN_WIDTH: Record<GridProfile, number> = { desktop: 1400, tablet: 720 };
/** The gap between cards the drawing assumes, px (Calm's). */
const DRAWN_GAP = 24;
/** The most each drawing is scaled to: big enough to drag, small enough to see whole. */
const MAX_SCALE: Record<GridProfile, number> = { desktop: 0.6, tablet: 0.6 };
/**
 * Heights are drawn shorter than widths, by this much, so more of a layout
 * is on screen at once (a drag needs its card and where it's going in view);
 * the shapes still read as wide or tall.
 */
const SQUASH = 0.75;
/** A drag on an edge shorter than this, px, is a click, not a resize. */
const RESIZE_SLOP_PX = 4;
/** The fixed heights a bottom-edge drag snaps to. "Fit" is picked in the panel. */
const DRAG_HEIGHTS = ["s", "m", "l"] as const;

interface Resize {
  id: CardId;
  edge: "right" | "bottom";
  startX: number;
  startY: number;
  start: CardSize;
  startPx: number;
  /** what the card would become, once the pointer has moved past the slop */
  next: CardSize | null;
}

export function LayoutEditor({
  layout,
  profile,
  navHrefs,
  update,
  selected,
  onSelect,
}: {
  layout: NormalizedLayout;
  profile: GridProfile;
  navHrefs: readonly string[];
  update: (change: LayoutChange) => void;
  selected: CardId | null;
  onSelect: (id: CardId | null) => void;
}) {
  const { t } = useI18n();
  const p = profileLayout(layout, profile);
  const cards = gridCards(p, navHrefs);
  const off = cardsOffIn(p, navHrefs);
  const change = (f: (q: ProfileLayout) => ProfileLayout) => update((l) => changeProfile(l, profile, f));
  // a card that left the layout (removed here, or on another device) isn't picked any more
  const picked = selected && cards.includes(selected) ? selected : null;
  const panel = useRef<HTMLElement | null>(null);

  // stacked (a narrow screen), the panel is under the drawing: bring it into view when a card is
  // picked. Beside the drawing it follows the page already, so nothing moves.
  useEffect(() => {
    const el = panel.current;
    if (picked && el && el.getBoundingClientRect().top > window.innerHeight - 80) el.scrollIntoView({ block: "start", behavior: "smooth" });
  }, [picked]);

  return (
    // side by side when there's the room (the panel follows as the page scrolls), else the panel under the drawing
    <div className="@container">
      <div className="grid gap-4 @xl:grid-cols-[minmax(0,1fr)_16rem] @xl:items-start">
        <div className="min-w-0 space-y-3">
          <Canvas
            p={p}
            profile={profile}
            cards={cards}
            selected={picked}
            onSelect={onSelect}
            onMove={(id, to) => change((q) => moveIn(q, gridCards(q, navHrefs), id, to))}
            onSize={(id, size) => change((q) => setSizeIn(q, id, size, profile))}
            onRemove={(id) => {
              if (picked === id) onSelect(null);
              change((q) => setOnIn(q, id, false));
            }}
          />
          {profile === "tablet" ? <p className="text-xs text-zinc-500">{t("grid.phoneNote")}</p> : null}
          <AddTray
            off={off}
            onAdd={(id) => {
              change((q) => setOnIn(q, id, true));
              onSelect(id);
            }}
          />
        </div>
        {/* clear of the app's sticky header and rates strip */}
        <aside ref={panel} className="scroll-mt-28 @xl:sticky @xl:top-28">
          {picked ? (
            <Inspector
              key={picked}
              id={picked}
              p={p}
              layout={layout}
              profile={profile}
              navHrefs={navHrefs}
              update={update}
              first={cards[0] === picked}
              last={cards[cards.length - 1] === picked}
              onSize={(size) => change((q) => setSizeIn(q, picked, size, profile))}
              onStep={(by) => change((q) => moveIn(q, gridCards(q, navHrefs), picked, by))}
              onRemove={() => {
                onSelect(null);
                change((q) => setOnIn(q, picked, false));
              }}
              onClose={() => onSelect(null)}
            />
          ) : (
            <Tips />
          )}
        </aside>
      </div>
    </div>
  );
}

/* --------------------------------------------------------------- drawing */

function Canvas({
  p,
  profile,
  cards,
  selected,
  onSelect,
  onMove,
  onSize,
  onRemove,
}: {
  p: ProfileLayout;
  profile: GridProfile;
  cards: CardId[];
  selected: CardId | null;
  onSelect: (id: CardId) => void;
  onMove: (id: CardId, to: CardId) => void;
  onSize: (id: CardId, size: Partial<CardSize>) => void;
  onRemove: (id: CardId) => void;
}) {
  const { t } = useI18n();
  const frame = useRef<HTMLDivElement | null>(null);
  const [frameWidth, setFrameWidth] = useState(0);
  const [dragging, setDragging] = useState<CardId | null>(null);
  const [resize, setResize] = useState<Resize | null>(null);

  // the drawing fits the width it's given, up to its largest scale
  useLayoutEffect(() => {
    const el = frame.current;
    if (!el) return;
    const read = () => setFrameWidth(el.clientWidth);
    read();
    const observer = new ResizeObserver(read);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 8 } }),
    // Space picks a card up and puts it down; Enter stays a click, which picks it for the panel
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
      keyboardCodes: { start: ["Space"], cancel: ["Escape"], end: ["Space"] },
    })
  );

  const scale = frameWidth > 0 ? Math.min(MAX_SCALE[profile], frameWidth / DRAWN_WIDTH[profile]) : MAX_SCALE[profile];
  const width = DRAWN_WIDTH[profile] * scale;
  const gap = DRAWN_GAP * scale;
  // one column's width, its share of the gaps included: what a pointer moves to cross one
  const columnPx = (width + gap) / COLUMNS;

  const sizes = new Map(
    cards.map((id) => {
      const size = resize?.id === id && resize.next ? resize.next : sizeOf(p, id, profile);
      return [id, size] as const;
    })
  );
  const boxes = packGrid(
    cards.map((id) => ({ id, w: sizes.get(id)!.w, h: rowsFor(cardHeightPx(id, sizes.get(id)!, undefined), DRAWN_GAP) })),
    COLUMNS
  );
  const rows = Math.max(1, ...cards.map((id) => boxes[id].y + boxes[id].h));
  const yScale = scale * SQUASH;
  const px = (n: number) => n * ROW_PX * yScale;

  const onDragStart = (event: DragStartEvent) => {
    const id = String(event.active.id);
    setDragging(isCardId(id) ? id : null);
  };
  const onDragEnd = (event: DragEndEvent) => {
    setDragging(null);
    const id = String(event.active.id);
    const target = event.over ? String(event.over.id) : null;
    if (!target || id === target || !isCardId(id) || !isCardId(target)) return;
    onMove(id, target);
  };

  /* an edge dragged: the width snaps to one the card takes here, the height to a fixed one */
  const startResize = (id: CardId, edge: Resize["edge"], e: ReactPointerEvent<HTMLElement>) => {
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    const start = sizeOf(p, id, profile);
    setResize({ id, edge, startX: e.clientX, startY: e.clientY, start, startPx: cardHeightPx(id, start, undefined), next: null });
  };
  const moveResize = (e: ReactPointerEvent<HTMLElement>) => {
    if (!resize) return;
    const dx = e.clientX - resize.startX;
    const dy = e.clientY - resize.startY;
    if (!resize.next && Math.max(Math.abs(dx), Math.abs(dy)) < RESIZE_SLOP_PX) return;
    let next: CardSize;
    if (resize.edge === "right") {
      next = { ...resize.start, w: snapWidth(resize.start.w + dx / columnPx, widthsFor(resize.id, profile)) };
    } else {
      const wanted = resize.startPx + dy / yScale;
      const h = DRAG_HEIGHTS.reduce((best, c) => (Math.abs(HEIGHT_PX[c] - wanted) < Math.abs(HEIGHT_PX[best] - wanted) ? c : best), DRAG_HEIGHTS[0]);
      next = { ...resize.start, h };
    }
    setResize({ ...resize, next });
  };
  const endResize = () => {
    if (!resize) return;
    const { id, start, next } = resize;
    setResize(null);
    if (next && (next.w !== start.w || next.h !== start.h)) onSize(id, next);
    onSelect(id);
  };

  return (
    <figure className="space-y-1">
      <figcaption className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-xs text-zinc-500">
        <span className="font-medium uppercase tracking-wide text-zinc-400">{t(`grid.canvas_${profile}`)}</span>
        <span>{t("grid.previewHint")}</span>
      </figcaption>
      <div ref={frame} className="rounded-xl bg-[var(--edge-soft)] p-2">
        <DndContext
          sensors={sensors}
          collisionDetection={underPointer}
          onDragStart={onDragStart}
          onDragEnd={onDragEnd}
          onDragCancel={() => setDragging(null)}
        >
          <SortableContext items={cards} strategy={stayPut}>
            <div
              role="group"
              aria-label={t("grid.canvasLabel", { profile: t(`grid.profile_${profile}`) })}
              data-grid-preview={profile}
              className="relative mx-auto"
              style={{ width, height: px(rows) }}
            >
              {cards.map((id) => (
                <CanvasCard
                  key={id}
                  id={id}
                  box={boxes[id]}
                  size={sizes.get(id)!}
                  gap={gap}
                  top={px(boxes[id].y)}
                  height={Math.max(12, px(boxes[id].h) - DRAWN_GAP * yScale)}
                  selected={selected === id}
                  resizing={resize?.id === id ? resize.edge : null}
                  onSelect={() => onSelect(id)}
                  onRemove={() => onRemove(id)}
                  onResizeStart={(edge, e) => startResize(id, edge, e)}
                  onResizeMove={moveResize}
                  onResizeEnd={endResize}
                  onResizeCancel={() => setResize(null)}
                />
              ))}
            </div>
          </SortableContext>
          <DragOverlay>
            {dragging ? (
              <div className="rounded-lg border-2 border-teal-500 bg-[var(--surface)] px-2 py-1 text-xs font-semibold shadow-xl ring-2 ring-teal-500/30">
                ⠿ {t(cardSpec(dragging).labelKey)}
              </div>
            ) : null}
          </DragOverlay>
        </DndContext>
      </div>
    </figure>
  );
}

function CanvasCard({
  id,
  box,
  size,
  gap,
  top,
  height,
  selected,
  resizing,
  onSelect,
  onRemove,
  onResizeStart,
  onResizeMove,
  onResizeEnd,
  onResizeCancel,
}: {
  id: CardId;
  box: GridBox;
  size: CardSize;
  gap: number;
  top: number;
  height: number;
  selected: boolean;
  resizing: Resize["edge"] | null;
  onSelect: () => void;
  onRemove: () => void;
  onResizeStart: (edge: Resize["edge"], e: ReactPointerEvent<HTMLElement>) => void;
  onResizeMove: (e: ReactPointerEvent<HTMLElement>) => void;
  onResizeEnd: () => void;
  onResizeCancel: () => void;
}) {
  const { t } = useI18n();
  const label = t(cardSpec(id).labelKey);
  const always = cardSpec(id).always === "v2";
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, isDragging, isOver } = useSortable({ id });
  // a mouse or finger drags the whole card; the keyboard drags from the ⠿, so Enter on the name still picks it
  const { onKeyDown, ...pointer } = (listeners ?? {}) as Record<string, (e: unknown) => void>;
  const target = isOver && !isDragging;
  const sizeText = `${t(`grid.width_${size.w}`)} · ${t(`grid.height_${size.h}`)}`;
  // the edges and × aren't the start of a drag
  const notADrag = { onMouseDown: (e: { stopPropagation: () => void }) => e.stopPropagation(), onTouchStart: (e: { stopPropagation: () => void }) => e.stopPropagation() };
  const edge = (which: Resize["edge"]) => ({
    ...notADrag,
    onPointerDown: (e: ReactPointerEvent<HTMLElement>) => onResizeStart(which, e),
    onPointerMove: onResizeMove,
    onPointerUp: onResizeEnd,
    onPointerCancel: onResizeCancel,
  });
  const leftGap = box.x === 0 ? 0 : gap / 2;
  const rightGap = box.x + box.w === COLUMNS ? 0 : gap / 2;

  return (
    <div
      ref={setNodeRef}
      {...pointer}
      data-preview-card={id}
      data-size={`${size.w}:${size.h}`}
      data-box={`${box.x},${box.y},${box.w},${box.h}`}
      data-selected={selected ? "" : undefined}
      data-drop-target={target ? "" : undefined}
      className={`group absolute flex touch-none flex-col overflow-hidden rounded-md border text-left transition-[border-color,background-color] ${
        isDragging ? "opacity-40" : ""
      } ${
        target
          ? "border-2 border-teal-500 bg-teal-50 dark:bg-teal-950/50"
          : selected
            ? "border-teal-500 bg-teal-50 ring-2 ring-teal-500/40 dark:bg-teal-950/40"
            : "border-[var(--edge)] bg-[var(--surface)] hover:border-teal-500"
      } ${resizing ? "ring-2 ring-teal-500" : ""} cursor-grab active:cursor-grabbing`}
      style={{
        left: `calc(${(box.x / COLUMNS) * 100}% + ${leftGap}px)`,
        width: `calc(${(box.w / COLUMNS) * 100}% - ${leftGap + rightGap}px)`,
        top,
        height,
      }}
    >
      <div className="flex min-w-0 items-start gap-0.5 p-1">
        <button
          type="button"
          ref={setActivatorNodeRef}
          {...attributes}
          onKeyDown={onKeyDown as never}
          aria-label={t("grid.dragCard", { card: label })}
          className="shrink-0 cursor-grab rounded px-0.5 text-xs leading-4 text-zinc-400 hover:bg-[var(--edge-soft)] hover:text-zinc-700 dark:hover:text-zinc-200"
        >
          ⠿
        </button>
        <button
          type="button"
          onClick={onSelect}
          aria-pressed={selected}
          aria-label={t("grid.pickCard", { card: label, size: sizeText })}
          className="min-w-0 flex-1 rounded px-0.5 text-left"
        >
          <span className="block truncate text-[11px] font-semibold leading-4">{label}</span>
          <span data-size-text className={`block truncate text-[10px] leading-3 tnum ${resizing ? "font-semibold text-teal-700 dark:text-teal-300" : "text-zinc-500"}`}>
            {sizeText}
          </span>
        </button>
        {always ? null : (
          <button
            type="button"
            {...notADrag}
            onClick={onRemove}
            aria-label={t("grid.removeCard", { card: label })}
            title={t("grid.removeCard", { card: label })}
            className="shrink-0 rounded px-1 text-xs leading-4 text-zinc-400 opacity-60 hover:bg-red-50 hover:text-red-600 hover:opacity-100 group-hover:opacity-100 dark:hover:bg-red-950/40"
          >
            ✕
          </button>
        )}
      </div>
      {/* the edges: drag for a width or a fixed height. Pointer only; the panel does both from the keyboard */}
      <div
        aria-hidden
        data-resize="right"
        title={t("grid.resizeWidth")}
        {...edge("right")}
        className="absolute inset-y-1 right-0 flex w-2.5 cursor-ew-resize items-center justify-center"
      >
        <span className={`h-6 max-h-[60%] w-1 rounded-full ${resizing === "right" || selected ? "bg-teal-500" : "bg-zinc-300 opacity-0 group-hover:opacity-100 dark:bg-zinc-600"}`} />
      </div>
      <div
        aria-hidden
        data-resize="bottom"
        title={t("grid.resizeHeight")}
        {...edge("bottom")}
        className="absolute inset-x-1 bottom-0 flex h-2.5 cursor-ns-resize items-center justify-center"
      >
        <span className={`h-1 w-6 rounded-full ${resizing === "bottom" || selected ? "bg-teal-500" : "bg-zinc-300 opacity-0 group-hover:opacity-100 dark:bg-zinc-600"}`} />
      </div>
      {/* as tall as its content: drawn at its usual height, shown open at the foot */}
      {size.h === "fit" ? <span aria-hidden className="pointer-events-none absolute inset-x-3 bottom-1 border-b border-dashed border-zinc-300 dark:border-zinc-600" /> : null}
    </div>
  );
}

/* ----------------------------------------------------------------- panel */

function Inspector({
  id,
  p,
  layout,
  profile,
  navHrefs,
  update,
  first,
  last,
  onSize,
  onStep,
  onRemove,
  onClose,
}: {
  id: CardId;
  p: ProfileLayout;
  layout: NormalizedLayout;
  profile: GridProfile;
  navHrefs: readonly string[];
  update: (change: LayoutChange) => void;
  first: boolean;
  last: boolean;
  onSize: (size: Partial<CardSize>) => void;
  onStep: (by: -1 | 1) => void;
  onRemove: () => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const spec = cardSpec(id);
  const label = t(spec.labelKey);
  const size = sizeOf(p, id, profile);
  const always = spec.always === "v2";
  const segment = (on: boolean) =>
    `min-w-8 flex-1 rounded px-1.5 py-1 text-xs tnum ${
      on ? "bg-teal-600 text-white dark:bg-teal-500 dark:text-zinc-950" : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-300 dark:hover:text-zinc-100"
    }`;
  const stepBtn =
    "flex-1 rounded-md border border-[var(--edge)] px-2 py-1 text-xs text-zinc-600 hover:border-teal-500 hover:text-teal-700 disabled:pointer-events-none disabled:opacity-40 dark:text-zinc-300";

  return (
    <section data-inspector={id} aria-label={t("grid.inspectorFor", { card: label })} className="space-y-4 rounded-xl border border-teal-500/40 bg-[var(--surface)] p-3 shadow-sm">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-semibold">{label}</h3>
          <p className="text-xs text-zinc-500">{t(spec.descKey)}</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={t("common.close")}
          className="rounded px-1.5 text-zinc-400 hover:bg-[var(--edge-soft)] hover:text-zinc-700 dark:hover:text-zinc-200"
        >
          ✕
        </button>
      </div>

      <div className="space-y-1">
        <div className="text-xs font-medium text-zinc-500">{t("grid.width")}</div>
        <div role="group" aria-label={t("grid.widthOf", { card: label })} className="flex gap-0.5 rounded-md bg-[var(--edge-soft)] p-0.5">
          {widthsFor(id, profile).map((w) => (
            <button
              key={w}
              type="button"
              aria-pressed={size.w === w}
              aria-label={t(`grid.widthName_${w}`)}
              title={t(`grid.widthName_${w}`)}
              onClick={() => onSize({ w })}
              className={segment(size.w === w)}
            >
              {t(`grid.width_${w}`)}
            </button>
          ))}
        </div>
        {profile === "tablet" ? <p className="text-[11px] text-zinc-500">{t("grid.tabletWidths")}</p> : null}
      </div>

      <div className="space-y-1">
        <div className="text-xs font-medium text-zinc-500">{t("grid.height")}</div>
        <div role="group" aria-label={t("grid.heightOf", { card: label })} className="flex gap-0.5 rounded-md bg-[var(--edge-soft)] p-0.5">
          {HEIGHTS.map((h: Height) => (
            <button key={h} type="button" aria-pressed={size.h === h} onClick={() => onSize({ h })} className={segment(size.h === h)}>
              {t(`grid.height_${h}`)}
            </button>
          ))}
        </div>
        <p className="text-[11px] text-zinc-500">{t("grid.heightHint")}</p>
      </div>

      <div className="space-y-1">
        <div className="text-xs font-medium text-zinc-500">{t("grid.place")}</div>
        <div className="flex gap-2">
          <button type="button" onClick={() => onStep(-1)} disabled={first} className={stepBtn} aria-label={t("grid.moveEarlier", { card: label })}>
            ↑ {t("grid.earlier")}
          </button>
          <button type="button" onClick={() => onStep(1)} disabled={last} className={stepBtn} aria-label={t("grid.moveLater", { card: label })}>
            ↓ {t("grid.later")}
          </button>
        </div>
      </div>

      {hasCardOptions(id) ? (
        <div className="space-y-1 border-t border-[var(--edge-soft)] pt-3">
          <div className="text-xs font-medium text-zinc-500">{t("grid.whatItShows")}</div>
          <CardOptions id={id} layout={layout} profile={profile} navHrefs={navHrefs} update={update} />
        </div>
      ) : null}

      <div className="border-t border-[var(--edge-soft)] pt-3">
        {always ? (
          <p className="text-xs text-zinc-500">{t("dashboard.cardAlways")}</p>
        ) : (
          <button type="button" onClick={onRemove} className="text-xs font-medium text-red-600 hover:underline dark:text-red-400">
            {t("grid.removeFromDashboard")}
          </button>
        )}
      </div>
    </section>
  );
}

/** What the panel says before a card is picked: how the drawing works. */
function Tips() {
  const { t } = useI18n();
  return (
    <section data-editor-tips className="space-y-2 rounded-xl border border-dashed border-[var(--edge)] p-3 text-xs text-zinc-600 dark:text-zinc-300">
      <h3 className="text-sm font-semibold">{t("grid.tipsTitle")}</h3>
      <ul className="list-disc space-y-1.5 pl-4">
        <li>{t("grid.tipMove")}</li>
        <li>{t("grid.tipResize")}</li>
        <li>{t("grid.tipPick")}</li>
        <li>{t("grid.tipKeys")}</li>
      </ul>
      <Link href="/settings?tab=guide#dashboard" className="inline-block font-medium text-teal-600 hover:underline dark:text-teal-400">
        {t("grid.howTo")} →
      </Link>
    </section>
  );
}

/* ------------------------------------------------------------------ tray */

function AddTray({ off, onAdd }: { off: CardId[]; onAdd: (id: CardId) => void }) {
  const { t } = useI18n();
  if (off.length === 0) return null;
  return (
    <section data-cards-off className="space-y-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h3 className="text-xs font-medium uppercase tracking-wide text-zinc-400">{t("grid.addCards")}</h3>
        <span className="text-xs text-zinc-500">{t("grid.addHint")}</span>
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-2">
        {CARD_GROUPS.map((group) => {
          const ids = off.filter((id) => cardSpec(id).grid.group === group);
          if (ids.length === 0) return null;
          return (
            <div key={group} data-card-group={group} className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-zinc-500">{t(`grid.group_${group}`)}:</span>
              {ids.map((id) => (
                <button
                  key={id}
                  type="button"
                  data-add-card={id}
                  onClick={() => onAdd(id)}
                  title={t(cardSpec(id).descKey)}
                  aria-label={t("grid.addCard", { card: t(cardSpec(id).labelKey) })}
                  className="rounded-full border border-dashed border-[var(--edge)] px-2.5 py-0.5 text-xs text-zinc-600 hover:border-teal-500 hover:text-teal-700 dark:text-zinc-300 dark:hover:text-teal-300"
                >
                  + {t(cardSpec(id).labelKey)}
                </button>
              ))}
            </div>
          );
        })}
      </div>
    </section>
  );
}
