"use client";

import { useState } from "react";
import { Button, Field, Fieldset, Input, Modal, Select } from "@/components/ui";
import { useHoldingLabel } from "@/components/goldHoldings";
import { useRepo } from "@/lib/data/provider";
import { KEYS, useAccounts, useAppMutation, useRates } from "@/lib/data/queries";
import { NewTransfer } from "@/lib/data/repo";
import type { Account } from "@/lib/data/types";
import { formatAmount } from "@/lib/domain/currencies";
import { pairRate, snapshotFromTable, spreadPct } from "@/lib/domain/fx";
import { GOLD_META, GoldType, goldRatiosOf, holdingsInGrams } from "@/lib/domain/gold";
import { GoldSaleLine, goldSale, goldStock } from "@/lib/domain/goldSale";
import { roundTo } from "@/lib/domain/money";
import { todayISO } from "@/lib/domain/recurrence";
import { useI18n } from "@/lib/i18n";

/** the account the money last landed in, so the next sale starts there */
const LAST_TO_KEY = "renovator-gold-sale-to";

/** Accounts a gold sale's money can land in: open cash accounts. */
export function goldSaleTargets(accounts: readonly Account[]): Account[] {
  return accounts.filter((a) => !a.archived && a.kind === "fiat");
}

/** A gram count as it reads on screen, trailing zeros trimmed. */
function grams(value: number, locale: string) {
  return new Intl.NumberFormat(locale === "tr" ? "tr-TR" : "en-US", { maximumFractionDigits: 2 }).format(value);
}

/**
 * The kuyumcu takes the coins and the money lands in a bank account.
 *
 * Picking what goes out and what was paid for it posts two changes that have
 * to agree: the coins leave the account's holdings with their grams handed
 * to its ledger, and a normal transfer sends exactly those grams out as
 * lira. The market price is stored beside it, so the dealer's cut shows up
 * in Reports like any other conversion. See lib/domain/goldSale.ts.
 */
export function SellGoldModal({
  from,
  balance,
  open,
  onClose,
}: {
  from: Account | null;
  balance: number;
  open: boolean;
  onClose: () => void;
}) {
  const { t, locale } = useI18n();
  const repo = useRepo();
  const accounts = useAccounts();
  const rates = useRates();
  const label = useHoldingLabel();
  const [toId, setToId] = useState("");
  const [qtys, setQtys] = useState<Partial<Record<GoldType, string>>>({});
  const [paid, setPaid] = useState("");
  const [paidTouched, setPaidTouched] = useState(false);
  const [date, setDate] = useState(todayISO());
  const [openedFor, setOpenedFor] = useState<string | null>(null);

  const targets = goldSaleTargets(accounts.data ?? []);
  const key = open && from ? from.id : null;
  if (key !== openedFor) {
    setOpenedFor(key);
    if (key) {
      let last: string | null = null;
      try {
        last = window.localStorage.getItem(LAST_TO_KEY);
      } catch {
        // no storage: the first lira account
      }
      const to = targets.find((a) => a.id === last) ?? targets.find((a) => a.currency === "TRY") ?? targets[0];
      setToId(to?.id ?? "");
      setQtys({});
      setPaid("");
      setPaidTouched(false);
      setDate(todayISO());
    }
  }

  const sell = useAppMutation(
    async ({ patch, transfer }: { patch: { holdings: Account["holdings"]; openingBalance: number }; transfer: NewTransfer }) => {
      // the holdings move into the ledger first — the balance is unchanged by
      // that on its own, so a transfer that then fails leaves nothing wrong
      await repo.updateAccount(transfer.fromAccountId, patch);
      await repo.createTransfer(transfer);
    },
    [KEYS.transactions, KEYS.accounts]
  );

  if (!from) return null;
  const to = targets.find((a) => a.id === toId) ?? targets[0];
  const ratios = goldRatiosOf(rates.data);
  const prices = rates.data?.goldTry;
  const ledgerGrams = roundTo(balance - holdingsInGrams(from.holdings, ratios), "XAU_G");
  const stock = goldStock({ holdings: from.holdings, ledgerGrams, prices, ratios });

  const lines: GoldSaleLine[] = stock
    .map((s) => ({ type: s.type, qty: Number(qtys[s.type]) || 0 }))
    .filter((l) => l.qty > 0);
  const sale = goldSale({ holdings: from.holdings, ledgerGrams, lines, prices, ratios });

  // what the market says the gold is worth, in the account the money lands in
  const market = to && rates.data ? pairRate(from.currency, to.currency, rates.data.usdPer) : null;
  const marketAmount =
    to == null
      ? null
      : to.currency === "TRY" && sale.marketTry != null
        ? sale.marketTry
        : market != null
          ? roundTo(sale.gramsSold * market, to.currency)
          : null;

  const shownPaid = paidTouched ? paid : marketAmount != null && sale.gramsSold > 0 ? String(marketAmount) : "";
  const paidN = Number(shownPaid);
  const effective = sale.gramsSold > 0 && paidN > 0 ? paidN / sale.gramsSold : null;
  const marketPerGram = marketAmount != null && sale.gramsSold > 0 ? marketAmount / sale.gramsSold : null;
  const cutPct = marketPerGram != null && effective != null ? -spreadPct(marketPerGram, effective) : null;
  const valid = to != null && sale.problem == null && sale.gramsSold > 0 && paidN > 0;

  const what = lines.map((l) => label(l)).join(" · ");

  return (
    <Modal open={open} onClose={onClose} title={t("goldSale.title", { account: from.name })}>
      {stock.length === 0 ? (
        <p className="text-sm text-zinc-500">{t("goldSale.nothing")}</p>
      ) : targets.length === 0 ? (
        <p className="text-sm text-zinc-500">{t("goldSale.noTarget")}</p>
      ) : (
        <form
          className="space-y-3"
          data-gold-sale={from.name}
          onSubmit={async (e) => {
            e.preventDefault();
            if (!valid || !to) return;
            await sell.mutateAsync({
              patch: { holdings: sale.nextHoldings, openingBalance: roundTo(from.openingBalance + sale.openingBalanceDelta, from.currency) },
              transfer: {
                fromAccountId: from.id,
                toAccountId: to.id,
                fromAmount: sale.gramsSold,
                toAmount: roundTo(paidN, to.currency),
                date,
                description: what ? t("goldSale.description", { what }) : t("goldSale.descriptionPlain"),
                marketRate: market,
                fxSnapshot: rates.data ? snapshotFromTable(rates.data) : null,
              },
            });
            try {
              window.localStorage.setItem(LAST_TO_KEY, to.id);
            } catch {
              // remembered only for this page
            }
            onClose();
          }}
        >
          <p className="text-xs text-zinc-500">{t("goldSale.hint")}</p>

          <Fieldset label={t("goldSale.sell")} hint={t("goldSale.available", { amount: `${grams(sale.availableGrams, locale)} g` })}>
            <ul className="divide-y divide-[var(--edge-soft)] rounded-lg border border-[var(--edge-soft)]">
              {stock.map((s) => {
                const unit = GOLD_META[s.type].unit;
                return (
                  <li key={s.type} className="grid grid-cols-[minmax(0,1fr)_7rem] items-center gap-2 px-3 py-2">
                    <span className="text-sm">
                      {t(`gold.type_${s.type}`)}
                      <span className="block text-[11px] text-zinc-400 tabular-nums">
                        {t("goldSale.held", { qty: unit === "g" ? `${grams(s.qty, locale)} g` : `${grams(s.qty, locale)} ${t("gold.pcs")}` })}
                        {s.price != null ? ` · ${formatAmount(s.price, "TRY", locale)}` : ""}
                      </span>
                    </span>
                    <div className="relative">
                      <Input
                        type="number"
                        min="0"
                        max={String(s.qty)}
                        step={unit === "g" ? "any" : "1"}
                        inputMode={unit === "g" ? "decimal" : "numeric"}
                        aria-label={t(`gold.type_${s.type}`)}
                        data-sell={s.type}
                        value={qtys[s.type] ?? ""}
                        onChange={(e) => {
                          setPaidTouched(false);
                          setQtys({ ...qtys, [s.type]: e.target.value });
                        }}
                        className="pr-10"
                      />
                      <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs text-zinc-400">
                        {unit === "g" ? "g" : t("gold.pcs")}
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>
          </Fieldset>

          <div className="grid grid-cols-2 gap-3">
            <Field label={t("goldSale.to")}>
              <Select value={to?.id ?? ""} onChange={(e) => setToId(e.target.value)}>
                {targets.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({a.currency})
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t("common.date")}>
              <Input type="date" required value={date} onChange={(e) => setDate(e.target.value)} />
            </Field>
          </div>

          <Field label={t("goldSale.paid", { currency: to?.currency ?? "" })} hint={t("goldSale.paidHint")}>
            <Input
              type="number"
              step="any"
              min="0"
              inputMode="decimal"
              required
              data-sell-paid
              value={shownPaid}
              onChange={(e) => {
                setPaidTouched(true);
                setPaid(e.target.value);
              }}
            />
          </Field>

          {sale.problem === "notHeld" ? (
            <p className="text-xs text-red-600">{t("goldSale.tooMuch")}</p>
          ) : sale.problem === "fraction" ? (
            <p className="text-xs text-red-600">{t("goldSale.fraction")}</p>
          ) : sale.gramsSold > 0 ? (
            <p className="rounded-lg bg-zinc-50 p-3 text-xs text-zinc-600 dark:bg-zinc-800/60 dark:text-zinc-300" data-gold-sale-cut>
              {t("goldSale.gramsOut", { grams: grams(sale.gramsSold, locale) })}
              {marketAmount != null ? (
                <>
                  {" · "}
                  {t("goldSale.market", { amount: formatAmount(marketAmount, to!.currency, locale), grams: grams(sale.gramsSold, locale) })}
                  {cutPct != null && Math.abs(cutPct) >= 0.005
                    ? ` · ${t("goldSale.cut", {
                        pct: cutPct.toLocaleString(locale, { maximumFractionDigits: 2 }),
                        amount: formatAmount(roundTo(Math.abs(marketAmount - paidN), to!.currency), to!.currency, locale),
                      })}`
                    : null}
                </>
              ) : (
                <>
                  {" · "}
                  {t("goldSale.noPrice")}
                </>
              )}
            </p>
          ) : null}

          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" onClick={onClose}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" variant="primary" disabled={!valid || sell.isPending}>
              {t("common.save")}
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}
