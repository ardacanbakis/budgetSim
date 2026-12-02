/**
 * Reconciling a VICTVS remittance email against the sessions in the app.
 *
 * The email that arrives on the 16th and the 30th lists the session numbers
 * being paid, one payment amount and one payment date:
 *
 *   Session Number:   CIPSNov26-39677 / CIPSNov26-40311 / 87530-online
 *   Payment Amount:   622.50 USD
 *   Payment Date:     30 Nov 2026
 *
 * `parseRemittance` pulls those three things out of the pasted text, and
 * `reviewRemittance` lines the numbers up with the sessions already entered:
 * which are found and unpaid (the ones to mark paid), which were paid in an
 * earlier remittance, which numbers the app has never seen, and whether the
 * amount being paid matches what those sessions add up to.
 *
 * A remittance pays the previous month's work, in two rounds:
 *  - the 16th ("first") usually pays last month's 1st–15th — but never CIPS:
 *    CIPS sessions, and anything CIPS-related, always wait for the second;
 *  - the end of the month ("second") settles the rest of last month, and
 *    picks up whatever slipped from the first, so after it nothing from last
 *    month should be left unpaid.
 * Work done in the payment month itself isn't due until next month's
 * remittances. Older months still unpaid are overdue whichever round it is.
 *
 * Nothing here writes: the page shows the review, the user confirms, and the
 * existing mark-paid flow creates the payout.
 */

import { VictvsSession } from "@/lib/data/types";
import { extractDate } from "@/lib/domain/victvsParser";

export interface ParsedRemittance {
  /** session numbers as written in the email, in order, duplicates removed */
  refs: string[];
  /** the payment amount, or null when the email didn't state one */
  amount: number | null;
  /** currency written next to the amount, e.g. "USD"; null when absent */
  currency: string | null;
  /** yyyy-mm-dd, or null when no payment date could be read */
  paymentDate: string | null;
  /** refs the text seemed to carry but that held no letters or digits */
  skipped: number;
  /** how many remittances the paste holds; only the first is read when it's more than one */
  remittances: number;
}

/** Where a session number in the email ended up. */
export type RemittanceRowState =
  /** found, still unpaid here — this is what gets marked paid */
  | "unpaid"
  /** found, but already part of an earlier payout */
  | "paid"
  /** more than one session answers to this number: the user picks */
  | "ambiguous"
  /**
   * "UATSpectre1B-ACAN-BAL": the rest of a session paid in part before. The
   * session it's for is shown, but the balance isn't a session of its own
   * yet — the user adds it, then checks again.
   */
  | "balance"
  /** no session in the app carries this number */
  | "missing";

export interface RemittanceRow {
  ref: string;
  state: RemittanceRowState;
  /** sessions this number matched: one, several (ambiguous), or none */
  sessions: VictvsSession[];
}

export interface RemittanceReview {
  rows: RemittanceRow[];
  /** still-unpaid sessions the email clearly names: ticked by default */
  payable: VictvsSession[];
  /** matched sessions already paid out before */
  alreadyPaid: VictvsSession[];
  /** numbers in the email with nothing to match in the app */
  missing: string[];
  /** which of the month's two payments this is; null without a payment date */
  round: RemittanceRound | null;
  /**
   * unpaid sessions this round would normally have paid that the email does
   * NOT list. After the second round they were left out; after the first they
   * may still come at the end of the month. Empty without a payment date.
   */
  unlisted: VictvsSession[];
  /**
   * first round only: unpaid sessions from last month that wait for the
   * second payment — CIPS ones, and the 16th onward. What the end-of-month
   * remittance should bring.
   */
  upcoming: VictvsSession[];
  /** last day a session could be and still be owed by this remittance (yyyy-mm-dd), or null */
  unlistedUpTo: string | null;
}

/** The 16th's payment, or the end-of-month one. */
export type RemittanceRound = "first" | "second";

/** Paid by the 22nd → the 16th's round (a day or two late still counts); after → the end-of-month one. */
export function remittanceRound(paymentDate: string): RemittanceRound {
  return Number(paymentDate.slice(8, 10)) <= 22 ? "first" : "second";
}

/** CIPS sessions and anything CIPS-related always wait for the end-of-month payment. */
export function isCipsSession(session: Pick<VictvsSession, "sessionType" | "sessionNo">): boolean {
  return /CIPS/i.test(session.sessionType) || /CIPS/i.test(session.sessionNo);
}

/** The amount being paid against what a set of sessions adds up to. */
export interface RemittanceTotals {
  /** USD the chosen sessions add up to */
  selected: number;
  /** the email's payment amount, when it stated one */
  remitted: number | null;
  /** remitted − selected, rounded to cents; null without an amount */
  difference: number | null;
  /** true when the two sides agree to the cent */
  balanced: boolean;
  /** the email named a currency other than USD, so the comparison is shaky */
  foreignCurrency: boolean;
}

const LABEL_SESSIONS = /session\s*(?:numbers?|nos?\.?|#)\s*:?/i;
const LABEL_NEXT = /\b(?:payment\s*(?:amount|date|reference)|total|amount\s*paid|kind\s*regards|many\s*thanks|regards|thanks)\b/i;

/** "622.50", "1,622.50", "1.622,50" → 622.5 / 1622.5 / 1622.5 */
export function parseRemittanceAmount(text: string): number | null {
  const m = text.replace(/\s/g, "").match(/\d+(?:[.,]\d+)*/);
  if (!m) return null;
  let digits = m[0];
  const lastComma = digits.lastIndexOf(",");
  const lastDot = digits.lastIndexOf(".");
  const lastSep = Math.max(lastComma, lastDot);
  if (lastSep >= 0) {
    const tail = digits.length - lastSep - 1;
    // a 1-2 digit tail is cents; anything else (1.622 / 1,622) groups thousands
    if (tail === 1 || tail === 2) {
      digits = digits.slice(0, lastSep).replace(/[.,]/g, "") + "." + digits.slice(lastSep + 1);
    } else {
      digits = digits.replace(/[.,]/g, "");
    }
  }
  const value = Number(digits);
  return Number.isFinite(value) && value > 0 ? value : null;
}

/** The chunk of text that holds the session numbers, label and wrapping aside. */
function sessionsChunk(text: string): string {
  const label = text.match(LABEL_SESSIONS);
  if (label?.index != null) {
    const after = text.slice(label.index + label[0].length);
    const next = after.match(LABEL_NEXT);
    return next?.index != null ? after.slice(0, next.index) : after;
  }
  // no label: the line that reads like a list of numbers
  for (const line of text.split(/\r?\n/)) {
    const parts = line.split("/").map((p) => p.trim()).filter(Boolean);
    if (parts.length >= 2 && parts.every((p) => /^[\w .#+-]{3,}$/.test(p))) return line;
  }
  return "";
}

export function parseRemittance(text: string): ParsedRemittance {
  const chunk = sessionsChunk(text);
  const refs: string[] = [];
  let skipped = 0;
  const seen = new Set<string>();
  for (const piece of chunk.split(/[/;,\n\r]|\s{2,}|\s\+\s/)) {
    const ref = piece.trim().replace(/[.:]+$/, "").trim();
    if (!ref) continue;
    if (!/[A-Za-z0-9]/.test(ref)) {
      skipped += 1;
      continue;
    }
    const key = normalizeRef(ref);
    if (seen.has(key)) continue;
    seen.add(key);
    refs.push(ref);
  }

  const amountLine = text.match(/payment\s*amount\s*:?([^\n\r]*)/i)?.[1] ?? "";
  const amount = amountLine ? parseRemittanceAmount(amountLine) : null;
  const currency = amountLine.match(/\b([A-Z]{3})\b/)?.[1] ?? null;

  const dateLine = text.match(/payment\s*date\s*:?([^\n\r]*)/i)?.[1] ?? "";
  // the subject carries it too: "Remittance for payment - 16 November 2026"
  const subjectLine = text.match(/remittance\s+for\s+payment\s*[-–:]?([^\n\r]*)/i)?.[1] ?? "";
  const paymentDate = (dateLine ? extractDate(dateLine) : "") || (subjectLine ? extractDate(subjectLine) : "") || null;

  const remittances = Math.max(
    text.match(new RegExp(LABEL_SESSIONS.source, "gi"))?.length ?? 0,
    text.match(/payment\s*amount/gi)?.length ?? 0
  );

  return { refs, amount, currency, paymentDate, skipped, remittances };
}

/** Uppercase, letters and digits only: "CIPSNov26-39677" → "CIPSNOV2639677". */
export function normalizeRef(ref: string): string {
  return ref.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

/** The 4+ digit runs in a reference, longest first — the exam number in "CIPSNov26-39677". */
function digitRuns(ref: string): string[] {
  return (ref.match(/\d{4,}/g) ?? []).sort((a, b) => b.length - a.length);
}

/** "UATSpectre1B-ACAN-BAL" / "… balance": a balance payment. */
export function isBalanceRef(ref: string): boolean {
  return /(?:^|[-_\s])BAL(?:ANCE)?\.?$/i.test(ref.trim());
}

function stripBalance(ref: string): string {
  return ref.trim().replace(/[-_\s]*BAL(?:ANCE)?\.?$/i, "");
}

export interface RefMatch {
  /** the sessions this reference pays */
  sessions: VictvsSession[];
  /** one of its numbers fits more than one session, so the user has to pick */
  ambiguous: boolean;
  /** a balance reference with no session of its own: the session(s) it's the rest of */
  balanceOf: VictvsSession[] | null;
}

/**
 * The sessions a remittance reference points at.
 *
 * The email writes a number in full ("CIPSNov26-39677") while a session may
 * have been entered as the bare exam number ("39677"), or the other way
 * round, so: the whole reference first, then the exam numbers inside it —
 * every one of them, since "86836+86916-V3" pays two exams — and for
 * references with no exam number (CIPSRIWEB-NOV26-ACAN) one containing the
 * other, as long as there's enough of it to be sure.
 *
 * A balance ("UATSpectre1B-ACAN-BAL") pays only a session entered as that
 * balance; otherwise it's reported against the session it's the rest of,
 * never as that session — which was paid already, in part.
 */
export function matchRefDetail(ref: string, sessions: VictvsSession[]): RefMatch {
  const none: RefMatch = { sessions: [], ambiguous: false, balanceOf: null };
  const key = normalizeRef(ref);
  if (!key) return none;
  const indexed = sessions.map((s) => ({ s, key: normalizeRef(s.sessionNo), runs: digitRuns(s.sessionNo), balance: isBalanceRef(s.sessionNo) }));

  const exact = indexed.filter((e) => e.key && e.key === key);
  if (exact.length) return { sessions: exact.map((e) => e.s), ambiguous: exact.length > 1, balanceOf: null };

  if (isBalanceRef(ref)) {
    const base = matchRefDetail(stripBalance(ref), sessions.filter((s) => !isBalanceRef(s.sessionNo)));
    return { ...none, balanceOf: base.sessions.length ? base.sessions : null };
  }

  // a balance session answers only to its own reference
  const candidates = indexed.filter((e) => !e.balance);

  const found = new Map<string, VictvsSession>();
  let ambiguous = false;
  for (const run of digitRuns(ref)) {
    const hit = candidates.filter((e) => e.runs.includes(run));
    if (hit.length > 1) ambiguous = true;
    for (const e of hit) found.set(e.s.id, e.s);
  }
  if (found.size) return { sessions: [...found.values()], ambiguous, balanceOf: null };

  if (key.length >= 6) {
    const loose = candidates.filter((e) => e.key.length >= 6 && (e.key.includes(key) || key.includes(e.key)));
    if (loose.length) return { sessions: loose.map((e) => e.s), ambiguous: loose.length > 1, balanceOf: null };
  }
  return none;
}

/** The sessions a reference pays (see matchRefDetail). */
export function matchRef(ref: string, sessions: VictvsSession[]): VictvsSession[] {
  return matchRefDetail(ref, sessions).sessions;
}

export function reviewRemittance(parsed: ParsedRemittance, sessions: VictvsSession[]): RemittanceReview {
  const rows: RemittanceRow[] = parsed.refs.map((ref) => {
    const match = matchRefDetail(ref, sessions);
    if (match.balanceOf) return { ref, state: "balance", sessions: match.balanceOf };
    if (match.sessions.length === 0) return { ref, state: "missing", sessions: [] };
    if (match.ambiguous) return { ref, state: "ambiguous", sessions: match.sessions };
    return { ref, state: match.sessions.every((s) => s.status === "paid") ? "paid" : "unpaid", sessions: match.sessions };
  });

  const listed = new Set(rows.flatMap((r) => r.sessions.map((s) => s.id)));
  const cutoff = parsed.paymentDate ? endOfPreviousMonth(parsed.paymentDate) : null;
  const round = parsed.paymentDate ? remittanceRound(parsed.paymentDate) : null;
  const lastMonth = cutoff?.slice(0, 7);

  const owed = cutoff ? sessions.filter((s) => s.status === "unpaid" && !listed.has(s.id) && s.date <= cutoff) : [];
  // the first round leaves CIPS and the second half of last month to the end of the month
  const waits = (s: VictvsSession) =>
    round === "first" && s.date.slice(0, 7) === lastMonth && (isCipsSession(s) || Number(s.date.slice(8, 10)) > 15);

  return {
    rows,
    payable: rows.filter((r) => r.state === "unpaid").flatMap((r) => r.sessions.filter((s) => s.status === "unpaid")),
    alreadyPaid: rows.filter((r) => r.state === "unpaid" || r.state === "paid").flatMap((r) => r.sessions.filter((s) => s.status === "paid")),
    missing: rows.filter((r) => r.state === "missing").map((r) => r.ref),
    round,
    unlisted: owed.filter((s) => !waits(s)),
    upcoming: owed.filter(waits),
    unlistedUpTo: cutoff,
  };
}

/** "2026-11-30" → "2026-10-31": the last day of the month a remittance pays for. */
export function endOfPreviousMonth(iso: string): string {
  const [y, m] = iso.split("-").map(Number);
  const last = new Date(Date.UTC(y, m - 1, 0));
  return last.toISOString().slice(0, 10);
}

export function remittanceTotals(parsed: ParsedRemittance, chosen: VictvsSession[]): RemittanceTotals {
  const selected = round2(chosen.reduce((sum, s) => sum + s.amount, 0));
  const remitted = parsed.amount;
  const difference = remitted == null ? null : round2(remitted - selected);
  return {
    selected,
    remitted,
    difference,
    balanced: difference === 0,
    foreignCurrency: parsed.currency != null && parsed.currency !== "USD",
  };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
