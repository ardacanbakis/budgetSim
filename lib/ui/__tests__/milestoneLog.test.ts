import { describe, expect, it } from "vitest";
import { Milestone } from "@/lib/domain/debtCalendar";
import { normalizeLayout } from "../dashboardLayout";
import { markDismissed, markLogged, offeredMilestones, readMilestoneLog, setLogAmounts } from "../milestoneLog";

const milestone = (id: string, reachedOn: string | null, what: Milestone["what"] = "loan"): Milestone => ({
  key: `end:${what}:${id}`,
  what,
  id,
  name: id,
  frees: null,
  currency: "TRY",
  direction: "expense",
  frequency: "monthly",
  date: reachedOn ?? "2027-01-01",
  reachedOn,
  paid: 1,
  total: 1,
  pct: 100,
  amount: 100,
});

describe("milestones offered to the journal", () => {
  const all = [milestone("old", "2026-01-05"), milestone("new", "2026-08-05"), milestone("open", null), milestone("rent", "2026-02-01", "template")];

  it("are the finished debts, latest first", () => {
    expect(offeredMilestones(all, readMilestoneLog(null)).map((m) => m.id)).toEqual(["new", "old"]);
  });

  it("aren't offered again once written or waved away, after a reload too", () => {
    let layout = markLogged(normalizeLayout(null), "end:loan:new");
    expect(offeredMilestones(all, readMilestoneLog(layout)).map((m) => m.id)).toEqual(["old"]);
    layout = markDismissed(layout, ["end:loan:old"]);
    expect(offeredMilestones(all, readMilestoneLog(normalizeLayout(JSON.parse(JSON.stringify(layout)))))).toEqual([]);
  });

  it("include the amounts until told not to", () => {
    expect(readMilestoneLog(undefined).amounts).toBe(true);
    expect(readMilestoneLog(setLogAmounts(normalizeLayout(null), false)).amounts).toBe(false);
    expect(readMilestoneLog({ milestoneLog: { logged: "x" } } as never).logged).toEqual([]);
  });
});
