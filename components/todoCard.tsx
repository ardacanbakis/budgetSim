"use client";

import { useRef, useState } from "react";
import { Button, Card, CardHeader, Field, Input, Skeleton } from "@/components/ui";
import { useRepo } from "@/lib/data/provider";
import { KEYS, useAppMutation, useTodos } from "@/lib/data/queries";
import { Todo } from "@/lib/data/types";
import { todayISO } from "@/lib/domain/recurrence";
import { useI18n } from "@/lib/i18n";
import { splitTodos } from "@/lib/ui/todos";
import { useFormatDate } from "@/lib/useFormatDate";

/** More open to-dos than this fold, so on a phone the journal below stays in reach. */
const SHOWN = 8;

type TodoInput = { text: string; dueDate: string | null };

/**
 * The to-do list beside the journal (migration 0029): add, tick off, edit,
 * delete. Done ones fold away under the list until deleted. These are
 * notes to yourself; payments waiting on you are Needs attention's.
 */
export function TodoCard({ className }: { className?: string }) {
  const { t } = useI18n();
  const repo = useRepo();
  const todos = useTodos();
  const [all, setAll] = useState(false);
  const { open, done } = splitTodos(todos.data ?? []);
  const shown = all ? open : open.slice(0, SHOWN);

  const create = useAppMutation((input: TodoInput) => repo.createTodo(input), [KEYS.todos]);
  const clear = useAppMutation(async (ids: string[]) => {
    await repo.deleteTodos(ids);
  }, [KEYS.todos]);

  return (
    <div className={className} data-todos>
      <Card>
        <CardHeader title={t("todos.title")} />
        <div className="space-y-3 p-[var(--ui-card-pad-x)]">
          <TodoForm submitLabel={t("todos.add")} pending={create.isPending} onSave={(input, saved) => create.mutate(input, { onSuccess: saved })} />
          {todos.isLoading ? (
            <Skeleton rows={4} />
          ) : todos.isError ? null : open.length === 0 ? (
            <p className="text-sm text-zinc-500 dark:text-zinc-400">{t(done.length ? "todos.allDone" : "todos.empty")}</p>
          ) : (
            <ul aria-label={t("todos.title")} className="divide-y divide-[var(--edge-soft)]">
              {shown.map((todo) => (
                <TodoRow key={todo.id} todo={todo} />
              ))}
            </ul>
          )}
          {open.length > SHOWN ? (
            <button
              type="button"
              aria-expanded={all}
              onClick={() => setAll(!all)}
              className="text-xs font-medium text-teal-700 hover:underline dark:text-teal-300"
            >
              {all ? t("todos.showFewer") : t("todos.showAll", { count: open.length })}
            </button>
          ) : null}
          {done.length > 0 ? (
            <details className="border-t border-[var(--edge-soft)] pt-3">
              <summary className="cursor-pointer text-xs font-medium text-zinc-500 dark:text-zinc-400">
                {t("todos.doneCount", { count: done.length })}
              </summary>
              <ul aria-label={t("todos.done")} className="mt-1 divide-y divide-[var(--edge-soft)]">
                {done.map((todo) => (
                  <TodoRow key={todo.id} todo={todo} />
                ))}
              </ul>
              <Button
                variant="ghost"
                className="mt-1 text-xs"
                disabled={clear.isPending}
                onClick={() => {
                  if (window.confirm(t("todos.confirmClear", { count: done.length }))) clear.mutate(done.map((d) => d.id));
                }}
              >
                {t("todos.clearDone")}
              </Button>
            </details>
          ) : null}
        </div>
      </Card>
    </div>
  );
}

/** Text and an optional day: what adding and editing share. */
function TodoForm({
  initial,
  submitLabel,
  pending,
  onSave,
  onCancel,
}: {
  initial?: Todo;
  submitLabel: string;
  pending: boolean;
  /** `saved` is for once it has: it empties the form for the next one. A failed save keeps the text. */
  onSave: (input: TodoInput, saved: () => void) => void;
  onCancel?: () => void;
}) {
  const { t } = useI18n();
  const form = useRef<HTMLFormElement>(null);
  const [text, setText] = useState(initial?.text ?? "");
  const [due, setDue] = useState(initial?.dueDate ?? "");

  return (
    <form
      ref={form}
      aria-label={initial ? `${t("common.edit")}: ${initial.text}` : t("todos.add")}
      className="space-y-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (pending || !text.trim()) return;
        onSave({ text: text.trim(), dueDate: due || null }, () => {
          setText("");
          setDue("");
          form.current?.querySelector("input")?.focus();
        });
      }}
    >
      <Input
        aria-label={t("todos.text")}
        placeholder={t("todos.addPlaceholder")}
        value={text}
        maxLength={500}
        autoFocus={initial != null}
        onChange={(e) => setText(e.target.value)}
      />
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div className="w-44">
          <Field label={`${t("todos.due")} (${t("common.optional")})`}>
            <Input type="date" value={due} onChange={(e) => setDue(e.target.value)} />
          </Field>
        </div>
        <div className="flex gap-2">
          {onCancel ? (
            <Button type="button" onClick={onCancel}>
              {t("common.cancel")}
            </Button>
          ) : null}
          <Button type="submit" variant="primary" disabled={pending || !text.trim()}>
            {submitLabel}
          </Button>
        </div>
      </div>
    </form>
  );
}

function TodoRow({ todo }: { todo: Todo }) {
  const { t } = useI18n();
  const repo = useRepo();
  const [editing, setEditing] = useState(false);
  const update = useAppMutation((input: TodoInput) => repo.updateTodo(todo.id, input), [KEYS.todos]);
  const remove = useAppMutation((id: string) => repo.deleteTodos([id]), [KEYS.todos]);

  if (editing) {
    return (
      <li className="py-3">
        <TodoForm
          initial={todo}
          submitLabel={t("common.save")}
          pending={update.isPending}
          onSave={(input) => update.mutate(input, { onSuccess: () => setEditing(false) })}
          onCancel={() => setEditing(false)}
        />
      </li>
    );
  }

  return (
    <li data-todo className="flex items-start gap-1 py-1">
      <TodoCheck todo={todo} />
      <Button variant="ghost" aria-label={`${t("common.edit")}: ${todo.text}`} title={t("common.edit")} onClick={() => setEditing(true)}>
        ✎
      </Button>
      <Button
        variant="ghost"
        aria-label={`${t("common.delete")}: ${todo.text}`}
        title={t("common.delete")}
        disabled={remove.isPending}
        onClick={() => {
          if (window.confirm(t("todos.confirmDelete", { name: todo.text }))) remove.mutate(todo.id);
        }}
      >
        ✕
      </Button>
    </li>
  );
}

/**
 * A to-do's tick box, text and day. On its own it's how a journal entry
 * shows its day's to-dos (components/journalTab.tsx); ticking one there or
 * in the list is the same thing.
 */
export function TodoCheck({ todo }: { todo: Todo }) {
  const { t } = useI18n();
  const repo = useRepo();
  const formatDate = useFormatDate();
  const update = useAppMutation((doneAt: string | null) => repo.updateTodo(todo.id, { doneAt }), [KEYS.todos]);

  const done = todo.doneAt != null;
  const today = todayISO();
  const late = !done && todo.dueDate != null && todo.dueDate < today;
  const due =
    todo.dueDate == null
      ? null
      : late
        ? t("todos.overdue", { date: formatDate(todo.dueDate) })
        : !done && todo.dueDate === today
          ? t("todos.dueToday")
          : t("todos.dueOn", { date: formatDate(todo.dueDate) });

  return (
    <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-2.5 py-2">
      <input
        type="checkbox"
        checked={done}
        disabled={update.isPending}
        onChange={() => update.mutate(done ? null : new Date().toISOString())}
        className="mt-0.5 h-4 w-4 shrink-0 accent-teal-600"
      />
      <span className="min-w-0">
        <span className={`block break-words text-sm ${done ? "text-zinc-400 line-through dark:text-zinc-500" : "text-zinc-800 dark:text-zinc-100"}`}>
          {todo.text}
        </span>
        {due ? (
          <span className={`block text-xs ${late ? "font-medium text-red-600 dark:text-red-400" : "text-zinc-500 dark:text-zinc-400"}`}>{due}</span>
        ) : null}
      </span>
    </label>
  );
}
