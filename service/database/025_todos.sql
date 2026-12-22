-- =============================================================
--  Project Manager — Migrasi 025: To-do pribadi (kartu "Fokus Saya" di Dashboard)
--
--  pm_todos: to-do milik satu user (member). PRIBADI — hanya pemiliknya yang bisa
--  membaca & mengubah, termasuk admin tidak bisa melihat to-do user lain.
--  Baris dengan fu_key = penanda "Sudah di-follow up" untuk item follow up otomatis
--  (disembunyikan sampai snooze_until).
--
--  Jalankan SEKALI di Supabase: SQL Editor → New query → paste → Run. Aman dijalankan ulang.
-- =============================================================

create table if not exists public.pm_todos (
  id            text primary key,
  member_id     text not null references public.pm_members(id) on delete cascade,
  title         text not null default '',
  due_date      date,
  project_id    text references public.pm_projects(id) on delete set null,
  done_at       timestamptz,
  pinned        boolean not null default false,
  activity_id   text references public.pm_activities(id) on delete set null,
  fu_key        text,              -- 'project:<id>' / 'activity:<id>' (penanda Sudah di-FU)
  fu_severity   integer,
  snooze_until  date,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists pm_todos_member_idx on public.pm_todos (member_id, done_at);

alter table public.pm_todos enable row level security;
drop policy if exists "milik sendiri" on public.pm_todos;
create policy "milik sendiri" on public.pm_todos for all to authenticated
  using (member_id = (select public.pm_my_member_id()))
  with check (member_id = (select public.pm_my_member_id()));

grant select, insert, update, delete on public.pm_todos to authenticated;
revoke all on public.pm_todos from anon;

do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'pm_todos') then
    alter publication supabase_realtime add table public.pm_todos;
  end if;
end $$;

create or replace function public.pm_schema_version() returns integer
language sql stable as $$ select 25 $$;
grant execute on function public.pm_schema_version() to authenticated;

notify pgrst, 'reload schema';
