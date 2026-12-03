import { describe, expect, it } from "vitest";
import { impliedMonthlyRatePct, levelPayments, planKnownPayments, splitTotal } from "../knownPayments";

describe("splitTotal", () => {
  it("splits to the kuruş with what doesn't divide on the last payment", () => {
    expect(splitTotal(27831.67, 3, "TRY")).toEqual([9277.22, 9277.22, 9277.23]);
    expect(splitTotal(25000, 3, "TRY")).toEqual([8333.33, 8333.33, 8333.34]);
    expect(splitTotal(1000, 4, "TRY")).toEqual([250, 250, 250, 250]);
    expect(splitTotal(0.05, 3, "TRY")).toEqual([0.01, 0.01, 0.03]);
    expect(splitTotal(100, 0, "TRY")).toEqual([]);
    expect(splitTotal(0, 3, "TRY")).toEqual([]);
  });
});

describe("levelPayments", () => {
  it("repeats one payment, rounded to the currency", () => {
    expect(levelPayments(9277.224, 3, "TRY")).toEqual([9277.22, 9277.22, 9277.22]);
    expect(levelPayments(100, 0, "TRY")).toEqual([]);
  });
});

describe("impliedMonthlyRatePct", () => {
  it("is the rate at which the payments repay what was borrowed", () => {
    expect(impliedMonthlyRatePct(25000, [9277.22, 9277.22, 9277.23])).toBeCloseTo(5.563, 3);
    expect(impliedMonthlyRatePct(1000, [1100])).toBeCloseTo(10, 8);
    expect(impliedMonthlyRatePct(1000, [500, 500])).toBe(0);
  });
});

describe("planKnownPayments", () => {
  it("25,000 borrowed on 16 Nov, repaid as 27,831.67 in 3: the payments to the kuruş, first on 16 Dec", () => {
    const result = planKnownPayments({ principal: 25000, payments: splitTotal(27831.67, 3, "TRY"), startDate: "2026-11-16", currency: "TRY" });
    if ("error" in result) throw new Error(result.error);
    const { plan } = result;
    expect(plan.exact).toBe(true);
    expect(plan.total).toBe(27831.67);
    expect(plan.totalInterest).toBe(2831.67);
    // short enough to show as it's stored
    expect(plan.monthlyRatePct).toBe(5.563);
    expect(plan.schedule.rows.map((r) => [r.date, r.payment])).toEqual([
      ["2026-12-16", 9277.22],
      ["2027-01-16", 9277.22],
      ["2027-02-16", 9277.23],
    ]);
    expect(plan.schedule.rows.at(-1)?.remaining).toBe(0);
    expect(plan.schedule.totalPaid).toBe(27831.67);
  });

  it("totals that round, and payments that aren't level, are kept as given", () => {
    for (const [principal, payments] of [
      [10000, splitTotal(12345.67, 7, "TRY")],
      [50000, splitTotal(61234.01, 12, "TRY")],
      [1000, [400, 350.5, 312.12]],
      [7000, splitTotal(7000.02, 3, "TRY")],
    ] as const) {
      const result = planKnownPayments({ principal, payments, startDate: "2026-01-31", currency: "TRY" });
      if ("error" in result) throw new Error(result.error);
      expect(result.plan.exact).toBe(true);
      expect(result.plan.schedule.rows.map((r) => r.payment)).toEqual(payments);
      expect(result.plan.schedule.rows.at(-1)?.remaining).toBe(0);
    }
  });

  it("no interest: the total is what was borrowed, at 0%", () => {
    const result = planKnownPayments({ principal: 25000, payments: splitTotal(25000, 3, "TRY"), startDate: "2026-11-16", currency: "TRY" });
    if ("error" in result) throw new Error(result.error);
    expect(result.plan).toMatchObject({ monthlyRatePct: 0, totalInterest: 0, exact: true });
    expect(result.plan.schedule.rows.map((r) => r.payment)).toEqual([8333.33, 8333.33, 8333.34]);
  });

  it("refuses a total below what was borrowed, and missing payments", () => {
    expect(planKnownPayments({ principal: 25000, payments: splitTotal(24000, 3, "TRY"), startDate: "2026-11-16", currency: "TRY" })).toEqual({ error: "belowPrincipal" });
    expect(planKnownPayments({ principal: 25000, payments: [], startDate: "2026-11-16", currency: "TRY" })).toEqual({ error: "noPayments" });
    expect(planKnownPayments({ principal: 25000, payments: [10000, 0, 20000], startDate: "2026-11-16", currency: "TRY" })).toEqual({ error: "noPayments" });
  });
});
