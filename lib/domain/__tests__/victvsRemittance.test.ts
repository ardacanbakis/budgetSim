import { describe, expect, it } from "vitest";
import { VictvsSession } from "@/lib/data/types";
import { endOfPreviousMonth, matchRef, parseRemittance, parseRemittanceAmount, remittanceTotals, reviewRemittance } from "../victvsRemittance";

const EMAIL = `Good evening,

Please see below remittance for contract work:

Session Number:              CIPSNov26-39677 / CIPSNov26-40311 / CIPSNov26-40339 / CIPSNov26-40378 / CIPSNov26-40486 / CIPSNov26-40504 / CIPSNov26-40529 / CIPSRIWEB-NOV26-ACAN / UATSpectre1B-ACAN-BAL / 87530-online / CIPSNov26-40136 / CIPSNov26-41016 / CIPSNov26-40185 / CIPSNov26-40307

Payment Amount:           622.50 USD

Payment Date:                  30 Nov 2026
`;

let seq = 0;
function session(sessionNo: string, amount: number, overrides: Partial<VictvsSession> = {}): VictvsSession {
  seq += 1;
  return {
    id: `s${seq}`,
    date: "2026-11-10",
    sessionType: "CIPS OR",
    sessionNo,
    amount,
    status: "unpaid",
    payoutId: null,
    notes: "",
    source: "manual",
    createdAt: "2026-11-01T09:00:00.000Z",
    ...overrides,
  };
}

describe("parseRemittance", () => {
  it("reads the session numbers, amount, currency and date from the email", () => {
    const parsed = parseRemittance(EMAIL);
    expect(parsed.refs).toHaveLength(14);
    expect(parsed.refs[0]).toBe("CIPSNov26-39677");
    expect(parsed.refs).toContain("CIPSRIWEB-NOV26-ACAN");
    expect(parsed.refs).toContain("UATSpectre1B-ACAN-BAL");
    expect(parsed.refs).toContain("87530-online");
    expect(parsed.refs.at(-1)).toBe("CIPSNov26-40307");
    expect(parsed.amount).toBe(622.5);
    expect(parsed.currency).toBe("USD");
    expect(parsed.paymentDate).toBe("2026-11-30");
  });

  it("follows numbers that wrap onto the next line, and drops repeats", () => {
    const parsed = parseRemittance("Session Number: 111111 / 222222 /\n 333333 / 111111\nPayment Amount: 90 USD\nPayment Date: 16 Dec 2026");
    expect(parsed.refs).toEqual(["111111", "222222", "333333"]);
    expect(parsed.paymentDate).toBe("2026-12-16");
  });

  it("finds a slash list even without the label", () => {
    expect(parseRemittance("CIPSNov26-1001 / CIPSNov26-1002").refs).toEqual(["CIPSNov26-1001", "CIPSNov26-1002"]);
  });

  it("leaves the amount and date null when the email doesn't have them", () => {
    const parsed = parseRemittance("Session Number: 40001");
    expect(parsed.amount).toBeNull();
    expect(parsed.paymentDate).toBeNull();
    expect(parsed.currency).toBeNull();
  });
});

describe("parseRemittanceAmount", () => {
  it("handles cents and thousands separators either way round", () => {
    expect(parseRemittanceAmount("622.50 USD")).toBe(622.5);
    expect(parseRemittanceAmount("1,622.50")).toBe(1622.5);
    expect(parseRemittanceAmount("1.622,50")).toBe(1622.5);
    expect(parseRemittanceAmount("1,622")).toBe(1622);
    expect(parseRemittanceAmount("$ 60")).toBe(60);
    expect(parseRemittanceAmount("USD")).toBeNull();
  });
});

describe("matchRef", () => {
  it("matches the full reference, or the exam number inside it, either way round", () => {
    const full = session("CIPSNov26-40311", 37.5);
    const bare = session("39677", 37.5);
    const online = session("87530", 60);
    const all = [full, bare, online];
    expect(matchRef("CIPSNov26-40311", all)).toEqual([full]);
    expect(matchRef("CIPSNov26-39677", all)).toEqual([bare]);
    expect(matchRef("87530-online", all)).toEqual([online]);
    expect(matchRef("40311", all)).toEqual([full]);
  });

  it("matches references with no exam number by their letters", () => {
    const web = session("CIPSRIWEB-NOV26-ACAN", 15);
    expect(matchRef("CIPSRIWEB-NOV26-ACAN", [web])).toEqual([web]);
    expect(matchRef("cipsriweb nov26 acan", [web])).toEqual([web]);
  });

  it("matches one number of a session entered with two", () => {
    const pair = session("70345 + 70495", 60);
    expect(matchRef("V3-70495", [pair])).toEqual([pair]);
  });

  it("doesn't match on a year or a short fragment", () => {
    expect(matchRef("CIPSNov26-40311", [session("26", 10), session("NOV", 10)])).toEqual([]);
  });
});

describe("reviewRemittance", () => {
  it("sorts every number into unpaid, already paid, ambiguous or missing", () => {
    const a = session("40001", 37.5);
    const b = session("40002", 37.5, { status: "paid", payoutId: "p1" });
    const c1 = session("CIPSNov26-40003", 37.5);
    const c2 = session("CIPSDec26-40003", 37.5);
    // the 30 Nov remittance pays October: an October session it skips was left out,
    // November's aren't due until December's remittances
    const left = session("40099", 60, { date: "2026-10-20" });
    const older = session("40098", 60, { date: "2026-09-28" });
    const november = session("40100", 60, { date: "2026-11-20" });
    const parsed = parseRemittance("Session Number: 40001 / 40002 / 40003 / 49999\nPayment Amount: 100 USD\nPayment Date: 30 Nov 2026");

    const review = reviewRemittance(parsed, [a, b, c1, c2, left, older, november]);
    expect(review.rows.map((r) => r.state)).toEqual(["unpaid", "paid", "ambiguous", "missing"]);
    expect(review.payable).toEqual([a]);
    expect(review.alreadyPaid).toEqual([b]);
    expect(review.missing).toEqual(["49999"]);
    expect(review.rows[2].sessions).toEqual([c1, c2]);
    expect(review.unlisted).toEqual([left, older]);
    expect(review.unlistedUpTo).toBe("2026-10-31");
  });

  it("can't say what was left out without a payment date", () => {
    const review = reviewRemittance(parseRemittance("Session Number: 40001"), [session("40099", 60, { date: "2026-01-05" })]);
    expect(review.unlisted).toEqual([]);
    expect(review.unlistedUpTo).toBeNull();
  });
});

describe("endOfPreviousMonth", () => {
  it("steps back across month lengths and the year", () => {
    expect(endOfPreviousMonth("2026-11-30")).toBe("2026-10-31");
    expect(endOfPreviousMonth("2026-11-16")).toBe("2026-10-31");
    expect(endOfPreviousMonth("2026-03-16")).toBe("2026-02-28");
    expect(endOfPreviousMonth("2028-03-01")).toBe("2028-02-29");
    expect(endOfPreviousMonth("2027-01-16")).toBe("2026-12-31");
  });

  it("matches the example email against sessions entered by bare number", () => {
    const parsed = parseRemittance(EMAIL);
    const sessions = parsed.refs.map((ref) => session(ref.match(/\d{4,}/)?.[0] ?? ref, 40));
    const review = reviewRemittance(parsed, sessions);
    expect(review.missing).toEqual([]);
    expect(review.payable).toHaveLength(14);
  });
});

describe("remittanceTotals", () => {
  const parsed = parseRemittance("Session Number: 1 / 2\nPayment Amount: 97.50 USD\nPayment Date: 16 Dec 2026");

  it("is balanced when the sessions add up to the amount paid", () => {
    const totals = remittanceTotals(parsed, [session("1001", 37.5), session("1002", 60)]);
    expect(totals).toMatchObject({ selected: 97.5, remitted: 97.5, difference: 0, balanced: true, foreignCurrency: false });
  });

  it("reports the difference to the cent when it doesn't", () => {
    const short = remittanceTotals(parsed, [session("1001", 37.5)]);
    expect(short.difference).toBe(60);
    expect(short.balanced).toBe(false);
    const over = remittanceTotals(parsed, [session("1001", 37.5), session("1002", 60), session("1003", 0.1)]);
    expect(over.difference).toBe(-0.1);
  });

  it("flags a payment in another currency and has no difference without an amount", () => {
    expect(remittanceTotals(parseRemittance("Payment Amount: 500 GBP"), []).foreignCurrency).toBe(true);
    expect(remittanceTotals(parseRemittance("Session Number: 1 / 2"), []).difference).toBeNull();
  });
});
