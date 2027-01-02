import { expect, Page, test } from "@playwright/test";
import { testNow } from "./support/clock";
import { pinRates } from "./support/rates";

/**
 * Reports → Assets (/reports?tab=assets): each asset's amount and value month
 * by month, and the split of the change into money in or out and the price
 * moving (lib/domain/assetTimeline.ts, components/assetsTab.tsx).
 *
 * The market series is pinned empty, so every past rate the screen uses comes
 * from the demo's own monthly net-worth snapshots — a year of them, with the
 * lira weakening and gold rising towards today (lib/data/demoSeed.ts). Runs in
 * the demo at 1280×800.
 */

test.beforeEach(async ({ page }) => {
  await pinRates(page);
  // no public series: the snapshots are the whole of the past, as they are for gold
  await page.route("**/api/rate-history**", (route) => route.fulfill({ json: { series: {}, fetchedAt: testNow().toISOString() } }));
});

async function openAssets(page: Page) {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/welcome");
  await page.getByRole("button", { name: /demo/i }).click();
  await expect(page.getByText(/Net worth|Toplam varlık/)).toBeVisible({ timeout: 15_000 });
  await page.goto("/reports?tab=assets");
  await expect(page.locator("[data-assets]")).toBeVisible({ timeout: 15_000 });
}

const row = (page: Page, currency: string) => page.locator(`[data-asset="${currency}"]`);
const num = async (page: Page, currency: string, attribute: string) =>
  Number(await row(page, currency).getAttribute(attribute));

test.describe("Assets report", () => {
  test("every asset's amount, value and what moved it", async ({ page }) => {
    await openAssets(page);

    // it's one of Reports' reports, and the address holds it
    await expect(page.getByRole("tablist", { name: "Report" }).getByRole("tab")).toHaveText([
      "Monthly",
      "Spending",
      "Net worth",
      "Assets",
    ]);
    await expect(page.getByRole("tab", { name: "Assets" })).toHaveAttribute("aria-selected", "true");

    // a row per currency held, biggest holding first; the card holds nothing
    await expect(page.locator("[data-asset]")).toHaveCount(5);
    const assets = await page.locator("[data-asset]").evaluateAll((rows) => rows.map((r) => r.getAttribute("data-asset")));
    expect(new Set(assets)).toEqual(new Set(["TRY", "USD", "EUR", "BTC", "XAU_G"]));

    // the gold the demo holds: 36 g, and the amount is the ledger's, not an estimate
    await expect(row(page, "XAU_G")).toHaveAttribute("data-held", "36");
    await expect(row(page, "XAU_G")).toContainText("36.00 g");

    // the change splits in two, and the two add back up to it
    const change = await num(page, "XAU_G", "data-change");
    const flow = await num(page, "XAU_G", "data-flow");
    const reval = await num(page, "XAU_G", "data-reval");
    expect(change).toBeCloseTo(flow + reval, 6);
    // nothing was bought or sold, so all of it is the price moving
    expect(flow).toBeCloseTo(0, 6);
    expect(reval).toBeGreaterThan(0);

    // gold rose against the dollar, and more against the lira, over the year
    const vsUsd = await num(page, "XAU_G", "data-pct-usd");
    const vsTry = await num(page, "XAU_G", "data-pct-try");
    expect(vsUsd).toBeGreaterThan(0);
    expect(vsTry).toBeGreaterThan(vsUsd);

    // the lira itself is worth less in dollars than it was
    expect(await num(page, "TRY", "data-pct-usd")).toBeLessThan(0);
    // and a dollar is worth the same number of dollars, whatever the lira did
    expect(await num(page, "USD", "data-pct-usd")).toBeCloseTo(0, 6);
    expect(await num(page, "USD", "data-pct-try")).toBeGreaterThan(0);
  });

  test("the month table, the amount-held view and the window are all one asset's story", async ({ page }) => {
    await openAssets(page);

    // the detail table opens on the biggest holding; picking gold switches it
    await page.getByRole("group", { name: "Asset" }).first().getByRole("button", { name: /Gold/ }).click();
    const table = page.locator('[data-asset-months="XAU_G"]');
    await expect(table).toBeVisible();
    // twelve months by default, newest first
    await expect(table.locator("tbody tr")).toHaveCount(12);

    // the price rose month on month, so every month's change is the price alone
    const rows = await table.locator("tbody tr").evaluateAll((trs) =>
      trs.map((tr) => [...tr.querySelectorAll("td")].map((td) => td.textContent?.trim() ?? ""))
    );
    for (const cells of rows) {
      expect(cells[1]).toBe("36.00 g");
      // money in / out is the sixth column: "—" in the oldest month, zero after
      if (cells[5] !== "—") expect(cells[5]).toMatch(/^\$0\.00$/);
    }
    // the newest row's price move is positive
    expect(rows[0][6]).toMatch(/^\+/);

    // the amount view charts the units held rather than their value
    await page.getByRole("group", { name: "Show" }).getByRole("button", { name: "Amount held" }).click();
    await expect(page.getByText("How much you held")).toBeVisible();

    // a longer window reaches past the snapshots on record, and says so
    await page.getByRole("group", { name: "Window" }).getByRole("button", { name: "24 months" }).click();
    await expect(table.locator("tbody tr")).toHaveCount(24);
    await expect(page.getByText(/Months marked ≈ are before the rates on record reach/)).toBeVisible();
  });
});
