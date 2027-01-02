"use client";

import { RefObject, useCallback, useEffect, useState } from "react";

/** How long after opening the list keeps today centred while the rest of the page loads around it. */
const SETTLE_MS = 1500;

/**
 * Today on a long list, for both layouts' Timeline:
 *
 * - opening it puts today's divider in the middle of the screen. What loads
 *   above it meanwhile (the runway, an earlier month) moves it, so it's put
 *   back for a moment, until you touch the page yourself. `entered` is the
 *   page's own note that this was done, so picking an account, which mounts
 *   the list again, leaves you where you were.
 * - `offscreen` says which way the divider is while it's out of view, for the
 *   button that leads back to it. Read on scroll rather than by an
 *   IntersectionObserver, which says nothing when a jump to the end of the
 *   page carries the divider from below to above.
 *
 * `topVar` is the CSS variable with the height of the bar pinned over the page.
 */
export function useTodayJump(el: HTMLElement | null, topVar: string, entered: RefObject<boolean>) {
  const [offscreen, setOffscreen] = useState<"up" | "down" | null>(null);

  useEffect(() => {
    if (!el) return;
    let frame = 0;
    const read = () => {
      frame = 0;
      const box = el.getBoundingClientRect();
      const top = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue(topVar)) || 44;
      setOffscreen(box.bottom < top ? "up" : box.top > window.innerHeight ? "down" : null);
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(read);
    };
    schedule();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, [el, topVar]);

  useEffect(() => {
    if (!el || entered.current) return;
    let put: { y: number; height: number } | null = null;
    const centre = () => {
      el.scrollIntoView({ block: "center", behavior: "auto" });
      put = { y: window.scrollY, height: document.documentElement.scrollHeight };
    };
    // a scroll with the page no taller or shorter than we left it is yours, however it was made:
    // a scrollbar dragged or the iPad's status bar tapped sends no touch or wheel
    const scrolled = () => {
      if (put && document.documentElement.scrollHeight === put.height && Math.abs(window.scrollY - put.y) > 2) stop();
    };
    const touched = ["wheel", "touchstart", "pointerdown", "keydown"] as const;
    const watcher = new ResizeObserver(centre);
    const stop = () => {
      entered.current = true;
      watcher.disconnect();
      window.clearTimeout(timer);
      window.removeEventListener("scroll", scrolled);
      for (const type of touched) window.removeEventListener(type, stop, true);
    };
    const timer = window.setTimeout(stop, SETTLE_MS);
    for (const type of touched) window.addEventListener(type, stop, { capture: true, passive: true });
    window.addEventListener("scroll", scrolled, { passive: true });
    // observing reports once straight away, a frame after the page is in place
    watcher.observe(document.body);
    return () => {
      watcher.disconnect();
      window.clearTimeout(timer);
      window.removeEventListener("scroll", scrolled);
      for (const type of touched) window.removeEventListener(type, stop, true);
    };
  }, [el, entered]);

  const jump = useCallback(() => {
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    el?.scrollIntoView({ block: "center", behavior: reduce ? "auto" : "smooth" });
  }, [el]);

  return { offscreen, jump };
}
