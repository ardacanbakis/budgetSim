import { Currency } from "./currencies";
import { monthlyInstallment, ScheduleRow } from "./loan";
import { roundTo, toMinor } from "./money";
import { addMonthsClamped } from "./recurrence";

/**
 * Loan repayment schedules, beyond the equal-installment case.
 *
 * A Turkish consumer loan is not just principal and interest. Two levies ride
 * on the interest portion of every payment — KKDF (Kaynak Kullanımını
 * Destekleme Fonu) and BSMV (Banka ve Sigorta Muameleleri Vergisi) — and they
 * are why the installment your bank quotes is always higher than a plain
 * annuity calculator says. Leaving them out does not make the model simpler,
 * it makes it wrong by about a quarter of the interest.
 *
 * Commercial loans pay BSMV but not KKDF, which is why both are parameters
 * rather than constants.
 */

export const SCHEDULE_KINDS = [
  "annuity",
  "equalPrincipal",
  "interestOnly",
  "zeroInterest",
  "custom",
] as const;
/**
 * The simulator's kinds, and lumpSum: a debt repaid in one payment on
 * `payoffDate` (a friend's loan, mostly), with simple interest when it has a
 * rate. Without a date ("when I can") it has no schedule yet.
 */
export type ScheduleKind = (typeof SCHEDULE_KINDS)[number] | "lumpSum";

/** Statutory rates as they stand for consumer loans; both are parameters. */
export const KKDF_CONSUMER_PCT = 15;
export const BSMV_CONSUMER_PCT = 10;

export interface ScheduleInput {
  kind: ScheduleKind;
  principal: number;
  /** monthly interest rate in percent, the way Turkish banks quote it */
  monthlyRatePct: number;
  termMonths: number;
  /**
   * yyyy-mm-dd the loan is drawn. The first installment falls one month later,
   * which is both the Turkish convention and what the existing annuity engine
   * already does — changing it would silently shift every tracked loan.
   */
  startDate: string;
  currency: Currency;
  /** percentage of the interest, not of the payment */
  kkdfPct: number;
  bsmvPct: number;
  /**
   * For `custom`: the installments you were actually given, in order. The
   * point of this kind is that some credit products do not follow any formula
   * worth reverse-engineering — you have the paper, so you type what it says.
   */
  customInstalments?: number[];
  /**
   * For `custom`: the day each payment falls due, when the paperwork doesn't
   * follow "a month after borrowing, then monthly" (a grace period, a skipped
   * month). Interest runs for however long each gap is, so a first payment
   * two months out carries two months of it. Without dates, row n falls n
   * months after `startDate`.
   */
  customDates?: string[] | null;
  /** For `lumpSum`: the day it's repaid; none = no schedule yet. */
  payoffDate?: string | null;
}

export interface TaxedScheduleRow extends ScheduleRow {
  /** KKDF + BSMV charged this period */
  taxes: number;
}

export interface ScheduleResult {
  rows: TaxedScheduleRow[];
  /** the first payment; equal to every payment only for level schedules */
  installment: number;
  totalPaid: number;
  totalInterest: number;
  totalTaxes: number;
  /** true when every installment is the same, which is what lets a loan be
   * represented as a single recurring template rather than dated rows */
  level: boolean;
}

/**
 * The multiplier taxes apply to interest. KKDF and BSMV are both levied on the
 * interest amount, not on each other, so they add rather than compound.
 */
export function taxMultiplier(kkdfPct: number, bsmvPct: number): number {
  return 1 + kkdfPct / 100 + bsmvPct / 100;
}

/**
 * The installment for a taxed annuity.
 *
 * Taxes ride on the interest, and the interest depends on the outstanding
 * balance, which depends on how much of each payment cleared principal — so
 * the rate that actually amortises the loan is the quoted rate grossed up by
 * the levies. That substitution is exact, not an approximation: a loan at
 * 2.89%/month with KKDF and BSMV amortises precisely as an untaxed loan at
 * 2.89 × 1.25 = 3.6125%/month.
 */
export function effectiveMonthlyRate(monthlyRatePct: number, kkdfPct: number, bsmvPct: number): number {
  return monthlyRatePct * taxMultiplier(kkdfPct, bsmvPct);
}

function emptyResult(): ScheduleResult {
  return { rows: [], installment: 0, totalPaid: 0, totalInterest: 0, totalTaxes: 0, level: true };
}

/**
 * Build the repayment schedule.
 *
 * Every kind shares the same bookkeeping: interest accrues on what is still
 * outstanding, taxes accrue on that interest, and whatever is left of the
 * payment clears principal. Only the rule for "how big is this payment"
 * differs, which is why they live in one function rather than five.
 */
export function buildSchedule(input: ScheduleInput): ScheduleResult {
  if (input.kind === "lumpSum") return lumpSum(input);
  const term = Math.max(0, Math.floor(input.termMonths));
  const { currency, principal } = input;
  if (term <= 0 || !(principal > 0)) return emptyResult();

  const r = input.kind === "zeroInterest" ? 0 : input.monthlyRatePct / 100;
  const taxRate = input.kind === "zeroInterest" ? 0 : (input.kkdfPct + input.bsmvPct) / 100;

  // For an annuity the level payment has to be solved against the grossed-up
  // rate; every other kind derives its payment from the balance directly.
  const grossedRate = r * (1 + taxRate);
  const levelPayment =
    input.kind === "annuity"
      ? roundTo(monthlyInstallment(principal, grossedRate * 100, term), currency)
      : input.kind === "zeroInterest"
        ? roundTo(principal / term, currency)
        : 0;

  // custom dates: each row runs from the one before it (the first from the
  // start), for however many months that is, part months included
  const dates = input.kind === "custom" && input.customDates && input.customDates.length >= term ? input.customDates : null;
  const dateOf = (n: number) => (dates ? dates[n - 1] : addMonthsClamped(input.startDate, n));
  const periodRate = (n: number) => (dates ? Math.pow(1 + r, monthsBetween(n === 1 ? input.startDate : dates[n - 2], dates[n - 1])) - 1 : r);

  const rows: TaxedScheduleRow[] = [];
  let remaining = principal;
  let totalPaid = 0;
  let totalInterest = 0;
  let totalTaxes = 0;

  for (let n = 1; n <= term; n++) {
    const isLast = n === term;
    let interest = roundTo(remaining * periodRate(n), currency);
    const taxes = roundTo(interest * taxRate, currency);

    let principalPart: number;
    if (input.kind === "custom") {
      const given = input.customInstalments?.[n - 1] ?? 0;
      // whatever the payment does not spend on interest and taxes reduces the
      // balance; a payment smaller than the carrying cost lets it grow, which
      // is a real thing some products do and worth showing rather than hiding
      principalPart = roundTo(given - interest - taxes, currency);
      if (isLast) {
        principalPart = roundTo(remaining, currency);
        // the paper's last payment, when the computed one differs from it only
        // by rounding (a kuruş a payment at most): the interest takes the difference
        const adjusted = roundTo(given - principalPart - taxes, currency);
        const drift = Math.abs(toMinor(given, currency) - toMinor(principalPart + interest + taxes, currency));
        if (given > 0 && adjusted >= 0 && drift <= term) interest = adjusted;
      }
    } else if (input.kind === "interestOnly") {
      principalPart = isLast ? roundTo(remaining, currency) : 0;
    } else if (input.kind === "equalPrincipal") {
      principalPart = isLast ? roundTo(remaining, currency) : roundTo(principal / term, currency);
    } else {
      // annuity and zero-interest both aim at a level payment; the final row
      // absorbs the rounding so the balance lands exactly on zero
      principalPart = isLast
        ? roundTo(remaining, currency)
        : roundTo(levelPayment - interest - taxes, currency);
    }

    const payment = roundTo(principalPart + interest + taxes, currency);
    remaining = roundTo(remaining - principalPart, currency);
    totalPaid = roundTo(totalPaid + payment, currency);
    totalInterest = roundTo(totalInterest + interest, currency);
    totalTaxes = roundTo(totalTaxes + taxes, currency);

    rows.push({
      n,
      date: dateOf(n),
      payment,
      interest,
      principalPart,
      remaining,
      taxes,
    });
  }

  const amounts = rows.map((row) => row.payment);
  const level = amounts.every((a) => a === amounts[0]);

  return {
    rows,
    installment: amounts[0] ?? 0,
    totalPaid,
    totalInterest,
    totalTaxes,
    level,
  };
}

/**
 * Months from one date to another, part months as days of 30: the 16th of
 * November to the 16th of January is 2, to the 1st of December about 0.5.
 * Never negative.
 */
export function monthsBetween(from: string, to: string): number {
  const [fy, fm, fd] = from.split("-").map(Number);
  const [ty, tm, td] = to.split("-").map(Number);
  return Math.max(0, (ty - fy) * 12 + (tm - fm) + (td - fd) / 30);
}

/** Whole months from one date to another, at least one: a debt repaid in the month it's taken still ran a month. */
function monthsFor(from: string, to: string): number {
  const [fy, fm, fd] = from.split("-").map(Number);
  const [ty, tm, td] = to.split("-").map(Number);
  const months = (ty - fy) * 12 + (tm - fm) - (td < fd ? 1 : 0);
  return Math.max(1, months);
}

/** One payment on the payoff date: what was borrowed, plus simple interest at the monthly rate for the months it ran. */
function lumpSum(input: ScheduleInput): ScheduleResult {
  const { currency, principal, payoffDate } = input;
  if (!payoffDate || !(principal > 0)) return emptyResult();
  const months = monthsFor(input.startDate, payoffDate);
  const interest = roundTo((principal * Math.max(0, input.monthlyRatePct)) / 100 * months, currency);
  const payment = roundTo(principal + interest, currency);
  return {
    rows: [{ n: 1, date: payoffDate, payment, interest, principalPart: principal, remaining: 0, taxes: 0 }],
    installment: payment,
    totalPaid: payment,
    totalInterest: interest,
    totalTaxes: 0,
    level: true,
  };
}

/**
 * The all-in annual cost, compounded — what you would compare between offers.
 * Includes the levies, because a rate quoted before tax is not a price.
 */
export function effectiveAnnualPct(input: ScheduleInput): number {
  if (input.kind === "zeroInterest") return 0;
  const monthly = effectiveMonthlyRate(input.monthlyRatePct, input.kkdfPct, input.bsmvPct) / 100;
  return (Math.pow(1 + monthly, 12) - 1) * 100;
}
