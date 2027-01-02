"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { ConverterCard } from "@/components/converterCard";
import { InflationCard } from "@/components/inflationCard";
import { JournalTab } from "@/components/journalTab";
import { Segmented } from "@/components/pocket/kit";
import { RateAlertsCard } from "@/components/rateAlertsCard";
import { RateHistoryCard } from "@/components/rateHistoryCard";
import { TimersCard } from "@/components/timersCard";
import { TodoCard } from "@/components/todoCard";
import { Spinner } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import { replaceQuery } from "@/lib/ui/shallowUrl";
import { parseTab } from "@/lib/ui/urlTab";
import { usePocket } from "@/lib/ui/usePocket";

const TABS = ["tools", "journal"] as const;
type Tab = (typeof TABS)[number];

export default function GadgetsPage() {
  // useSearchParams needs a Suspense boundary on a prerendered page
  return (
    <Suspense fallback={<Spinner />}>
      <GadgetsScreen />
    </Suspense>
  );
}

/**
 * Gadgets: small tools that sit beside the money rather than in it. The
 * first tab has date timers (countdowns and counts since, stored per user),
 * a converter on the app's own live rates with pinned conversions, rate
 * alerts, rate history, and an inflation calculator; the second
 * (?tab=journal) is a journal with a to-do list beside it. Nothing here touches a balance.
 */
function GadgetsScreen() {
  const { t } = useI18n();
  const params = useSearchParams();
  const pocket = usePocket();
  const tab: Tab = parseTab(params.get("tab"), TABS, "tools");
  const pick = (next: Tab) => replaceQuery(next === "tools" ? "/gadgets" : `/gadgets?tab=${next}`);
  const labels: Record<Tab, string> = { tools: t("journal.tabTools"), journal: t("todos.tab") };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold">{t("gadgets.title")}</h1>
        <p className="text-sm text-zinc-500 dark:text-zinc-400">{t(tab === "journal" ? "todos.intro" : "gadgets.intro")}</p>
      </div>
      {pocket ? (
        <Segmented<Tab> label={t("journal.tabs")} value={tab} options={TABS.map((id) => ({ value: id, label: labels[id] }))} onChange={pick} />
      ) : (
        <div role="tablist" aria-label={t("journal.tabs")} className="flex gap-1 overflow-x-auto border-b border-[var(--edge)]">
          {TABS.map((id) => (
            <button
              key={id}
              role="tab"
              type="button"
              aria-selected={tab === id}
              onClick={() => pick(id)}
              className={`-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium ${
                tab === id
                  ? "border-teal-600 text-teal-700 dark:text-teal-300"
                  : "border-transparent text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-300"
              }`}
            >
              {labels[id]}
            </button>
          ))}
        </div>
      )}
      {tab === "journal" ? <Notes /> : <Tools />}
    </div>
  );
}

/** The journal, and the to-do list beside it; on a narrow screen the list comes first, as the journal only grows. */
function Notes() {
  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <TodoCard className="lg:order-last" />
      <JournalTab />
    </div>
  );
}

function Tools() {
  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <div className="space-y-4">
        <section data-gadget="timers">
          <TimersCard />
        </section>
        <section data-gadget="history">
          <RateHistoryCard />
        </section>
      </div>
      <div className="space-y-4">
        <section data-gadget="converter">
          <ConverterCard />
        </section>
        <section data-gadget="alerts">
          <RateAlertsCard />
        </section>
        <section data-gadget="inflation">
          <InflationCard />
        </section>
      </div>
    </div>
  );
}
