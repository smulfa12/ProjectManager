-- =============================================================
--  Project Manager — Migrasi 027: Penilaian KPI antar rekan (per client, per semester)
--
--  - pm_members.kpi_menu   : menu ⭐ Penilaian KPI ditampilkan untuk user ini (diatur admin).
--  - pm_kpi_reviews        : satu penilaian = penilai → rekan, di satu client, satu periode (mis. 2026-S2).
--                            Baca: penilainya sendiri + admin. Tulis: penilai, hanya selama periode dibuka.
--  - pm_kpi_results        : hasil rata-rata per rekan, ditulis admin saat periode DITUTUP.
--                            Baca: orang yang dinilai (tanpa nama penilai) + admin.
--  - Pengaturan periode & kriteria disimpan di pm_settings key 'kpi'.
--
--  Jalankan SEKALI di Supabase: SQL Editor → New query → paste → Run. Aman dijalankan ulang.
-- =============================================================

alter table public.pm_members add column if not exists kpi_menu boolean not null default false;

create table if not exists public.pm_kpi_reviews (
  id           text primary key,
  period       text not null,                 -- '2026-S1' (Jan–Jun) / '2026-S2' (Jul–Des)
  client_id    text not null references public.pm_clients(id) on delete cascade,
  reviewer_id  text not null references public.pm_members(id) on delete cascade,
  reviewee_id  text not null references public.pm_members(id) on delete cascade,
  scores       jsonb not null default '{}',   -- { kriteria: 1..5 }
  note         text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (period, client_id, reviewer_id, reviewee_id),
  check (reviewer_id <> reviewee_id)
);
create index if not exists pm_kpi_reviews_reviewer_idx on public.pm_kpi_reviews (reviewer_id, period);

create table if not exists public.pm_kpi_results (
  id           text primary key,
  period       text not null,
  client_id    text not null references public.pm_clients(id) on delete cascade,
  member_id    text not null references public.pm_members(id) on delete cascade,
  score        numeric,                       -- nilai akhir (bobot kriteria), skala 1–5
  scores       jsonb not null default '{}',   -- rata-rata per kriteria
  reviewers    integer not null default 0,    -- jumlah penilai (tanpa nama)
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (period, client_id, member_id)
);
create index if not exists pm_kpi_results_member_idx on public.pm_kpi_results (member_id);

-- periode sedang dibuka? (pengaturan 'kpi' di pm_settings)
create or replace function public.pm_kpi_is_open(p text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select (value->>'period') = p and coalesce((value->>'open')::boolean, false)
                   from public.pm_settings where key = 'kpi'), false)
$$;
grant execute on function public.pm_kpi_is_open(text) to authenticated;

alter table public.pm_kpi_reviews enable row level security;
alter table public.pm_kpi_results enable row level security;

drop policy if exists "baca penilai / admin" on public.pm_kpi_reviews;
drop policy if exists "tambah penilai" on public.pm_kpi_reviews;
drop policy if exists "ubah penilai" on public.pm_kpi_reviews;
drop policy if exists "hapus penilai / admin" on public.pm_kpi_reviews;
create policy "baca penilai / admin" on public.pm_kpi_reviews for select to authenticated
  using (reviewer_id = (select public.pm_my_member_id()) or (select public.pm_is_admin()));
create policy "tambah penilai" on public.pm_kpi_reviews for insert to authenticated
  with check (reviewer_id = (select public.pm_my_member_id()) and public.pm_kpi_is_open(period)
              and client_id = any ((select public.pm_my_client_ids())::text[]));
create policy "ubah penilai" on public.pm_kpi_reviews for update to authenticated
  using (reviewer_id = (select public.pm_my_member_id()) and public.pm_kpi_is_open(period))
  with check (reviewer_id = (select public.pm_my_member_id()) and public.pm_kpi_is_open(period));
create policy "hapus penilai / admin" on public.pm_kpi_reviews for delete to authenticated
  using ((select public.pm_is_admin()) or (reviewer_id = (select public.pm_my_member_id()) and public.pm_kpi_is_open(period)));

drop policy if exists "baca sendiri / admin" on public.pm_kpi_results;
drop policy if exists "admin tulis" on public.pm_kpi_results;
create policy "baca sendiri / admin" on public.pm_kpi_results for select to authenticated
  using (member_id = (select public.pm_my_member_id()) or (select public.pm_is_admin()));
create policy "admin tulis" on public.pm_kpi_results for all to authenticated
  using ((select public.pm_is_admin())) with check ((select public.pm_is_admin()));

grant select, insert, update, delete on public.pm_kpi_reviews, public.pm_kpi_results to authenticated;
revoke all on public.pm_kpi_reviews, public.pm_kpi_results from anon;

do $$
declare t text;
begin
  foreach t in array array['pm_kpi_reviews','pm_kpi_results'] loop
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

create or replace function public.pm_schema_version() returns integer
language sql stable as $$ select 27 $$;
grant execute on function public.pm_schema_version() to authenticated;

notify pgrst, 'reload schema';
