-- =============================================================
--  Project Manager — Migrasi 017: catatan Need Attention per client
--
--  pm_attention: hal yang perlu diperhatikan per client (isu, risiko, eskalasi, dll.)
--  Akses mengikuti client yang di-handle user (sama seperti project).
--
--  Jalankan SEKALI di Supabase: SQL Editor → New query → paste → Run. Aman dijalankan ulang.
-- =============================================================

create table if not exists public.pm_attention (
  id          text primary key,
  client_id   text not null references public.pm_clients(id) on delete cascade,
  project_id  text references public.pm_projects(id) on delete set null,
  title       text not null,
  detail      text,
  action      text,                                   -- tindak lanjut / next step
  priority    text not null default 'Sedang',         -- Tinggi | Sedang | Rendah
  status      text not null default 'Open',           -- Open | On Progress | Done
  pic         text,
  due_date    date,
  done_at     timestamptz,
  created_by  text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists pm_attention_client_idx on public.pm_attention (client_id);

alter table public.pm_attention enable row level security;
drop policy if exists "per client" on public.pm_attention;
create policy "per client" on public.pm_attention for all to authenticated
  using (public.pm_can_client(client_id)) with check (public.pm_can_client(client_id));

grant select, insert, update, delete on public.pm_attention to authenticated;
revoke all on public.pm_attention from anon;

do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'pm_attention') then
    alter publication supabase_realtime add table public.pm_attention;
  end if;
end $$;

notify pgrst, 'reload schema';
