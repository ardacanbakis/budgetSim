"use client";

import { Fragment, ReactNode, useEffect } from "react";
import { Card } from "@/components/ui";
import { useI18n } from "@/lib/i18n";

/**
 * Settings → How to use: a short guide to the app, in sections a link can
 * open at (/settings?tab=guide#dashboard). The words are in lib/i18n/guide.ts;
 * this says which sections there are and how many lines each has.
 */
export const GUIDE = [
  { id: "start", lines: 4 },
  { id: "pages", lines: 9 },
  { id: "money", lines: 5 },
  { id: "dashboard", lines: 6 },
  { id: "ahead", lines: 4 },
  { id: "back", lines: 2 },
  { id: "devices", lines: 3 },
  { id: "data", lines: 2 },
] as const;

/** A line with **names on screen** in bold. */
function rich(text: string): ReactNode {
  return text.split(/\*\*(.+?)\*\*/g).map((part, i) =>
    i % 2 === 1 ? (
      <strong key={i} className="font-semibold text-zinc-900 dark:text-zinc-100">
        {part}
      </strong>
    ) : (
      <Fragment key={i}>{part}</Fragment>
    )
  );
}

export function GuideCard() {
  const { t } = useI18n();

  // the tab renders after the page has loaded, too late for the browser's own jump to #section
  useEffect(() => {
    const id = window.location.hash.slice(1);
    if (id && GUIDE.some((s) => s.id === id)) document.getElementById(`guide-${id}`)?.scrollIntoView({ block: "start" });
  }, []);

  return (
    <Card>
      <article data-guide className="space-y-6 p-5 text-sm leading-relaxed text-zinc-700 dark:text-zinc-300">
        <header id="guide-top" className="scroll-mt-20 space-y-1">
          <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-100">{t("guide.title")}</h2>
          <p className="text-zinc-500">{t("guide.intro")}</p>
        </header>

        <nav aria-label={t("guide.contents")} className="rounded-lg bg-[var(--edge-soft)] p-3">
          <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-zinc-400">{t("guide.contents")}</p>
          <ol className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
            {GUIDE.map((s, i) => (
              <li key={s.id}>
                <a href={`#guide-${s.id}`} className="text-teal-700 hover:underline dark:text-teal-300">
                  {i + 1}. {t(`guide.${s.id}Title`)}
                </a>
              </li>
            ))}
          </ol>
        </nav>

        {GUIDE.map((s, i) => (
          <section key={s.id} id={`guide-${s.id}`} data-guide-section={s.id} className="scroll-mt-20 space-y-2">
            <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
              {i + 1}. {t(`guide.${s.id}Title`)}
            </h3>
            <ul className="list-disc space-y-1.5 pl-5 marker:text-zinc-400">
              {Array.from({ length: s.lines }, (_, n) => (
                <li key={n}>{rich(t(`guide.${s.id}${n + 1}`))}</li>
              ))}
            </ul>
          </section>
        ))}

        <a href="#guide-top" className="inline-block text-xs text-teal-700 hover:underline dark:text-teal-300">
          ↑ {t("guide.backToTop")}
        </a>
      </article>
    </Card>
  );
}
