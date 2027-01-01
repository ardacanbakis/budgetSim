import { expect, Page, test } from "@playwright/test";
import { pinRates } from "./support/rates";

test.beforeEach(async ({ page }) => {
  await pinRates(page);
});

/** The journal: a tab of Gadgets (?tab=journal), stored like any other data. */

async function openJournal(page: Page, width = 1280, height = 900) {
  await page.setViewportSize({ width, height });
  await page.goto("/welcome");
  await page.getByRole("button", { name: /demo/i }).click();
  await expect(page.getByText(/Net worth|Toplam varlık/).first()).toBeVisible({ timeout: 15_000 });
  await page.goto("/gadgets");
  await page.getByRole("tab", { name: "Journal" }).click();
  await expect(page).toHaveURL(/\/gadgets\?tab=journal$/);
}

const entry = (page: Page, text: string) => page.locator("[data-entry]").filter({ hasText: text });

test("an entry is written, found, pinned, edited and deleted", async ({ page }) => {
  await openJournal(page);
  await expect(entry(page, "A quiet day")).toBeVisible();

  await page.getByRole("button", { name: "+ New entry" }).click();
  const form = page.getByRole("form", { name: "New entry" });
  await form.getByRole("button", { name: "Save" }).click();
  await expect(form.getByText("Write something first.")).toBeVisible();
  await form.getByLabel("Title").fill("Rome");
  await form.getByPlaceholder(/What happened today/).fill("Booked the flights.\nWindow seat.");

  // an unsaved entry survives a reload
  await page.reload();
  await expect(form.getByLabel("Title")).toHaveValue("Rome");
  await form.getByPlaceholder(/What happened today/).press("Control+Enter");
  await expect(form).toHaveCount(0);
  await expect(entry(page, "Window seat.")).toBeVisible();

  await page.getByLabel("Search the journal").fill("FLIGHTS");
  await expect(page.locator("[data-entry]")).toHaveCount(1);
  await page.getByLabel("Search the journal").fill("");

  await page.getByRole("button", { name: "Pin to the top: Rome" }).click();
  await expect(page.getByRole("heading", { name: "Pinned" })).toBeVisible();

  await page.getByRole("button", { name: "Edit: Rome" }).click();
  await page.getByRole("form", { name: "Edit entry" }).getByLabel("Title").fill("Rome, booked");
  await page.getByRole("button", { name: "Save" }).click();
  await page.reload();
  await expect(entry(page, "Rome, booked")).toBeVisible();

  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Delete: Rome, booked" }).click();
  await expect(entry(page, "Rome")).toHaveCount(0);
});

test("cancelling asks before throwing text away", async ({ page }) => {
  await openJournal(page, 390, 844);
  await page.getByRole("button", { name: "+ New entry" }).click();
  await page.getByPlaceholder(/What happened today/).fill("Half a thought");
  page.once("dialog", (d) => d.dismiss());
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByPlaceholder(/What happened today/)).toHaveValue("Half a thought");
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("form", { name: "New entry" })).toHaveCount(0);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
