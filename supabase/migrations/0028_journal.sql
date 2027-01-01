-- 0028: the journal, a tab of the Gadgets page.
--
-- One row per note: the day it's about (which can differ from the day it was
-- written), an optional title, and the text as typed. Nothing else in the
-- app reads it, and no balance depends on it.
--
-- A database where this hasn't run yet simply shows an empty journal, and
-- saving a note says which file to run. Row level security keeps each
-- user's notes to themselves.
-- Every statement is idempotent: re-running is safe.

create table if not exists journal_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  entry_date date not null,
  title text not null default '',
  body text not null default '',
  pinned boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists journal_entries_user_idx on journal_entries (user_id, entry_date desc);

alter table journal_entries enable row level security;

drop policy if exists "own journal entries" on journal_entries;
create policy "own journal entries" on journal_entries for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
