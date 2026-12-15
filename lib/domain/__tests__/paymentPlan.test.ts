import { describe, expect, it } from "vitest";
import { Loan, Transaction } from "@/lib/data/types";
import { loanProgress, loanWithPlan, paidOffDebts, planRows, replanFromPlan, withDebtDefaults } from "../debt";
import { buildSchedule } from "../loanSchedule";

const base: Loan = withDebtDefaults({
  id: "L",
  name: "Tansu Garanti",
  kind: "other",
  currency: "TRY",
  principal: 25000,
  monthlyRatePct: 5.563,
  termMonths: 3,
  startDate: "2026-11-16",
  installment: 9277.22,
  scheduleKind: "custom",
  kkdfPct: 0,
  bsmvPct: 0,
  customInstalments: [9277.22, 9277.22, 9277.23],
  recurringTemplateId: null,
  payAccountId: "A",
  createdAt: "",
});

const tx = (over: Partial<Transaction>): Transaction =>
  ({
    id: Math.random().toString(36),
    accountId: "A",
    direction: "expense",
    categoryId: null,
    amount: 0,
    status: "planned",
    dueDate: "2026-12-16",
    completedAt: null,
    description: "",
    fxSnapshot: null,
    transferGroupId: null,
    transferMarketRate: null,
    recurringTemplateId: null,
    loanId: "L",
    victvsPayoutId: null,
    purchaseId: null,
    legacy: false,
    adjustment: false,
    createdAt: "",
    ...over,
  }) as Transaction;

describe("a payment plan written by hand", () => {
  const plan = {
    principal: 25000,
    startDate: "2026-11-16",
    payments: [
      { date: "2027-02-16", amount: 13915.84 },
      { date: "2027-01-16", amount: 13915.84 },
    ],
  };

  it("keeps the payments and their days exactly, with a grace period", () => {
    const r = loanWithPlan(base, plan);
    if ("error" in r) throw new Error(r.error);
    const { loan } = r;
    expect(loan.customDates).toEqual(["2027-01-16", "2027-02-16"]);
    expect(loan.termMonths).toBe(2);
    const p = loanProgress(loan, []);
    expect(p.schedule.rows.map((row) => [row.date, row.payment])).toEqual([
      ["2027-01-16", 13915.84],
      ["2027-02-16", 13915.84],
    ]);
    expect(p.total).toBe(27831.68);
    expect(p.remaining).toBe(25000);
    expect(p.endDate).toBe("2027-02-16");
    expect(p.schedule.rows.at(-1)?.remaining).toBe(0);
    // two months of interest before the first payment
    expect(p.schedule.rows[0].interest).toBeGreaterThan(p.schedule.rows[1].interest * 1.5);
  });

  it("replaces every planned row with the new ones", () => {
    const { loan } = loanWithPlan(base, plan) as { loan: Loan };
    const rows = [tx({ dueDate: "2026-12-16", amount: 9277.22 }), tx({ dueDate: "2027-01-16", amount: 9277.22 }), tx({ dueDate: "2027-02-16", amount: 9277.23 })];
    const next = replanFromPlan(loan, rows);
    expect(next.remove).toHaveLength(3);
    expect(next.add).toEqual([
      { dueDate: "2027-01-16", amount: 13915.84, description: "Tansu Garanti 1/2" },
      { dueDate: "2027-02-16", amount: 13915.84, description: "Tansu Garanti 2/2" },
    ]);
  });

  it("keeps paid rows and plans only the rest", () => {
    const { loan } = loanWithPlan(base, plan) as { loan: Loan };
    const rows = [tx({ dueDate: "2027-01-16", amount: 13915.84, status: "completed", completedAt: "x" })];
    expect(replanFromPlan(loan, rows).add.map((a) => a.dueDate)).toEqual(["2027-02-16"]);
    expect(planRows(loan, rows).map((r) => r.paid)).toEqual([true, false]);
  });

  it("monthly payments save without dates", () => {
    const r = loanWithPlan(base, { principal: 1000, startDate: "2026-01-10", payments: [{ date: "2026-02-10", amount: 500 }, { date: "2026-03-10", amount: 500 }] });
    if ("error" in r) throw new Error(r.error);
    expect(r.loan.customDates).toBeNull();
    expect(r.loan.monthlyRatePct).toBe(0);
  });

  it("refuses payments that don't cover what was borrowed, or a payment on the day it was borrowed", () => {
    expect(loanWithPlan(base, { ...plan, payments: [{ date: "2027-01-16", amount: 100 }] })).toEqual({ error: "belowPrincipal" });
    expect(loanWithPlan(base, { ...plan, payments: [{ date: "2026-11-16", amount: 30000 }] })).toEqual({ error: "badDates" });
  });

  it("a schedule without dates is as before", () => {
    const input = { kind: "custom" as const, principal: 25000, monthlyRatePct: 5.563, termMonths: 3, startDate: "2026-11-16", currency: "TRY" as const, kkdfPct: 0, bsmvPct: 0, customInstalments: [9277.22, 9277.22, 9277.23] };
    expect(buildSchedule({ ...input, customDates: null })).toEqual(buildSchedule(input));
  });
});

describe("paid-off debts", () => {
  it("lists a debt repaid in full, newest first, and not one still owed", () => {
    const done = withDebtDefaults({ ...base, id: "D", scheduleKind: "zeroInterest", monthlyRatePct: 0, principal: 200, termMonths: 2, customInstalments: null });
    const open = { ...done, id: "O" };
    const rows = [
      tx({ loanId: "D", amount: 100, status: "completed", completedAt: "x", dueDate: "2026-02-01" }),
      tx({ loanId: "D", amount: 100, status: "completed", completedAt: "x", dueDate: "2026-03-01" }),
      tx({ loanId: "O", amount: 100, status: "completed", completedAt: "x", dueDate: "2026-02-01" }),
    ];
    const list = paidOffDebts([done, open], rows);
    expect(list.map((d) => d.loan.id)).toEqual(["D"]);
    expect(list[0]).toMatchObject({ paidAmount: 200, endDate: "2026-03-01" });
  });
});
