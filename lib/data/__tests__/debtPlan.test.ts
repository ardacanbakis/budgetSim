import { describe, expect, it } from "vitest";
import { loanProgress } from "@/lib/domain/debt";
import { addMonthsClamped, todayISO } from "@/lib/domain/recurrence";
import { withActivityLog } from "../activityLog";
import { DemoRepo } from "../demoRepo";
import { Repo } from "../repo";

async function fresh(): Promise<{ repo: Repo; enpara: string }> {
  const repo = withActivityLog(new DemoRepo());
  await repo.importAll({
    app: "renovator",
    version: 1,
    exportedAt: "2026-10-29T09:00:00.000Z",
    accounts: [],
    categories: [],
    transactions: [],
    templates: [],
    victvsSessions: [],
    victvsPayouts: [],
    loans: [],
    purchases: [],
    budgets: [],
    goals: [],
    snapshots: [],
  });
  const enpara = await repo.createAccount({ name: "EnPara TRY", currency: "TRY", kind: "fiat", openingBalance: 1000 });
  return { repo, enpara: enpara.id };
}

const today = todayISO();
const start = addMonthsClamped(today, -1);

describe("a debt's payment plan, rewritten", () => {
  it("replaces what was planned (a recurring item included) with the plan's own days and amounts", async () => {
    const { repo, enpara } = await fresh();
    const loan = await repo.createLoan({
      name: "Garanti",
      kind: "other",
      currency: "TRY",
      principal: 24000,
      monthlyRatePct: 0,
      termMonths: 3,
      startDate: start,
      accountId: enpara,
      categoryId: null,
      autoComplete: false,
      scheduleKind: "zeroInterest",
    });
    expect(loan.recurringTemplateId).not.toBeNull();
    await repo.materializeTemplates(12);

    const first = addMonthsClamped(start, 2);
    const second = addMonthsClamped(start, 3);
    await repo.updateLoan(loan.id, {
      plan: { principal: 25000, startDate: start, payments: [{ date: first, amount: 13915.84 }, { date: second, amount: 13915.84 }] },
    });

    const [saved] = await repo.listLoans();
    const transactions = await repo.listTransactions();
    const rows = transactions.filter((t) => t.loanId === loan.id && t.status === "planned").sort((a, b) => a.dueDate.localeCompare(b.dueDate));
    expect(rows.map((r) => [r.dueDate, r.amount])).toEqual([
      [first, 13915.84],
      [second, 13915.84],
    ]);
    expect(saved.recurringTemplateId).toBeNull();
    expect(await repo.listTemplates()).toHaveLength(0);
    expect(saved.scheduleKind).toBe("custom");
    expect(saved.customDates).toEqual([first, second]);
    const p = loanProgress(saved, transactions);
    expect(p.term).toBe(2);
    expect(p.total).toBe(27831.68);
    expect(p.endDate).toBe(second);

    const history = await repo.listActivity();
    expect(history.find((e) => e.entityId === loan.id && e.action === "edited")?.changes).toMatchObject({ termMonths: [3, 2] });
  });
});
