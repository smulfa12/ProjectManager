-- =============================================================
--  Project Manager — Migrasi 018: Versioning Object (per client)
--
--  pm_objects        : Latest Version — versi terakhir tiap object (Library + Object + Type) per client
--  pm_object_changes : perubahan object per tiket PRL/CR (diterapkan ke Latest Version saat tiket Live)
--  pm_object_recons  : log rekon bulanan (upload Excel daftar object dari server)
--  Akses mengikuti client yang di-handle user (sama seperti project).
--
--  Jalankan SEKALI di Supabase: SQL Editor → New query → paste → Run. Aman dijalankan ulang.
-- =============================================================

create table if not exists public.pm_objects (
  id            text primary key,
  client_id     text not null references public.pm_clients(id) on delete cascade,
  library       text not null,
  name          text not null,
  type          text not null,
  attribute     text,
  description   text,
  created_date  date,            -- Creation date
  created_time  text,            -- Creation time HH:MM:SS
  source_date   date,            -- Source date
  source_time   text,            -- Source time HH:MM:SS
  created_by    text,            -- Created by user (user di server)
  project_id    text references public.pm_projects(id) on delete set null,  -- tiket terakhir yang mengubah
  origin        text,            -- recon | ticket
  recon_at      timestamptz,     -- terakhir dikonfirmasi lewat rekon
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists pm_objects_client_idx on public.pm_objects (client_id);

create table if not exists public.pm_object_changes (
  id               text primary key,
  client_id        text not null references public.pm_clients(id) on delete cascade,
  project_id       text not null references public.pm_projects(id) on delete cascade,
  library          text not null,
  name             text not null,
  type             text not null,
  description      text,
  created_date     date,
  created_time     text,
  source_date      date,
  source_time      text,
  prev_source_date date,
  prev_source_time text,
  change_type      text,          -- New | Modification
  applied_at       timestamptz,   -- kapan diterapkan ke Latest Version (null = pending)
  by_email         text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index if not exists pm_object_changes_client_idx on public.pm_object_changes (client_id);
create index if not exists pm_object_changes_project_idx on public.pm_object_changes (project_id);

create table if not exists public.pm_object_recons (
  id          text primary key,
  client_id   text not null references public.pm_clients(id) on delete cascade,
  period      text,               -- YYYY-MM
  file_name   text,
  summary     jsonb not null default '{}'::jsonb,
  details     jsonb not null default '[]'::jsonb,   -- baris yang berbeda (bukan "Sama")
  applied_at  timestamptz,
  by_email    text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists pm_object_recons_client_idx on public.pm_object_recons (client_id);

do $$
declare t text;
begin
  foreach t in array array['pm_objects', 'pm_object_changes', 'pm_object_recons'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "per client" on public.%I', t);
    execute format('create policy "per client" on public.%I for all to authenticated using (public.pm_can_client(client_id)) with check (public.pm_can_client(client_id))', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('revoke all on public.%I from anon', t);
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

notify pgrst, 'reload schema';
