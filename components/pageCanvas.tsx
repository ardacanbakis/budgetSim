"use client";

import { ReactNode, useState } from "react";
import {
  DndContext,
  DragEndEvent,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { SortableContext, sortableKeyboardCoordinates } from "@dnd-kit/sortable";
import { GridCell, stayPut, underPointer, useMeasuredGrid } from "@/components/dashboardGrid";
import { Button } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import { columnsFor, packGrid, ROW_PX, rowsFor } from "@/lib/ui/dashboardGrid";
import { COLUMNS, GridProfile, HEIGHT_PX } from "@/lib/ui/dashboardLayout";
import {
  changePage,
  EMPTY_PAGE,
  moveSection,
  orderSections,
  PageLayout,
  PageSection,
  pageWidths,
  readPage,
  resetPage,
  sectionSize,
  setSectionHidden,
  setSectionSize,
} from "@/lib/ui/pageLayout";
import { useDashboardLayout } from "@/lib/ui/useDashboardLayout";
import { useDashboardProfile } from "@/lib/ui/useDashboardProfile";
import { usePocket } from "@/lib/ui/usePocket";

/**
 * "Edit layout" on every page, as on the dashboard: the page names its
 * sections, and they can be dragged, resized, hidden and brought back
 * (lib/ui/pageLayout.ts keeps it, per kind of screen, on every device).
 *
 *   const canvas = usePageCanvas("cards");
 *   <PageLayoutButton canvas={canvas} />            in the page's header
 *   <PageCanvas canvas={canvas} sections={[…]}>     where the sections go
 *     {the page's own layout of the same sections}
 *   </PageCanvas>
 *
 * Until someone arranges the page its own layout (the children) is drawn
 * exactly as before; the grid takes over from the first edit, and Reset
 * gives the page's own layout back.
 *
 * Not offered in Pocket, whose screens are arranged for a phone already.
 */

export interface PageCanvasSection extends PageSection {
  label: string;
  node: ReactNode;
}

export interface PageCanvasState {
  page: string;
  profile: GridProfile;
  saved: PageLayout | null;
  editing: boolean;
  setEditing: (editing: boolean) => void;
  ready: boolean;
  change: (f: (p: PageLayout) => PageLayout) => void;
  reset: () => void;
}

export function usePageCanvas(page: string): PageCanvasState {
  const { layout, update } = useDashboardLayout();
  const device = useDashboardProfile();
  // which page is being edited, so a page sharing this component (a report's tabs) never opens mid-edit
  const [editingPage, setEditingPage] = useState<string | null>(null);
  const profile = device.profile;
  // Pocket has no button to bring a hidden section back, so nothing saved on a tablet hides one there
  const pocket = usePocket();
  return {
    page,
    profile,
    saved: pocket ? null : readPage(layout, page, profile),
    editing: !pocket && editingPage === page,
    setEditing: (on) => setEditingPage(on ? page : null),
    ready: layout != null && device.loaded,
    change: (f) => update((l) => changePage(l, page, profile, f)),
    reset: () => update((l) => resetPage(l, page, profile)),
  };
}

export function PageLayoutButton({ canvas }: { canvas: PageCanvasState }) {
  const { t } = useI18n();
  return (
    <Button
      variant={canvas.editing ? "primary" : "ghost"}
      className="no-print shrink-0 whitespace-nowrap pocket:hidden"
      data-page-edit={canvas.page}
      disabled={!canvas.ready}
      onClick={() => canvas.setEditing(!canvas.editing)}
    >
      {canvas.editing ? t("layout.done") : `⠿ ${t("layout.edit")}`}
    </Button>
  );
}

export function PageCanvas({
  canvas,
  sections,
  children,
}: {
  canvas: PageCanvasState;
  /** what the page has to show now, in its usual order; a section with nothing in it is null */
  sections: Array<PageCanvasSection | null | false | undefined>;
  children: ReactNode;
}) {
  if (!canvas.editing && !canvas.saved) return <>{children}</>;
  return <Arranged canvas={canvas} sections={sections.filter((s): s is PageCanvasSection => Boolean(s))} />;
}

function Arranged({ canvas, sections }: { canvas: PageCanvasState; sections: PageCanvasSection[] }) {
  const { t } = useI18n();
  const { profile, editing, change } = canvas;
  const p = canvas.saved ?? EMPTY_PAGE;
  const [dragging, setDragging] = useState<string | null>(null);
  const { gridRef, measureRef, width, gap, heights } = useMeasuredGrid();
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const byId = new Map(sections.map((s) => [s.id, s]));
  const ids = sections.map((s) => s.id);
  const shown = orderSections(p, ids).filter((id) => !p.hidden.includes(id));
  const off = ids.filter((id) => p.hidden.includes(id));
  const columns = columnsFor(width);
  const sizeOf = (id: string) => sectionSize(p, byId.get(id)!, profile);
  const boxes = packGrid(
    shown.map((id) => {
      const size = sizeOf(id);
      const px = heights[id] ?? (size.h === "fit" ? 320 : HEIGHT_PX[size.h]);
      return { id, w: columns === 1 ? COLUMNS : size.w, h: rowsFor(px, gap) };
    })
  );

  const onDragEnd = (event: DragEndEvent) => {
    setDragging(null);
    const id = String(event.active.id);
    const target = event.over ? String(event.over.id) : null;
    if (target && target !== id) change((q) => moveSection(q, ids, id, target));
  };

  return (
    <div className="space-y-3" data-page-canvas={canvas.page}>
      {editing ? (
        <div className="no-print flex flex-wrap items-center gap-2 rounded-lg bg-[var(--edge-soft)] px-3 py-2">
          <p className="min-w-0 flex-1 text-xs text-zinc-500" data-page-editing={profile}>
            {t("grid.editing", { profile: t(`grid.profile_${profile}`) })} · {t("grid.hint")}
          </p>
          {canvas.saved ? (
            <Button variant="ghost" onClick={canvas.reset}>
              {t("pageLayout.reset")}
            </Button>
          ) : null}
        </div>
      ) : null}

      <DndContext
        sensors={sensors}
        collisionDetection={underPointer}
        onDragStart={(e) => setDragging(String(e.active.id))}
        onDragEnd={onDragEnd}
        onDragCancel={() => setDragging(null)}
      >
        <SortableContext items={shown} strategy={stayPut}>
          <div
            ref={gridRef}
            data-columns={columns}
            className="grid"
            style={{
              gridTemplateColumns: `repeat(${COLUMNS}, minmax(0, 1fr))`,
              gridAutoRows: `${ROW_PX}px`,
              columnGap: "var(--ui-gap)",
              rowGap: 0,
            }}
          >
            {shown.map((id, index) => {
              const section = byId.get(id)!;
              return (
                <GridCell
                  key={id}
                  id={id}
                  box={boxes[id]}
                  size={sizeOf(id)}
                  label={section.label}
                  widths={pageWidths(profile)}
                  canHide
                  editing={editing}
                  first={index === 0}
                  last={index === shown.length - 1}
                  measureRef={measureRef(id)}
                  onSize={(size) => change((q) => setSectionSize(q, section, size, profile))}
                  onStep={(by) => change((q) => moveSection(q, ids, id, by))}
                  onHide={() => change((q) => setSectionHidden(q, id, true))}
                >
                  {section.node}
                </GridCell>
              );
            })}
          </div>
        </SortableContext>
        <DragOverlay>
          {dragging && byId.has(dragging) ? (
            <div className="rounded-[var(--ui-card-radius)] border-2 border-teal-500 bg-[var(--surface)] px-3 py-2 text-sm font-semibold shadow-xl ring-2 ring-teal-500/30">
              ⠿ {byId.get(dragging)!.label}
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>

      {!editing && sections.length > 0 && shown.length === 0 ? <p className="py-8 text-center text-sm text-zinc-500">{t("pageLayout.allHidden")}</p> : null}

      {editing && off.length > 0 ? (
        <div data-sections-off className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-zinc-500">{t("grid.addCards")}:</span>
          {off.map((id) => (
            <button
              key={id}
              type="button"
              onClick={() => change((q) => setSectionHidden(q, id, false))}
              className="rounded-full border border-dashed border-[var(--edge)] px-3 py-1 text-xs text-zinc-500 hover:border-teal-500 hover:text-teal-600"
            >
              + {byId.get(id)!.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
