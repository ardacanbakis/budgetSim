/**
 * Selling gold for lira: the kuyumcu takes the coins, the money lands in a
 * bank account.
 *
 * A gold account holds its gold in two pots that add up to its balance: the
 * ledger (its opening balance plus every gram that moved through it as a
 * transaction) and its `holdings` list (2 tam, 5 çeyrek, 50 g has). Only the
 * ledger can be moved by a transfer, so selling a coin takes two steps that
 * have to agree:
 *
 *   1. the coin leaves `holdings`, and the grams it was worth are added to
 *      the account's opening balance — the gold hasn't gone anywhere yet,
 *      it has only moved from the coin pot to the gram pot;
 *   2. a normal two-leg transfer sends exactly those grams to the lira
 *      account, at the price the dealer actually paid.
 *
 * Together those change the account by exactly the grams sold, and the sale
 * is an ordinary conversion to every report that reads one — the dealer's
 * cut shows up in Reports as the spread against the market, like any other.
 *
 * Everything here is arithmetic: no state, no clock, no repo.
 */

import { GOLD_META, GoldHolding, GoldPrices, GoldRatios, GoldType, holdingsInGrams } from "./gold";
import { roundTo } from "./money";

/** A line of the sale: how much of one type is going out. */
export interface GoldSaleLine {
  type: GoldType;
  /** grams for gram, has and ayar gold; pieces for coins */
  qty: number;
}

export type GoldSaleProblem =
  /** nothing picked, or every line is zero */
  | "empty"
  /** a line asks for more than the account holds */
  | "notHeld"
  /** coins come in whole pieces */
  | "fraction";

export interface GoldSale {
  /** what the account can part with, in grams of gram gold */
  availableGrams: number;
  /** the gold leaving the account, in grams of gram gold */
  gramsSold: number;
  /** of that, the grams that come out of the holdings list */
  fromHoldings: number;
  /** what a dealer would pay today at their buying prices, or null if a price is missing */
  marketTry: number | null;
  /** the holdings list after the sale, ready for updateAccount */
  nextHoldings: GoldHolding[] | null;
  /**
   * what to add to the account's opening balance, so the grams that left
   * `holdings` are still there to be transferred out. Zero when the sale is
   * only of ledger grams.
   */
  openingBalanceDelta: number;
  /** why this sale can't be posted, or null when it can */
  problem: GoldSaleProblem | null;
}

/** What one type the account holds, with what a dealer pays for a unit. */
export interface GoldStock {
  type: GoldType;
  /** units held: grams or pieces */
  qty: number;
  /** of those, the units sitting in the holdings list */
  inHoldings: number;
  /** TRY a dealer pays for one unit, if known */
  price: number | undefined;
  /** this type's worth in grams of gram gold */
  ratio: number;
}

/** Holdings rolled up by type, so two "5 çeyrek" rows read as ten. */
function byType(holdings: GoldHolding[] | null | undefined): Map<GoldType, number> {
  const map = new Map<GoldType, number>();
  for (const h of holdings ?? []) {
    if (!Number.isFinite(h.qty) || h.qty <= 0) continue;
    map.set(h.type, (map.get(h.type) ?? 0) + h.qty);
  }
  return map;
}

/**
 * Everything the account can sell, in the order it would be listed: the
 * coins and bars it holds first, then its plain grams. `ledgerGrams` is the
 * balance that comes from the ledger alone — the account's balance less
 * `holdingsInGrams(holdings)`.
 */
export function goldStock({
  holdings,
  ledgerGrams,
  prices,
  ratios,
}: {
  holdings: GoldHolding[] | null | undefined;
  ledgerGrams: number;
  prices: GoldPrices | undefined;
  ratios: GoldRatios;
}): GoldStock[] {
  const held = byType(holdings);
  // the ledger is gram gold itself, so it reads as that many "gram" units
  const loose = ratios.gram > 0 ? Math.max(0, ledgerGrams) / ratios.gram : 0;
  const stock: GoldStock[] = [];
  for (const [type, qty] of held) {
    const extra = type === "gram" ? loose : 0;
    stock.push({ type, qty: roundTo(qty + extra, "XAU_G"), inHoldings: qty, price: prices?.[type], ratio: ratios[type] });
  }
  if (!held.has("gram") && loose > 0) {
    stock.push({ type: "gram", qty: roundTo(loose, "XAU_G"), inHoldings: 0, price: prices?.gram, ratio: ratios.gram });
  }
  return stock;
}

/**
 * The sale the picked lines add up to, and the two changes it needs. Lines
 * come out of `holdings` first; anything left over for plain gram gold comes
 * out of the ledger, which is gram gold itself.
 */
export function goldSale({
  holdings,
  ledgerGrams,
  lines,
  prices,
  ratios,
}: {
  holdings: GoldHolding[] | null | undefined;
  ledgerGrams: number;
  lines: readonly GoldSaleLine[];
  prices: GoldPrices | undefined;
  ratios: GoldRatios;
}): GoldSale {
  const held = byType(holdings);
  const availableGrams = roundTo(Math.max(0, ledgerGrams) + holdingsInGrams(holdings, ratios), "XAU_G");

  // the lines, rolled up by type and cleaned of anything that isn't a sale
  const wanted = new Map<GoldType, number>();
  for (const line of lines) {
    if (!Number.isFinite(line.qty) || line.qty <= 0) continue;
    wanted.set(line.type, (wanted.get(line.type) ?? 0) + line.qty);
  }

  let problem: GoldSaleProblem | null = wanted.size === 0 ? "empty" : null;
  let gramsSold = 0;
  let fromHoldings = 0;
  let marketTry: number | null = 0;
  const taken = new Map<GoldType, number>();

  for (const [type, qty] of wanted) {
    const inHoldings = held.get(type) ?? 0;
    const ledger = type === "gram" ? Math.max(0, ledgerGrams) / ratios.gram : 0;
    if (qty > inHoldings + ledger + 1e-9) problem ??= "notHeld";
    if (GOLD_META[type].unit === "pcs" && Math.abs(qty - Math.round(qty)) > 1e-9) problem ??= "fraction";

    const out = Math.min(qty, inHoldings);
    taken.set(type, out);
    fromHoldings += out * ratios[type];
    gramsSold += qty * ratios[type];

    const price = prices?.[type];
    if (price == null || !(price > 0)) marketTry = null;
    else if (marketTry != null) marketTry += qty * price;
  }

  // what's left of each holdings row, in the order the account listed them
  let nextHoldings: GoldHolding[] | null = null;
  if (problem == null) {
    const left = new Map(taken);
    const rows: GoldHolding[] = [];
    for (const h of holdings ?? []) {
      const cut = Math.min(h.qty, left.get(h.type) ?? 0);
      left.set(h.type, (left.get(h.type) ?? 0) - cut);
      const qty = roundTo(h.qty - cut, "XAU_G");
      if (qty > 0) rows.push({ type: h.type, qty });
    }
    nextHoldings = rows.length ? rows : null;
  }

  return {
    availableGrams,
    gramsSold: roundTo(gramsSold, "XAU_G"),
    fromHoldings: roundTo(fromHoldings, "XAU_G"),
    marketTry: marketTry == null ? null : roundTo(marketTry, "TRY"),
    nextHoldings,
    openingBalanceDelta: roundTo(fromHoldings, "XAU_G"),
    problem,
  };
}
