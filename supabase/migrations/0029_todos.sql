-- 0029: the to-do list, beside the journal on the Gadgets page.
--
-- One row per thing to do: its text, a day it's due if it has one, and when
-- it was ticked off (null while it's still to do). Nothing else in the app
-- reads it: a to-do is not a planned payment and moves no balance.
--
-- A database where this hasn't run yet simply shows an empty list, and
-- adding to it says which file to run. Row level security keeps each
-- user's list to themselves.
-- Every statement is idempotent: re-running is safe.

create table if not exists todos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  text text not null,
  due_date date,
  done_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists todos_user_idx on todos (user_id, created_at);

alter table todos enable row level security;

drop policy if exists "own todos" on todos;
create policy "own todos" on todos for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
