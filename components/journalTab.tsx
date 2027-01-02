"use client";

import { useEffect, useRef, useState } from "react";
import { MilestoneOffers } from "@/components/milestoneOffers";
import { TodoCheck } from "@/components/todoCard";
import { Button, Card, EmptyState, Field, Input, Skeleton } from "@/components/ui";
import { useRepo } from "@/lib/data/provider";
import { KEYS, useAppMutation, useJournal, useTodos } from "@/lib/data/queries";
import { JournalEntry, Todo } from "@/lib/data/types";
import { todayISO } from "@/lib/domain/recurrence";
import { useI18n } from "@/lib/i18n";
import { groupEntries, JournalDraft, loadDraft, searchEntries, storeDraft } from "@/lib/ui/journal";
import { todosOfDay } from "@/lib/ui/todos";
import { useFormatDate } from "@/lib/useFormatDate";

/** Past this, an entry opens folded, with "Show more". */
const LONG_CHARS = 500;
const LONG_LINES = 8;

/**
 * The journal: dated notes, newest first under their month, pinned ones on
 * top (migration 0028). One entry is written at a time, in the page rather
 * than a dialog, so a stray click can't close it over unsaved text; the
 * draft also survives a reload (lib/ui/journal.ts). Each day's to-dos show
 * under its entry, to tick off there too.
 */
export function JournalTab() {
  const { t, locale } = useI18n();
  const repo = useRepo();
  const journal = useJournal();
  const todos = useTodos();
  const [query, setQuery] = useState("");
  // mounts only once the session is ready, so never while prerendering
  const [draft, setDraftState] = useState<JournalDraft | null>(() => loadDraft(repo.mode));

  const entries = journal.data ?? [];
  const setDraft = (next: JournalDraft | null) => {
    setDraftState(next);
    storeDraft(repo.mode, next);
  };
  const startNew = () => setDraft({ id: null, entryDate: todayISO(), title: "", body: "" });

  // the entry being edited is in the editor, not in the list as well
  const shown = searchEntries(entries, query, locale).filter((e) => e.id !== draft?.id);
  const groups = groupEntries(shown);
  // a day with several entries shows its to-dos once, under the first of them
  const firstOfDay = new Map<string, string>();
  for (const e of groups.flatMap((g) => g.entries)) if (!firstOfDay.has(e.entryDate)) firstOfDay.set(e.entryDate, e.id);
  const monthName = (key: string) =>
    new Date(`${key}-01T00:00:00`).toLocaleDateString(locale === "tr" ? "tr-TR" : "en-US", { month: "long", year: "numeric" });

  return (
    <div className="min-w-0 space-y-4" data-journal>
      <h2 className="sr-only">{t("journal.title")}</h2>
      <div className="flex items-center gap-2">
        <Input
          type="search"
          aria-label={t("journal.search")}
          placeholder={t("journal.search")}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <Button variant="primary" className="shrink-0" disabled={draft != null} onClick={startNew}>
          + {t("journal.newEntry")}
        </Button>
      </div>

      <MilestoneOffers />

      {/* an edit waits for the list, which says whether its entry still exists */}
      {draft && (draft.id === null || journal.isSuccess) ? (
        <JournalEditor
          key={draft.id ?? "new"}
          draft={draft}
          original={entries.find((e) => e.id === draft.id) ?? null}
          onChange={setDraft}
          onClose={() => setDraft(null)}
        />
      ) : null}

      {journal.isLoading ? (
        <Skeleton rows={5} />
      ) : journal.isError ? null : groups.length > 0 ? (
        groups.map((group) => (
          <section key={group.key} className="space-y-2">
            <h2 className="text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
              {group.key === "pinned" ? t("journal.pinned") : monthName(group.key)}
            </h2>
            {group.entries.map((entry) => (
              <JournalItem
                key={entry.id}
                entry={entry}
                todos={firstOfDay.get(entry.entryDate) === entry.id ? todosOfDay(todos.data ?? [], entry.entryDate) : []}
                locked={draft != null}
                onEdit={() => setDraft({ id: entry.id, entryDate: entry.entryDate, title: entry.title, body: entry.body })}
              />
            ))}
          </section>
        ))
      ) : query.trim() && entries.length > 0 ? (
        <EmptyState>{t("journal.noMatch", { query: query.trim() })}</EmptyState>
      ) : draft ? null : (
        <EmptyState action={<Button onClick={startNew}>+ {t("journal.newEntry")}</Button>}>{t("journal.empty")}</EmptyState>
      )}
    </div>
  );
}

function JournalEditor({
  draft,
  original,
  onChange,
  onClose,
}: {
  draft: JournalDraft;
  /** the saved entry being edited; null for a new one, or one deleted meanwhile, which is then saved as new */
  original: JournalEntry | null;
  onChange: (draft: JournalDraft) => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const repo = useRepo();
  const form = useRef<HTMLFormElement>(null);
  const text = useRef<HTMLTextAreaElement>(null);
  const [error, setError] = useState<"date" | "body" | null>(null);

  const save = useAppMutation(async () => {
    const input = { entryDate: draft.entryDate, title: draft.title.trim(), body: draft.body.trimEnd() };
    if (original) await repo.updateJournalEntry(original.id, input);
    else await repo.createJournalEntry({ ...input, pinned: false });
  }, [KEYS.journal]);

  useEffect(() => {
    form.current?.scrollIntoView({ block: "nearest" });
    text.current?.focus();
  }, []);

  const changed = original
    ? draft.entryDate !== original.entryDate || draft.title !== original.title || draft.body !== original.body
    : Boolean(draft.title.trim() || draft.body.trim());

  return (
    <Card>
      <form
        ref={form}
        noValidate
        aria-label={original ? t("journal.editEntry") : t("journal.newEntry")}
        className="space-y-3 p-[var(--ui-card-pad-x)]"
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            form.current?.requestSubmit();
          }
        }}
        onSubmit={(e) => {
          e.preventDefault();
          if (save.isPending) return;
          if (!draft.entryDate) return setError("date");
          if (!draft.title.trim() && !draft.body.trim()) return setError("body");
          setError(null);
          // a failed save shows its toast (app/providers.tsx) and leaves the text here
          save.mutate(undefined, { onSuccess: onClose });
        }}
      >
        <fieldset disabled={save.isPending} className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-[12rem_minmax(0,1fr)]">
            <Field label={t("journal.date")} error={error === "date" ? t("journal.dateRequired") : undefined}>
              <Input type="date" value={draft.entryDate} onChange={(e) => onChange({ ...draft, entryDate: e.target.value })} />
            </Field>
            <Field label={`${t("journal.entryTitle")} (${t("common.optional")})`}>
              <Input value={draft.title} maxLength={200} onChange={(e) => onChange({ ...draft, title: e.target.value })} />
            </Field>
          </div>
          <Field label={t("journal.body")} hint={t("journal.shortcut")} error={error === "body" ? t("journal.bodyRequired") : undefined}>
            {/* 16px on a phone, or iOS zooms the page in on focus */}
            <textarea
              ref={text}
              rows={10}
              value={draft.body}
              placeholder={t("journal.bodyPlaceholder")}
              onChange={(e) => onChange({ ...draft, body: e.target.value })}
              className="w-full resize-y rounded-lg border border-[var(--edge)] bg-[var(--field)] px-3 py-2 text-base leading-relaxed text-zinc-900 placeholder:text-zinc-400 focus:border-teal-500 focus:outline-none focus:ring-1 focus:ring-teal-500 sm:text-sm dark:text-zinc-100"
            />
          </Field>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              onClick={() => {
                if (!changed || window.confirm(t("journal.confirmDiscard"))) onClose();
              }}
            >
              {t("common.cancel")}
            </Button>
            <Button type="submit" variant="primary">
              {t("common.save")}
            </Button>
          </div>
        </fieldset>
      </form>
    </Card>
  );
}

function JournalItem({
  entry,
  todos,
  locked,
  onEdit,
}: {
  entry: JournalEntry;
  /** what was due, or got done, that day */
  todos: Todo[];
  locked: boolean;
  onEdit: () => void;
}) {
  const { t, locale } = useI18n();
  const repo = useRepo();
  const formatDate = useFormatDate();
  const [open, setOpen] = useState(false);
  const pin = useAppMutation((pinned: boolean) => repo.updateJournalEntry(entry.id, { pinned }), [KEYS.journal]);
  const remove = useAppMutation((id: string) => repo.deleteJournalEntry(id), [KEYS.journal]);

  const weekday = new Date(`${entry.entryDate}T00:00:00`).toLocaleDateString(locale === "tr" ? "tr-TR" : "en-US", { weekday: "long" });
  const when = `${formatDate(entry.entryDate)} · ${weekday}`;
  const name = entry.title || when;
  const long = entry.body.length > LONG_CHARS || entry.body.split("\n").length > LONG_LINES;
  const pinLabel = entry.pinned ? t("journal.unpin") : t("journal.pin");

  return (
    <Card>
      <article data-entry className="space-y-1.5 p-[var(--ui-card-pad-x)]">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-xs text-zinc-500 dark:text-zinc-400">{when}</p>
            {entry.title ? <h3 className="break-words font-semibold text-zinc-900 dark:text-zinc-100">{entry.title}</h3> : null}
          </div>
          <div className="flex shrink-0">
            <Button
              variant="ghost"
              aria-label={`${pinLabel}: ${name}`}
              title={pinLabel}
              disabled={pin.isPending}
              onClick={() => pin.mutate(!entry.pinned)}
            >
              {entry.pinned ? "★" : "☆"}
            </Button>
            <Button variant="ghost" aria-label={`${t("common.edit")}: ${name}`} title={t("common.edit")} disabled={locked} onClick={onEdit}>
              ✎
            </Button>
            <Button
              variant="ghost"
              aria-label={`${t("common.delete")}: ${name}`}
              title={t("common.delete")}
              disabled={remove.isPending}
              onClick={() => {
                if (window.confirm(t("journal.confirmDelete", { name }))) remove.mutate(entry.id);
              }}
            >
              ✕
            </Button>
          </div>
        </div>
        {entry.body ? (
          <p
            className={`whitespace-pre-wrap break-words text-sm leading-relaxed text-zinc-700 dark:text-zinc-300 ${long && !open ? "line-clamp-6" : ""}`}
          >
            {entry.body}
          </p>
        ) : null}
        {long ? (
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
            className="text-xs font-medium text-teal-700 hover:underline dark:text-teal-300"
          >
            {open ? t("journal.less") : t("journal.more")}
          </button>
        ) : null}
        {todos.length > 0 ? (
          <div className="border-t border-[var(--edge-soft)] pt-2">
            <h4 className="text-xs font-medium text-zinc-500 dark:text-zinc-400">{t("todos.ofDay")}</h4>
            <ul aria-label={`${t("todos.ofDay")}: ${when}`}>
              {todos.map((todo) => (
                <li key={todo.id} className="flex">
                  <TodoCheck todo={todo} />
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </article>
    </Card>
  );
}
