import { describe, expect, it } from "vitest";
import { createClient } from "@supabase/supabase-js";
import { splitTodos, todosOfDay } from "@/lib/ui/todos";
import { DemoRepo } from "../demoRepo";
import { describeError } from "../errors";
import { SupabaseRepo } from "../supabaseRepo";
import { Todo } from "../types";

/** The to-do list (migration 0029): its order, and both repos. */

const todo = (id: string, more: Partial<Todo> = {}): Todo => ({ id, text: id, dueDate: null, doneAt: null, createdAt: "2027-01-01T10:00:00.000Z", ...more });

describe("the to-do list's order", () => {
  it("is by day, then those without one as added; done ones apart, latest first", () => {
    const { open, done } = splitTodos([
      todo("second", { createdAt: "2027-01-01T11:00:00.000Z" }),
      todo("first"),
      todo("later", { dueDate: "2027-02-01" }),
      todo("sooner", { dueDate: "2027-01-05", createdAt: "2027-01-03T10:00:00.000Z" }),
      todo("done early", { doneAt: "2027-01-01T12:00:00.000Z" }),
      todo("done late", { doneAt: "2027-01-02T12:00:00.000Z" }),
    ]);
    expect(open.map((t) => t.id)).toEqual(["sooner", "later", "first", "second"]);
    expect(done.map((t) => t.id)).toEqual(["done late", "done early"]);
  });
});

describe("a journal entry's to-dos", () => {
  it("are those due that day and those done on it, still there once ticked off late", () => {
    const noon = (day: string) => new Date(`${day}T12:00:00`).toISOString();
    const list = [
      todo("due", { dueDate: "2027-01-02" }),
      todo("due, done later", { dueDate: "2027-01-02", doneAt: noon("2027-01-05") }),
      todo("no day, done", { doneAt: noon("2027-01-02") }),
      todo("no day"),
      todo("another day", { dueDate: "2027-01-03" }),
    ];
    expect(todosOfDay(list, "2027-01-02").map((t) => t.id)).toEqual(["due", "due, done later", "no day, done"]);
    expect(todosOfDay(list, "2027-01-05").map((t) => t.id)).toEqual(["due, done later"]);
  });
});

describe("to-dos in the demo", () => {
  it("are added, ticked off, put back and deleted", async () => {
    const demo = new DemoRepo();
    await demo.importAll({ ...(await demo.exportAll()), todos: [] });
    const made = await demo.createTodo({ text: "Call mum", dueDate: null });
    await demo.updateTodo(made.id, { doneAt: "2027-01-02T09:00:00.000Z" });
    expect((await demo.listTodos())[0].doneAt).toBe("2027-01-02T09:00:00.000Z");
    await demo.updateTodo(made.id, { doneAt: null });
    expect(await demo.listTodos()).toEqual([made]);
    await demo.deleteTodos([made.id]);
    expect(await demo.listTodos()).toEqual([]);
  });

  it("travel with a backup, and an older backup leaves them alone", async () => {
    const demo = new DemoRepo();
    const made = await demo.createTodo({ text: "Call mum", dueDate: "2027-01-05" });
    const backup = await demo.exportAll();
    const other = new DemoRepo();
    await other.importAll(backup);
    expect(await other.listTodos()).toContainEqual(made);
    await other.importAll({ ...backup, todos: undefined });
    expect(await other.listTodos()).toContainEqual(made);
  });
});

/** The real supabase-js client against a PostgREST stand-in; `fail` answers every to-do request. */
function repoAgainst(fail?: { status: number; code: string; message: string }) {
  const requests: string[] = [];
  const fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    requests.push(`${init?.method ?? "GET"} ${new URL(url).pathname.split("/").pop()}`);
    const headers = { "content-type": "application/json" };
    if (fail && url.includes("/todos")) return new Response(JSON.stringify(fail), { status: fail.status, headers });
    return new Response("[]", { status: 200, headers: { ...headers, "content-range": "*/0" } });
  };
  const client = createClient("https://example.supabase.co", "anon-key", {
    global: { fetch },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return { repo: new SupabaseRepo(client, "user-1"), requests };
}

const MISSING = { status: 404, code: "PGRST205", message: "Could not find the table 'public.todos' in the schema cache" };

describe("to-dos on Supabase", () => {
  it("without migration 0029 read as none, and adding one names the file to run", async () => {
    const { repo } = repoAgainst(MISSING);
    expect(await repo.listTodos()).toEqual([]);
    const err = await repo.createTodo({ text: "Call mum", dueDate: null }).catch((e: unknown) => e);
    expect(describeError(err)).toMatchObject({ kind: "needsMigration", migration: "0029_todos.sql" });
  });

  it("without migration 0029 a backup that holds some is refused before anything is deleted", async () => {
    const { repo, requests } = repoAgainst(MISSING);
    await expect(repo.importAll(await new DemoRepo().exportAll())).rejects.toBeTruthy();
    expect(requests.filter((r) => r.startsWith("DELETE"))).toEqual([]);
  });

  it("a failed read isn't passed off as an empty list", async () => {
    await expect(repoAgainst({ status: 403, code: "42501", message: "permission denied" }).repo.listTodos()).rejects.toBeTruthy();
  });

  it("are replaced by a restore only when the backup has them", async () => {
    const backup = await new DemoRepo().exportAll();
    const older = repoAgainst();
    await older.repo.importAll({ ...backup, todos: undefined });
    expect(older.requests).not.toContain("DELETE todos");
    expect(older.requests).toContain("DELETE journal_entries");
    const current = repoAgainst();
    await current.repo.importAll(backup);
    expect(current.requests).toContain("DELETE todos");
    expect(current.requests).toContain("POST todos");
  });
});
