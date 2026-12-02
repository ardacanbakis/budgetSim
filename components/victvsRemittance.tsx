"use client";

import { ReactNode, useMemo, useState } from "react";
import { Badge, Button, Modal, Textarea } from "@/components/ui";
import { VictvsSession } from "@/lib/data/types";
import { formatAmount } from "@/lib/domain/currencies";
import { sumAmounts } from "@/lib/domain/money";
import {
  ParsedRemittance,
  RemittanceRowState,
  parseRemittance,
  remittanceTotals,
  reviewRemittance,
} from "@/lib/domain/victvsRemittance";
import { useFormatDate } from "@/lib/useFormatDate";
import { useI18n } from "@/lib/i18n";

const STATE_TONE: Record<RemittanceRowState, "amber" | "green" | "violet" | "red" | "sky"> = {
  unpaid: "amber",
  paid: "green",
  ambiguous: "violet",
  balance: "sky",
  missing: "red",
};

const STATE_KEY: Record<RemittanceRowState, string> = {
  unpaid: "victvs.remitStateUnpaid",
  paid: "victvs.remitStatePaid",
  ambiguous: "victvs.remitStateAmbiguous",
  balance: "victvs.remitStateBalance",
  missing: "victvs.remitStateMissing",
};

/**
 * Paste the remittance email that lands on the 16th and the 30th; see its
 * session numbers lined up with the sessions entered here, whether the
 * amount paid adds up, and hand the ticked ones to the mark-paid dialog.
 * Matching lives in lib/domain/victvsRemittance.ts.
 */
export function RemittanceModal({
  open,
  sessions,
  typeTone,
  onClose,
  onMarkPaid,
}: {
  open: boolean;
  sessions: VictvsSession[];
  typeTone: (type: string) => "sky" | "green" | "amber" | "zinc";
  onClose: () => void;
  onMarkPaid: (chosen: VictvsSession[], remittance: ParsedRemittance) => void;
}) {
  const { t, locale } = useI18n();
  const fmtDate = useFormatDate();
  const [text, setText] = useState("");
  const [parsed, setParsed] = useState<ParsedRemittance | null>(null);
  const [chosen, setChosen] = useState<Set<string>>(new Set());

  const review = useMemo(() => (parsed ? reviewRemittance(parsed, sessions) : null), [parsed, sessions]);
  const chosenSessions = sessions.filter((s) => chosen.has(s.id) && s.status === "unpaid");
  const totals = parsed ? remittanceTotals(parsed, chosenSessions) : null;
  const usd = (n: number) => formatAmount(n, "USD", locale);
  // the month this remittance pays for
  const lastMonthLabel = review?.unlistedUpTo
    ? new Date(`${review.unlistedUpTo}T00:00:00`).toLocaleDateString(locale === "tr" ? "tr-TR" : "en-US", { month: "long", year: "numeric" })
    : "";

  function check() {
    const next = parseRemittance(text);
    setParsed(next);
    setChosen(new Set(reviewRemittance(next, sessions).payable.map((s) => s.id)));
  }

  function reset() {
    setText("");
    setParsed(null);
    setChosen(new Set());
  }

  function close() {
    reset();
    onClose();
  }

  const toggle = (id: string) =>
    setChosen((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const counts = review
    ? {
        missing: review.missing.length,
        paid: review.alreadyPaid.length,
        ambiguous: review.rows.filter((r) => r.state === "ambiguous").length,
        balance: review.rows.filter((r) => r.state === "balance").length,
      }
    : null;

  return (
    <Modal open={open} onClose={close} title={t("victvs.remitTitle")} wide>
      <div className="space-y-3" data-victvs-remittance>
        {parsed == null ? (
          <>
            <p className="text-sm text-zinc-500">{t("victvs.remitHint")}</p>
            <Textarea
              rows={8}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={"Session Number:  CIPSNov26-39677 / CIPSNov26-40311 / 87530-online\nPayment Amount:  622.50 USD\nPayment Date:  30 Nov 2026"}
            />
            <div className="flex justify-end gap-2">
              <Button onClick={close}>{t("common.cancel")}</Button>
              <Button variant="primary" onClick={check} disabled={!text.trim()}>
                {t("victvs.remitCheck")}
              </Button>
            </div>
          </>
        ) : (
          <>
            <div className="grid grid-cols-3 gap-2 rounded-lg bg-[var(--edge-soft)] p-3 text-sm">
              <Fact label={t("victvs.remitPaymentDate")}>
                {parsed.paymentDate ? fmtDate(parsed.paymentDate) : <span className="text-amber-600">{t("victvs.remitNoDate")}</span>}
                {review?.round ? (
                  <span className="block text-xs font-normal text-zinc-500" data-remit-round={review.round}>
                    {t(review.round === "first" ? "victvs.remitRoundFirst" : "victvs.remitRoundSecond", { month: lastMonthLabel })}
                  </span>
                ) : null}
              </Fact>
              <Fact label={t("victvs.remitPaymentAmount")}>
                {parsed.amount != null ? (
                  <span className="text-green-600 tabular-nums">
                    {parsed.currency && parsed.currency !== "USD"
                      ? `${parsed.amount.toLocaleString(locale === "tr" ? "tr-TR" : "en-US")} ${parsed.currency}`
                      : usd(parsed.amount)}
                  </span>
                ) : (
                  <span className="text-amber-600">{t("victvs.remitNoAmount")}</span>
                )}
              </Fact>
              <Fact label={t("victvs.remitNumbers")}>{parsed.refs.length}</Fact>
            </div>

            <div className="space-y-1.5 text-sm" data-remit-warnings>
              {parsed.remittances > 1 ? <Notice tone="amber">⚠ {t("victvs.remitMultiple", { count: parsed.remittances })}</Notice> : null}
              {parsed.refs.length === 0 ? <Notice tone="red">{t("victvs.remitNoRefs")}</Notice> : null}
              {totals && totals.difference != null && parsed.refs.length > 0 ? (
                totals.foreignCurrency ? (
                  <Notice tone="amber">{t("victvs.remitForeign", { currency: parsed.currency ?? "" })}</Notice>
                ) : totals.balanced ? (
                  <Notice tone="green">✓ {t("victvs.remitBalanced")}</Notice>
                ) : (
                  <Notice tone="red" data-remit-difference={totals.difference}>
                    ⚠ {totals.difference > 0
                      ? t(counts && counts.balance > 0 ? "victvs.remitOverBalance" : "victvs.remitOver", { amount: usd(totals.difference) }) : t("victvs.remitShort", { amount: usd(-totals.difference) })}
                  </Notice>
                )
              ) : null}
              {counts && counts.missing > 0 ? <Notice tone="red">⚠ {t("victvs.remitMissing", { count: counts.missing })}</Notice> : null}
              {counts && counts.balance > 0 ? <Notice tone="amber">{t("victvs.remitBalance", { count: counts.balance })}</Notice> : null}
              {counts && counts.ambiguous > 0 ? <Notice tone="amber">{t("victvs.remitAmbiguous", { count: counts.ambiguous })}</Notice> : null}
              {counts && counts.paid > 0 ? <Notice tone="amber">{t("victvs.remitAlreadyPaid", { count: counts.paid })}</Notice> : null}
            </div>

            {review && review.rows.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs text-zinc-400">
                      <th className="w-8 py-1" />
                      <th className="py-1 pr-2 font-medium">{t("victvs.remitColRef")}</th>
                      <th className="py-1 pr-2 font-medium">{t("victvs.remitColSession")}</th>
                      <th className="py-1 pr-2 text-right font-medium">{t("common.amount")}</th>
                      <th className="py-1 font-medium" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--edge-soft)]">
                    {review.rows.flatMap((row) => {
                      const badgeFor = (state: RemittanceRowState) => <Badge tone={STATE_TONE[state]}>{t(STATE_KEY[state])}</Badge>;
                      const badge = badgeFor(row.state);
                      if (row.sessions.length === 0) {
                        return [
                          <tr key={row.ref} data-remit-row={row.state} className="bg-red-50/60 dark:bg-red-950/30">
                            <td className="py-2" />
                            <td className="py-2 pr-2 font-mono text-xs">{row.ref}</td>
                            <td className="py-2 pr-2 text-xs text-zinc-500">{t("victvs.remitNotFound")}</td>
                            <td className="py-2 pr-2" />
                            <td className="py-2 text-right">{badge}</td>
                          </tr>,
                        ];
                      }
                      return row.sessions.map((s, i) => {
                        // a balance row shows the session it's the rest of, which isn't what's being paid
                        const payable = s.status === "unpaid" && row.state !== "balance";
                        // two exams in one reference ("86836+86916-V3") read each session's own state
                        const shown = row.state === "unpaid" || row.state === "paid" ? (s.status === "paid" ? "paid" : "unpaid") : row.state;
                        return (
                          <tr
                            key={`${row.ref}-${s.id}`}
                            data-remit-row={row.state}
                            data-remit-session={s.sessionNo}
                            className={shown === "paid" || row.state === "balance" ? "opacity-60" : ""}
                          >
                            <td className="py-2">
                              <input
                                type="checkbox"
                                className="h-4 w-4 accent-teal-600"
                                checked={payable && chosen.has(s.id)}
                                disabled={!payable}
                                onChange={() => toggle(s.id)}
                                aria-label={row.ref}
                              />
                            </td>
                            <td className="py-2 pr-2 font-mono text-xs">{i === 0 ? row.ref : ""}</td>
                            <td className="py-2 pr-2">
                              <div className="flex flex-wrap items-center gap-1.5">
                                {row.state === "balance" ? <span className="text-xs text-zinc-500">{t("victvs.remitBalanceOf")}</span> : null}
                                <Badge tone={typeTone(s.sessionType)}>{s.sessionType || "—"}</Badge>
                                {s.sessionNo ? <span className="font-mono text-xs text-zinc-400">#{s.sessionNo}</span> : null}
                                <span className="text-xs text-zinc-500">{fmtDate(s.date)}</span>
                              </div>
                            </td>
                            <td className="py-2 pr-2 text-right tabular-nums">{row.state === "balance" ? "" : usd(s.amount)}</td>
                            <td className="py-2 text-right">{row.state === "ambiguous" || row.state === "balance" ? (i === 0 ? badge : null) : badgeFor(shown)}</td>
                          </tr>
                        );
                      });
                    })}
                  </tbody>
                </table>
              </div>
            ) : null}

            {review && review.unlisted.length > 0 ? (
              <SessionGroup
                tone={review.round === "second" ? "red" : "zinc"}
                attr="unlisted"
                title={t(review.round === "second" ? "victvs.remitUnlisted" : "victvs.remitUnlistedFirst", {
                  month: lastMonthLabel,
                  count: review.unlisted.length,
                  amount: usd(sumAmounts("USD", review.unlisted.map((s) => s.amount))),
                })}
                hint={t(review.round === "second" ? "victvs.remitUnlistedHint" : "victvs.remitUnlistedFirstHint")}
                sessions={review.unlisted}
                typeTone={typeTone}
              />
            ) : null}

            {review && review.upcoming.length > 0 ? (
              <SessionGroup
                tone="zinc"
                attr="upcoming"
                title={t("victvs.remitUpcoming", {
                  month: lastMonthLabel,
                  count: review.upcoming.length,
                  amount: usd(sumAmounts("USD", review.upcoming.map((s) => s.amount))),
                })}
                sessions={review.upcoming}
                typeTone={typeTone}
              />
            ) : null}

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--edge-soft)] pt-3">
              <div className="text-sm">
                <span className="font-semibold tabular-nums">{t("victvs.remitTicked", { count: chosenSessions.length, amount: usd(totals?.selected ?? 0) })}</span>
                {parsed.amount != null && !totals?.foreignCurrency ? (
                  <span className={`ml-2 text-xs ${totals?.balanced ? "text-green-600" : "text-red-600"}`}>
                    {t("victvs.remitOfPaid", { amount: usd(parsed.amount) })}
                  </span>
                ) : null}
              </div>
              <div className="flex gap-2">
                <Button onClick={reset}>{t("victvs.remitAgain")}</Button>
                <Button
                  variant="primary"
                  disabled={chosenSessions.length === 0}
                  onClick={() => {
                    onMarkPaid(chosenSessions, parsed);
                    reset();
                  }}
                >
                  {t("victvs.remitMarkPaid", { count: chosenSessions.length })}
                </Button>
              </div>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}

/** A folded list of sessions under a one-line summary: left out, or still to come. */
function SessionGroup({
  tone,
  attr,
  title,
  hint,
  sessions,
  typeTone,
}: {
  tone: "red" | "zinc";
  attr: "unlisted" | "upcoming";
  title: string;
  hint?: string;
  sessions: VictvsSession[];
  typeTone: (type: string) => "sky" | "green" | "amber" | "zinc";
}) {
  const { locale } = useI18n();
  const fmtDate = useFormatDate();
  const box =
    tone === "red"
      ? "border-red-200 bg-red-50/60 text-red-800 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300"
      : "border-[var(--edge-soft)] text-zinc-500";
  return (
    <details className={`rounded-lg border px-3 py-2 text-sm ${box}`} {...{ [`data-remit-${attr}`]: true }}>
      <summary className="cursor-pointer">
        {tone === "red" ? "⚠ " : ""}
        {title}
      </summary>
      {hint ? <p className="mt-1 text-xs opacity-80">{hint}</p> : null}
      <ul className="mt-2 space-y-1 text-zinc-700 dark:text-zinc-300">
        {[...sessions]
          .sort((a, b) => (a.date < b.date ? -1 : 1))
          .map((s) => (
            <li key={s.id} className="flex items-center gap-2 text-xs">
              <span className="w-24 text-zinc-500">{fmtDate(s.date)}</span>
              <Badge tone={typeTone(s.sessionType)}>{s.sessionType || "—"}</Badge>
              {s.sessionNo ? <span className="font-mono text-zinc-400">#{s.sessionNo}</span> : null}
              <span className="ml-auto tabular-nums">{formatAmount(s.amount, "USD", locale)}</span>
            </li>
          ))}
      </ul>
    </details>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <div className="text-xs text-zinc-500">{label}</div>
      <div className="font-semibold">{children}</div>
    </div>
  );
}

function Notice({ tone, children, ...rest }: { tone: "green" | "amber" | "red"; children: ReactNode } & Record<`data-${string}`, unknown>) {
  const tones = {
    green: "bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300",
    amber: "bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300",
    red: "bg-red-50 text-red-800 dark:bg-red-950/40 dark:text-red-300",
  } as const;
  return (
    <div className={`rounded-md px-3 py-2 ${tones[tone]}`} {...rest}>
      {children}
    </div>
  );
}
