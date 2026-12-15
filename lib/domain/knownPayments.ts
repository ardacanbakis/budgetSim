import { Currency } from "./currencies";
import { buildSchedule, monthsBetween, ScheduleResult } from "./loanSchedule";
import { fromMinor, sumAmounts, toMinor } from "./money";

/**
 * A debt entered from its paperwork: you know what was borrowed and what each
 * payment is, not the rate. Banks round their own way, so a rate typed in
 * rarely reproduces their numbers to the kuruş. Here the payments come first
 * and the rate is worked out from them.
 *
 * It's saved as a `custom` schedule (lib/domain/loanSchedule.ts). That engine
 * takes every payment as given except the last, which it works out from what's
 * still owed at the rate, keeping the paper's when the two differ only by
 * rounding. So the rate saved with it is one that brings the last payment
 * within that rounding.
 */

/** A total split into `count` payments in minor units; whatever doesn't divide goes on the last. */
export function splitTotal(total: number, count: number, currency: Currency): number[] {
  const n = Math.floor(count);
  if (n <= 0 || !(total > 0)) return [];
  const minor = toMinor(total, currency);
  const each = Math.floor(minor / n);
  const out = Array.from({ length: n }, () => fromMinor(each, currency));
  out[n - 1] = fromMinor(minor - each * (n - 1), currency);
  return out;
}

/** The same payment `count` times. */
export function levelPayments(payment: number, count: number, currency: Currency): number[] {
  const n = Math.floor(count);
  if (n <= 0 || !(payment > 0)) return [];
  const each = fromMinor(toMinor(payment, currency), currency);
  return Array.from({ length: n }, () => each);
}

/**
 * The monthly rate, in percent, at which these payments (one a month, the first
 * a month after borrowing) exactly repay the principal: the loan's internal
 * rate of return. 0 when they add up to no more than was borrowed.
 */
export function impliedMonthlyRatePct(principal: number, payments: readonly number[], times?: readonly number[]): number {
  if (!(principal > 0) || payments.length === 0) return 0;
  const total = payments.reduce((s, p) => s + p, 0);
  if (total <= principal) return 0;
  // when each payment falls, in months after borrowing: 1, 2, 3… unless given
  const at = (i: number) => times?.[i] ?? i + 1;
  const owed = (r: number) => payments.reduce((s, p, i) => s + p / Math.pow(1 + r, at(i)), 0) - principal;
  // what the payments are worth today falls as the rate rises: bisect
  let lo = 0;
  let hi = 1;
  while (owed(hi) > 0 && hi < 1e6) hi *= 2;
  for (let k = 0; k < 200; k++) {
    const mid = (lo + hi) / 2;
    if (owed(mid) > 0) lo = mid;
    else hi = mid;
  }
  return ((lo + hi) / 2) * 100;
}

export type KnownPaymentsError = "noPayments" | "belowPrincipal" | "badDates";

export interface KnownPaymentsPlan {
  payments: number[];
  total: number;
  totalInterest: number;
  /** the rate saved with the debt, as short as still reproduces the payments */
  monthlyRatePct: number;
  /** compounded over a year, for comparing offers */
  annualPct: number;
  /** what the debt plans once saved: every row's date and payment */
  schedule: ScheduleResult;
  /** false when no rate makes the last planned payment the one given (it then differs by a kuruş or so) */
  exact: boolean;
}

function customSchedule(
  principal: number,
  payments: readonly number[],
  ratePct: number,
  startDate: string,
  currency: Currency,
  dates?: readonly string[] | null
): ScheduleResult {
  return buildSchedule({
    kind: "custom",
    principal,
    monthlyRatePct: ratePct,
    termMonths: payments.length,
    startDate,
    currency,
    kkdfPct: 0,
    bsmvPct: 0,
    customInstalments: [...payments],
    customDates: dates ? [...dates] : null,
  });
}

/**
 * The plan for these payments: the rate that makes the saved schedule repeat
 * them exactly. The shortest one is preferred (5.563 over 5.5629985…), because
 * the rate is shown as it's stored.
 */
export function planKnownPayments(input: {
  principal: number;
  payments: readonly number[];
  startDate: string;
  currency: Currency;
  /**
   * the day each payment falls, when they don't fall monthly from a month
   * after borrowing; each after the one before, and after `startDate`
   */
  dates?: readonly string[] | null;
}): { plan: KnownPaymentsPlan } | { error: KnownPaymentsError } {
  const { principal, payments, startDate, currency } = input;
  const dates = input.dates && input.dates.length > 0 ? input.dates : null;
  if (!(principal > 0) || payments.length === 0 || payments.some((p) => !(p > 0))) return { error: "noPayments" };
  if (dates && (dates.length !== payments.length || dates.some((d, i) => !d || d <= (i === 0 ? startDate : dates[i - 1])))) return { error: "badDates" };
  const total = sumAmounts(currency, [...payments]);
  if (toMinor(total, currency) < toMinor(principal, currency)) return { error: "belowPrincipal" };

  const last = toMinor(payments[payments.length - 1], currency);
  const lands = (ratePct: number) => toMinor(customSchedule(principal, payments, ratePct, startDate, currency, dates).rows.at(-1)?.payment ?? 0, currency) === last;
  const irr = impliedMonthlyRatePct(principal, payments, dates ? dates.map((d) => monthsBetween(startDate, d)) : undefined);

  let ratePct = irr;
  let exact = lands(irr);
  if (toMinor(total, currency) === toMinor(principal, currency)) {
    ratePct = 0;
    exact = lands(0);
  } else {
    // the fewest decimals that still land on the last payment, nearest the true rate first
    search: for (let decimals = 2; decimals <= 10; decimals++) {
      const step = 10 ** -decimals;
      const center = Math.round(irr / step);
      for (let k = 0; k <= 3; k++) {
        for (const c of k === 0 ? [center] : [center - k, center + k]) {
          const candidate = Number((c * step).toFixed(decimals));
          if (candidate > 0 && lands(candidate)) {
            ratePct = candidate;
            exact = true;
            break search;
          }
        }
      }
    }
  }

  const schedule = customSchedule(principal, payments, ratePct, startDate, currency, dates);
  return {
    plan: {
      payments: [...payments],
      total,
      totalInterest: fromMinor(toMinor(total, currency) - toMinor(principal, currency), currency),
      monthlyRatePct: ratePct,
      annualPct: (Math.pow(1 + ratePct / 100, 12) - 1) * 100,
      schedule,
      exact,
    },
  };
}
