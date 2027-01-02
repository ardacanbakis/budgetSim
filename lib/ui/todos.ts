import { Todo } from "@/lib/data/types";
import { localDateOf } from "@/lib/domain/recurrence";

export interface TodoLists {
  /** still to do: what has a date first, soonest first, then the rest as added */
  open: Todo[];
  /** ticked off, the latest first */
  done: Todo[];
}

export function splitTodos(todos: readonly Todo[]): TodoLists {
  const open = todos
    .filter((t) => t.doneAt == null)
    .sort((a, b) => {
      if (a.dueDate && b.dueDate && a.dueDate !== b.dueDate) return a.dueDate.localeCompare(b.dueDate);
      if (Boolean(a.dueDate) !== Boolean(b.dueDate)) return a.dueDate ? -1 : 1;
      return a.createdAt.localeCompare(b.createdAt);
    });
  const done = todos.filter((t) => t.doneAt != null).sort((a, b) => b.doneAt!.localeCompare(a.doneAt!));
  return { open, done };
}

/**
 * The to-dos a journal entry shows: those due on its day, and those ticked
 * off on it, whenever they were due. One ticked off late stays under its
 * due day too, so ticking it in an old entry doesn't make it vanish there.
 */
export function todosOfDay(todos: readonly Todo[], day: string): Todo[] {
  const { open, done } = splitTodos(todos);
  return [...open, ...done].filter((t) => t.dueDate === day || (t.doneAt != null && localDateOf(t.doneAt) === day));
}
