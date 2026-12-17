import { describe, expect, it } from "vitest";
import {
  cardsOffIn,
  changeProfile,
  columnsFor,
  copyProfile,
  gridCards,
  headlineStats,
  moveIn,
  packGrid,
  profileFor,
  profileLayout,
  resetProfile,
  rowsFor,
  ROW_PX,
  setOnIn,
  setSizeIn,
  sizeOf,
} from "../dashboardGrid";
import { CARD_IDS, CARD_SPECS, defaultSize, normalizeLayout, setCardVisible, Width, widthsFor } from "../dashboardLayout";

const ALL_PAGES = ["/", "/victvs", "/transactions", "/cards", "/accounts", "/reports", "/planner", "/settings"];
const NO_VICTVS = ALL_PAGES.filter((href) => href !== "/victvs");

describe("the catalogue's grid sizes", () => {
  it("gives every card a default width it allows, and a tablet width of half or all", () => {
    for (const spec of CARD_SPECS) {
      expect(spec.grid.widths, spec.id).toContain(spec.grid.desktop);
      expect([6, 12], spec.id).toContain(defaultSize(spec.id, "tablet").w);
      for (const w of widthsFor(spec.id, "tablet")) expect([6, 12]).toContain(w);
    }
  });

  it("makes the three headline figures stats, not cards of their own", () => {
    expect(CARD_SPECS.filter((s) => "stat" in s.grid && s.grid.stat).map((s) => s.id)).toEqual(["safe-to-spend", "cc-debt", "victvs"]);
  });
});

describe("profiles", () => {
  it("follow the layout's order and choices until changed, at default sizes", () => {
    const layout = setCardVisible(normalizeLayout(null), "goals", false);
    const p = profileLayout(layout, "desktop");
    expect(p.order).toEqual(CARD_IDS);
    expect(gridCards(p, ALL_PAGES)).not.toContain("goals");
    expect(sizeOf(p, "accounts", "desktop")).toEqual({ w: 6, h: "fit" });
    expect(sizeOf(p, "budgets", "tablet")).toEqual({ w: 6, h: "fit" });
    expect(sizeOf(p, "monthly-flow", "tablet")).toEqual({ w: 12, h: "fit" });
  });

  it("change one profile and leave the other, and the layout's own lists, alone", () => {
    const base = normalizeLayout(null);
    const next = changeProfile(base, "tablet", (p) => setOnIn(p, "budgets", false));
    expect(gridCards(profileLayout(next, "tablet"), ALL_PAGES)).not.toContain("budgets");
    expect(gridCards(profileLayout(next, "desktop"), ALL_PAGES)).toContain("budgets");
    expect(next.hidden).toEqual([]);
    expect(next.profiles.desktop).toBeUndefined();
  });

  it("keep the headline on, and its stats out of the grid and the cards to add", () => {
    const p = profileLayout(normalizeLayout(null), "desktop");
    const grid = gridCards(p, ALL_PAGES);
    // what needs doing leads, then the headline
    expect(grid.slice(0, 2)).toEqual(["attention", "net-worth"]);
    expect(grid).not.toContain("safe-to-spend");
    expect(headlineStats(p, ALL_PAGES)).toEqual(["safe-to-spend", "cc-debt", "victvs"]);
    expect(headlineStats(p, NO_VICTVS)).toEqual(["safe-to-spend", "cc-debt"]);
    const off = setOnIn(p, "cc-debt", false);
    expect(headlineStats(off, ALL_PAGES)).toEqual(["safe-to-spend", "victvs"]);
    expect(cardsOffIn(off, ALL_PAGES)).not.toContain("cc-debt");
    expect(setOnIn(p, "net-worth", false).hidden).toContain("net-worth");
    expect(gridCards(setOnIn(p, "net-worth", false), ALL_PAGES)).toContain("net-worth");
  });

  it("move a card among those on the grid, the others keeping their places", () => {
    const p = profileLayout(normalizeLayout(null), "desktop");
    const among = gridCards(p, ALL_PAGES);
    const moved = moveIn(p, among, "goals", "attention");
    expect(gridCards(moved, ALL_PAGES)[0]).toBe("goals");
    // a stat between them keeps its slot in the order
    expect(moved.order.indexOf("safe-to-spend")).toBe(p.order.indexOf("safe-to-spend"));
  });

  it("snap a size to the widths a card takes in that profile", () => {
    const p = profileLayout(normalizeLayout(null), "desktop");
    // on a wide screen every card takes every width, a quarter included
    for (const spec of CARD_SPECS) if (!("stat" in spec.grid)) expect(widthsFor(spec.id, "desktop"), spec.id).toEqual([3, 4, 6, 8, 9, 12]);
    expect(sizeOf(setSizeIn(p, "month", { w: 3 }, "desktop"), "month", "desktop").w).toBe(3);
    // a width between two snaps to the nearer
    expect(sizeOf(setSizeIn(p, "month", { w: 10 as Width }, "desktop"), "month", "desktop").w).toBe(9);
    const tall = setSizeIn(p, "upcoming", { h: "l" }, "desktop");
    expect(sizeOf(tall, "upcoming", "desktop")).toEqual({ w: 6, h: "l" });
    // a third or a quarter saved for a wide screen reads as half on a tablet
    expect(sizeOf(setSizeIn(p, "budgets", { w: 4 }, "desktop"), "budgets", "tablet").w).toBe(6);
    expect(sizeOf(setSizeIn(p, "month", { w: 3 }, "desktop"), "month", "tablet").w).toBe(6);
  });

  it("copy across with widths moved to the other screen's, and reset to following the layout", () => {
    let layout = changeProfile(normalizeLayout(null), "desktop", (p) => setSizeIn(setOnIn(p, "trend", true), "trend", { w: 3, h: "s" }, "desktop"));
    layout = copyProfile(layout, "desktop", "tablet");
    const tablet = profileLayout(layout, "tablet");
    expect(gridCards(tablet, ALL_PAGES)).toContain("trend");
    expect(tablet.sizes.trend).toEqual({ w: 6, h: "s" });
    expect(resetProfile(layout, "tablet").profiles.tablet).toBeUndefined();
    expect(resetProfile(layout, "tablet").profiles.desktop).toBeDefined();
  });
});

describe("normalizeLayout's profiles", () => {
  it("drops what it can't read and snaps sizes onto what each card takes", () => {
    const layout = normalizeLayout({
      order: [],
      hidden: [],
      profiles: {
        desktop: { order: ["goals", "nope"], hidden: ["budgets"], shown: ["budgets", "trend"], sizes: { goals: { w: 5, h: "xl" }, nope: { w: 3, h: "s" } } },
        tablet: "junk" as never,
      },
    });
    const desktop = layout.profiles.desktop!;
    // a card that leads, missing from what was saved, goes first
    expect(desktop.order.slice(0, 2)).toEqual(["attention", "goals"]);
    expect(desktop.order).toHaveLength(CARD_IDS.length);
    expect(desktop.hidden).toEqual(["budgets"]);
    expect(desktop.shown).toEqual(["trend"]);
    // 5 is as near 4 as 6: the narrower wins; an unknown height is "fit"
    expect(desktop.sizes).toEqual({ goals: { w: 4, h: "fit" } });
    expect(layout.profiles.tablet).toBeUndefined();
  });
});

describe("packGrid", () => {
  it("fills a row left to right, then starts the next below the tallest", () => {
    const boxes = packGrid([
      { id: "a", w: 12, h: 10 },
      { id: "b", w: 6, h: 20 },
      { id: "c", w: 6, h: 20 },
      { id: "d", w: 4, h: 5 },
    ]);
    expect(boxes.a).toEqual({ x: 0, y: 0, w: 12, h: 10 });
    expect(boxes.b).toEqual({ x: 0, y: 10, w: 6, h: 20 });
    expect(boxes.c).toEqual({ x: 6, y: 10, w: 6, h: 20 });
    expect(boxes.d).toEqual({ x: 0, y: 30, w: 4, h: 5 });
  });

  it("slides a short card up into the gap a tall neighbour leaves", () => {
    const boxes = packGrid([
      { id: "tall", w: 6, h: 40 },
      { id: "short", w: 6, h: 10 },
      { id: "wide", w: 12, h: 10 },
      { id: "fill", w: 6, h: 25 },
    ]);
    expect(boxes.short).toEqual({ x: 6, y: 0, w: 6, h: 10 });
    // too wide for the gap: below everything
    expect(boxes.wide.y).toBe(40);
    // fits the gap under the short card
    expect(boxes.fill).toEqual({ x: 6, y: 10, w: 6, h: 25 });
  });

  it("lays everything in one column, in order, when there's only one", () => {
    const boxes = packGrid(
      [
        { id: "a", w: 4, h: 3 },
        { id: "b", w: 8, h: 2 },
      ],
      1
    );
    expect(boxes.a).toEqual({ x: 0, y: 0, w: 1, h: 3 });
    expect(boxes.b).toEqual({ x: 0, y: 3, w: 1, h: 2 });
  });
});

describe("sizes and screens", () => {
  it("rounds a height up to whole rows, gap included", () => {
    expect(rowsFor(100, 24)).toBe(Math.ceil(124 / ROW_PX));
    expect(rowsFor(0, 0)).toBe(1);
  });

  it("picks the arrangement by the screen unless the device says otherwise", () => {
    expect(profileFor(1920, "auto")).toBe("desktop");
    expect(profileFor(1180, "auto")).toBe("tablet");
    expect(profileFor(1920, "tablet")).toBe("tablet");
    expect(profileFor(800, "desktop")).toBe("desktop");
    expect(columnsFor(342)).toBe(1);
    // an iPad upright, beside the sidebar
    expect(columnsFor(560)).toBe(12);
    expect(columnsFor(900)).toBe(12);
  });
});
