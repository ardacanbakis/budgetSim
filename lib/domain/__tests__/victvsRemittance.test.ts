import { describe, expect, it } from "vitest";
import { VictvsSession } from "@/lib/data/types";
import { endOfPreviousMonth, isCipsSession, matchRef, parseRemittance, remittanceRound, parseRemittanceAmount, remittanceTotals, reviewRemittance } from "../victvsRemittance";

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

// the user's own remittances, as they arrive (subject, sender and all)
const NOV_16 = `Remittance for payment - 16 November 2026
Inbox
---PAYMENTS---/Victvs

Accounts VICTVS Global
Mon, Nov 16, 7:42 PM
to me

Good evening,

Please see below remittance for contract work:

Session Number:              UATSpectre1B-ACAN / 87232-V3

Payment Amount:           75.00 USD

Payment Date:                  16 Nov 2026
`;

const OCT_30 = `Remittance for payment - 30 October 2026
Inbox
---PAYMENTS---/Victvs

Accounts VICTVS Global
Fri, Oct 30, 6:46 PM
to me

Good evening,

Please see below remittance for contract work:

Session Number:              86836+86916-V3 / UATSpectre1A-ACAN

Payment Amount:           127.50 USD

Payment Date:                  30 Oct 2026
`;

const SEP_30 = `Remittance for payment - 30 September 2026
Inbox
---PAYMENTS---/Victvs

Accounts VICTVS Global <accounts@victvsglobal.com>
Wed, Sep 30, 5:22 PM
to me

Good evening,

Please see below remittance for contract work:

Session Number:              CIPSRIWEB-SEP26-ACAN / CIPSSep26-38573 / CIPSSep26-38629 / CIPSSep26-38721 / CIPSSep26-38754 / CIPSSep26-38827 / CIPSSep26-38868

Payment Amount:           240.00 USD

Payment Date:                  30 Sep 2026
`;

describe("the user's real remittances", () => {
  it("reads each one whole, subject and sender aside", () => {
    expect(parseRemittance(NOV_16)).toMatchObject({ refs: ["UATSpectre1B-ACAN", "87232-V3"], amount: 75, paymentDate: "2026-11-16", remittances: 1 });
    expect(parseRemittance(OCT_30)).toMatchObject({ refs: ["86836+86916-V3", "UATSpectre1A-ACAN"], amount: 127.5, paymentDate: "2026-10-30" });
    const sep = parseRemittance(SEP_30);
    expect(sep.refs).toHaveLength(7);
    expect(sep).toMatchObject({ amount: 240, paymentDate: "2026-09-30" });
  });

  it("pays both exams of 86836+86916-V3, whether entered as two sessions or one", () => {
    const parsed = parseRemittance(OCT_30);
    const a = session("86836", 37.5, { date: "2026-09-05", sessionType: "IWCF" });
    const b = session("86916", 37.5, { date: "2026-09-12", sessionType: "IWCF" });
    const uat = session("UATSpectre1A-ACAN", 52.5, { date: "2026-09-20", sessionType: "UAT" });
    const two = reviewRemittance(parsed, [a, b, uat]);
    expect(two.rows[0]).toMatchObject({ state: "unpaid", sessions: [a, b] });
    expect(two.payable).toEqual([a, b, uat]);
    expect(remittanceTotals(parsed, two.payable).balanced).toBe(true);

    const pair = session("86836 + 86916", 75, { date: "2026-09-05", sessionType: "IWCF" });
    const one = reviewRemittance(parsed, [pair, uat]);
    expect(one.rows[0]).toMatchObject({ state: "unpaid", sessions: [pair] });
    expect(remittanceTotals(parsed, one.payable).balanced).toBe(true);
  });

  it("keeps UATSpectre1A and UATSpectre1B apart", () => {
    const a = session("UATSpectre1A-ACAN", 52.5);
    expect(matchRef("UATSpectre1B-ACAN", [a])).toEqual([]);
  });

  it("reports a balance against the session it finishes, never as that session paid again", () => {
    // 16 Nov paid part of UAT Spectre 1B; 30 Nov's email carries the balance
    const partPaid = session("UATSpectre1B-ACAN", 37.5, { status: "paid", payoutId: "p16", sessionType: "UAT" });
    const parsed = parseRemittance("Session Number: UATSpectre1B-ACAN-BAL / 87530-online\nPayment Amount: 82.50 USD\nPayment Date: 30 Nov 2026");
    const online = session("87530", 60, { date: "2026-10-20" });

    const review = reviewRemittance(parsed, [partPaid, online]);
    expect(review.rows[0]).toMatchObject({ state: "balance", sessions: [partPaid] });
    expect(review.alreadyPaid).toEqual([]);
    expect(review.payable).toEqual([online]);
    // what's left over is the balance
    expect(remittanceTotals(parsed, review.payable).difference).toBe(22.5);

    // once it's entered as its own session it's paid like any other
    const balance = session("UATSpectre1B-ACAN-BAL", 22.5, { date: "2026-10-08", sessionType: "UAT" });
    const entered = reviewRemittance(parsed, [partPaid, online, balance]);
    expect(entered.rows[0]).toMatchObject({ state: "unpaid", sessions: [balance] });
    expect(remittanceTotals(parsed, entered.payable).balanced).toBe(true);
    // and the 16th's reference still finds the original, not the balance
    expect(matchRef("UATSpectre1B-ACAN", [partPaid, balance])).toEqual([partPaid]);
  });

  it("warns when several emails are pasted at once", () => {
    expect(parseRemittance(`${NOV_16}\n${OCT_30}\n${SEP_30}`).remittances).toBe(3);
  });

  it("falls back to the subject's date", () => {
    expect(parseRemittance("Remittance for payment - 16 November 2026\nSession Number: 87232-V3").paymentDate).toBe("2026-11-16");
  });

  it("says 'missing' for a balance whose session was never entered", () => {
    expect(reviewRemittance(parseRemittance("Session Number: UATSpectre9-ACAN-BAL"), []).rows[0].state).toBe("missing");
  });
});

describe("payment rounds", () => {
  it("calls the 16th the first round and the end of the month the second", () => {
    expect(remittanceRound("2026-11-16")).toBe("first");
    expect(remittanceRound("2026-11-18")).toBe("first");
    expect(remittanceRound("2026-11-30")).toBe("second");
    expect(remittanceRound("2026-12-01")).toBe("first");
  });

  it("knows CIPS by its type or its number", () => {
    expect(isCipsSession({ sessionType: "CIPS OR", sessionNo: "39677" })).toBe(true);
    expect(isCipsSession({ sessionType: "", sessionNo: "CIPSRIWEB-SEP26-ACAN" })).toBe(true);
    expect(isCipsSession({ sessionType: "IWCF", sessionNo: "87232" })).toBe(false);
  });

  // October's work, as it stands on 16 Nov
  const octFirstIwcf = session("87001", 60, { date: "2026-10-06", sessionType: "IWCF" });
  const octFirstCips = session("39001", 37.5, { date: "2026-10-07", sessionType: "CIPS OR" });
  const octSecondIwcf = session("87002", 60, { date: "2026-10-22", sessionType: "IWCF" });
  const sepOverdue = session("86001", 60, { date: "2026-09-25", sessionType: "IWCF" });
  const novWork = session("87100", 60, { date: "2026-11-03", sessionType: "IWCF" });
  const listedNo = session("87232", 37.5, { date: "2026-10-09", sessionType: "IWCF" });
  const all = [octFirstIwcf, octFirstCips, octSecondIwcf, sepOverdue, novWork, listedNo];

  it("the 16th: last month's 1st–15th not CIPS are expected, CIPS and the 16th onward wait", () => {
    const review = reviewRemittance(parseRemittance(NOV_16), all);
    expect(review.round).toBe("first");
    expect(review.unlisted).toEqual([octFirstIwcf, sepOverdue]);
    expect(review.upcoming).toEqual([octFirstCips, octSecondIwcf]);
  });

  it("the end of the month: everything from last month or older is owed", () => {
    const review = reviewRemittance(parseRemittance("Session Number: 87232\nPayment Amount: 37.50 USD\nPayment Date: 30 Nov 2026"), all);
    expect(review.round).toBe("second");
    expect(review.unlisted).toEqual([octFirstIwcf, octFirstCips, octSecondIwcf, sepOverdue]);
    expect(review.upcoming).toEqual([]);
  });

  it("an all-CIPS end-of-month remittance (30 Sep) matches by exam number and webinar code", () => {
    const parsed = parseRemittance(SEP_30);
    const sessions = [
      session("CIPSRIWEB-SEP26-ACAN", 15, { date: "2026-08-20", sessionType: "CIPS Webinar" }),
      ...["38573", "38629", "38721", "38754", "38827", "38868"].map((no, i) =>
        session(no, 37.5, { date: `2026-08-${String(10 + i).padStart(2, "0")}` })
      ),
    ];
    const review = reviewRemittance(parsed, sessions);
    expect(review.missing).toEqual([]);
    expect(review.payable).toHaveLength(7);
    expect(remittanceTotals(parsed, review.payable)).toMatchObject({ selected: 240, balanced: true });
  });
});
