"use client";

import { useState } from "react";
import { Button, Field, Input } from "@/components/ui";
import { Loan, Transaction } from "@/lib/data/types";
import { formatAmount } from "@/lib/domain/currencies";
import { loanWithPlan, PaymentPlan, planRows } from "@/lib/domain/debt";
import { KnownPaymentsError } from "@/lib/domain/knownPayments";
import { addMonthsClamped } from "@/lib/domain/recurrence";
import { useI18n } from "@/lib/i18n";
import { useFormatDate } from "@/lib/useFormatDate";

/**
 * A debt's payments written by hand, inside the Edit debt form (DebtModal):
 * what was borrowed and when, then each payment's day and amount, any number
 * of them. Paid payments are shown but stay as they are. "Fill in" lays out
 * N equal monthly payments for the ones not yet paid, to start from.
 *
 * The draft is the form's own (strings, as typed); toPaymentPlan turns it into
 * a LoanPatch.plan, and checkPlan says whether it works (lib/domain/debt.ts).
 */

export interface PlanDraft {
  principal: string;
  startDate: string;
  rows: { date: string; amount: string; paid: boolean }[];
}

/** The draft for a debt's plan as it stands. */
export function draftFromLoan(loan: Loan, transactions: readonly Transaction[]): PlanDraft {
  const rows = planRows(loan, transactions).map((r) => ({ date: r.date, amount: String(r.amount), paid: r.paid }));
  return {
    principal: String(loan.principal),
    startDate: loan.startDate,
    // a debt with no schedule yet ("when I can"): one payment a month on, for everything
    rows: rows.length > 0 ? rows : [{ date: loan.payoffDate ?? addMonthsClamped(loan.startDate, 1), amount: String(loan.principal), paid: false }],
  };
}

export function toPaymentPlan(draft: PlanDraft): PaymentPlan {
  return {
    principal: Number(draft.principal) || 0,
    startDate: draft.startDate,
    payments: draft.rows.map((r) => ({ date: r.date, amount: Number(r.amount) || 0 })),
  };
}

export function checkPlan(loan: Loan, draft: PlanDraft): { loan: Loan } | { error: KnownPaymentsError } {
  return loanWithPlan(loan, toPaymentPlan(draft));
}

export function PaymentPlanEditor({ loan, draft, onChange }: { loan: Loan; draft: PlanDraft; onChange: (next: PlanDraft) => void }) {
  const { t, locale } = useI18n();
  const fmtDate = useFormatDate();
  const money = (n: number) => formatAmount(n, loan.currency, locale);
  const paidCount = draft.rows.filter((r) => r.paid).length;
  const lastDate = draft.rows.at(-1)?.date || draft.startDate;
  const [fillCount, setFillCount] = useState("");
  const [fillAmount, setFillAmount] = useState("");
  const [fillFirst, setFillFirst] = useState("");

  const setRow = (i: number, patch: Partial<PlanDraft["rows"][number]>) =>
    onChange({ ...draft, rows: draft.rows.map((r, j) => (j === i ? { ...r, ...patch } : r)) });
  const add = () => {
    const last = draft.rows.at(-1);
    onChange({
      ...draft,
      rows: [...draft.rows, { date: addMonthsClamped(lastDate, 1), amount: last?.amount ?? draft.principal, paid: false }],
    });
  };
  const remove = (i: number) => onChange({ ...draft, rows: draft.rows.filter((_, j) => j !== i) });
  const fill = () => {
    const count = Math.max(0, Math.round(Number(fillCount) || 0));
    const first = fillFirst || addMonthsClamped(draft.rows.filter((r) => r.paid).at(-1)?.date ?? draft.startDate, 1);
    if (count <= 0 || !(Number(fillAmount) > 0)) return;
    const paid = draft.rows.filter((r) => r.paid);
    const rest = Array.from({ length: count }, (_, i) => ({ date: addMonthsClamped(first, i), amount: fillAmount, paid: false }));
    onChange({ ...draft, rows: [...paid, ...rest] });
  };

  const result = checkPlan(loan, draft);
  const total = draft.rows.reduce((s, r) => s + (Number(r.amount) || 0), 0);
  const interest = total - (Number(draft.principal) || 0);
  const lent = loan.direction === "lent";

  return (
    <div className="space-y-3 rounded-lg border border-[var(--edge-soft)] p-3" data-payplan-editor>
      <p className="text-xs text-zinc-500">
        {t("debts.planHint")} {paidCount > 0 ? t("debts.planHintPaid") : null}
      </p>
      <div className="grid grid-cols-2 gap-3">
        <Field label={`${t("debts.planBorrowed")} (${loan.currency})`}>
          <Input
            type="number"
            step="any"
            min="0"
            required
            inputMode="decimal"
            value={draft.principal}
            onChange={(e) => onChange({ ...draft, principal: e.target.value })}
            data-payplan-principal
          />
        </Field>
        <Field label={lent ? t("debts.dateLent") : t("debts.planBorrowedOn")}>
          <Input type="date" required value={draft.startDate} onChange={(e) => onChange({ ...draft, startDate: e.target.value })} data-payplan-start />
        </Field>
      </div>

      <ol className="space-y-1.5" data-payplan-rows>
        {draft.rows.map((r, i) => (
          <li key={i} className="flex items-center gap-2 text-sm" data-payplan-row={i + 1} data-payplan-paid={r.paid || undefined}>
            <span className="w-6 shrink-0 text-right text-xs tabular-nums text-zinc-400">{i + 1}</span>
            {r.paid ? (
              <span className="flex flex-1 items-center justify-between gap-2 text-zinc-400">
                <span>
                  <span aria-label={t("debts.planPaid")}>✓ </span>
                  {fmtDate(r.date)}
                </span>
                <span className="tabular-nums">{money(Number(r.amount) || 0)}</span>
              </span>
            ) : (
              <>
                <div className="min-w-0 flex-1">
                  <Input
                    type="date"
                    required
                    aria-label={`${t("debts.planPaymentN", { n: i + 1 })} · ${t("common.date")}`}
                    value={r.date}
                    onChange={(e) => setRow(i, { date: e.target.value })}
                  />
                </div>
                <div className="w-32 shrink-0">
                  <Input
                    type="number"
                    step="any"
                    min="0"
                    required
                    inputMode="decimal"
                    aria-label={`${t("debts.planPaymentN", { n: i + 1 })} · ${t("debts.amount")}`}
                    value={r.amount}
                    onChange={(e) => setRow(i, { amount: e.target.value })}
                  />
                </div>
                <button
                  type="button"
                  className="shrink-0 rounded px-1.5 py-1 text-zinc-400 hover:bg-[var(--edge-soft)] hover:text-red-600 disabled:opacity-30"
                  aria-label={t("debts.planRemove", { n: i + 1 })}
                  disabled={draft.rows.length <= 1}
                  onClick={() => remove(i)}
                >
                  ×
                </button>
              </>
            )}
          </li>
        ))}
      </ol>
      <div className="flex justify-start">
        <Button type="button" variant="ghost" onClick={add} data-payplan-add>
          + {t("debts.planAdd")}
        </Button>
      </div>

      <details className="text-sm">
        <summary className="cursor-pointer text-xs text-zinc-500">{t("debts.planFill")}…</summary>
        <div className="mt-2 grid grid-cols-3 gap-2">
          <Field label={t("debts.planFillCount")}>
            <Input type="number" min="1" step="1" value={fillCount} onChange={(e) => setFillCount(e.target.value)} data-payplan-fill-count />
          </Field>
          <Field label={t("debts.planFillAmount")}>
            <Input type="number" min="0" step="any" inputMode="decimal" value={fillAmount} onChange={(e) => setFillAmount(e.target.value)} data-payplan-fill-amount />
          </Field>
          <Field label={t("debts.planFillFirst")}>
            <Input type="date" value={fillFirst} onChange={(e) => setFillFirst(e.target.value)} data-payplan-fill-first />
          </Field>
        </div>
        <div className="mt-2 flex justify-end">
          <Button type="button" onClick={fill} disabled={!(Number(fillCount) > 0) || !(Number(fillAmount) > 0)} data-payplan-fill>
            {t("debts.planFill")}
          </Button>
        </div>
      </details>

      {"error" in result ? (
        <p className="text-sm text-red-600 dark:text-red-400" data-payplan-error>
          {result.error === "belowPrincipal"
            ? t("debts.knownBelow", { total: money(total), amount: money(Number(draft.principal) || 0) })
            : result.error === "badDates"
              ? t("debts.planBadDates")
              : t("debts.knownMissing")}
        </p>
      ) : (
        <p className="text-xs text-zinc-500" data-payplan-summary>
          {interest > 0.005
            ? t("debts.planSummary", {
                count: draft.rows.length,
                total: money(total),
                interest: money(interest),
                rate: result.loan.monthlyRatePct.toLocaleString(locale, { maximumFractionDigits: 3 }),
              })
            : t("debts.planSummaryFree", { count: draft.rows.length, total: money(total) })}
        </p>
      )}
    </div>
  );
}
