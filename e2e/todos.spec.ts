import { expect, Page, test } from "@playwright/test";
import { pinRates } from "./support/rates";

test.beforeEach(async ({ page }) => {
  await pinRates(page);
});

/** The to-do list beside the journal (/gadgets?tab=journal). */

async function openNotes(page: Page, width = 1280, height = 900) {
  await page.setViewportSize({ width, height });
  await page.goto("/welcome");
  await page.getByRole("button", { name: /demo/i }).click();
  await expect(page.getByText(/Net worth|Toplam varlık/).first()).toBeVisible({ timeout: 15_000 });
  await page.goto("/gadgets?tab=journal");
  await expect(page.getByRole("heading", { name: "To-do list" })).toBeVisible();
}

const row = (page: Page, text: string) => page.locator("[data-todo]").filter({ hasText: text });

test("a to-do is added, edited, ticked off, put back and deleted", async ({ page }) => {
  await openNotes(page);
  const add = page.getByRole("form", { name: "Add to-do" });
  await add.getByLabel("To-do", { exact: true }).fill("Call the plumber");
  await add.getByLabel(/^Due/).first().fill("2020-03-04");
  await add.getByLabel("To-do", { exact: true }).press("Enter");
  await expect(row(page, "Call the plumber")).toContainText("Was due");
  // ready for the next one, and the late one leads
  await expect(add.getByLabel("To-do", { exact: true })).toHaveValue("");
  await expect(page.locator("[data-todo]").first()).toContainText("Call the plumber");

  await page.getByRole("button", { name: "Edit: Call the plumber" }).click();
  const edit = page.getByRole("form", { name: "Edit: Call the plumber" });
  await edit.getByLabel("To-do", { exact: true }).fill("Call the electrician");
  await edit.getByRole("button", { name: "Save" }).click();
  await expect(row(page, "Call the electrician")).toBeVisible();

  await row(page, "Call the electrician").getByRole("checkbox").click();
  await expect(row(page, "Call the electrician")).toBeHidden();
  await page.reload();
  await page.getByText("Done (2)").click();
  await expect(row(page, "Call the electrician").getByRole("checkbox")).toBeChecked();
  await row(page, "Call the electrician").getByRole("checkbox").click();
  await expect(page.getByText("Done (1)")).toBeVisible();

  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Delete: Call the electrician" }).click();
  await expect(row(page, "Call the electrician")).toHaveCount(0);

  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Delete all done" }).click();
  await expect(page.getByText(/^Done \(/)).toHaveCount(0);
});

test("sits beside the journal on a wide screen, above it on a phone", async ({ page }) => {
  await openNotes(page);
  const box = async (s: string) => (await page.locator(s).boundingBox())!;
  expect((await box("[data-todos]")).x).toBeGreaterThan((await box("[data-journal]")).x);
  await page.setViewportSize({ width: 390, height: 844 });
  expect((await box("[data-todos]")).y).toBeLessThan((await box("[data-journal]")).y);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test("a day's to-dos show under its journal entry, and tick off there too", async ({ page }) => {
  await openNotes(page);
  const today = page.locator("[data-entry]").filter({ hasText: "A quiet day" });
  // the demo ticked one off today
  await expect(today.getByRole("checkbox", { name: "Cancel the old subscription" })).toBeChecked();

  const add = page.getByRole("form", { name: "Add to-do" });
  await add.getByLabel("To-do", { exact: true }).fill("Water the plants");
  await add.getByLabel(/^Due/).first().fill("today");
  await add.getByLabel("To-do", { exact: true }).press("Enter");
  const inEntry = today.getByRole("checkbox", { name: /Water the plants/ });
  await expect(inEntry).not.toBeChecked();
  await inEntry.click();
  await expect(inEntry).toBeChecked();
  await expect(page.getByText("Done (2)")).toBeVisible();
});
