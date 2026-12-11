-- =============================================================
--  Project Manager — Migrasi 023: Cuti Tim
--
--  pm_leaves: jadwal cuti / izin / sakit / dinas member.
--  Semua user login bisa melihat (supaya tim terkait tahu siapa yang cuti);
--  tambah / ubah / hapus: admin / PM, atau member untuk cutinya sendiri.
--
--  Jalankan SEKALI di Supabase: SQL Editor → New query → paste → Run. Aman dijalankan ulang.
-- =============================================================

create table if not exists public.pm_leaves (
  id          text primary key,
  member_id   text not null references public.pm_members(id) on delete cascade,
  from_date   date not null,
  to_date     date not null,
  type        text not null default 'Cuti',      -- Cuti | Sakit | Izin | Dinas | Lainnya
  half_day    boolean not null default false,
  backup_id   text references public.pm_members(id) on delete set null,
  note        text,
  by_email    text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists pm_leaves_member_idx on public.pm_leaves (member_id, from_date);

alter table public.pm_leaves enable row level security;
drop policy if exists "baca semua" on public.pm_leaves;
create policy "baca semua" on public.pm_leaves for select to authenticated using (true);
drop policy if exists "tulis sendiri / admin" on public.pm_leaves;
create or replace function public.pm_is_pm() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.pm_members where lower(email) = public.pm_my_email() and role = 'pm' and active);
$$;
grant execute on function public.pm_is_pm() to authenticated;

create policy "tulis sendiri / admin" on public.pm_leaves for all to authenticated
  using ((select public.pm_is_admin()) or (select public.pm_is_pm()) or member_id = (select public.pm_my_member_id()))
  with check ((select public.pm_is_admin()) or (select public.pm_is_pm()) or member_id = (select public.pm_my_member_id()));

grant select, insert, update, delete on public.pm_leaves to authenticated;
revoke all on public.pm_leaves from anon;

do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'pm_leaves') then
    alter publication supabase_realtime add table public.pm_leaves;
  end if;
end $$;

notify pgrst, 'reload schema';
