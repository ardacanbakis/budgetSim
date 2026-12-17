import { describe, expect, it } from "vitest";
import {
  attentionOptions,
  cardsDebtOptions,
  monthOptions,
  recentOptions,
  setAttentionKind,
  setAttentionOptions,
  setCardsDebtOptions,
  setCardsDebtSection,
  setMonthRows,
  setMonthSection,
  setRecentDays,
  setRecentSection,
  setUpcomingOptions,
  setVictvsOutlookMonths,
  upcomingOptions,
  victvsOutlookMonths,
} from "../cardOptions";
import { normalizeLayout } from "../dashboardLayout";

describe("Needs attention's options", () => {
  it("list every kind, and stay on the dashboard when clear, until changed", () => {
    expect(attentionOptions(normalizeLayout(null))).toEqual({ off: [], hideWhenClear: false });
  });

  it("read a malformed entry as the defaults, keeping only kinds it knows", () => {
    const layout = normalizeLayout({ order: [], hidden: [], cardOptions: { attention: { off: ["bills", "nope", "bills", 3], hideWhenClear: "yes" } } });
    expect(attentionOptions(layout)).toEqual({ off: ["bills"], hideWhenClear: false });
    expect(normalizeLayout({ order: [], hidden: [], cardOptions: [] as never }).cardOptions).toEqual({});
  });

  it("turn a kind off and on, and keep keys a newer build added", () => {
    let layout = normalizeLayout({ order: [], hidden: [], cardOptions: { attention: { future: 1 }, other: { x: 2 } } });
    layout = setAttentionKind(layout, "check", false);
    layout = setAttentionKind(layout, "cards", false);
    layout = setAttentionKind(layout, "check", true);
    layout = setAttentionOptions(layout, { hideWhenClear: true });
    expect(attentionOptions(layout)).toEqual({ off: ["cards"], hideWhenClear: true });
    expect(layout.cardOptions.attention.future).toBe(1);
    expect(layout.cardOptions.other).toEqual({ x: 2 });
  });
});

describe("the merged cards' options", () => {
  const fresh = normalizeLayout(null);

  it("start at what the cards they replaced showed", () => {
    expect(monthOptions(fresh)).toEqual({ sections: ["inout", "statements"], rows: 10 });
    expect(cardsDebtOptions(fresh)).toEqual({ sections: ["statements", "debt"], limit: true, ahead: true });
    expect(upcomingOptions(fresh)).toEqual({ fixedCosts: false, skipAttention: true });
    expect(recentOptions(fresh)).toEqual({ sections: ["money"], days: 7 });
    expect(victvsOutlookMonths(fresh)).toBe(3);
  });

  it("keep their parts in the card's own order, and never drop the last one", () => {
    let layout = setMonthSection(fresh, "pace", true);
    layout = setMonthSection(layout, "inout", false);
    expect(monthOptions(layout).sections).toEqual(["statements", "pace"]);
    layout = setMonthSection(setMonthSection(layout, "statements", false), "pace", false);
    expect(monthOptions(layout).sections).toEqual(["pace"]);
    expect(recentOptions(setRecentSection(setRecentSection(fresh, "edits", true), "money", false)).sections).toEqual(["edits"]);
    expect(recentOptions(setRecentSection(fresh, "money", false)).sections).toEqual(["money"]);
  });

  it("read what they don't know as their defaults", () => {
    const odd = normalizeLayout({ order: [], hidden: [], cardOptions: { month: { sections: ["nope"], rows: 7 }, "victvs-outlook": { months: 5 } } });
    expect(monthOptions(odd)).toEqual({ sections: ["inout", "statements"], rows: 10 });
    expect(victvsOutlookMonths(odd)).toBe(3);
  });

  it("change one setting and leave the rest", () => {
    const layout = setMonthRows(setCardsDebtOptions(setUpcomingOptions(setRecentDays(setVictvsOutlookMonths(fresh, 6), 30), { fixedCosts: true }), { limit: false }), 0);
    expect(victvsOutlookMonths(layout)).toBe(6);
    expect(recentOptions(layout).days).toBe(30);
    expect(upcomingOptions(layout)).toEqual({ fixedCosts: true, skipAttention: true });
    expect(cardsDebtOptions(layout)).toEqual({ sections: ["statements", "debt"], limit: false, ahead: true });
    expect(monthOptions(layout).rows).toBe(0);
    expect(cardsDebtOptions(setCardsDebtSection(fresh, "statements", false)).sections).toEqual(["debt"]);
  });
});
