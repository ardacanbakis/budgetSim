"use client";

import dynamic from "next/dynamic";
import { useMemo, useState } from "react";
import { Badge, Button, Card, CardHeader, EmptyState, Field, Input, Modal, Select, Spinner, Textarea } from "@/components/ui";
import { useRepo } from "@/lib/data/provider";
import {
  KEYS,
  useAccounts,
  useAppMutation,
  useCategories,
  useRates,
  useTransactions,
  useUserSettings,
  useVictvsPayouts,
  useVictvsSessions,
} from "@/lib/data/queries";
import { MarkPaidInput, NewVictvsSession, VictvsSessionPatch } from "@/lib/data/repo";
import { DEFAULT_VICTVS_AMOUNTS, VictvsSession, victvsTypeList } from "@/lib/data/types";
import { expectedArrival, usualCut } from "@/lib/domain/convertedIncome";
import { formatAmount } from "@/lib/domain/currencies";
import { snapshotFromTable } from "@/lib/domain/fx";
import { sumAmounts } from "@/lib/domain/money";
import { todayISO } from "@/lib/domain/recurrence";
import { ParsedSession, parseVictvsPaste } from "@/lib/domain/victvsParser";
import { useFormatDate } from "@/lib/useFormatDate";
import { PageCanvas, PageLayoutButton, usePageCanvas } from "@/components/pageCanvas";
import { useI18n } from "@/lib/i18n";
import { ColumnsToggle, columnClass, useColumns } from "@/components/columns";
import { COLLAPSE_HISTORY_KEY, useLocalToggle } from "@/lib/prefs";
import { initialFold } from "@/lib/ui/monthFold";
import { useVictvsForecast, VictvsForecastView } from "@/components/victvsForecast";
import { RemittanceModal } from "@/components/victvsRemittance";
import { ParsedRemittance } from "@/lib/domain/victvsRemittance";
import { pocketable } from "@/components/pocket/pocketable";
import { unpaidSplit } from "@/lib/ui/pocket/victvsRanges";

const PocketVictvs = dynamic(() => import("@/components/pocket/victvs").then((m) => m.PocketVictvs), {
  ssr: false,
  loading: () => <Spinner />,
});

export default pocketable(VictvsPage, PocketVictvs);

type Filter = "unpaid" | "paid" | "all";

const VICTVS_KEYS = [KEYS.victvsSessions, KEYS.victvsPayouts, KEYS.transactions, KEYS.accounts];

export function typeBadgeTone(type: string): "sky" | "green" | "amber" | "zinc" {
  switch (type) {
    case "IWCF":
      return "sky";
    case "CIPS OR":
      return "green";
    case "CIPS CR":
      return "amber";
    default:
      return "zinc";
  }
}

function VictvsPage() {
  const { t, locale } = useI18n();
  const fmtDate = useFormatDate();
  const repo = useRepo();
  const sessions = useVictvsSessions();
  const payouts = useVictvsPayouts();
  const accounts = useAccounts();
  const rates = useRates();
  const settings = useUserSettings();
  const forecast = useVictvsForecast(12);

  const [filter, setFilter] = useState<Filter>("all");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const { columns, setColumns } = useColumns("renovator-cols-victvs");
  const canvas = usePageCanvas("victvs");
  const collapseHistory = useLocalToggle(COLLAPSE_HISTORY_KEY, true);
  const [latestFirst, setLatestFirst] = useState(true);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [editing, setEditing] = useState<VictvsSession | null>(null);
  const [payOpen, setPayOpen] = useState(false);
  const [remitOpen, setRemitOpen] = useState(false);
  // sessions ticked in a remittance, on their way through the mark-paid dialog
  const [remitPay, setRemitPay] = useState<{ sessions: VictvsSession[]; remittance: ParsedRemittance; key: number } | null>(null);

  const createSessions = useAppMutation((inputs: NewVictvsSession[]) => repo.createVictvsSessions(inputs), [KEYS.victvsSessions]);
  const deleteSession = useAppMutation((id: string) => repo.deleteVictvsSession(id), [KEYS.victvsSessions]);
  const updateSession = useAppMutation(
    ({ id, patch }: { id: string; patch: VictvsSessionPatch }) => repo.updateVictvsSession(id, patch),
    [KEYS.victvsSessions]
  );
  const deleteSessions = useAppMutation(
    (ids: string[]) => Promise.all(ids.map((id) => repo.deleteVictvsSession(id))).then(() => undefined),
    [KEYS.victvsSessions]
  );
  const markPaid = useAppMutation((input: MarkPaidInput) => repo.markVictvsPaid(input), VICTVS_KEYS);
  const markUnpaid = useAppMutation((ids: string[]) => repo.markVictvsUnpaid(ids), [KEYS.victvsSessions]);
  const undoPayout = useAppMutation((id: string) => repo.unmarkVictvsPayout(id), VICTVS_KEYS);

  const defaults: Record<string, number> = { ...DEFAULT_VICTVS_AMOUNTS, ...(settings.data?.victvsDefaults ?? {}) };

  // year → month grouping, both levels sortable and collapsible
  const groups = useMemo(() => {
    let all = sessions.data ?? [];
    if (filter !== "all") all = all.filter((s) => s.status === filter);
    const byMonth = new Map<string, VictvsSession[]>();
    for (const s of all) {
      const key = s.date.slice(0, 7);
      byMonth.set(key, [...(byMonth.get(key) ?? []), s]);
    }
    const months = [...byMonth.entries()]
      .map(([month, items]) => ({
        month,
        items: items.sort((a, b) => (latestFirst ? (a.date < b.date ? 1 : -1) : a.date > b.date ? 1 : -1)),
      }))
      .sort((a, b) => (latestFirst ? (a.month < b.month ? 1 : -1) : a.month > b.month ? 1 : -1));
    const byYear = new Map<string, typeof months>();
    for (const m of months) {
      const year = m.month.slice(0, 4);
      byYear.set(year, [...(byYear.get(year) ?? []), m]);
    }
    return [...byYear.entries()].sort((a, b) => (latestFirst ? (a[0] < b[0] ? 1 : -1) : a[0] > b[0] ? 1 : -1));
  }, [sessions.data, filter, latestFirst]);

  // payouts grouped year → month, mirroring the sessions above them
  const payoutGroups = useMemo(() => {
    const byMonth = new Map<string, typeof list>();
    type Payout = (typeof list)[number];
    const list = payouts.data ?? [];
    for (const p of list) {
      const key = p.paymentDate.slice(0, 7);
      byMonth.set(key, [...(byMonth.get(key) ?? []), p] as Payout[]);
    }
    const months = [...byMonth.entries()]
      .map(([month, items]) => ({
        month,
        items: [...items].sort((a, b) => (latestFirst ? (a.paymentDate < b.paymentDate ? 1 : -1) : a.paymentDate > b.paymentDate ? 1 : -1)),
        total: sumAmounts("USD", items.map((p) => p.total)),
      }))
      .sort((a, b) => (latestFirst ? (a.month < b.month ? 1 : -1) : a.month > b.month ? 1 : -1));
    const byYear = new Map<string, typeof months>();
    for (const m of months) {
      const year = m.month.slice(0, 4);
      byYear.set(year, [...(byYear.get(year) ?? []), m]);
    }
    return [...byYear.entries()].sort((a, b) => (latestFirst ? (a[0] < b[0] ? 1 : -1) : a[0] > b[0] ? 1 : -1));
  }, [payouts.data, latestFirst]);

  // owed now is what's been held; sessions booked ahead aren't owed yet
  const unpaid = unpaidSplit(sessions.data ?? [], todayISO());
  const selectedSessions = (sessions.data ?? []).filter((s) => selected.has(s.id));
  const selectedUnpaid = selectedSessions.filter((s) => s.status === "unpaid");
  const selectedPaid = selectedSessions.filter((s) => s.status === "paid");
  const selectedTotal = sumAmounts("USD", selectedUnpaid.map((s) => s.amount));

  // on arrival sessions ahead are folded (months and years after this one),
  // and earlier years too while history collapses
  const thisMonth = todayISO().slice(0, 7);
  const currentYear = thisMonth.slice(0, 4);
  const [collapseInit, setCollapseInit] = useState(false);
  if (!collapseInit && collapseHistory.loaded && (groups.length > 0 || payoutGroups.length > 0)) {
    setCollapseInit(true);
    setCollapsed(
      new Set([
        ...initialFold(groups, thisMonth, collapseHistory.value),
        ...(collapseHistory.value ? payoutGroups.map(([year]) => `payouts-${year}`).filter((k) => k !== `payouts-${currentYear}`) : []),
      ])
    );
  }

  if (sessions.isLoading || accounts.isLoading || settings.isLoading) return <Spinner />;

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  /** select all sessions in [from,to] day range of a month (toggles off when all already selected) */
  const selectRange = (items: VictvsSession[], fromDay: number, toDay: number) => {
    const targets = items.filter((s) => {
      const day = Number(s.date.slice(8, 10));
      return day >= fromDay && day <= toDay;
    });
    setSelected((prev) => {
      const next = new Set(prev);
      const allIn = targets.every((s) => next.has(s.id));
      for (const s of targets) {
        if (allIn) next.delete(s.id);
        else next.add(s.id);
      }
      return next;
    });
  };

  const toggleCollapsed = (key: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const monthLabel = (month: string) =>
    new Date(`${month}-01T00:00:00`).toLocaleDateString(locale === "tr" ? "tr-TR" : "en-US", { month: "long" });

  // the page's sections, each drawn once: in its usual place below, or where Edit layout put it
  const forecastCard = forecast && (sessions.data ?? []).length > 0 ? (
    <Card>
      <CardHeader title={t("victvs.forecastTitle")} />
      <div className="p-4">
        <VictvsForecastView forecast={forecast} editable />
      </div>
    </Card>
  ) : null;
  const sessionList = (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="flex gap-1 rounded-lg bg-[var(--edge-soft)] p-1">
            {(["unpaid", "paid", "all"] as Filter[]).map((f) => (
              <button
                key={f}
                onClick={() => setFilter(f)}
                className={`rounded-md px-3 py-1 text-sm font-medium ${filter === f ? "bg-[var(--surface)] shadow-sm" : "text-zinc-500"}`}
              >
                {f === "all" ? t("common.all") : t(`victvs.${f}`)}
              </button>
            ))}
          </div>
          <button onClick={() => setLatestFirst(!latestFirst)} className="text-xs text-teal-600 hover:underline">
            {latestFirst ? t("portfolio.sortLatest") : t("portfolio.sortOldest")} ⇅
          </button>
        </div>
        <div className="flex gap-2">
          {selectedUnpaid.length > 1 ? (
            <Button
              variant="danger"
              onClick={() => {
                if (window.confirm(t("victvs.bulkDeleteConfirm", { count: selectedUnpaid.length }))) {
                  deleteSessions.mutate(selectedUnpaid.map((s) => s.id));
                  setSelected(new Set());
                }
              }}
            >
              {t("victvs.bulkDelete")} ({selectedUnpaid.length})
            </Button>
          ) : null}
          {selectedPaid.length > 0 ? (
            <Button
              onClick={() => {
                markUnpaid.mutate(selectedPaid.map((s) => s.id));
                setSelected(new Set());
              }}
            >
              {t("victvs.markUnpaid")} ({selectedPaid.length})
            </Button>
          ) : null}
          {selectedUnpaid.length > 0 ? (
            <Button variant="primary" onClick={() => setPayOpen(true)}>
              {t("victvs.markPaid")} · {formatAmount(selectedTotal, "USD", locale)}
            </Button>
          ) : null}
        </div>
      </div>

      {groups.length === 0 ? (
        <EmptyState>{t("victvs.empty")}</EmptyState>
      ) : (
        groups.map(([year, months]) => {
          const yearCollapsed = collapsed.has(year);
          const yearTotal = sumAmounts("USD", months.flatMap((m) => m.items.map((s) => s.amount)));
          return (
            <div key={year} className="space-y-3">
              <button onClick={() => toggleCollapsed(year)} className="flex w-full items-center gap-2 text-left">
                <span className="text-lg font-bold">{yearCollapsed ? "▸" : "▾"} {year}</span>
                <span className="text-sm text-zinc-400 tabular-nums">{formatAmount(yearTotal, "USD", locale)}</span>
              </button>
              {yearCollapsed ? null : (
                <div className={columnClass(columns)}>
                  {months.map(({ month, items }) => {
                    const monthCollapsed = collapsed.has(month);
                    const monthTotal = sumAmounts("USD", items.map((s) => s.amount));
                    const monthUnpaid = items.filter((s) => s.status === "unpaid");
                    return (
                      <Card key={month}>
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--edge-soft)] px-4 py-2.5">
                          <button
                            onClick={() => toggleCollapsed(month)}
                            aria-expanded={!monthCollapsed}
                            data-month-toggle={month}
                            className="flex items-center gap-2 text-sm font-semibold"
                          >
                            <span>{monthCollapsed ? "▸" : "▾"}</span>
                            {monthLabel(month)}
                            <span className="font-normal text-zinc-400">
                              {items.length} {t("victvs.sessions")} · <span className="tabular-nums">{formatAmount(monthTotal, "USD", locale)}</span>
                            </span>
                            {monthUnpaid.length > 0 ? <Badge tone="amber">{monthUnpaid.length} {t("victvs.unpaid").toLowerCase()}</Badge> : null}
                          </button>
                          {!monthCollapsed ? (
                            <div className="flex gap-1.5">
                              <Button variant="ghost" onClick={() => selectRange(items, 1, 15)}>
                                {t("victvs.firstHalf")}
                              </Button>
                              <Button variant="ghost" onClick={() => selectRange(items, 16, 31)}>
                                {t("victvs.secondHalf")}
                              </Button>
                              <Button variant="ghost" onClick={() => selectRange(items, 1, 31)}>
                                {t("common.all")}
                              </Button>
                            </div>
                          ) : null}
                        </div>
                        {monthCollapsed ? null : (
                          <ul className="divide-y divide-[var(--edge-soft)]">
                            {items.map((s) => (
                              <SessionRow
                                key={s.id}
                                session={s}
                                selected={selected.has(s.id)}
                                onToggle={() => toggle(s.id)}
                                onEdit={() => setEditing(s)}
                                onDelete={() => deleteSession.mutate(s.id)}
                              />
                            ))}
                          </ul>
                        )}
                      </Card>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })
      )}
    </div>
  );
  const payoutsCard = payoutGroups.length > 0 ? (
    <Card>
      <CardHeader title={t("victvs.payouts")} />
      <div className="space-y-2 p-2">
        {payoutGroups.map(([year, months]) => {
          const key = `payouts-${year}`;
          const yearCollapsed = collapsed.has(key);
          const yearTotal = sumAmounts("USD", months.flatMap((m) => m.items.map((p) => p.total)));
          return (
            <div key={key}>
              <button onClick={() => toggleCollapsed(key)} className="flex w-full items-center gap-2 px-2 py-1.5 text-left">
                <span className="text-sm font-bold">{yearCollapsed ? "▸" : "▾"} {year}</span>
                <span className="text-xs text-zinc-400 tabular-nums">{formatAmount(yearTotal, "USD", locale)}</span>
              </button>
              {yearCollapsed
                ? null
                : months.map(({ month, items, total }) => (
                    <div key={month} className="ml-3 border-l border-[var(--edge-soft)] pl-2">
                      <div className="flex items-center gap-2 px-2 pt-1.5 text-[11px] font-semibold uppercase tracking-wide text-zinc-400">
                        {monthLabel(month)}
                        <span className="font-normal normal-case tabular-nums">{formatAmount(total, "USD", locale)}</span>
                      </div>
                      <ul className="divide-y divide-[var(--edge-soft)]">
                        {items.map((p) => {
                          const account = (accounts.data ?? []).find((a) => a.id === p.accountId);
                          return (
                            <li key={p.id} className="flex items-center justify-between gap-2 px-2 py-2.5 text-sm">
                              <div>
                                <span className="font-medium text-green-600 tabular-nums">+{formatAmount(p.total, "USD", locale)}</span>
                                <span className="ml-2 text-zinc-500">
                                  {p.sessionCount} {t("victvs.sessions")} → {account?.name ?? "?"} · {fmtDate(p.paymentDate)}
                                </span>
                              </div>
                              <Button variant="ghost" onClick={() => window.confirm(t("common.confirmDelete")) && undoPayout.mutate(p.id)}>
                                {t("victvs.undoPayout")}
                              </Button>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  ))}
            </div>
          );
        })}
      </div>
    </Card>
  ) : null;

  return (
    <div className={`mx-auto space-y-4 ${columns === 1 ? "max-w-5xl 3xl:max-w-7xl" : "max-w-none"}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold">{t("victvs.title")}</h1>
          <p className="text-sm text-zinc-500">
            {t("victvs.unpaid")}: <span className="font-semibold text-green-600 tabular-nums">{formatAmount(unpaid.now.total, "USD", locale)}</span>
            {unpaid.scheduled.count > 0 ? (
              <span className="ml-2 text-xs" data-victvs-scheduled>
                {t("victvs.scheduledLine", { amount: formatAmount(unpaid.scheduled.total, "USD", locale), count: unpaid.scheduled.count })}
              </span>
            ) : null}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <PageLayoutButton canvas={canvas} />
          <ColumnsToggle columns={columns} onChange={setColumns} />
          <Button onClick={() => setAddOpen(true)}>+ {t("victvs.addSession")}</Button>
          <Button onClick={() => setRemitOpen(true)} data-remit-open>
            ✓ {t("victvs.remitButton")}
          </Button>
          <Button variant="primary" onClick={() => setPasteOpen(true)}>
            ⎘ {t("victvs.pasteButton")}
          </Button>
        </div>
      </div>

      <PageCanvas
        canvas={canvas}
        sections={[
          forecastCard && { id: "forecast", label: t("victvs.forecastTitle"), w: 12, node: forecastCard },
          { id: "sessions", label: t("pageLayout.sessions"), w: 12, node: sessionList },
          payoutsCard && { id: "payouts", label: t("victvs.payouts"), w: 12, node: payoutsCard },
        ]}
      >
        {forecastCard}
        {sessionList}
        {payoutsCard}
      </PageCanvas>

      <PasteModal
        open={pasteOpen}
        defaults={defaults}
        onClose={() => setPasteOpen(false)}
        onSave={async (rows) => {
          await createSessions.mutateAsync(
            rows.map((r) => ({
              date: r.date,
              sessionType: r.sessionType,
              sessionNo: r.sessionNo,
              amount: r.amount ?? defaults[r.sessionType] ?? 0,
              source: "paste" as const,
            }))
          );
          setPasteOpen(false);
        }}
      />

      <AddModal
        open={addOpen}
        defaults={defaults}
        onClose={() => setAddOpen(false)}
        onSave={async (input) => {
          await createSessions.mutateAsync([input]);
          setAddOpen(false);
        }}
      />

      {editing ? (
        <AddModal
          key={editing.id}
          open
          defaults={defaults}
          session={editing}
          onClose={() => setEditing(null)}
          onSave={async (input) => {
            await updateSession.mutateAsync({ id: editing.id, patch: sessionPatch(editing, input) });
            setEditing(null);
          }}
        />
      ) : null}

      <MarkPaidModal
        open={payOpen}
        onClose={() => setPayOpen(false)}
        sessions={selectedUnpaid}
        defaultAccountId={settings.data?.victvsAccountId ?? null}
        onConfirm={async (accountId, paymentDate, receivedAmount, categoryId, legacy) => {
          await markPaid.mutateAsync({
            sessionIds: selectedUnpaid.map((s) => s.id),
            accountId,
            paymentDate,
            receivedAmount,
            totalUsd: selectedTotal,
            categoryId,
            fxSnapshot: rates.data ? snapshotFromTable(rates.data) : null,
            legacy,
          });
          setSelected(new Set());
          setPayOpen(false);
        }}
      />

      <RemittanceModal
        open={remitOpen}
        sessions={sessions.data ?? []}
        typeTone={typeBadgeTone}
        onClose={() => setRemitOpen(false)}
        onMarkPaid={(chosen, remittance) => {
          setRemitOpen(false);
          setRemitPay({ sessions: chosen, remittance, key: Date.now() });
        }}
      />

      {remitPay ? (
        <MarkPaidModal
          key={remitPay.key}
          open
          onClose={() => setRemitPay(null)}
          sessions={remitPay.sessions}
          defaultAccountId={settings.data?.victvsAccountId ?? null}
          initialPaymentDate={remitPay.remittance.paymentDate ?? undefined}
          remittedUsd={remitPay.remittance.currency && remitPay.remittance.currency !== "USD" ? null : remitPay.remittance.amount}
          onConfirm={async (accountId, paymentDate, receivedAmount, categoryId, legacy) => {
            await markPaid.mutateAsync({
              sessionIds: remitPay.sessions.map((s) => s.id),
              accountId,
              paymentDate,
              receivedAmount,
              totalUsd: sumAmounts("USD", remitPay.sessions.map((s) => s.amount)),
              categoryId,
              fxSnapshot: rates.data ? snapshotFromTable(rates.data) : null,
              legacy,
            });
            setRemitPay(null);
          }}
        />
      ) : null}
    </div>
  );
}

function SessionRow({
  session,
  selected,
  onToggle,
  onEdit,
  onDelete,
}: {
  session: VictvsSession;
  selected: boolean;
  onToggle: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const { t, locale } = useI18n();
  const fmtDate = useFormatDate();
  const unpaid = session.status === "unpaid";
  return (
    <li className="flex items-center gap-3 px-4 py-2.5">
      <input type="checkbox" checked={selected} onChange={onToggle} className="h-4 w-4 accent-teal-600" aria-label={session.sessionType} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={typeBadgeTone(session.sessionType)}>{session.sessionType}</Badge>
          {session.sessionNo ? <span className="font-mono text-xs text-zinc-400">#{session.sessionNo}</span> : null}
          <Badge tone={unpaid ? "amber" : "green"}>{t(`victvs.${session.status}`)}</Badge>
        </div>
        <div className="mt-0.5 text-xs text-zinc-500">{fmtDate(session.date)}</div>
      </div>
      <div className="text-sm font-semibold text-green-600 tabular-nums">{formatAmount(session.amount, "USD", locale)}</div>
      <Button variant="ghost" aria-label={t("victvs.editSession")} onClick={onEdit}>
        ✎
      </Button>
      {unpaid ? (
        <Button variant="ghost" aria-label={t("common.delete")} onClick={() => window.confirm(t("common.confirmDelete")) && onDelete()}>
          ✕
        </Button>
      ) : null}
    </li>
  );
}

export function PasteModal({
  open,
  defaults,
  onClose,
  onSave,
}: {
  open: boolean;
  defaults: Record<string, number>;
  onClose: () => void;
  onSave: (rows: ParsedSession[]) => Promise<void>;
}) {
  const { t, locale } = useI18n();
  const [text, setText] = useState("");
  const [rows, setRows] = useState<ParsedSession[] | null>(null);

  function preview() {
    const result = parseVictvsPaste(text);
    setRows(result.sessions.map((s) => ({ ...s, amount: s.amount ?? (s.sessionType ? defaults[s.sessionType] ?? null : null) })));
  }

  function updateRow(i: number, patch: Partial<ParsedSession>) {
    setRows((prev) => (prev ? prev.map((r, idx) => (idx === i ? { ...r, ...patch } : r)) : prev));
  }

  function reset() {
    setText("");
    setRows(null);
  }

  const blankRows = rows?.filter((r) => !r.date || !r.sessionType).length ?? 0;

  return (
    <Modal
      open={open}
      onClose={() => {
        reset();
        onClose();
      }}
      title={t("victvs.pasteTitle")}
      wide
    >
      <div className="space-y-3">
        <p className="text-sm text-zinc-500">{t("victvs.pasteHint")}</p>
        <Textarea rows={6} placeholder={"23 Jan 25\tV3 - ONLINE\t69930\t60\n02 Mar 25\tARI\t70829\t60"} value={text} onChange={(e) => setText(e.target.value)} />
        <div className="flex justify-end">
          <Button onClick={preview} disabled={!text.trim()}>
            {t("victvs.parse")}
          </Button>
        </div>

        {rows != null ? (
          <div className="space-y-2">
            <div className="flex flex-wrap gap-2 text-sm">
              <Badge tone="green">{t("victvs.parsedCount", { count: rows.length })}</Badge>
              {blankRows > 0 ? <Badge tone="amber">{t("victvs.needsAttention", { count: blankRows })}</Badge> : null}
            </div>
            {blankRows > 0 ? <p className="text-xs text-zinc-400">{t("victvs.fillHint")}</p> : null}
            {rows.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="stack-sm w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs text-zinc-400">
                      <th className="py-1 pr-2 font-medium">{t("common.date")}</th>
                      <th className="py-1 pr-2 font-medium">{t("victvs.sessionType")}</th>
                      <th className="py-1 pr-2 font-medium">{t("victvs.sessionNo")}</th>
                      <th className="py-1 font-medium">{t("common.amount")} ($)</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r, i) => {
                      const needsAttention = !r.date || !r.sessionType;
                      return (
                        <tr key={i} className={needsAttention ? "bg-amber-50/60 dark:bg-amber-950/30" : ""}>
                          <td className="py-1 pr-2" data-label={t("common.date")}>
                            <Input type="date" value={r.date} onChange={(e) => updateRow(i, { date: e.target.value })} className={!r.date ? "!border-amber-400" : ""} />
                          </td>
                          <td className="py-1 pr-2" data-label={t("victvs.sessionType")}>
                            <Select
                              value={r.sessionType}
                              onChange={(e) =>
                                updateRow(i, {
                                  sessionType: e.target.value,
                                  amount: e.target.value ? defaults[e.target.value] ?? r.amount : r.amount,
                                })
                              }
                              className={!r.sessionType ? "!border-amber-400" : ""}
                            >
                              <option value="">— {t("victvs.pickType")} —</option>
                              {victvsTypeList(defaults).map((type) => (
                                <option key={type} value={type}>
                                  {type}
                                </option>
                              ))}
                            </Select>
                          </td>
                          <td className="py-1 pr-2" data-label={t("victvs.sessionNo")}>
                            <Input value={r.sessionNo} onChange={(e) => updateRow(i, { sessionNo: e.target.value })} className="!w-28 font-mono" />
                          </td>
                          <td className="py-1" data-label={`${t("common.amount")} ($)`}>
                            <Input
                              type="number"
                              step="any"
                              min="0"
                              value={r.amount ?? ""}
                              onChange={(e) => updateRow(i, { amount: e.target.value === "" ? null : Number(e.target.value) })}
                            />
                          </td>
                          <td className="py-1 pl-1">
                            <Button variant="ghost" aria-label={t("common.delete")} onClick={() => setRows((prev) => prev!.filter((_, idx) => idx !== i))}>
                              ✕
                            </Button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                <div className="mt-1 text-right text-xs text-zinc-500">
                  {t("common.total")}:{" "}
                  {formatAmount(sumAmounts("USD", rows.map((r) => r.amount ?? 0)), "USD", locale)}
                </div>
              </div>
            ) : null}
            <div className="flex justify-end gap-2">
              <Button
                onClick={() => {
                  reset();
                  onClose();
                }}
              >
                {t("common.cancel")}
              </Button>
              <Button
                variant="primary"
                disabled={rows.length === 0}
                onClick={async () => {
                  // rows still missing a date get today's date; missing types save blank
                  await onSave(rows.map((r) => ({ ...r, date: r.date || todayISO() })));
                  reset();
                }}
              >
                {t("victvs.saveSessions", { count: rows.length })}
              </Button>
            </div>
          </div>
        ) : null}
      </div>
    </Modal>
  );
}

/** What an edit changed — a paid session keeps the amount its payout was made of. */
export function sessionPatch(session: VictvsSession, input: NewVictvsSession): VictvsSessionPatch {
  return {
    date: input.date,
    sessionType: input.sessionType,
    sessionNo: input.sessionNo ?? "",
    ...(session.status === "paid" ? {} : { amount: input.amount }),
  };
}

/**
 * Adds a session, or — given `session` — edits one. A paid session's amount
 * is locked: it's already part of a payout that landed in an account, so
 * changing it means marking it unpaid first. Remount it (key) per session so
 * the fields start from that session.
 */
export function AddModal({
  open,
  defaults,
  session,
  onClose,
  onSave,
}: {
  open: boolean;
  defaults: Record<string, number>;
  session?: VictvsSession;
  onClose: () => void;
  onSave: (input: NewVictvsSession) => Promise<void>;
}) {
  const { t } = useI18n();
  const [date, setDate] = useState(session?.date ?? todayISO());
  const [sessionType, setSessionType] = useState<string>(session?.sessionType ?? "IWCF");
  const [sessionNo, setSessionNo] = useState(session?.sessionNo ?? "");
  const [amount, setAmount] = useState(session ? String(session.amount) : "");
  const [saving, setSaving] = useState(false);
  const amountLocked = session?.status === "paid";

  const effectiveAmount = amount === "" ? String(defaults[sessionType] ?? "") : amount;
  const types = victvsTypeList(defaults);
  if (session && session.sessionType && !types.includes(session.sessionType)) types.push(session.sessionType);

  return (
    <Modal open={open} onClose={onClose} title={session ? t("victvs.editSession") : t("victvs.addSession")}>
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          if (saving) return; // double-Enter guard
          setSaving(true);
          try {
            await onSave({ date, sessionType, sessionNo, amount: Number(effectiveAmount), source: session?.source ?? "manual" });
            if (!session) {
              setSessionNo("");
              setAmount("");
            }
          } finally {
            setSaving(false);
          }
        }}
      >
        <div className="grid grid-cols-2 gap-3">
          <Field label={t("common.date")}>
            <Input type="date" required value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
          <Field label={t("victvs.sessionType")}>
            <Select
              value={sessionType}
              onChange={(e) => {
                setSessionType(e.target.value);
                if (!amountLocked) setAmount("");
              }}
            >
              {types.map((type) => (
                <option key={type} value={type}>
                  {type}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t("victvs.sessionNo")}>
            <Input value={sessionNo} onChange={(e) => setSessionNo(e.target.value)} placeholder="37324" className="font-mono" />
          </Field>
          <Field label={`${t("common.amount")} (USD)`} hint={amountLocked ? t("victvs.paidAmountLocked") : undefined}>
            <Input
              type="number"
              step="any"
              min="0"
              required
              inputMode="decimal"
              value={effectiveAmount}
              disabled={amountLocked}
              onChange={(e) => setAmount(e.target.value)}
            />
          </Field>
        </div>
        <div className="flex justify-end gap-2">
          <Button type="button" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" variant="primary" disabled={saving}>
            {t("common.save")}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export function MarkPaidModal({
  open,
  onClose,
  sessions,
  defaultAccountId,
  initialPaymentDate,
  remittedUsd,
  onConfirm,
}: {
  open: boolean;
  onClose: () => void;
  sessions: VictvsSession[];
  defaultAccountId: string | null;
  /** a remittance's payment date; the dialog starts on today otherwise */
  initialPaymentDate?: string;
  /** USD a remittance says was paid: the received amount starts from it rather than the sessions' total */
  remittedUsd?: number | null;
  onConfirm: (accountId: string, paymentDate: string, receivedAmount: number, categoryId: string | null, legacy: boolean) => Promise<void>;
}) {
  const { t, locale } = useI18n();
  const accounts = useAccounts();
  const categories = useCategories();
  const rates = useRates();
  const transactions = useTransactions();
  const [accountId, setAccountId] = useState("");
  const [paymentDate, setPaymentDate] = useState(initialPaymentDate ?? todayISO());
  const [received, setReceived] = useState("");
  const [receivedTouched, setReceivedTouched] = useState(false);
  const [legacy, setLegacy] = useState(false);
  const [saving, setSaving] = useState(false);

  const totalUsd = sumAmounts("USD", sessions.map((s) => s.amount));
  const active = (accounts.data ?? []).filter((a) => !a.archived && a.kind !== "credit_card");
  const account =
    active.find((a) => a.id === accountId) ??
    active.find((a) => a.id === defaultAccountId) ??
    active.find((a) => a.currency === "USD") ??
    active[0];
  const victvsCategory = (categories.data ?? []).find((c) => c.direction === "income" && c.name.toLowerCase().includes("victvs"));

  // into another currency: the market rate less what the middleman usually keeps (lib/domain/convertedIncome.ts)
  const cut =
    account && rates.data && account.currency !== "USD"
      ? usualCut({ transactions: transactions.data ?? [], accounts: accounts.data ?? [], usdPer: rates.data.usdPer, from: "USD", to: account.currency })
      : 0;
  const paidUsd = remittedUsd ?? totalUsd;
  const marketReceived =
    account && account.currency === "USD"
      ? paidUsd
      : account && rates.data
        ? expectedArrival(paidUsd, "USD", account.currency, rates.data.usdPer, cut)
        : null;
  const shownReceived = receivedTouched ? received : marketReceived != null ? String(marketReceived) : "";

  return (
    <Modal open={open} onClose={onClose} title={t("victvs.markPaidTitle", { count: sessions.length })}>
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!account || saving) return; // double-submit would create two payouts
          setSaving(true);
          try {
            await onConfirm(account.id, paymentDate, Number(shownReceived), victvsCategory?.id ?? null, legacy);
            setReceivedTouched(false);
            setReceived("");
            setLegacy(false);
          } finally {
            setSaving(false);
          }
        }}
      >
        <div className="rounded-lg bg-[var(--edge-soft)] p-3 text-sm">
          <div className="flex justify-between">
            <span className="text-zinc-500">{t("victvs.totalUsd")}</span>
            <span className="font-semibold text-green-600 tabular-nums">{formatAmount(totalUsd, "USD", locale)}</span>
          </div>
          {remittedUsd != null && Math.round(remittedUsd * 100) !== Math.round(totalUsd * 100) ? (
            <div className="mt-1 flex justify-between text-red-600" data-remit-paid-differs>
              <span>{t("victvs.remitPaymentAmount")}</span>
              <span className="font-semibold tabular-nums">{formatAmount(remittedUsd, "USD", locale)}</span>
            </div>
          ) : null}
        </div>
        <Field label={t("victvs.depositAccount")} hint={t("victvs.defaultAccountHint")}>
          <Select value={account?.id ?? ""} onChange={(e) => setAccountId(e.target.value)}>
            {active.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} ({a.currency})
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t("victvs.paymentDate")}>
          <Input type="date" required value={paymentDate} onChange={(e) => setPaymentDate(e.target.value)} />
        </Field>
        <Field
          label={`${t("victvs.receivedAmount")} ${account ? `(${account.currency})` : ""}`}
          hint={account && account.currency !== "USD" ? t("victvs.receivedHint") : undefined}
        >
          <Input
            type="number"
            step="any"
            min="0"
            required
            inputMode="decimal"
            value={shownReceived}
            onChange={(e) => {
              setReceivedTouched(true);
              setReceived(e.target.value);
            }}
          />
        </Field>
        <label className="flex items-start gap-2 rounded-lg bg-[var(--edge-soft)] p-3">
          <input type="checkbox" className="mt-0.5 h-4 w-4 accent-teal-600" checked={legacy} onChange={(e) => setLegacy(e.target.checked)} />
          <span>
            <span className="block text-sm font-medium">{t("legacy.completeAs")}</span>
            <span className="block text-xs text-zinc-500">{t("legacy.victvsPayoutHint")}</span>
          </span>
        </label>
        <p className="text-xs text-zinc-400">{legacy ? t("legacy.victvsPayoutLegacy") : t("victvs.payoutCreated")}</p>
        <div className="flex justify-end gap-2">
          <Button type="button" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" variant="primary" disabled={!account || saving || Number(shownReceived) <= 0}>
            {t("common.confirm")}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
