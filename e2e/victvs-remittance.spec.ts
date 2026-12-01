import { expect, Page, test } from "@playwright/test";
import { pinRates } from "./support/rates";

/**
 * VICTVS → Check remittance: paste the email that lands on the 16th and the
 * 30th, see its session numbers matched with the sessions entered, a warning
 * when the payment doesn't add up, and mark the matched ones paid with the
 * remittance's date. Runs in the demo, desktop and Pocket phone layouts.
 */

test.beforeEach(async ({ page }) => {
  await pinRates(page);
});

const DEMO_KEY = "renovator-demo-v5";

const EMAIL = `Good evening,

Please see below remittance for contract work:

Session Number:              CIPSNov26-39677 / CIPSNov26-40311 / CIPSNov26-40339 / CIPSNov26-40378 / CIPSNov26-40486 / CIPSNov26-40504 / CIPSNov26-40529 / CIPSRIWEB-NOV26-ACAN / UATSpectre1B-ACAN-BAL / 87530-online / CIPSNov26-40136 / CIPSNov26-41016 / CIPSNov26-40185 / CIPSNov26-40307

Payment Amount:           622.50 USD

Payment Date:                  30 Nov 2026
`;

interface StoredSession {
  id: string;
  date: string;
  sessionType: string;
  sessionNo: string;
  amount: number;
  status: "unpaid" | "paid";
  payoutId: string | null;
  notes: string;
  source: string;
  createdAt: string;
}
interface Store {
  victvsSessions: StoredSession[];
  victvsPayouts: Array<{ id: string; total: number; paymentDate: string; sessionCount: number }>;
  transactions: Array<{ victvsPayoutId?: string | null; amount: number }>;
}

const s = (id: string, date: string, sessionType: string, sessionNo: string, amount: number, status: "unpaid" | "paid" = "unpaid"): StoredSession => ({
  id,
  date,
  sessionType,
  sessionNo,
  amount,
  status,
  payoutId: null,
  notes: "",
  source: "manual",
  createdAt: "2026-11-01T09:00:00.000Z",
});

// the 30 Nov remittance pays October's work: some entered by the bare exam number, some in
// full; one paid already, one October session the email leaves out, and one from November
// that isn't due until December's remittances
const SESSIONS = [
  s("r1", "2026-10-03", "CIPS OR", "39677", 37.5),
  s("r2", "2026-10-05", "CIPS OR", "CIPSNov26-40311", 37.5),
  s("r3", "2026-10-12", "CIPS Webinar", "CIPSRIWEB-NOV26-ACAN", 15),
  s("r4", "2026-10-18", "IWCF", "87530", 60),
  s("r5", "2026-10-02", "CIPS OR", "40136", 37.5, "paid"),
  s("r6", "2026-10-25", "IWCF", "88001", 60),
  s("r7", "2026-11-20", "IWCF", "88002", 60),
];

const store = (page: Page) => page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? "{}"), DEMO_KEY) as Promise<Store>;

async function openVictvs(page: Page, pocket: boolean) {
  await page.setViewportSize(pocket ? { width: 390, height: 844 } : { width: 1280, height: 900 });
  await page.goto("/welcome");
  await page.getByRole("button", { name: /demo/i }).click();
  await expect(page.getByText(/Net worth|Toplam varlık/).first()).toBeVisible({ timeout: 15_000 });
  const saved = await store(page);
  saved.victvsSessions = SESSIONS;
  saved.victvsPayouts = [];
  await page.evaluate(
    ([key, value, pocketOn]) => {
      localStorage.setItem(key, value);
      if (pocketOn) localStorage.setItem("renovator-phone-layout", "pocket");
      else localStorage.removeItem("renovator-phone-layout");
    },
    [DEMO_KEY, JSON.stringify(saved), pocket] as const
  );
  await page.goto("/victvs");
  await expect(page.locator("[data-remit-open]")).toBeVisible({ timeout: 15_000 });
}

for (const pocket of [false, true]) {
  test(`matches a remittance and marks it paid (${pocket ? "pocket" : "desktop"})`, async ({ page }) => {
    await openVictvs(page, pocket);
    await page.locator("[data-remit-open]").click();
    const dialog = page.locator("[data-victvs-remittance]");
    await dialog.getByRole("textbox").fill(EMAIL);
    await dialog.getByRole("button", { name: "Check", exact: true }).click();

    // 14 numbers: 4 to pay, 1 already paid, 9 not entered here
    await expect(dialog.locator('[data-remit-row="unpaid"]')).toHaveCount(4);
    await expect(dialog.locator('[data-remit-row="paid"]')).toHaveCount(1);
    await expect(dialog.locator('[data-remit-row="missing"]')).toHaveCount(9);
    await expect(dialog.getByText("Not in your sessions: 9.")).toBeVisible();
    await expect(dialog.getByText("Already paid in an earlier payout: 1.")).toBeVisible();

    // $150 ticked against $622.50 paid: the gap is called out
    await expect(dialog.getByText("Ticked: 4 · $150.00")).toBeVisible();
    await expect(dialog.locator("[data-remit-difference]")).toHaveAttribute("data-remit-difference", "472.5");
    await expect(dialog.locator("[data-remit-difference]")).toContainText("$472.50");

    // the October session the email leaves out is listed separately; November's isn't owed yet
    await expect(dialog.locator("[data-remit-unlisted]")).toContainText("unpaid from October 2026 or earlier: 1 · $60.00");
    await dialog.locator("[data-remit-unlisted] summary").click();
    await expect(dialog.locator("[data-remit-unlisted]")).toContainText("#88001");
    await expect(dialog.locator("[data-remit-unlisted]")).not.toContainText("#88002");

    // unticking one moves the total
    await dialog.getByRole("checkbox", { name: "87530-online" }).uncheck();
    await expect(dialog.getByText("Ticked: 3 · $90.00")).toBeVisible();
    await dialog.getByRole("checkbox", { name: "87530-online" }).check();

    await page.screenshot({ path: `e2e/screenshots/victvs-remittance-${pocket ? "pocket" : "desktop"}.png`, fullPage: false });

    await dialog.getByRole("button", { name: "Mark 4 paid…" }).click();

    // the mark-paid dialog starts from the remittance's date, and shows the amount paid differs
    // desktop Modal is a plain [data-modal]; on Pocket it opens in a sheet (role=dialog)
    const pay = page.locator('[data-modal], [role="dialog"]').filter({ hasText: "Mark 4 sessions as paid" }).last();
    await expect(pay).toBeVisible();
    await expect(pay.locator("[data-remit-paid-differs]")).toContainText("$622.50");
    await expect(pay.locator('input[type="date"], input[name="paymentDate"]').first()).toHaveValue("2026-11-30");
    await pay.getByRole("button", { name: "Confirm" }).click();
    await expect(pay).toBeHidden();

    await expect
      .poll(async () => (await store(page)).victvsSessions.filter((x) => x.status === "paid").map((x) => x.id).sort())
      .toEqual(["r1", "r2", "r3", "r4", "r5"]);
    const payout = (await store(page)).victvsPayouts[0];
    expect(payout).toMatchObject({ total: 150, paymentDate: "2026-11-30", sessionCount: 4 });
  });
}

test("a remittance that adds up says so", async ({ page }) => {
  await openVictvs(page, false);
  await page.locator("[data-remit-open]").click();
  const dialog = page.locator("[data-victvs-remittance]");
  await dialog.getByRole("textbox").fill("Session Number: CIPSNov26-39677 / 87530-online\nPayment Amount: 97.50 USD\nPayment Date: 16 Dec 2026");
  await dialog.getByRole("button", { name: "Check", exact: true }).click();
  await expect(dialog.getByText("The ticked sessions add up to the payment amount.")).toBeVisible();
  await expect(dialog.locator("[data-remit-difference]")).toHaveCount(0);
});
