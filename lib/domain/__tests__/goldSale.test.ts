import { describe, expect, it } from "vitest";
import { Account, Transaction } from "@/lib/data/types";
import { computeBalances } from "../balances";
import { GOLD_META, GoldHolding, goldRatios, holdingsInGrams } from "../gold";
import { goldSale, goldStock } from "../goldSale";

/** a dealer's buying prices, near enough to a real day's feed */
const prices = { gram: 4000, has: 3980, ceyrek: 6500, tam: 25800, ayar22: 3660 };
const ratios = goldRatios(prices, 4000);

const goldAccount = (holdings: GoldHolding[] | null, openingBalance = 0): Account =>
  ({
    id: "gold",
    name: "Altın",
    kind: "gold",
    currency: "XAU_G",
    openingBalance,
    holdings,
    archived: false,
  }) as Account;

/** the balance an account reads at, the way every screen computes it */
const balanceOf = (a: Account, txs: Transaction[] = []) => computeBalances([a], txs, ratios).get(a.id) ?? 0;

const sold = (grams: number, from = "gold"): Transaction =>
  ({
    id: `sale-${grams}`,
    accountId: from,
    direction: "expense",
    amount: grams,
    status: "completed",
    dueDate: "2026-12-15",
  }) as Transaction;

describe("goldStock", () => {
  it("lists the coins held and the loose grams apart", () => {
    const stock = goldStock({ holdings: [{ type: "ceyrek", qty: 5 }], ledgerGrams: 12, prices, ratios });
    expect(stock.map((s) => [s.type, s.qty, s.inHoldings])).toEqual([
      ["ceyrek", 5, 5],
      ["gram", 12, 0],
    ]);
    expect(stock[0]!.price).toBe(6500);
  });

  it("adds loose grams to a gram holding rather than listing it twice", () => {
    const stock = goldStock({ holdings: [{ type: "gram", qty: 20 }], ledgerGrams: 5, prices, ratios });
    expect(stock).toHaveLength(1);
    expect(stock[0]).toMatchObject({ type: "gram", qty: 25, inHoldings: 20 });
  });

  it("rolls two rows of the same type together", () => {
    const stock = goldStock({
      holdings: [
        { type: "ceyrek", qty: 5 },
        { type: "ceyrek", qty: 5 },
      ],
      ledgerGrams: 0,
      prices,
      ratios,
    });
    expect(stock).toEqual([{ type: "ceyrek", qty: 10, inHoldings: 10, price: 6500, ratio: ratios.ceyrek }]);
  });

  it("leaves out a ledger that is empty or overdrawn", () => {
    expect(goldStock({ holdings: null, ledgerGrams: 0, prices, ratios })).toEqual([]);
    expect(goldStock({ holdings: null, ledgerGrams: -3, prices, ratios })).toEqual([]);
  });

  it("reports a price it doesn't have", () => {
    const stock = goldStock({ holdings: [{ type: "resat", qty: 1 }], ledgerGrams: 0, prices, ratios });
    expect(stock[0]!.price).toBeUndefined();
  });
});

describe("goldSale", () => {
  it("prices coins at their own price, not their weight in grams", () => {
    const sale = goldSale({ holdings: [{ type: "ceyrek", qty: 5 }], ledgerGrams: 0, lines: [{ type: "ceyrek", qty: 2 }], prices, ratios });
    expect(sale.problem).toBeNull();
    expect(sale.marketTry).toBe(13000); // 2 × 6500, the premium included
    expect(sale.gramsSold).toBeCloseTo(2 * ratios.ceyrek, 2);
    // a çeyrek fetches more than its weight in gram gold: 1.625 g here, not the 1.6067 g it weighs
    expect(sale.marketTry!).toBeGreaterThan(2 * GOLD_META.ceyrek.ratio * prices.gram);
  });

  it("takes the grams out of holdings and hands them to the ledger", () => {
    const sale = goldSale({ holdings: [{ type: "tam", qty: 2 }], ledgerGrams: 0, lines: [{ type: "tam", qty: 1 }], prices, ratios });
    expect(sale.fromHoldings).toBe(sale.gramsSold);
    expect(sale.openingBalanceDelta).toBe(sale.gramsSold);
    expect(sale.nextHoldings).toEqual([{ type: "tam", qty: 1 }]);
  });

  it("drops a holdings row it empties, and the list when nothing is left", () => {
    const one = goldSale({
      holdings: [
        { type: "ceyrek", qty: 2 },
        { type: "tam", qty: 1 },
      ],
      ledgerGrams: 0,
      lines: [{ type: "ceyrek", qty: 2 }],
      prices,
      ratios,
    });
    expect(one.nextHoldings).toEqual([{ type: "tam", qty: 1 }]);

    const all = goldSale({ holdings: [{ type: "ceyrek", qty: 2 }], ledgerGrams: 0, lines: [{ type: "ceyrek", qty: 2 }], prices, ratios });
    expect(all.nextHoldings).toBeNull();
  });

  it("empties the earlier rows first when a type is listed twice", () => {
    const sale = goldSale({
      holdings: [
        { type: "ceyrek", qty: 3 },
        { type: "ceyrek", qty: 4 },
      ],
      ledgerGrams: 0,
      lines: [{ type: "ceyrek", qty: 5 }],
      prices,
      ratios,
    });
    expect(sale.nextHoldings).toEqual([{ type: "ceyrek", qty: 2 }]);
  });

  it("sells loose grams without touching holdings or the opening balance", () => {
    const sale = goldSale({ holdings: null, ledgerGrams: 30, lines: [{ type: "gram", qty: 10 }], prices, ratios });
    expect(sale.problem).toBeNull();
    expect(sale.gramsSold).toBe(10);
    expect(sale.fromHoldings).toBe(0);
    expect(sale.openingBalanceDelta).toBe(0);
    expect(sale.nextHoldings).toBeNull();
    expect(sale.marketTry).toBe(40000);
  });

  it("takes grams from holdings first, then the ledger", () => {
    const sale = goldSale({ holdings: [{ type: "gram", qty: 10 }], ledgerGrams: 10, lines: [{ type: "gram", qty: 15 }], prices, ratios });
    expect(sale.problem).toBeNull();
    expect(sale.gramsSold).toBe(15);
    expect(sale.fromHoldings).toBe(10);
    expect(sale.nextHoldings).toBeNull();
  });

  it("adds several lines up", () => {
    const sale = goldSale({
      holdings: [
        { type: "ceyrek", qty: 4 },
        { type: "has", qty: 50 },
      ],
      ledgerGrams: 0,
      lines: [
        { type: "ceyrek", qty: 2 },
        { type: "has", qty: 20 },
      ],
      prices,
      ratios,
    });
    expect(sale.marketTry).toBe(2 * 6500 + 20 * 3980);
    expect(sale.gramsSold).toBeCloseTo(2 * ratios.ceyrek + 20 * ratios.has, 2);
    expect(sale.nextHoldings).toEqual([
      { type: "ceyrek", qty: 2 },
      { type: "has", qty: 30 },
    ]);
  });

  it("refuses a sale of nothing", () => {
    expect(goldSale({ holdings: [{ type: "tam", qty: 1 }], ledgerGrams: 0, lines: [], prices, ratios }).problem).toBe("empty");
    expect(goldSale({ holdings: [{ type: "tam", qty: 1 }], ledgerGrams: 0, lines: [{ type: "tam", qty: 0 }], prices, ratios }).problem).toBe("empty");
  });

  it("refuses more than the account holds", () => {
    const sale = goldSale({ holdings: [{ type: "ceyrek", qty: 2 }], ledgerGrams: 0, lines: [{ type: "ceyrek", qty: 3 }], prices, ratios });
    expect(sale.problem).toBe("notHeld");
    expect(sale.nextHoldings).toBeNull();
  });

  it("refuses a coin the account doesn't hold even when it holds grams", () => {
    expect(goldSale({ holdings: null, ledgerGrams: 100, lines: [{ type: "tam", qty: 1 }], prices, ratios }).problem).toBe("notHeld");
  });

  it("refuses half a coin but allows half a gram", () => {
    expect(goldSale({ holdings: [{ type: "tam", qty: 2 }], ledgerGrams: 0, lines: [{ type: "tam", qty: 1.5 }], prices, ratios }).problem).toBe("fraction");
    expect(goldSale({ holdings: [{ type: "has", qty: 4 }], ledgerGrams: 0, lines: [{ type: "has", qty: 1.5 }], prices, ratios }).problem).toBeNull();
  });

  it("reports what the account can part with", () => {
    const holdings: GoldHolding[] = [{ type: "ceyrek", qty: 5 }];
    const sale = goldSale({ holdings, ledgerGrams: 12, lines: [{ type: "ceyrek", qty: 1 }], prices, ratios });
    expect(sale.availableGrams).toBeCloseTo(12 + holdingsInGrams(holdings, ratios), 2);
  });

  it("leaves the lira to the user when a price is missing", () => {
    const sale = goldSale({ holdings: [{ type: "resat", qty: 1 }], ledgerGrams: 0, lines: [{ type: "resat", qty: 1 }], prices, ratios });
    expect(sale.problem).toBeNull();
    expect(sale.marketTry).toBeNull();
    expect(sale.gramsSold).toBeGreaterThan(0);
  });
});

describe("the balance after a sale", () => {
  it("drops by exactly the grams sold, when coins leave holdings", () => {
    const before = goldAccount([
      { type: "ceyrek", qty: 5 },
      { type: "tam", qty: 2 },
    ]);
    const start = balanceOf(before);

    const sale = goldSale({ holdings: before.holdings, ledgerGrams: 0, lines: [{ type: "ceyrek", qty: 3 }], prices, ratios });
    const after = goldAccount(sale.nextHoldings, before.openingBalance + sale.openingBalanceDelta);

    // the two changes the sale makes: the holdings move, then the transfer goes out
    expect(balanceOf(after)).toBeCloseTo(start, 2);
    expect(balanceOf(after, [sold(sale.gramsSold)])).toBeCloseTo(start - sale.gramsSold, 2);
  });

  it("drops by exactly the grams sold, when loose grams go", () => {
    const before = goldAccount(null, 40);
    const sale = goldSale({ holdings: null, ledgerGrams: 40, lines: [{ type: "gram", qty: 15 }], prices, ratios });
    const after = goldAccount(sale.nextHoldings, before.openingBalance + sale.openingBalanceDelta);
    expect(balanceOf(after, [sold(sale.gramsSold)])).toBeCloseTo(40 - 15, 2);
  });

  it("empties an account sold down to nothing", () => {
    const before = goldAccount([{ type: "tam", qty: 1 }], 0);
    const sale = goldSale({ holdings: before.holdings, ledgerGrams: 0, lines: [{ type: "tam", qty: 1 }], prices, ratios });
    const after = goldAccount(sale.nextHoldings, before.openingBalance + sale.openingBalanceDelta);
    expect(after.holdings).toBeNull();
    expect(balanceOf(after, [sold(sale.gramsSold)])).toBeCloseTo(0, 2);
  });
});
