import { Page } from "@playwright/test";

/**
 * The day every test runs on, wherever and whenever it really runs. The
 * demo seeds its data on days of the current month (rent on the 10th, a
 * card due on the 15th, a retainer on the 5th), so what's late, booked
 * ahead or on this statement depends on today: on the real calendar the
 * suite passed mid-month and failed on the 1st. Mid-month, each of those
 * days has a side.
 */
const TODAY = new Date(2026, 9, 17, 12, 0, 0);

/**
 * Today, for a test's own dates. Use it instead of new Date(), which is the
 * machine's clock; inside page.evaluate, new Date() is the page's and right.
 */
export function testNow(): Date {
  return new Date(TODAY);
}

const pinned = new WeakSet<Page>();

/**
 * The page's date starts at TODAY and keeps running, across reloads too.
 * Only the date moves: page.clock.install() would also replace the timers
 * and animation frames, which breaks gestures and changes what loads first.
 */
export async function pinClock(page: Page): Promise<void> {
  if (pinned.has(page)) return;
  pinned.add(page);
  await page.addInitScript((offset) => {
    const RealDate = Date;
    class PinnedDate extends RealDate {
      constructor(...args: unknown[]) {
        if (args.length === 0) super(RealDate.now() + offset);
        else super(...(args as [number]));
      }
      static now() {
        return RealDate.now() + offset;
      }
    }
    globalThis.Date = PinnedDate as DateConstructor;
  }, TODAY.getTime() - Date.now());
}
