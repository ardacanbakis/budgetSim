import { describe, expect, it } from "vitest";
import { createClient } from "@supabase/supabase-js";
import { groupEntries, searchEntries } from "@/lib/ui/journal";
import { DemoRepo } from "../demoRepo";
import { describeError } from "../errors";
import { SupabaseRepo } from "../supabaseRepo";
import { JournalEntry } from "../types";

/** The journal (migration 0028): both repos, and how its list is ordered and searched. */

const note = { entryDate: "2026-12-30", title: "Kış", body: "Kar yağdı.", pinned: false };

const entry = (id: string, entryDate: string, more: Partial<JournalEntry> = {}): JournalEntry => ({
  id,
  entryDate,
  title: "",
  body: "",
  pinned: false,
  createdAt: `${entryDate}T10:00:00.000Z`,
  updatedAt: `${entryDate}T10:00:00.000Z`,
  ...more,
});

describe("the journal's list", () => {
  it("puts pinned entries first, then months, newest first", () => {
    const groups = groupEntries([
      entry("old", "2026-11-02"),
      entry("morning", "2026-12-30"),
      entry("pin", "2025-01-01", { pinned: true }),
      entry("evening", "2026-12-30", { createdAt: "2026-12-30T20:00:00.000Z" }),
    ]);
    expect(groups.map((g) => [g.key, g.entries.map((e) => e.id)])).toEqual([
      ["pinned", ["pin"]],
      ["2026-12", ["evening", "morning"]],
      ["2026-11", ["old"]],
    ]);
  });

  it("finds every word, in the title or the text, past case and accents", () => {
    const list = [entry("a", "2026-12-30", note), entry("b", "2026-12-29", { body: "Sunny" })];
    expect(searchEntries(list, "KAR kis", "tr").map((e) => e.id)).toEqual(["a"]);
    expect(searchEntries(list, "kar sunny", "tr")).toEqual([]);
    expect(searchEntries(list, "  ", "tr")).toHaveLength(2);
  });
});

describe("the journal in the demo", () => {
  it("is written, edited and deleted", async () => {
    const demo = new DemoRepo();
    await demo.importAll({ ...(await demo.exportAll()), journal: [] });
    const created = await demo.createJournalEntry(note);
    await demo.updateJournalEntry(created.id, { pinned: true });
    expect(await demo.listJournal()).toMatchObject([{ ...note, id: created.id, pinned: true }]);
    await demo.deleteJournalEntry(created.id);
    expect(await demo.listJournal()).toEqual([]);
  });

  it("travels with a backup, and an older backup leaves it alone", async () => {
    const demo = new DemoRepo();
    const created = await demo.createJournalEntry(note);
    const backup = await demo.exportAll();
    const other = new DemoRepo();
    await other.importAll(backup);
    expect(await other.listJournal()).toContainEqual(created);
    await other.importAll({ ...backup, journal: undefined });
    expect(await other.listJournal()).toContainEqual(created);
  });
});

/** The real supabase-js client against a PostgREST stand-in; `fail` answers every journal request. */
function repoAgainst(fail?: { status: number; code: string; message: string }) {
  const requests: string[] = [];
  const fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    requests.push(`${init?.method ?? "GET"} ${new URL(url).pathname.split("/").pop()}`);
    const headers = { "content-type": "application/json" };
    if (fail && url.includes("/journal_entries")) return new Response(JSON.stringify(fail), { status: fail.status, headers });
    return new Response("[]", { status: 200, headers: { ...headers, "content-range": "*/0" } });
  };
  const client = createClient("https://example.supabase.co", "anon-key", {
    global: { fetch },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return { repo: new SupabaseRepo(client, "user-1"), requests };
}

const MISSING = { status: 404, code: "PGRST205", message: "Could not find the table 'public.journal_entries' in the schema cache" };

describe("the journal on Supabase", () => {
  it("without migration 0028 reads as empty, and a save names the file to run", async () => {
    const { repo } = repoAgainst(MISSING);
    expect(await repo.listJournal()).toEqual([]);
    const err = await repo.createJournalEntry(note).catch((e: unknown) => e);
    expect(describeError(err)).toMatchObject({ kind: "needsMigration", migration: "0028_journal.sql" });
  });

  it("without migration 0028 refuses a backup that holds entries before deleting anything", async () => {
    const demo = new DemoRepo();
    await demo.createJournalEntry(note);
    const { repo, requests } = repoAgainst(MISSING);
    await expect(repo.importAll(await demo.exportAll())).rejects.toBeTruthy();
    expect(requests.filter((r) => r.startsWith("DELETE"))).toEqual([]);
  });

  it("doesn't pass a failed read off as an empty journal", async () => {
    const { repo } = repoAgainst({ status: 403, code: "42501", message: "permission denied" });
    await expect(repo.listJournal()).rejects.toBeTruthy();
  });

  it("is wiped by a restore only when the backup has a journal", async () => {
    const backup = await new DemoRepo().exportAll();
    const older = repoAgainst();
    await older.repo.importAll({ ...backup, journal: undefined });
    expect(older.requests).not.toContain("DELETE journal_entries");
    const current = repoAgainst();
    await current.repo.importAll(backup);
    expect(current.requests).toContain("DELETE journal_entries");
    expect(current.requests).toContain("POST journal_entries");
  });
});
