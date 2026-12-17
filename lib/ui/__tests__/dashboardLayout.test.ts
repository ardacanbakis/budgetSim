import { describe, expect, it } from "vitest";
import {
  CARD_IDS,
  cardsOff,
  DEFAULT_ACCOUNTS,
  DEFAULT_UPCOMING_DAYS,
  isCardVisible,
  moveCard,
  normalizeLayout,
  resetAccounts,
  resetCards,
  setAccountHidden,
  setAccountLimit,
  setCardVisible,
  setHideEmpty,
  setMonthVictvs,
  setUpcomingDays,
  visibleCards,
} from "../dashboardLayout";

// every page in the menus, VICTVS included
const ALL_PAGES = ["/", "/victvs", "/transactions", "/cards", "/accounts", "/reports", "/planner", "/settings"];
const NO_VICTVS = ALL_PAGES.filter((href) => href !== "/victvs");

// the ten cards Classic has always had, in their default order
const CLASSIC_TEN = [
  "net-worth",
  "safe-to-spend",
  "cc-debt",
  "victvs",
  "accounts",
  "upcoming",
  "monthly-flow",
  "budgets",
  "goals",
  "avg-spend",
];
// the Month card (it took in the month browsers), on from the start in both styles
const MONTH_BROWSERS = ["month"];

describe("normalizeLayout", () => {
  it("gives the defaults for a layout nobody has saved", () => {
    const layout = normalizeLayout(null);
    expect(layout.order).toEqual(CARD_IDS);
    expect(layout.hidden).toEqual([]);
    expect(layout.shown).toEqual([]);
    expect(layout.accounts).toEqual(DEFAULT_ACCOUNTS);
    expect(layout.upcomingDays).toBe(DEFAULT_UPCOMING_DAYS);
    expect(visibleCards(layout, "classic", ALL_PAGES)).toEqual([...CLASSIC_TEN, ...MONTH_BROWSERS]);
    expect(visibleCards(layout, "v2", ALL_PAGES)).toEqual(expect.arrayContaining(MONTH_BROWSERS));
  });

  it("renders a layout saved before the catalogue grew exactly as it did", () => {
    const legacy = { order: [...CLASSIC_TEN].reverse(), hidden: ["goals"] };
    const layout = normalizeLayout(legacy);
    // the month browsers, on by default, append after what it had
    expect(visibleCards(layout, "classic", ALL_PAGES)).toEqual([
      ...[...CLASSIC_TEN].reverse().filter((id) => id !== "goals"),
      ...MONTH_BROWSERS,
    ]);
    // a card the old layout never heard of is appended, and an optional one
    // stays off; the one that leads (Needs attention) goes first instead
    expect(layout.order.slice(0, 11)).toEqual(["attention", ...[...CLASSIC_TEN].reverse()]);
    expect(layout.order.at(-1)).toBe("month");
    expect(layout.order).toContain("gold-lens");
    expect(isCardVisible(layout, "gold-lens", "classic", ALL_PAGES)).toBe(false);
  });

  it("drops unknown and repeated card ids, and lets hidden win over shown", () => {
    const layout = normalizeLayout({
      order: ["budgets", "nope", "budgets", "net-worth"],
      hidden: ["goals", "ghost", "goals"],
      shown: ["goals", "gold-lens", 7 as unknown as string],
    });
    expect(layout.order.slice(0, 3)).toEqual(["attention", "budgets", "net-worth"]);
    expect(new Set(layout.order).size).toBe(CARD_IDS.length);
    expect(layout.hidden).toEqual(["goals"]);
    expect(layout.shown).toEqual(["gold-lens"]);
  });

  it("keeps keys a newer build added, so this build's next save doesn't wipe them", () => {
    const saved = { order: [], hidden: [], future: { x: 1 }, accounts: { hidden: [], hideEmpty: true, limit: 8, sort: "name" } };
    const layout = normalizeLayout(saved as never) as unknown as Record<string, unknown>;
    expect(layout.future).toEqual({ x: 1 });
    expect((layout.accounts as Record<string, unknown>).sort).toBe("name");
    expect((layout.accounts as Record<string, unknown>).limit).toBe(8);
  });

  it("puts a malformed field back to its default", () => {
    const layout = normalizeLayout({
      order: "x" as never,
      hidden: null as never,
      accounts: { hidden: "a" as never, hideEmpty: "yes" as never, limit: -2 },
      upcomingDays: 9 as never,
    });
    expect(layout.order).toEqual(CARD_IDS);
    expect(layout.hidden).toEqual([]);
    expect(layout.accounts).toEqual(DEFAULT_ACCOUNTS);
    expect(layout.upcomingDays).toBe(30);
    expect(normalizeLayout({ order: [], hidden: [], accounts: { hidden: [], hideEmpty: false, limit: null } }).accounts.limit).toBeNull();
    expect(normalizeLayout({ order: [], hidden: [], upcomingDays: 14 }).upcomingDays).toBe(14);
  });

  it("leaves the VICTVS forecast out of Month in & out until it's turned on", () => {
    expect(normalizeLayout(null).monthVictvs).toBe(false);
    expect(normalizeLayout({ order: [], hidden: [], monthVictvs: "yes" as never }).monthVictvs).toBe(false);
    const on = setMonthVictvs(normalizeLayout(null), true);
    expect(on.monthVictvs).toBe(true);
    expect(normalizeLayout(on).monthVictvs).toBe(true);
    expect(setMonthVictvs(on, false).monthVictvs).toBe(false);
  });

  it("prunes hidden accounts that no longer exist, in memory only", () => {
    const saved = { order: [], hidden: [], accounts: { hidden: ["a", "gone", "a"], hideEmpty: false, limit: 5 } };
    expect(normalizeLayout(saved, ["a", "b"]).accounts.hidden).toEqual(["a"]);
    // with no account list to check against (still loading), nothing is dropped
    expect(normalizeLayout(saved).accounts.hidden).toEqual(["a", "gone"]);
    expect(saved.accounts.hidden).toEqual(["a", "gone", "a"]);
  });
});

describe("visibility", () => {
  const fresh = normalizeLayout(null);

  it("starts every optional card off in both styles", () => {
    for (const id of ["cards-debt", "trend", "recent", "victvs-outlook"] as const) {
      expect(isCardVisible(fresh, id, "classic", ALL_PAGES)).toBe(false);
      expect(isCardVisible(fresh, id, "v2", ALL_PAGES)).toBe(false);
    }
    // Cards & debt stays without the Portfolio: only its debt part goes
    expect(isCardVisible(setCardVisible(fresh, "cards-debt", true), "cards-debt", "classic", NO_VICTVS.filter((h) => h !== "/accounts"))).toBe(true);
    expect(isCardVisible(setCardVisible(fresh, "victvs-outlook", true), "victvs-outlook", "v2", NO_VICTVS)).toBe(false);
  });

  it("starts GoldLens on in version 2 and off on Classic", () => {
    expect(isCardVisible(fresh, "gold-lens", "v2", ALL_PAGES)).toBe(true);
    expect(isCardVisible(fresh, "gold-lens", "classic", ALL_PAGES)).toBe(false);
    expect(cardsOff(fresh, "classic", ALL_PAGES)).toContain("gold-lens");
    expect(cardsOff(fresh, "v2", ALL_PAGES)).not.toContain("gold-lens");
  });

  it("always shows version 2's headline", () => {
    const off = setCardVisible(fresh, "net-worth", false);
    expect(isCardVisible(off, "net-worth", "classic", ALL_PAGES)).toBe(false);
    expect(isCardVisible(off, "net-worth", "v2", ALL_PAGES)).toBe(true);
    expect(cardsOff(off, "v2", ALL_PAGES)).not.toContain("net-worth");
  });

  it("holds an explicit choice in every style", () => {
    const on = setCardVisible(fresh, "gold-lens", true);
    expect(isCardVisible(on, "gold-lens", "classic", ALL_PAGES)).toBe(true);
    const off = setCardVisible(on, "gold-lens", false);
    expect(isCardVisible(off, "gold-lens", "v2", ALL_PAGES)).toBe(false);
    expect(off.shown).not.toContain("gold-lens");
    expect(off.hidden).toEqual(["gold-lens"]);
    // and back on: out of hidden, into shown, never in both
    const again = setCardVisible(off, "gold-lens", true);
    expect(again.hidden).toEqual([]);
    expect(again.shown).toEqual(["gold-lens"]);
  });

  it("hides a card with its page, and doesn't offer it back until the page returns", () => {
    expect(isCardVisible(fresh, "victvs", "classic", NO_VICTVS)).toBe(false);
    expect(visibleCards(fresh, "classic", NO_VICTVS)).not.toContain("victvs");
    expect(cardsOff(fresh, "classic", NO_VICTVS)).not.toContain("victvs");
    // turned on explicitly, it still follows its page
    const on = setCardVisible(fresh, "victvs", true);
    expect(isCardVisible(on, "victvs", "v2", NO_VICTVS)).toBe(false);
  });
});

describe("moveCard", () => {
  const fresh = normalizeLayout(null);
  const shown = visibleCards(fresh, "classic", ALL_PAGES);

  it("moves a card one place among those on screen", () => {
    const next = moveCard(fresh, shown, "cc-debt", -1);
    // Needs attention, off on Classic, keeps the first slot
    expect(next.order.slice(0, 4)).toEqual(["attention", "net-worth", "cc-debt", "safe-to-spend"]);
    expect(moveCard(fresh, shown, "net-worth", -1)).toBe(fresh);
    expect(moveCard(fresh, shown, "month", 1)).toBe(fresh);
  });

  it("drops a card onto another's place", () => {
    const next = moveCard(fresh, shown, "avg-spend", "net-worth");
    expect(visibleCards(next, "classic", ALL_PAGES)[0]).toBe("avg-spend");
    expect(visibleCards(next, "classic", ALL_PAGES)[1]).toBe("net-worth");
  });

  it("leaves the cards that aren't showing where they were", () => {
    const hidden = setCardVisible(fresh, "budgets", false);
    const among = visibleCards(hidden, "classic", ALL_PAGES);
    // goals jumps over the hidden budgets card in one step
    const next = moveCard(hidden, among, "goals", -1);
    expect(next.order.indexOf("budgets")).toBe(fresh.order.indexOf("budgets"));
    expect(next.order.indexOf("goals")).toBe(fresh.order.indexOf("monthly-flow"));
    // a card not among those listed doesn't move
    expect(moveCard(hidden, among, "budgets", 1)).toBe(hidden);
  });
});

describe("resetCards", () => {
  it("puts every card back and keeps the account choices and Upcoming's range", () => {
    let layout = normalizeLayout({
      order: [...CARD_IDS].reverse(),
      hidden: ["goals"],
      shown: ["gold-lens"],
      accounts: { hidden: ["a"], hideEmpty: true, limit: null },
      upcomingDays: 7,
    });
    layout = resetCards(layout);
    expect(layout.order).toEqual(CARD_IDS);
    expect(layout.hidden).toEqual([]);
    expect(layout.shown).toEqual([]);
    expect(layout.accounts).toEqual({ hidden: ["a"], hideEmpty: true, limit: null });
    expect(layout.upcomingDays).toBe(7);
  });
});

describe("account choices", () => {
  const fresh = normalizeLayout(null);

  it("hides and shows an account by id, once", () => {
    let layout = setAccountHidden(fresh, "a", true);
    layout = setAccountHidden(layout, "a", true);
    expect(layout.accounts.hidden).toEqual(["a"]);
    expect(setAccountHidden(layout, "a", false).accounts.hidden).toEqual([]);
    // the cards are left alone
    expect(layout.order).toEqual(fresh.order);
  });

  it("sets hide-empty, the limit and Upcoming's range, and resets the accounts only", () => {
    let layout = setHideEmpty(setAccountLimit(setAccountHidden(fresh, "a", true), null), true);
    layout = setCardVisible(setUpcomingDays(layout, 14), "goals", false);
    expect(layout.accounts).toEqual({ hidden: ["a"], hideEmpty: true, limit: null });
    expect(layout.upcomingDays).toBe(14);
    const reset = resetAccounts(layout);
    expect(reset.accounts).toEqual(DEFAULT_ACCOUNTS);
    expect(reset.hidden).toEqual(["goals"]);
    expect(reset.upcomingDays).toBe(14);
  });
});

describe("cards merged into others", () => {
  it("reads a retired card's place as the card it joined, first place kept", () => {
    const layout = normalizeLayout({ order: ["month-statements", "net-worth", "debt", "month-top", "card-statements"], hidden: [] });
    expect(layout.order.slice(0, 4)).toEqual(["attention", "month", "net-worth", "cards-debt"]);
    expect(new Set(layout.order).size).toBe(CARD_IDS.length);
  });

  it("keeps Month on unless every part that showed by default was turned off", () => {
    const one = normalizeLayout({ order: [], hidden: ["month-top"] });
    expect(isCardVisible(one, "month", "v2", ALL_PAGES)).toBe(true);
    expect(one.cardOptions.month).toEqual({ sections: ["statements"] });
    const both = normalizeLayout({ order: [], hidden: ["month-top", "month-statements"] });
    expect(isCardVisible(both, "month", "classic", ALL_PAGES)).toBe(false);
    // the pace part on its own still counts
    const pace = normalizeLayout({ order: [], hidden: ["month-top", "month-statements"], shown: ["this-month"] });
    expect(isCardVisible(pace, "month", "v2", ALL_PAGES)).toBe(true);
    expect(pace.cardOptions.month).toEqual({ sections: ["pace"] });
  });

  it("turns Cards & debt and Recent on with any part that was, in those parts", () => {
    const layout = normalizeLayout({ order: [], hidden: [], shown: ["debt", "changes"] });
    expect(isCardVisible(layout, "cards-debt", "v2", ALL_PAGES)).toBe(true);
    expect(isCardVisible(layout, "recent", "classic", ALL_PAGES)).toBe(true);
    expect(layout.cardOptions["cards-debt"]).toEqual({ sections: ["debt"] });
    expect(layout.cardOptions.recent).toEqual({ sections: ["edits"] });
    // nothing named: nothing turned on, no options written
    const fresh = normalizeLayout({ order: [], hidden: ["goals"] });
    expect(isCardVisible(fresh, "cards-debt", "v2", ALL_PAGES)).toBe(false);
    expect(fresh.cardOptions).toEqual({});
  });

  it("makes Fixed costs Upcoming's line, never Upcoming's visibility", () => {
    const on = normalizeLayout({ order: [], hidden: [], shown: ["commitments"] });
    expect(on.cardOptions.upcoming).toEqual({ fixedCosts: true });
    expect(on.shown).toEqual([]);
    const off = normalizeLayout({ order: [], hidden: ["commitments"] });
    expect(isCardVisible(off, "upcoming", "v2", ALL_PAGES)).toBe(true);
    expect(off.cardOptions.upcoming).toBeUndefined();
  });

  it("lets a choice made since the merge, and options saved since, win", () => {
    const layout = normalizeLayout({
      order: [],
      hidden: ["month"],
      shown: ["month-top"],
      cardOptions: { recent: { sections: ["money"] } },
    });
    expect(isCardVisible(layout, "month", "v2", ALL_PAGES)).toBe(false);
    expect(normalizeLayout({ order: [], hidden: [], shown: ["changes"], cardOptions: { recent: { sections: ["money"] } } }).cardOptions.recent).toEqual({
      sections: ["money"],
    });
  });

  it("does the same in a grid profile, sizes included", () => {
    const layout = normalizeLayout({
      order: [],
      hidden: [],
      profiles: { desktop: { order: ["month-top"], hidden: ["month-top", "month-statements"], shown: [], sizes: { "month-top": { w: 12, h: "m" } } } },
    });
    const desktop = layout.profiles.desktop!;
    expect(desktop.order[1]).toBe("month");
    expect(desktop.hidden).toEqual(["month"]);
    expect(desktop.sizes.month).toEqual({ w: 12, h: "m" });
  });
});
