import { expect, Page, test } from "@playwright/test";
import { pinRates } from "./support/rates";

/**
 * Selling gold for lira (components/sellGoldModal.tsx, lib/domain/goldSale.ts):
 * the kuyumcu takes grams or coins, the money lands in a lira account, and the
 * gold account drops by exactly what left it.
 *
 * Coin prices are pinned alongside the rates, so a çeyrek carries its premium
 * and never reaches a live provider. Runs in the demo at 1280×800.
 */

const DEMO_KEY = "renovator-demo-v5";

/** the pinned table: TRY at 41.8 to the dollar, gram gold at $78.5 */
const GRAM_TRY = 78.5 * 41.8;
const CEYREK_TRY = 5400;

interface Store {
  accounts: Array<{ id: string; name: string; holdings?: Array<{ type: string; qty: number }> | null }>;
}

test.beforeEach(async ({ page }) => {
  await pinRates(page, { goldTry: { gram: GRAM_TRY, has: GRAM_TRY * 0.995, ceyrek: CEYREK_TRY, tam: GRAM_TRY * 6.6 } });
});

async function openGold(page: Page, edit?: (store: Store) => void) {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/welcome");
  await page.getByRole("button", { name: /demo/i }).click();
  await expect(page.getByText(/Net worth|Toplam varlık/).first()).toBeVisible({ timeout: 15_000 });
  if (edit) {
    const saved = await page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? "{}") as Store, DEMO_KEY);
    edit(saved);
    await page.evaluate(([key, value]) => localStorage.setItem(key, value), [DEMO_KEY, JSON.stringify(saved)] as const);
  }
  await page.goto("/accounts");
  await page.getByRole("button", { name: /Gram Gold/ }).first().click();
  await expect(page.getByRole("button", { name: /Sell for cash/ })).toBeVisible({ timeout: 15_000 });
}

/** the big figure in the detail pane */
const headline = (page: Page) => page.locator(".text-3xl.font-bold").first();

/** "₺260,000.00" → 260000 */
const amountOf = (text: string) => Number(text.replace("−", "-").replace(/[^0-9.-]/g, ""));

async function liraBalance(page: Page) {
  await page.getByRole("button", { name: /Ziraat TRY/ }).first().click();
  await expect(headline(page)).toContainText("₺");
  return amountOf(await headline(page).innerText());
}

test.describe("Selling gold for cash", () => {
  test("loose grams go out and the lira land in the bank", async ({ page }) => {
    await openGold(page);
    await expect(headline(page)).toHaveText("36.00 g");
    const liraBefore = await liraBalance(page);

    await page.getByRole("button", { name: /Gram Gold/ }).first().click();
    await page.getByRole("button", { name: /Sell for cash/ }).click();
    const form = page.locator("[data-gold-sale]");
    await expect(form).toBeVisible();

    // only what the account holds is on offer: 36 loose grams, no coins
    await expect(form.locator("[data-sell]")).toHaveCount(1);
    await expect(form.locator("[data-sell=gram]")).toBeVisible();

    await form.locator("[data-sell=gram]").fill("10");

    // the lira are filled in at the market price until the user types their own
    const market = Math.round(10 * GRAM_TRY * 100) / 100;
    await expect(form.locator("[data-sell-paid]")).toHaveValue(String(market));
    await expect(form.locator("[data-gold-sale-cut]")).toContainText("10 g of gram gold leaves the account");

    // what the kuyumcu actually paid: a little under the market
    const paid = Math.round(market * 0.97 * 100) / 100;
    await form.locator("[data-sell-paid]").fill(String(paid));
    await expect(form.locator("[data-gold-sale-cut]")).toContainText("their cut 3%");

    await form.getByRole("button", { name: "Save" }).click();
    await expect(form).toBeHidden();

    // the gold account is down exactly the grams sold, the bank up the lira paid
    await expect(headline(page)).toHaveText("26.00 g");
    expect(await liraBalance(page)).toBeCloseTo(liraBefore + paid, 2);
  });

  test("coins go whole, at their own price, and leave the holdings list", async ({ page }) => {
    await openGold(page, (s) => {
      s.accounts.find((a) => a.name === "Gram Gold")!.holdings = [{ type: "ceyrek", qty: 2 }];
    });

    // a mixed account reads in lira, with what it holds underneath
    await expect(page.getByText("2 Çeyrek").first()).toBeVisible();
    const liraBefore = await liraBalance(page);

    await page.getByRole("button", { name: /Gram Gold/ }).first().click();
    await page.getByRole("button", { name: /Sell for cash/ }).click();
    const form = page.locator("[data-gold-sale]");

    // the coins it holds and the loose grams, each with its own price
    await expect(form.locator("[data-sell]")).toHaveCount(2);
    await expect(form).toContainText("2 pcs");
    await expect(form).toContainText("₺5,400.00");

    // more than it holds is refused, and so is half a coin
    await form.locator("[data-sell=ceyrek]").fill("3");
    await expect(form).toContainText("More than the account holds.");
    await expect(form.getByRole("button", { name: "Save" })).toBeDisabled();
    await form.locator("[data-sell=ceyrek]").fill("1.5");
    await expect(form).toContainText("Coins go whole.");

    // both coins, priced at the çeyrek price rather than their weight in grams
    await form.locator("[data-sell=ceyrek]").fill("2");
    await expect(form.locator("[data-sell-paid]")).toHaveValue(String(2 * CEYREK_TRY));
    await form.getByRole("button", { name: "Save" }).click();
    await expect(form).toBeHidden();

    // the coins are gone from the holdings, the 36 loose grams untouched
    await expect(page.locator("[data-account-holdings]")).toHaveCount(0);
    await expect(headline(page)).toHaveText("36.00 g");
    // and the sale says what went out, so it reads as itself in the history
    await expect(page.locator("[data-account-history]")).toContainText("Sold 2 Çeyrek for cash");
    expect(await liraBalance(page)).toBeCloseTo(liraBefore + 2 * CEYREK_TRY, 2);
  });
});

test.describe("Selling gold on a phone", () => {
  test("Pocket offers it under More, and the sheet fits a 390px screen", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/welcome");
    await page.getByRole("button", { name: /demo/i }).click();
    await expect(page.getByText(/Net worth|Toplam varlık/).first()).toBeVisible({ timeout: 15_000 });
    await page.evaluate(() => localStorage.setItem("renovator-phone-layout", "pocket"));
    await page.goto("/accounts");
    await expect(page.locator("[data-pocket-shell]")).toBeVisible({ timeout: 15_000 });

    await page.locator('[data-account-row="Gram Gold"]').getByRole("button").click();
    await expect(page).toHaveURL(/\/accounts\?account=/);

    // it's under More, where converting through a middleman is, not in the action row
    await page.getByRole("main").getByRole("button", { name: "More" }).click();
    await page.getByRole("button", { name: "Sell for cash" }).click();

    const form = page.locator("[data-gold-sale]");
    await expect(form).toBeVisible();
    await form.locator("[data-sell=gram]").fill("6");
    await expect(form.locator("[data-sell-paid]")).not.toHaveValue("");

    // nothing of it runs off the side of the phone
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);

    await form.getByRole("button", { name: "Save" }).click();
    await expect(form).toBeHidden();
    await expect(page.locator("[data-account-balance] [data-figure=xl]")).toHaveText("30.00 g");
  });
});
