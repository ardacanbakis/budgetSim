import { describe, expect, it } from "vitest";
import { normalizeLayout } from "../dashboardLayout";
import {
  changePage,
  EMPTY_PAGE,
  moveSection,
  orderSections,
  readPage,
  resetPage,
  sectionSize,
  setSectionHidden,
  setSectionSize,
} from "../pageLayout";

const IDS = ["a", "b", "c"];

describe("a page's arrangement", () => {
  it("is nothing until someone makes one", () => {
    expect(readPage(normalizeLayout(null), "cards", "desktop")).toBeNull();
    expect(readPage({ pages: { cards: { desktop: "junk" } } } as never, "cards", "desktop")).toBeNull();
  });

  it("survives a save and a reload, and leaves the dashboard and other pages alone", () => {
    const before = changePage(normalizeLayout(null), "gadgets", "desktop", (p) => setSectionHidden(p, "x", true));
    const after = changePage(before, "cards", "desktop", (p) => moveSection(p, IDS, "c", "a"));
    const reloaded = normalizeLayout(JSON.parse(JSON.stringify(after)));
    expect(readPage(reloaded, "cards", "desktop")?.order).toEqual(["c", "a", "b"]);
    expect(readPage(reloaded, "gadgets", "desktop")?.hidden).toEqual(["x"]);
    expect(readPage(reloaded, "cards", "tablet")).toBeNull();
    expect({ ...reloaded, pages: undefined }).toEqual({ ...normalizeLayout(null), pages: undefined });
  });

  it("resets one kind of screen at a time", () => {
    let layout = normalizeLayout(null);
    for (const profile of ["desktop", "tablet"] as const) layout = changePage(layout, "cards", profile, (p) => setSectionHidden(p, "a", true));
    layout = resetPage(layout, "cards", "desktop");
    expect(readPage(layout, "cards", "desktop")).toBeNull();
    expect(readPage(layout, "cards", "tablet")?.hidden).toEqual(["a"]);
    expect(resetPage(layout, "cards", "tablet").pages).toEqual({});
  });

  it("drops what isn't an arrangement from a saved one", () => {
    const pages = { cards: { desktop: { order: ["a", "a", 3], hidden: "b", sizes: { a: { w: 7, h: "huge" }, b: { w: NaN, h: "fit" } } } } };
    expect(readPage({ pages } as never, "cards", "desktop")).toEqual({ order: ["a"], hidden: [], sizes: { a: { w: expect.any(Number), h: "fit" } } });
  });
});

describe("the order", () => {
  it("puts a section it has never seen after the one it follows on the page", () => {
    expect(orderSections({ ...EMPTY_PAGE, order: ["c", "a"] }, ["a", "b", "c"])).toEqual(["c", "a", "b"]);
    expect(orderSections({ ...EMPTY_PAGE, order: ["b"] }, ["a", "b"])).toEqual(["a", "b"]);
  });

  it("moves by a place or onto another, and not past an end", () => {
    expect(moveSection(EMPTY_PAGE, IDS, "a", 1).order).toEqual(["b", "a", "c"]);
    expect(moveSection(EMPTY_PAGE, IDS, "a", "c").order).toEqual(["b", "c", "a"]);
    expect(moveSection(EMPTY_PAGE, IDS, "a", -1)).toBe(EMPTY_PAGE);
  });

  it("steps over a hidden section", () => {
    const p = setSectionHidden(EMPTY_PAGE, "b", true);
    expect(orderSections(moveSection(p, IDS, "a", 1), IDS).filter((id) => id !== "b")).toEqual(["c", "a"]);
  });

  it("keeps the place of a section with nothing to show now", () => {
    const p = { ...EMPTY_PAGE, order: ["a", "gone", "b", "c"] };
    const moved = moveSection(p, IDS, "c", -1);
    expect(moved.order).toEqual(["a", "gone", "c", "b"]);
  });
});

describe("the size", () => {
  const section = { id: "a", w: 4 as const };
  it("is the page's own until one is picked, half or all of a tablet", () => {
    expect(sectionSize(EMPTY_PAGE, section, "desktop")).toEqual({ w: 4, h: "fit" });
    expect(sectionSize(EMPTY_PAGE, section, "tablet").w).toBe(6);
    expect(sectionSize(EMPTY_PAGE, { id: "a", w: 6 }, "tablet").w).toBe(12);
    expect(setSectionSize(EMPTY_PAGE, section, { w: 8 }, "desktop").sizes.a).toEqual({ w: 8, h: "fit" });
  });
});
