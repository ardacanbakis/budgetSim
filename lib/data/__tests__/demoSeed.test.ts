import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { checkData } from "@/lib/domain/dataCheck";
import { addDays } from "@/lib/domain/recurrence";
import { buildDemoSeed } from "../demoSeed";

/** The demo is built around today, so it has to make sense whichever day that is. */
describe("the demo's data", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("has nothing that makes its numbers wrong, on any day of the year", () => {
    const wrong: string[] = [];
    for (let i = 0; i < 366; i++) {
      const today = addDays("2026-10-01", i);
      vi.setSystemTime(new Date(`${today}T12:00:00`));
      const { accounts, transactions, victvsSessions, loans } = buildDemoSeed();
      for (const issue of checkData({ accounts, transactions, victvsSessions, loans, today })) {
        if (issue.severity === "fix") wrong.push(`${today} ${issue.kind} ${issue.txs[0]?.description}`);
      }
    }
    expect(wrong).toEqual([]);
  });
});
