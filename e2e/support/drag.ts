import { Page } from "@playwright/test";

/**
 * Lets go of a drag, and waits until the page takes clicks again: for 50ms
 * after a drop dnd-kit swallows every click, so the drop itself isn't taken
 * for one. Nobody clicks that fast, but a test does, and its click was lost.
 */
export async function drop(page: Page): Promise<void> {
  await page.mouse.up();
  // the page's own timer, started after dnd-kit's and longer, so it ends after it
  await page.evaluate(() => new Promise((done) => setTimeout(done, 60)));
}
